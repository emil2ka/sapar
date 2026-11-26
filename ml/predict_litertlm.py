#!/usr/bin/env python3
"""Answer a labelled jsonl with an exported .litertlm model (Linux, `pip install litert-lm-api`).

    python ml/predict_litertlm.py --model model.litertlm --data ml/data/dev.jsonl --out preds.jsonl
    python ml/eval.py --predictions preds.jsonl --data ml/data/dev.jsonl

Same prompt and limits as eval.py: greedy (top_k=1), at most 64 new tokens, a new conversation per review.
The chat template is whatever the .litertlm file carries; nothing is added here, as on the phone.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

from eval import MAX_NEW_TOKENS
from review_format import build_prompt


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", type=Path, required=True)
    ap.add_argument("--data", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()

    import litert_lm

    rows = [json.loads(l) for l in args.data.read_text(encoding="utf-8").splitlines() if l.strip()]
    started = time.perf_counter()
    with litert_lm.Engine(str(args.model)) as engine, args.out.open("w", encoding="utf-8") as out:
        for i, row in enumerate(rows, 1):
            with engine.create_conversation(sampler_config=litert_lm.SamplerConfig(top_k=1),
                                            max_output_tokens=MAX_NEW_TOKENS) as conversation:
                response = conversation.send_message(build_prompt(row["text"]))
            answer = "".join(p.get("text", "") for p in response["content"]).strip()
            out.write(json.dumps({"id": row["id"], "answer": answer}, ensure_ascii=False) + "\n")
            if i <= 3:
                print(f"{row['id']}: gold={row['target']!r} answer={answer!r}")
            if i % 50 == 0:
                print(f"{i}/{len(rows)}", flush=True)
    seconds = time.perf_counter() - started
    print(f"{len(rows)} answers in {seconds:.0f} s (this machine, not the phone) -> {args.out}")


if __name__ == "__main__":
    main()
