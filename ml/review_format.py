"""Format rules for the on-device review extractor (Gemma 3 270M).

Single source of truth for the Python side: data tooling, training, evaluation.
The app-side twin (`src/components/offline-ai/report-output.ts` and `numbers-in-text.ts`) must implement the same rules.

Model output, one line per event, at most 5 lines, no JSON:

    type|severity|polarity|wait|price

or the single word `none`. Anything else is rejected as a whole (`FormatError`).
The model never invents numbers: `wait` and `price` are accepted only if the number
is present in the review text (digits or words, hours converted to minutes).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

TYPES = ("closure", "crowd", "parking", "toilet", "price", "weather", "waste", "other")
SEVERITIES = ("i", "w", "c")  # info, warning, critical
POLARITIES = ("p", "r")  # p = present now, r = already resolved
MAX_EVENTS = 5
MAX_TEXT_CHARS = 500
WAIT_MAX_MINUTES = 24 * 60
PRICE_MAX_KZT = 10_000_000

# Labelling conventions (used by the data generator and checked by the validator).
WAIT_TYPES = frozenset({"closure", "crowd", "parking", "toilet", "other"})
PRICE_TYPES = frozenset({"price", "parking"})

_LINE = re.compile(
    rf"^({'|'.join(TYPES)})\|([iwc])\|([pr])\|(\d{{1,8}}|-)\|(\d{{1,8}}|-)$"
)


class FormatError(ValueError):
    """The raw model answer does not follow the output format."""


@dataclass(frozen=True)
class Event:
    type: str
    severity: str
    polarity: str
    wait: int | None = None
    price: int | None = None

    def to_line(self) -> str:
        wait = "-" if self.wait is None else str(self.wait)
        price = "-" if self.price is None else str(self.price)
        return f"{self.type}|{self.severity}|{self.polarity}|{wait}|{price}"


def build_prompt(text: str) -> str:
    """User turn given to the model. The same string must be built in Kotlin/TS."""
    return f"REPORT: {text.strip()}"


def format_events(events: list[Event]) -> str:
    if not events:
        return "none"
    return "\n".join(e.to_line() for e in events)


def parse_response(raw: str) -> list[Event]:
    text = raw.replace("\r\n", "\n").strip()
    if text == "none":
        return []
    lines = text.split("\n")
    if not text or len(lines) > MAX_EVENTS:
        raise FormatError(f"expected 1..{MAX_EVENTS} lines or 'none', got {len(lines)} line(s)")
    events: list[Event] = []
    for line in lines:
        m = _LINE.match(line)
        if m is None:
            raise FormatError(f"bad line: {line!r}")
        wait = None if m[4] == "-" else int(m[4])
        price = None if m[5] == "-" else int(m[5])
        if wait is not None and not 1 <= wait <= WAIT_MAX_MINUTES:
            raise FormatError(f"wait out of range: {wait}")
        if price is not None and not 1 <= price <= PRICE_MAX_KZT:
            raise FormatError(f"price out of range: {price}")
        events.append(Event(m[1], m[2], m[3], wait, price))
    return events


# ---------------------------------------------------------------------------
# Numbers: is a value actually present in the review text?
# ---------------------------------------------------------------------------

_RU_WORDS = {
    "ноль": 0, "один": 1, "одна": 1, "одну": 1, "одного": 1, "два": 2, "две": 2, "двух": 2,
    "три": 3, "трех": 3, "четыре": 4, "четырех": 4, "пять": 5, "пяти": 5, "шесть": 6,
    "шести": 6, "семь": 7, "семи": 7, "восемь": 8, "восьми": 8, "девять": 9, "девяти": 9,
    "десять": 10, "десяти": 10, "одиннадцать": 11, "двенадцать": 12, "тринадцать": 13,
    "четырнадцать": 14, "пятнадцать": 15, "шестнадцать": 16, "семнадцать": 17,
    "восемнадцать": 18, "девятнадцать": 19, "двадцать": 20, "двадцати": 20, "тридцать": 30,
    "тридцати": 30, "сорок": 40, "сорока": 40, "пятьдесят": 50, "пятидесяти": 50,
    "шестьдесят": 60, "шестидесяти": 60, "семьдесят": 70, "восемьдесят": 80, "девяносто": 90,
    "сто": 100, "двести": 200, "триста": 300, "четыреста": 400, "пятьсот": 500,
    "шестьсот": 600, "семьсот": 700, "восемьсот": 800, "девятьсот": 900,
}
_KK_WORDS = {
    "бір": 1, "екі": 2, "үш": 3, "төрт": 4, "бес": 5, "алты": 6, "жеті": 7, "сегіз": 8,
    "тоғыз": 9, "он": 10, "жиырма": 20, "отыз": 30, "қырық": 40, "елу": 50, "алпыс": 60,
    "жетпіс": 70, "сексен": 80, "тоқсан": 90, "жүз": 100,
}
_NUM_WORDS = {**_RU_WORDS, **_KK_WORDS}
_HALF = {"полтора": 1.5, "полторы": 1.5, "жарты": 0.5, "жарым": 0.5, "половиной": 0.5}
_THOUSAND = frozenset({"тысяча", "тысячи", "тысяч", "тыща", "тыщи", "тыс", "мың", "мын"})
_HOUR = re.compile(r"^(?:час(?:а|ов|у|ы|е|ом)?|ч|сағат\w*)$")
_TOKEN = re.compile(r"\d+(?:[.,]\d+)?|[^\W\d_]+")


def _unit_kind(word: str | None) -> str | None:
    if word is None:
        return None
    if _HOUR.match(word):
        return "hour"
    if word in ("к", "k") or word in _THOUSAND:
        return "thousand"
    return None


def _digit_values(tok: str) -> set[float]:
    values = {float(tok.replace(",", "."))}
    if re.fullmatch(r"\d+[.,]\d{3}", tok):  # "5.000" / "1,500" may be a thousands separator
        values.add(float(tok.replace(",", "").replace(".", "")))
    return values


def _mentions(text: str) -> list[tuple[float, str | None]]:
    """Numbers found in the text as (value, unit word that follows or None)."""
    t = text.lower().replace("ё", "е")
    t = re.sub(r"(?<=\d)[  ](?=\d{3}(?!\d))", "", t)  # "5 000" -> "5000"
    toks = _TOKEN.findall(t)
    n = len(toks)
    out: list[tuple[float, str | None]] = []
    i = 0
    while i < n:
        tok = toks[i]
        if tok[0].isdigit():
            unit = toks[i + 1] if i + 1 < n else None
            for value in _digit_values(tok):
                out.append((value, unit))
            i += 2 if _unit_kind(unit) else 1
        elif tok in ("полчаса", "получаса"):
            out.append((30.0, None))
            i += 1
        elif tok in ("час", "сағат"):  # "ждали час" without a number word
            out.append((1.0, tok))
            i += 1
        elif tok in _NUM_WORDS or tok in _HALF or tok in _THOUSAND:
            total, cur, j = 0.0, 0.0, i
            while j < n:
                w = toks[j]
                if w in _NUM_WORDS:
                    cur += _NUM_WORDS[w]
                elif w in _HALF:
                    cur += _HALF[w]
                elif w in _THOUSAND:
                    total += (cur or 1.0) * 1000
                    cur = 0.0
                elif w == "с" and j + 1 < n and toks[j + 1] == "половиной":
                    pass
                else:
                    break
                j += 1
            unit = toks[j] if j < n else None
            out.append((total + cur, unit))
            i = j + 1 if _unit_kind(unit) else j
        else:
            i += 1
    return out


def supported_numbers(text: str) -> set[int]:
    """Integers the review text can justify, as minutes or tenge."""
    found: set[int] = set()
    for value, unit in _mentions(text):
        found.add(round(value))
        kind = _unit_kind(unit)
        if kind == "hour":
            found.add(round(value * 60))
        elif kind == "thousand":
            found.add(round(value * 1000))
    return found


def unsupported_numbers(event: Event, text: str) -> list[str]:
    """Names of numeric fields whose value does not appear in the text."""
    supported = supported_numbers(text)
    bad: list[str] = []
    if event.wait is not None and event.wait not in supported:
        bad.append("wait")
    if event.price is not None and event.price not in supported:
        bad.append("price")
    return bad
