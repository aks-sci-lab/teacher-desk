"""12-08 가상 교사 점검 2차(평가 홈) 작은 고침 시험."""
import unittest
from pathlib import Path

from desk import evalplan

ROOT = Path(__file__).resolve().parent.parent


def _row(label, when="", owner="me", teacher="", ratio=50):
    return {"label": label, "title": "", "when_text": when, "owner": owner,
            "teacher": teacher, "my_classes": "", "my_items": "", "ratio": ratio}


class EvalPlanChecks(unittest.TestCase):
    def test_empty_when_grouped(self):
        rows = [_row("지필 1"), _row("수행 1"), _row("수행 2", when="5월", ratio=0)]
        out = evalplan.checks({"note": "결시생 처리"}, rows, {})
        self.assertEqual(out, ["시기가 빈 줄 2개: 지필 1, 수행 1"])

    def test_single_empty_when_after_ratio(self):
        rows = [_row("지필 1", ratio=30), _row("수행 1", when="6월", ratio=30)]
        out = evalplan.checks({"note": "x"}, rows, {})
        self.assertTrue(out[0].startswith("반영 비율 합이"))
        self.assertEqual(out[1], "'지필 1' 시기가 비어 있어요.")


class ScreenText(unittest.TestCase):
    def test_calendar_form_no_undefined(self):
        js = (ROOT / "web/js/views/calendar.js").read_text(encoding="utf-8")
        self.assertNotIn("e.school && el(", js)
        self.assertIn("tab.setFoot(", js)
        self.assertIn("'지우기'", js)

    def test_small_modal_plan_form(self):
        css = (ROOT / "web/css/evalhome.css").read_text(encoding="utf-8")
        self.assertIn(".modal.small .ep-form { min-width: 0; }", css)

    def test_legend_words(self):
        js = (ROOT / "web/js/views/evalhome.js").read_text(encoding="utf-8")
        self.assertIn("내 몫이 있는 줄", js)
        self.assertIn("공동 교사 몫이 있는 줄", js)


if __name__ == "__main__":
    unittest.main()
