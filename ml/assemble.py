#!/usr/bin/env python3
"""Join label specs with generated review texts into ml/data/<split>.jsonl.

    python ml/assemble.py --split train

Inputs:
  ml/data/labels/<split>.jsonl      from make_labels.py (has the exact target)
  ml/data/generated/<split>/*.jsonl one {"id","text"} per line, written by the cheap LLM
Outputs:
  ml/data/<split>.jsonl             rows that pass every check
  ml/data/rejected/<split>.jsonl    rejected specs + reason, to be regenerated
  ml/data/todo/<split>.jsonl        specs that still have no text (give these to the generator)
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from validate_data import check_row, normalize

DATA = Path(__file__).parent / "data"


def read_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def write_jsonl(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--split", choices=["train", "dev"], required=True)
    args = ap.parse_args()

    specs = {s["id"]: s for s in read_jsonl(DATA / "labels" / f"{args.split}.jsonl")}
    texts: dict[str, str] = {}
    for path in sorted((DATA / "generated" / args.split).glob("*.jsonl")):
        for row in read_jsonl(path):
            if isinstance(row.get("id"), str) and isinstance(row.get("text"), str):
                texts[row["id"]] = row["text"].strip()

    good, rejected, todo, seen = [], [], [], set()
    for sid, spec in specs.items():
        if sid not in texts:
            todo.append(spec)
            continue
        row = {"id": sid, "lang": spec["lang"], "text": texts[sid], "target": spec["target"]}
        errors, _ = check_row(row)
        norm = normalize(row["text"])
        if not errors and norm in seen:
            errors = ["duplicate text"]
        if errors:
            rejected.append({**spec, "text": texts[sid], "reasons": errors})
        else:
            seen.add(norm)
            good.append(row)

    write_jsonl(DATA / f"{args.split}.jsonl", good)
    write_jsonl(DATA / "rejected" / f"{args.split}.jsonl", rejected)
    write_jsonl(DATA / "todo" / f"{args.split}.jsonl", todo)
    print(f"{args.split}: {len(good)} accepted, {len(rejected)} rejected, {len(todo)} without text "
          f"(of {len(specs)} specs)")
    if rejected:
        reasons: dict[str, int] = {}
        for r in rejected:
            for reason in r["reasons"]:
                key = reason.split(":")[0] if "not found" not in reason else reason
                reasons[key] = reasons.get(key, 0) + 1
        print("rejection reasons:", dict(sorted(reasons.items(), key=lambda kv: -kv[1])[:8]))


if __name__ == "__main__":
    main()
