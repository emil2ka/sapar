#!/usr/bin/env python3
"""Validate ml/data/{train,dev,test}.jsonl.

    python ml/validate_data.py                 # all splits that exist
    python ml/validate_data.py ml/data/dev.jsonl

Row format: {"id","lang","text","target"}, lang in ru | kk | mix.
Exit code 1 if there is at least one error. Warnings do not fail the run.
"""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

from review_format import (
    MAX_TEXT_CHARS, PRICE_TYPES, WAIT_TYPES, FormatError, parse_response, unsupported_numbers,
)

DATA_DIR = Path(__file__).parent / "data"
LANGS = ("ru", "kk", "mix")
KK_LETTERS = re.compile(r"[әіңғүұқөһӘІҢҒҮҰҚӨҺ]")
CYRILLIC = re.compile(r"[а-яёА-ЯЁ]")
TARGET_LANG_SHARE = {"ru": 0.50, "kk": 0.35, "mix": 0.15}
RUSSIAN_IN_KK = re.compile(r"\b(уже|объезд\w*|паркинг\w*|ужас|нормальный|сильный|просто)\b", re.IGNORECASE)
REPEAT_SHARE = 0.04  # a 3-word phrase in more than 4% of the reviews is a template leak, not language
REPEAT_MIN_ROWS = 50


def repeated_phrases(rows: list[dict]) -> list[tuple[str, int]]:
    """Word 3-grams that occur in many reviews (checks the generator for stock phrases)."""
    if len(rows) < REPEAT_MIN_ROWS:
        return []
    counts: Counter = Counter()
    for row in rows:
        words = re.findall(r"[^\W\d_]+", row["text"].lower())
        counts.update({" ".join(words[i:i + 3]) for i in range(len(words) - 2)})
    limit = REPEAT_SHARE * len(rows)
    return [(g, c) for g, c in counts.most_common(10) if c > limit]


def normalize(text: str) -> str:
    """For duplicate and leak detection: lower case, letters and digits only."""
    return re.sub(r"[\W_]+", "", text.lower().replace("ё", "е"))


def check_row(row: dict) -> tuple[list[str], list[str]]:
    """Returns (errors, warnings) for one row. Reused by assemble.py."""
    errors: list[str] = []
    warnings: list[str] = []
    for key in ("id", "lang", "text", "target"):
        if not isinstance(row.get(key), str) or not row[key]:
            errors.append(f"missing or empty field '{key}'")
    if errors:
        return errors, warnings

    text, lang = row["text"], row["lang"]
    if lang not in LANGS:
        errors.append(f"unknown lang {lang!r}")
    if len(text) > MAX_TEXT_CHARS:
        errors.append(f"text is {len(text)} chars, limit {MAX_TEXT_CHARS}")

    try:
        events = parse_response(row["target"])
    except FormatError as exc:
        errors.append(f"target: {exc}")
        return errors, warnings

    types = [e.type for e in events]
    if len(set(types)) != len(types):
        errors.append("target repeats an event type")
    for e in events:
        for field in unsupported_numbers(e, text):
            errors.append(f"{e.type}: {field} not found in text")
        if e.wait is not None and e.type not in WAIT_TYPES:
            warnings.append(f"{e.type} has wait (unusual)")
        if e.price is not None and e.type not in PRICE_TYPES:
            warnings.append(f"{e.type} has price (unusual)")

    kk = len(KK_LETTERS.findall(text))
    if lang == "kk" and kk == 0 and len(text) > 20:
        errors.append("lang=kk but no Kazakh-specific letters (probably Russian)")
    if lang == "kk" and RUSSIAN_IN_KK.search(text):
        warnings.append("lang=kk but contains Russian filler words (уже, объезд, паркинг, ...)")
    if lang == "ru" and kk > 0:
        warnings.append("lang=ru but Kazakh-specific letters present")
    if lang == "mix" and (kk == 0 or not CYRILLIC.search(text)):
        warnings.append("lang=mix but text does not look mixed")
    return errors, warnings


def load(path: Path) -> list[dict]:
    rows = []
    for no, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        try:
            row = json.loads(line)
        except json.JSONDecodeError as exc:
            row = {"_bad_json": str(exc)}
        row["_line"] = no
        rows.append(row)
    return rows


def main() -> int:
    args = [Path(a) for a in sys.argv[1:]]
    paths = args or [p for p in (DATA_DIR / f"{s}.jsonl" for s in ("train", "dev", "test")) if p.exists()]
    if not paths:
        print("no data files found")
        return 1

    errors_total = 0
    texts: dict[str, dict[str, str]] = {}  # split -> normalized text -> id
    for path in paths:
        split = path.stem
        rows = load(path)
        seen_ids: set[str] = set()
        norm_seen: dict[str, str] = {}
        errs: list[str] = []
        warns = 0
        langs: Counter = Counter()
        n_events: Counter = Counter()
        types: Counter = Counter()
        sev: Counter = Counter()
        pol: Counter = Counter()
        numbers = 0
        for row in rows:
            where = f"{path.name}:{row['_line']}"
            if "_bad_json" in row:
                errs.append(f"{where}: invalid JSON ({row['_bad_json']})")
                continue
            e, w = check_row(row)
            errs += [f"{where} [{row.get('id')}]: {m}" for m in e]
            warns += len(w)
            if e:
                continue
            if row["id"] in seen_ids:
                errs.append(f"{where}: duplicate id {row['id']}")
            seen_ids.add(row["id"])
            norm = normalize(row["text"])
            if norm in norm_seen:
                errs.append(f"{where}: text duplicates {norm_seen[norm]}")
            norm_seen[norm] = row["id"]
            langs[row["lang"]] += 1
            events = parse_response(row["target"])
            n_events[len(events)] += 1
            for ev in events:
                types[ev.type] += 1
                sev[ev.severity] += 1
                pol[ev.polarity] += 1
                numbers += (ev.wait is not None) + (ev.price is not None)
        texts[split] = norm_seen

        print(f"\n== {path.name}: {len(rows)} rows, {len(errs)} error(s), {warns} warning(s)")
        if rows:
            total = sum(langs.values()) or 1
            print("  lang:", {k: f"{langs[k]} ({langs[k] / total:.0%})" for k in LANGS},
                  "| target share", {k: f"{v:.0%}" for k, v in TARGET_LANG_SHARE.items()})
            print("  events per review:", dict(sorted(n_events.items())))
            print("  types:", dict(types.most_common()))
            print("  severity:", dict(sev), "| polarity:", dict(pol), "| numeric fields:", numbers)
        for gram, count in repeated_phrases([r for r in rows if "text" in r]):
            print(f"  WARN phrase {gram!r} in {count} of {len(rows)} reviews")
        for line in errs[:20]:
            print("  ERROR", line)
        if len(errs) > 20:
            print(f"  ... and {len(errs) - 20} more")
        errors_total += len(errs)

    # test must never overlap with train/dev, dev must not overlap with train
    for a, b in (("test", "train"), ("test", "dev"), ("dev", "train")):
        if a in texts and b in texts:
            leaked = set(texts[a]) & set(texts[b])
            if leaked:
                print(f"\nERROR leak: {len(leaked)} text(s) of '{a}' also appear in '{b}'")
                errors_total += len(leaked)

    print("\nOK" if errors_total == 0 else f"\nFAILED: {errors_total} error(s)")
    return 0 if errors_total == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
