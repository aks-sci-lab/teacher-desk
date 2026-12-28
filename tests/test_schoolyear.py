"""학년도 계산 한 곳(desk/schoolyear.py). 같은 식을 다른 파일에 또 쓰지 않게 막는다."""
import re
import unittest
from datetime import date, datetime
from pathlib import Path

from desk import schoolyear

DESK = Path(schoolyear.__file__).parent
# 'd.year if d.month >= 3 else d.year - 1' 과 'd.year - (1 if d.month < 3 …)' 모양
AGAIN = re.compile(r"\.year\s+if\s+[^\n]{0,40}month\s*(>=\s*3|>\s*2)|\.year\s*-\s*\(?\s*(1\s+if\s+)?[^\n]{0,30}month\s*(<\s*3|<=\s*2)|\.year\s*-\s*1\s+if\s+[^\n]{0,30}month\s*(<\s*3|<=\s*2)")


class SchoolYearTests(unittest.TestCase):
    def test_changes_on_march_first(self):
        self.assertEqual(schoolyear.of(date(2027, 2, 28)), 2026)
        self.assertEqual(schoolyear.of(date(2027, 3, 1)), 2027)
        self.assertEqual(schoolyear.of(datetime(2026, 12, 31, 23)), 2026)
        self.assertEqual(schoolyear.of("2028-02-29"), 2027)
        self.assertEqual(schoolyear.of("2027-03-01T00:00:00"), 2027)
        self.assertEqual(schoolyear.of(datetime(2027, 1, 5).timestamp()), 2026)

    def test_no_other_copy(self):
        hit = [f"{p.relative_to(DESK)}:{n}" for p in sorted(DESK.rglob("*.py")) if p.name != "schoolyear.py"
               for n, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1) if AGAIN.search(line)]
        self.assertEqual(hit, [], "학년도 계산은 desk/schoolyear.py 의 of() 를 쓰세요.")


if __name__ == "__main__":
    unittest.main()
