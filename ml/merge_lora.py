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
    from peft import AutoPeftModelForCausalLM
    from transformers import AutoTokenizer

    model = AutoPeftModelForCausalLM.from_pretrained(str(args.adapter), dtype=torch.float32)
    model.merge_and_unload().save_pretrained(args.out, safe_serialization=True)
    AutoTokenizer.from_pretrained(args.adapter).save_pretrained(args.out)
    print(f"merged model saved to {args.out}; check it with eval.py before exporting")


if __name__ == "__main__":
    main()
