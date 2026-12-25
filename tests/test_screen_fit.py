"""디자인 P6(12-21) 두 기준 화면 점검에서 고친 것 지킴이 — 노트북 150%·24인치 (DESIGN-HANDOFF D4)."""
import re
import unittest
from pathlib import Path

CSS = Path(__file__).resolve().parent.parent / "web" / "css"


class ScreenFitTests(unittest.TestCase):
    def test_eval_briefing_head_not_under_13px(self):
        # 평가 브리핑 머리 글자는 화면 크기를 따라 작아지지만 13px 아래로는 안 내려감
        css = (CSS / "evaldash.css").read_text(encoding="utf-8")
        self.assertRegex(css, r"\.ed-head \.btn, \.ed-head \.step-nav \{ font-size: max\(13px,")

    def test_todo_row_moves_date_down_on_laptop_width(self):
        # 노트북 한 칸(약 370px)에서도 할 일 글이 한두 글자씩 꺾이지 않게: 날짜는 밑 줄, 줄 끝 ▾ 는 같은 줄
        css = (CSS / "brief.css").read_text(encoding="utf-8")
        m = re.search(r"@container \(max-width: (\d+)px\) \{[^@]*?todo-list li\.todo > \.due", css)
        self.assertIsNotNone(m)
        self.assertGreaterEqual(int(m.group(1)), 400)
        self.assertIn(".ai-txt { grid-column: 3 / 5; grid-row: 1; }", css)

    def test_search_box_shows_focus(self):
        css = (CSS / "parts.css").read_text(encoding="utf-8")
        self.assertIn(".sr-box:focus-within { box-shadow: var(--focus-ring); }", css)


if __name__ == "__main__":
    unittest.main()
