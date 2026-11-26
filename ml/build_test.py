#!/usr/bin/env python3
"""Turn the filled ml/data/test_template.csv into ml/data/test.jsonl, with the same checks as train/dev.

    python ml/build_test.py              # all 100 slots must be filled
    python ml/build_test.py --partial    # write what is filled so far, report what is missing

`target` cell: events separated by " / " (or a new line inside the cell), e.g.
    parking|w|p|40|- / toilet|w|p|-|-        or        none
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import re
import sys
from collections import Counter
from pathlib import Path

from make_test_template import LANG_QUOTA
from validate_data import check_row, normalize

DATA = Path(__file__).parent / "data"


def read_rows(path: Path) -> list[dict]:
    raw = path.read_text(encoding="utf-8-sig")
    first = raw.splitlines()[0] if raw else ""
    delimiter = ";" if first.count(";") >= first.count(",") else ","  # Russian Excel saves with ';'
    return list(csv.DictReader(io.StringIO(raw), delimiter=delimiter))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--csv", type=Path, default=DATA / "test_template.csv")
    ap.add_argument("--out", type=Path, default=DATA / "test.jsonl")
    ap.add_argument("--partial", action="store_true")
    args = ap.parse_args()

    rows = read_rows(args.csv)
    done: list[dict] = []
    missing: list[str] = []
    errors: list[str] = []
    for r in rows:
        rid = (r.get("id") or "").strip()
        text = (r.get("text") or "").strip()
        target_cell = (r.get("target") or "").strip()
        if not text and not target_cell:
            missing.append(rid)
            continue
        if not text or not target_cell:
            errors.append(f"{rid}: fill both text and target")
            continue
        target = "\n".join(p.strip() for p in re.split(r"\s*/\s*|\r?\n", target_cell) if p.strip())
        row = {"id": rid, "lang": (r.get("lang") or "").strip(), "text": text, "target": target}
        errs, warns = check_row(row)
        errors += [f"{rid}: {e}" for e in errs]
        for w in warns:
            print(f"  warn {rid}: {w}")
        if not errs:
            done.append(row)

    seen: dict[str, str] = {}
    for row in done:
        key = normalize(row["text"])
        if key in seen:
            errors.append(f"{row['id']}: same text as {seen[key]}")
        seen[key] = row["id"]

    langs = Counter(r["lang"] for r in done)
    print(f"filled {len(done)}/{len(rows)}; by language: "
          + ", ".join(f"{k} {langs[k]}/{v}" for k, v in LANG_QUOTA.items()))
    for e in errors:
        print("  ERROR", e)
    if errors:
        return 1
    if missing and not args.partial:
        print(f"{len(missing)} slots are still empty (first: {', '.join(missing[:5])}); use --partial to save progress")
        return 1
    args.out.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in done), encoding="utf-8")
    print(f"wrote {len(done)} rows to {args.out}. Next: python ml/validate_data.py (checks leaks into train/dev)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
