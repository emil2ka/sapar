#!/usr/bin/env python3
"""Score a model (or saved predictions) on a labelled jsonl.

    python ml/eval.py --model ml/out/run1/best --data ml/data/dev.jsonl
    python ml/eval.py --model google/gemma-3-270m-it --data ml/data/dev.jsonl   # untrained baseline
    python ml/eval.py --predictions preds.jsonl --data ml/data/test.jsonl       # answers from litert-lm

Metrics (pass thresholds are in brain/tasks/GEMMA_FINETUNE.md, section 6):
  parse_rate   share of answers that parse under the output format
  f1           micro F1 over (type) of events; a rejected answer counts as "no events"
  f1_by_lang   the same per language (kk is the risky one)
  num_ok       share of numeric fields that are justified by the review text
Greedy decoding, at most 64 new tokens, exactly what the phone does.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

from review_format import FormatError, build_prompt, parse_response, unsupported_numbers

MAX_NEW_TOKENS = 64


def f1_counts(gold: list[str], pred: list[str]) -> tuple[int, int, int]:
    g, p = Counter(gold), Counter(pred)
    tp = sum((g & p).values())
    return tp, sum(p.values()) - tp, sum(g.values()) - tp


def f1(tp: int, fp: int, fn: int) -> float:
    denom = 2 * tp + fp + fn
    return 1.0 if denom == 0 else 2 * tp / denom


def score(rows: list[dict], answers: list[str]) -> dict:
    parsed_ok = 0
    totals = defaultdict(lambda: [0, 0, 0])  # lang -> tp, fp, fn
    all_counts = [0, 0, 0]
    num_fields = num_good = 0
    errors: list[dict] = []
    for row, raw in zip(rows, answers):
        gold = [e.type for e in parse_response(row["target"])]
        try:
            events = parse_response(raw)
            parsed_ok += 1
        except FormatError:
            events = []  # whole answer rejected, the app falls back to manual choice
        pred = [e.type for e in events]
        for e in events:
            for name in ("wait", "price"):
                if getattr(e, name) is not None:
                    num_fields += 1
                    num_good += name not in unsupported_numbers(e, row["text"])
        c = f1_counts(gold, pred)
        for i in range(3):
            totals[row["lang"]][i] += c[i]
            all_counts[i] += c[i]
        if c[1] or c[2]:
            errors.append({"id": row["id"], "lang": row["lang"], "text": row["text"],
                           "gold": row["target"], "pred": raw})
    n = max(1, len(rows))
    return {
        "n": len(rows),
        "parse_rate": parsed_ok / n,
        "f1": f1(*all_counts),
        "f1_by_lang": {lang: f1(*c) for lang, c in sorted(totals.items())},
        "num_ok": 1.0 if num_fields == 0 else num_good / num_fields,
        "errors": errors,
    }


def generate_answers(model, tok, rows: list[dict], batch_size: int = 16) -> list[str]:
    import torch

    tok.padding_side = "left"
    answers: list[str] = []
    model.eval()
    for i in range(0, len(rows), batch_size):
        chunk = rows[i:i + batch_size]
        prompts = [tok.apply_chat_template([{"role": "user", "content": build_prompt(r["text"])}],
                                           tokenize=False, add_generation_prompt=True) for r in chunk]
        enc = tok(prompts, return_tensors="pt", padding=True, add_special_tokens=False).to(model.device)
        with torch.no_grad():
            out = model.generate(**enc, max_new_tokens=MAX_NEW_TOKENS, do_sample=False)
        for seq in out[:, enc["input_ids"].shape[1]:]:
            answers.append(tok.decode(seq, skip_special_tokens=True).strip())
    return answers


def evaluate_rows(model, tok, rows: list[dict]) -> dict:
    return score(rows, generate_answers(model, tok, rows))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model")
    ap.add_argument("--data", type=Path, required=True)
    ap.add_argument("--predictions", type=Path, help="jsonl with {id, answer}: score answers from another runtime (litert-lm)")
    ap.add_argument("--report", type=Path, help="write full metrics and errors here")
    args = ap.parse_args()

    rows = [json.loads(l) for l in args.data.read_text(encoding="utf-8").splitlines() if l.strip()]
    if args.predictions:
        lines = [l for l in args.predictions.read_text(encoding="utf-8").splitlines() if l.strip()]
        preds = {r["id"]: r["answer"] for r in map(json.loads, lines)}
        answers = [preds.get(r["id"], "") for r in rows]
    elif args.model:
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer

        dtype = torch.bfloat16 if torch.cuda.is_available() and torch.cuda.get_device_capability()[0] >= 8 else torch.float32
        tok = AutoTokenizer.from_pretrained(args.model)
        model = AutoModelForCausalLM.from_pretrained(args.model, dtype=dtype, attn_implementation="eager")
        model.to("cuda" if torch.cuda.is_available() else "cpu")
        answers = generate_answers(model, tok, rows)
    else:
        ap.error("give --model or --predictions")

    m = score(rows, answers)
    print(f"n={m['n']}  parse_rate={m['parse_rate']:.3f}  type-F1={m['f1']:.3f}  numbers_ok={m['num_ok']:.3f}")
    print("F1 by language:", {k: round(v, 3) for k, v in m["f1_by_lang"].items()})
    sys.stdout.reconfigure(errors="replace")  # Windows consoles cannot print the emoji in reviews
    for e in m["errors"][:10]:
        print(f"  {e['id']} [{e['lang']}] gold={e['gold']!r} pred={e['pred']!r}\n    {e['text'][:120]}")
    if args.report:
        args.report.write_text(json.dumps(m, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
