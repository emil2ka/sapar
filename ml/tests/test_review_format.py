"""Run from the repository root: python -m unittest discover -s ml/tests"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from review_format import Event, FormatError, format_events, parse_response, supported_numbers, unsupported_numbers  # noqa: E402


class ParseTest(unittest.TestCase):
    def test_none(self):
        self.assertEqual(parse_response("none\n"), [])
        self.assertEqual(format_events([]), "none")

    def test_roundtrip(self):
        raw = "parking|w|p|40|-\ntoilet|w|p|-|-"
        events = parse_response(raw)
        self.assertEqual(events[0], Event("parking", "w", "p", 40, None))
        self.assertEqual(format_events(events), raw)

    def test_rejects_garbage(self):
        for raw in ["", "parking|w|p|40", "unknown|w|p|-|-", "parking|x|p|-|-", "none\nnone",
                    "parking|w|p|0|-", "parking|w|p|-|-\n" * 6, "Here you go: parking|w|p|-|-"]:
            with self.assertRaises(FormatError, msg=raw):
                parse_response(raw)


class NumbersTest(unittest.TestCase):
    def check(self, text, *wanted):
        found = supported_numbers(text)
        for value in wanted:
            self.assertIn(value, found, f"{value} not found in {text!r}: {sorted(found)}")

    def test_digits(self):
        self.check("ждали 40 минут", 40)
        self.check("вход 5000 тг", 5000)
        self.check("вход 5 000 тенге", 5000)
        self.check("5к за вход", 5000)
        self.check("5 тыс за парковку", 5000)

    def test_hours(self):
        self.check("стояли 2 часа", 120)
        self.check("ждали час", 60)
        self.check("полтора часа в очереди", 90)
        self.check("1,5 часа", 90)
        self.check("полчаса", 30)
        self.check("бір сағат күттік", 60)
        self.check("жарты сағат", 30)

    def test_words(self):
        self.check("ждали сорок минут", 40)
        self.check("қырық минут тұрдық", 40)
        self.check("пять тысяч за вход", 5000)
        self.check("бес мың теңге", 5000)
        self.check("две тысячи пятьсот", 2500)
        self.check("двадцать пять минут", 25)

    def test_unsupported(self):
        e = Event("crowd", "w", "p", 45, 7000)
        self.assertEqual(unsupported_numbers(e, "ждали 40 минут, вход 5000"), ["wait", "price"])
        self.assertEqual(unsupported_numbers(e, "ждали 45 минут, вход 7000"), [])


if __name__ == "__main__":
    unittest.main()
