"""위쪽 탭 = 열린 창 모으기 (2026-12-09 선생님이 고른 안 A): 쪽지·문서 창은 떠 있는 그대로,
위쪽 탭 막대에 창마다 탭(누르면 앞으로, ✕ 닫기), 아래 가운데 '열린 창' 줄은 없앰."""
import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def read(rel):
    return (WEB / rel).read_text(encoding="utf-8")


class WindowTabsTests(unittest.TestCase):
    def test_window_tabs_live_in_tab_bar(self):
        js = read("js/sendbar.js")
        self.assertIn("document.getElementById('tabs')", js)
        self.assertIn("classList.toggle('has-wins'", js)
        self.assertIn("w.requestClose()", js)   # 탭의 ✕ 로 창 닫기

    def test_no_bottom_strip_left(self):
        css = read("css/docwin.css")
        block = re.search(r"#dw-strip \{([^}]*)\}", css).group(1)
        self.assertNotIn("position: fixed", block)
        self.assertNotIn("bottom:", block)
        self.assertNotIn("has-dw-strip", css + read("js/sendbar.js"))
        self.assertNotIn("#dw-strip", read("css/footbar.css"))

    def test_tab_bar_shows_when_windows_open(self):
        self.assertIn("#tabs.single-tab:not(.has-wins)", read("css/frame.css"))

    def test_windows_stay_between_tab_bar_and_status_bar(self):
        js = read("js/docwin.js")
        self.assertNotIn("STRIP_H", js)
        self.assertIn("getElementById('statusbar')", js)
        self.assertIn("getElementById('tabs')", js)


if __name__ == "__main__":
    unittest.main()
