"""2026-12-11 작은 화면 고침 다섯 가지의 글 모양 시험(화면은 브라우저에서 확인)."""
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
read = lambda p: (ROOT / p).read_text(encoding="utf-8")


class SmallFixes(unittest.TestCase):
    def test_edge_font_follows_screen(self):
        tokens = read("web/css/tokens.css")
        self.assertIn("--fs-edge: calc(clamp(14px, 9px + 0.25vw + 0.4vh, 20px)", tokens)
        self.assertIn("font-size: var(--fs-edge)", read("web/css/leftmenu.css"))
        self.assertIn("#tabs { font-size: var(--fs-edge)", read("web/css/frame.css"))

    def test_class_view_has_no_left_list(self):
        src = read("web/js/views/classroom.js")
        self.assertIn("noSide: () => true", src)
        self.assertIn("sectionBar(", src)
        self.assertIn("openPopover", read("web/js/views/classnav.js"))

    def test_widget_corner_grip_wide_and_row_kept(self):
        self.assertIn("width: 36px; height: 36px", read("web/css/widgets.css"))
        self.assertIn("lastRow", read("web/js/views/today-widgets.js"))

    def test_todo_memo_always_visible(self):
        self.assertIn("'✎ 메모'", read("web/js/views/today-todo.js"))
        self.assertNotIn("opacity: 0; white-space", read("web/css/brief.css"))


if __name__ == "__main__":
    unittest.main()
