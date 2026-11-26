#!/usr/bin/env python3
"""Full fine-tune of Gemma 3 270M on the review-extraction task (Colab GPU or any CUDA box).

    pip install -r ml/requirements.txt
    python ml/train.py --out ml/out/run1            # defaults below
    python ml/train.py --out ml/out/run2 --lr 5e-5 --epochs 3 --lora    # LoRA comparison run

Loss is computed on the answer only. After every epoch the model is scored on dev
(parse rate, type F1) and the best epoch by dev type-F1 is kept in <out>/best.
Starting values are from the plan (ml/README.md), tune on dev, never on test.
"""

from __future__ import annotations

import argparse
import json
import random
from pathlib import Path

from review_format import build_prompt

BASE = "google/gemma-3-270m-it"  # or "unsloth/gemma-3-270m-it" without a Hugging Face login
DATA = Path(__file__).parent / "data"


def read_jsonl(path: Path) -> list[dict]:
    return [json.loads(l) for l in path.read_text(encoding="utf-8").splitlines() if l.strip()]


def to_example(row: dict) -> dict:
    """Prompt/completion split: TRL then computes the loss on the completion (the answer) only."""
    return {
        "prompt": [{"role": "user", "content": build_prompt(row["text"])}],
        "completion": [{"role": "assistant", "content": row["target"]}],
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", default=BASE)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--train", type=Path, default=DATA / "train.jsonl")
    ap.add_argument("--dev", type=Path, default=DATA / "dev.jsonl")
    ap.add_argument("--lr", type=float, default=3e-5)
    ap.add_argument("--epochs", type=int, default=4)
    ap.add_argument("--batch", type=int, default=16, help="effective batch size")
    ap.add_argument("--micro-batch", type=int, default=8)
    ap.add_argument("--max-length", type=int, default=384)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--lora", action="store_true", help="LoRA r=16 instead of full fine-tune")
    args = ap.parse_args()

    # Heavy imports here so that --help and tooling work without a GPU stack.
    import torch
    from datasets import Dataset
    from transformers import AutoModelForCausalLM, AutoTokenizer, set_seed
    from trl import SFTConfig, SFTTrainer

    from eval import evaluate_rows  # same scoring as the final test

    set_seed(args.seed)
    random.seed(args.seed)
    bf16 = torch.cuda.is_available() and torch.cuda.get_device_capability()[0] >= 8
    dtype = torch.bfloat16 if bf16 else torch.float32  # T4 has no bf16: stay in fp32, Gemma is fragile in fp16

    tok = AutoTokenizer.from_pretrained(args.model)
    model = AutoModelForCausalLM.from_pretrained(args.model, dtype=dtype, attn_implementation="eager")

    train_rows, dev_rows = read_jsonl(args.train), read_jsonl(args.dev)
    train_ds = Dataset.from_list([to_example(r) for r in train_rows])

    peft_config = None
    if args.lora:
        from peft import LoraConfig
        peft_config = LoraConfig(r=16, lora_alpha=32, lora_dropout=0.05, task_type="CAUSAL_LM",
                                 target_modules=["q_proj", "k_proj", "v_proj", "o_proj",
                                                 "gate_proj", "up_proj", "down_proj"])

    cfg = SFTConfig(
        output_dir=str(args.out / "ckpt"),
        num_train_epochs=args.epochs,
        learning_rate=args.lr,
        lr_scheduler_type="cosine",
        warmup_steps=0.05,  # a value below 1 is a share of all steps (transformers 5)
        per_device_train_batch_size=args.micro_batch,
        gradient_accumulation_steps=max(1, args.batch // args.micro_batch),
        max_length=args.max_length,
        completion_only_loss=True,  # loss on the answer only (prompt/completion dataset)
        bf16=bf16,
        gradient_checkpointing=False,
        logging_steps=10,
        save_strategy="no",
        report_to="none",
        seed=args.seed,
    )
    class AnswerOnlyTrainer(SFTTrainer):
        """Computes the 262k-token output layer only where there is an answer token to score.

        With logits over the whole sequence a 4 GB GPU spills into system memory and a step takes ~30 s.
        """

        def compute_loss(self, model, inputs, return_outputs=False, num_items_in_batch=None):
            labels = inputs["labels"]
            keep = (labels[:, 1:] != -100).any(dim=0).nonzero(as_tuple=True)[0]  # positions that predict
            out = model(input_ids=inputs["input_ids"], attention_mask=inputs["attention_mask"],
                        logits_to_keep=keep, use_cache=False)
            target = labels[:, keep + 1]
            loss = torch.nn.functional.cross_entropy(out.logits.flatten(0, 1).float(), target.flatten(),
                                                     ignore_index=-100)
            return (loss, out) if return_outputs else loss

    trainer = AnswerOnlyTrainer(model=model, args=cfg, train_dataset=train_ds, processing_class=tok,
                                peft_config=peft_config)
    trainer.model_accepts_loss_kwargs = False  # so that the trainer divides the loss by the accumulation steps

    best = {"f1": -1.0, "epoch": 0}
    log: list[dict] = []

    from transformers import TrainerCallback

    class DevEval(TrainerCallback):
        def on_epoch_end(self, a, state, control, **kw):
            epoch = round(state.epoch or 0)
            m = evaluate_rows(trainer.model, tok, dev_rows)
            m["epoch"] = epoch
            log.append(m)
            print(f"[dev] epoch {epoch}: parse {m['parse_rate']:.3f}  type-F1 {m['f1']:.3f}  "
                  f"kk-F1 {m['f1_by_lang'].get('kk', 0):.3f}", flush=True)
            if m["f1"] > best["f1"]:
                best.update(f1=m["f1"], epoch=epoch)
                trainer.save_model(str(args.out / "best"))
                tok.save_pretrained(str(args.out / "best"))

    trainer.add_callback(DevEval())
    trainer.train()

    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "dev_log.json").write_text(json.dumps({"args": vars(args) | {"out": str(args.out),
                                            "train": str(args.train), "dev": str(args.dev)},
                                            "best": best, "epochs": log}, ensure_ascii=False, indent=2),
                                            encoding="utf-8")
    print(f"best epoch {best['epoch']} (dev type-F1 {best['f1']:.3f}) saved to {args.out / 'best'}")
    if args.lora:
        print(f"LoRA run: merge before export -> python ml/merge_lora.py --adapter {args.out / 'best'} --out {args.out / 'merged'}")


if __name__ == "__main__":
    main()
