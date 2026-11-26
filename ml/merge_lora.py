#!/usr/bin/env python3
"""Merge a LoRA adapter (train.py --lora) into the base weights, so the result can be exported.

    python ml/merge_lora.py --adapter ml/out/lora1/best --out ml/out/lora1/merged
"""

from __future__ import annotations

import argparse
from pathlib import Path


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--adapter", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()

    import torch
    from peft import PeftConfig, PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer

    # Not AutoPeftModelForCausalLM: it resizes the embeddings to len(tokenizer), which for Gemma 3 270M
    # appends a random row (262144 -> 262145) that the base model does not have.
    base_name = PeftConfig.from_pretrained(str(args.adapter)).base_model_name_or_path
    base = AutoModelForCausalLM.from_pretrained(base_name, dtype=torch.float32)
    model = PeftModel.from_pretrained(base, str(args.adapter))
    model.merge_and_unload().save_pretrained(args.out, safe_serialization=True)
    AutoTokenizer.from_pretrained(args.adapter).save_pretrained(args.out)
    print(f"merged model saved to {args.out}; check it with eval.py before exporting")


if __name__ == "__main__":
    main()
