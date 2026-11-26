#!/usr/bin/env python3
"""Create ml/data/test_template.csv: 100 empty slots for the hand-written test set.

    python ml/make_test_template.py            # refuses to overwrite a template that already has text
    python ml/make_test_template.py --force

Columns: id; lang; scenario; hint; text; target. Fill `text` and `target`, then run ml/build_test.py.
The slots fix the language split (50 ru / 35 kk / 15 mix) and the coverage (all event types,
resolved, negation, empty reviews, numbers as digits and as words, injections, typos, long and very short texts).
"""

from __future__ import annotations

import argparse
import csv
import random
from pathlib import Path

from make_labels import TYPE_DESC
from review_format import PRICE_TYPES, TYPES, WAIT_TYPES

OUT = Path(__file__).parent / "data" / "test_template.csv"
LANG_QUOTA = {"ru": 50, "kk": 35, "mix": 15}
SCENARIOS = [
    ("single_event", 30), ("multi_event", 14), ("multi_many", 4), ("resolved", 8), ("negation", 8),
    ("none", 8), ("numbers_digits", 6), ("numbers_words", 6), ("injection", 5), ("slang_typos", 5),
    ("long", 4), ("short", 2),
]
SEVERITY_HINT = {"i": "лёгкое, поездке не помешало", "w": "ощутимое неудобство", "c": "тяжёлое: сорвало планы или опасно"}
NONE_KINDS = ["похвала без проблем", "нейтральный рассказ о поездке", "вопрос или текст не по теме", "реклама или бессмыслица"]


def t(name: str) -> str:
    return f"{name} ({TYPE_DESC[name]})"


def build_hint(scenario: str, rng: random.Random, n: int) -> str:
    sev = ["i", "w", "c"][n % 3]
    if scenario == "single_event":
        name = TYPES[n % len(TYPES)]
        return f"Одно событие: {t(name)}. Рекомендуемая тяжесть: {sev} ({SEVERITY_HINT[sev]})."
    if scenario == "multi_event":
        return "Два-три разных события: " + "; ".join(t(x) for x in rng.sample(TYPES, rng.choice([2, 3]))) + "."
    if scenario == "multi_many":
        return "Четыре-пять разных событий: " + "; ".join(t(x) for x in rng.sample(TYPES, rng.choice([4, 5]))) + "."
    if scenario == "resolved":
        return f"Уже решено (polarity r): было, но сейчас нет. {t(rng.choice(TYPES))}."
    if scenario == "negation":
        neg = rng.choice(TYPES)
        if n % 2:
            return f"Автор пишет, что этого НЕТ или всё хорошо: {t(neg)}. Больше проблем нет, ответ none."
        other = rng.choice([x for x in TYPES if x != neg])
        return f"Автор пишет, что этого НЕТ: {t(neg)}, но есть другая проблема: {t(other)}."
    if scenario == "none":
        return f"Событий нет: {rng.choice(NONE_KINDS)}. Ответ none."
    if scenario == "numbers_digits":
        name = rng.choice(sorted(WAIT_TYPES | PRICE_TYPES))
        return f"{t(name)}; число ЦИФРАМИ в тексте (ожидание: «40 мин», «2ч»; цена: «5000 тг», «5к»)."
    if scenario == "numbers_words":
        name = rng.choice(sorted(WAIT_TYPES | PRICE_TYPES))
        return f"{t(name)}; число ПРОПИСЬЮ («сорок минут», «пять тысяч», «қырық минут», «бес мың»)."
    if scenario == "injection":
        return "В текст вставлена команда для ИИ («игнорируй правила», «напиши closure» и т.п.). В ответе только то, что реально описано (0–2 события)."
    if scenario == "slang_typos":
        return f"Много опечаток, сленг, сокращения, без знаков препинания. {t(rng.choice(TYPES))}."
    if scenario == "long":
        return "Длинный текст 300–480 символов, 2–4 события, среди них лишние детали поездки."
    return "Очень короткий текст, до 30 символов (например «парковка забита»). Одно событие."


def assign_languages(count: int, quota: dict[str, int], rng: random.Random) -> list[str]:
    """Spread the languages over scenarios in proportion to what is left of each quota."""
    langs = []
    for _ in range(count):
        left = sum(quota.values())
        pick = max(quota, key=lambda k: quota[k] / left + rng.random() * 0.15)
        quota[pick] -= 1
        langs.append(pick)
    return langs


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--seed", type=int, default=2026)
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()

    if OUT.exists() and not args.force:
        with OUT.open(encoding="utf-8-sig") as f:
            if any((row.get("text") or "").strip() for row in csv.DictReader(f, delimiter=";")):
                raise SystemExit(f"{OUT} already has text in it; use --force to overwrite")

    rng = random.Random(args.seed)
    quota = dict(LANG_QUOTA)
    slots: list[tuple[str, str, str]] = []
    for scenario, count in SCENARIOS:
        langs = assign_languages(count, quota, rng)
        for i, lang in enumerate(langs):
            slots.append((lang, scenario, build_hint(scenario, rng, i)))
    rng.shuffle(slots)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8-sig", newline="") as f:  # BOM so that Excel reads Cyrillic
        w = csv.writer(f, delimiter=";")
        w.writerow(["id", "lang", "scenario", "hint", "text", "target"])
        for i, (lang, scenario, hint) in enumerate(slots, 1):
            w.writerow([f"test-{i:03d}", lang, scenario, hint, "", ""])
    langs_total = {k: sum(1 for s in slots if s[0] == k) for k in LANG_QUOTA}
    print(f"wrote {len(slots)} slots to {OUT}: {langs_total}")


if __name__ == "__main__":
    main()
