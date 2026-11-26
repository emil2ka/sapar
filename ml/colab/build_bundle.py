#!/usr/bin/env python3
"""Pack what ml/colab/export_gemma.ipynb needs: the LoRA adapter, the scripts and the data to score on.

    python ml/colab/build_bundle.py --adapter ml/out/lora1/best

The base model is not packed (the notebook downloads it), so the archive stays small.
"""

from __future__ import annotations

import argparse
import hashlib
import zipfile
from pathlib import Path

ML = Path(__file__).resolve().parent.parent
# training_args.bin (a pickle with local paths) and the generated README are left out on purpose.
ADAPTER_FILES = ("adapter_config.json", "adapter_model.safetensors", "tokenizer.json",
                 "tokenizer_config.json", "chat_template.jinja")
SCRIPTS = ("merge_lora.py", "eval.py", "review_format.py", "predict_litertlm.py")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--adapter", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=ML / "out" / "colab" / "sapar-gemma270-colab.zip")
    args = ap.parse_args()

    files = [(args.adapter / n, f"adapter/{n}") for n in ADAPTER_FILES]
    files += [(ML / n, n) for n in SCRIPTS]
    files.append((ML / "data" / "dev.jsonl", "data/dev.jsonl"))
    test = ML / "data" / "test.jsonl"
    if test.exists():
        files.append((test, "data/test.jsonl"))

    missing = [str(src) for src, _ in files if not src.is_file()]
    if missing:
        raise SystemExit("missing files: " + ", ".join(missing))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(args.out, "w", zipfile.ZIP_DEFLATED) as z:
        for src, name in files:
            z.write(src, name)

    digest = hashlib.sha256(args.out.read_bytes()).hexdigest()
    print(f"{args.out}: {args.out.stat().st_size / 1e6:.1f} MB, sha256 {digest}")
    print("hand-written test included" if test.exists() else "no ml/data/test.jsonl yet: only dev will be scored")


if __name__ == "__main__":
    main()
