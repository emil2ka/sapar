#!/usr/bin/env python3
"""Check one generated batch against its specs, before writing the next one.

    python ml/check_batch.py --split train --file ml/data/generated/train/s1-000.jsonl --from 0 --to 50

--from/--to is the half-open range of spec indices the batch must cover (train-00000 is index 0).
Prints every failing id with the reason, so only those texts need to be rewritten.
Exit code 1 if anything failed. Texts are checked exactly like assemble.py does, plus stock phrases.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from validate_data import check_row

DATA = Path(__file__).parent / "data"
BANNED = [
    "жүруге болады", "кіруге болмайды", "мазаламайды", "ақпарат ретінде", "ақпарат үшін", "қазір осылай",
    "не мешает", "можно ехать", "просто инфа", "просто информация", "уже ашыл", "уже жин",
]
OVERUSED = ["жоспарымызды өзгерт", "жолымызды жалғастыр", "пришлось развернуться", "пришлось менять", "сапарға әсер етпеді"]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--split", choices=["train", "dev"], required=True)
    ap.add_argument("--file", type=Path, required=True)
    ap.add_argument("--from", dest="lo", type=int, required=True)
    ap.add_argument("--to", dest="hi", type=int, required=True)
    args = ap.parse_args()

    specs = {}
    for line in (DATA / "labels" / f"{args.split}.jsonl").read_text(encoding="utf-8").splitlines():
        spec = json.loads(line)
        specs[spec["id"]] = spec
    expected = [f"{args.split}-{i:05d}" for i in range(args.lo, args.hi)]

    texts: dict[str, str] = {}
    problems: dict[str, list[str]] = {}
    for no, line in enumerate(args.file.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        try:
            row = json.loads(line)
            texts[row["id"]] = row["text"]
        except (json.JSONDecodeError, KeyError, TypeError):
            problems.setdefault(f"line {no}", []).append("not a JSON object with id and text")

    overused = {p: 0 for p in OVERUSED}
    for sid in expected:
        if sid not in texts:
            problems.setdefault(sid, []).append("missing")
            continue
        spec = specs[sid]
        errors, _ = check_row({"id": sid, "lang": spec["lang"], "text": texts[sid], "target": spec["target"]})
        low = texts[sid].lower()
        errors += [f"stock phrase: {p}" for p in BANNED if p in low]
        for p in OVERUSED:
            overused[p] += p in low
        if errors:
            problems[sid] = errors
    for sid in texts:
        if sid not in expected:
            problems.setdefault(sid, []).append("id outside the requested range")

    n = len(expected)
    print(f"{args.file.name}: {n - sum(1 for s in expected if s in problems)}/{n} ok, {len(problems)} failing")
    for sid, errs in sorted(problems.items()):
        print(f"  FIX {sid}: {'; '.join(errs)}")
    crowded = {p: c for p, c in overused.items() if c > max(2, n // 20)}
    if crowded:
        print(f"  WARN overused in this batch (vary the wording when rewriting): {crowded}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
