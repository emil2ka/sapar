#!/usr/bin/env python3
"""Turn the fine-tuned adapter into the model the iPhone app runs (transformers.js, ONNX Runtime on WebGPU).

    python ml/export_web.py                                   # adapter in ml/models/gemma270-sapar-lora
    python ml/export_web.py --adapter ml/out/lora2/best       # another run

Steps: merge the LoRA adapter into its base (merge_lora.py), export the merged model to ONNX with a KV cache,
quantize the weight matrices to 4 bits (MatMul and the embedding table), and lay the files out the way
transformers.js reads them. Result in ml/web-model/ (not in git); `npm run ios:sync` copies it into the app.

Then score the compressed model exactly as the app runs it, and compare with the merged one (0.922 on dev):

    node --import tsx scripts/predict-web-model.ts --data ml/data/dev.jsonl --out ml/out/web-preds.jsonl
    python ml/eval.py --predictions ml/out/web-preds.jsonl --data ml/data/dev.jsonl

Needs: torch, transformers, peft, optimum-onnx, onnx, onnxruntime (see ml/requirements.txt). Runs on a Mac.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ML = Path(__file__).resolve().parent
NAME = "sapar-reports"
DTYPE = "q4"
# Hash of the merged model that scored 0.922 on dev (ml/models/gemma270-sapar-lora/README.md).
EVALUATED_SHA256 = "265b88c74a974c0eb6bd22f26ca9d87a69ad5c8705156fa085cff6e516cf3e52"
TOKENIZER_FILES = ("tokenizer.json", "tokenizer_config.json", "special_tokens_map.json", "chat_template.jinja")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def merge(adapter: Path, merged: Path) -> str:
    subprocess.run([sys.executable, str(ML / "merge_lora.py"), "--adapter", str(adapter), "--out", str(merged)], check=True)
    digest = sha256(merged / "model.safetensors")
    same = "same as the evaluated model" if digest == EVALUATED_SHA256 else "DIFFERS from the evaluated model"
    print(f"merged model.safetensors sha256 {digest[:16]}…: {same}")
    return digest


def export_onnx(merged: Path, onnx_dir: Path) -> Path:
    from optimum.exporters.onnx import main_export

    main_export(str(merged), output=str(onnx_dir), task="text-generation-with-past", device="cpu")
    return onnx_dir / "model.onnx"


def quantize(model: Path, out: Path) -> None:
    """4-bit blocks for every MatMul and for the embedding table (tied to the output layer in Gemma)."""
    import onnx
    from onnxruntime.quantization.matmul_nbits_quantizer import MatMulNBitsQuantizer

    quantizer = MatMulNBitsQuantizer(
        onnx.load(str(model)),
        block_size=32,
        is_symmetric=True,
        op_types_to_quantize=("MatMul", "Gather"),
        quant_axes=(("MatMul", 0), ("Gather", 1)),
    )
    quantizer.process()
    out.parent.mkdir(parents=True, exist_ok=True)
    # transformers.js looks for the weights next to the graph as `<name>.onnx_data`.
    onnx.save_model(quantizer.model.model, str(out), save_as_external_data=True, all_tensors_to_one_file=True,
                    location=f"{out.name}_data", size_threshold=1024)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--adapter", type=Path, default=ML / "models" / "gemma270-sapar-lora")
    ap.add_argument("--work", type=Path, default=ML / "out" / "web-export")
    ap.add_argument("--out", type=Path, default=ML / "web-model")
    args = ap.parse_args()

    merged = args.work / "merged"
    digest = merge(args.adapter, merged)
    exported = export_onnx(merged, args.work / "onnx")

    target = args.out / "models" / NAME
    shutil.rmtree(args.out, ignore_errors=True)
    quantize(exported, target / "onnx" / f"model_{DTYPE}.onnx")

    # transformers.js reads the configs and the tokenizer next to the onnx/ folder.
    config = json.loads((args.work / "onnx" / "config.json").read_text(encoding="utf-8"))
    config["transformers.js_config"] = {"dtype": DTYPE, "use_external_data_format": True}
    (target / "config.json").write_text(json.dumps(config, ensure_ascii=False, indent=2), encoding="utf-8")
    # NOTICE: the Gemma Terms of Use travel with every copy of the modified model.
    for name in ("generation_config.json", *TOKENIZER_FILES, "NOTICE"):
        source = args.work / "onnx" / name
        if not source.exists():
            source = args.adapter / name
        if source.exists():
            shutil.copy2(source, target / name)

    # transformers.js reads the chat template from tokenizer_config.json only, not from chat_template.jinja.
    tokenizer_config = target / "tokenizer_config.json"
    template = target / "chat_template.jinja"
    if template.exists():
        settings = json.loads(tokenizer_config.read_text(encoding="utf-8"))
        settings["chat_template"] = template.read_text(encoding="utf-8")
        tokenizer_config.write_text(json.dumps(settings, ensure_ascii=False, indent=2), encoding="utf-8")

    size = sum(f.stat().st_size for f in target.rglob("*") if f.is_file())
    manifest = {
        "model": NAME,
        "dtype": DTYPE,
        "bytes": size,
        "adapter": str(args.adapter.relative_to(ML.parent)) if args.adapter.is_relative_to(ML.parent) else str(args.adapter),
        "mergedSha256": digest,
        "createdAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    (args.out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"{args.out}: {size / 1024 / 1024:.0f} MB. Score it before shipping (see the top of this file).")


if __name__ == "__main__":
    main()
