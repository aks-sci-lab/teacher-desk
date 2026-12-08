"""디자인 D1 아래 파란 상태 줄 (2026-12-09): 화면 맨 아래 한 줄로 옮겼는지·높이 26px 넘지 않는지·다른 칸이 줄 위로 올라오는지."""
import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
read = lambda p: (WEB / p).read_text(encoding="utf-8")  # noqa: E731


class FootbarTests(unittest.TestCase):
    def test_bar_is_at_page_bottom_not_in_left_menu(self):
        html = read("index.html")
        menu = html[html.index('<header id="topbar"'):html.index("</header>")]
        self.assertNotIn('id="statusbar"', menu)
        self.assertIn('<footer id="statusbar"', html)
        # footbar.css 는 다른 칸의 아래 끝을 덮어쓰므로 맨 뒤에
        links = re.findall(r'href="css/([^"]+)"', html)
        self.assertEqual(links[-1], "footbar.css")

    def test_height_token_at_most_26px(self):
        m = re.search(r"--status-h:\s*(\d+)px", read("css/tokens.css"))
        self.assertTrue(m)
        self.assertLessEqual(int(m.group(1)), 26)

    def test_other_panels_stop_above_bar(self):
        css = read("css/footbar.css")
        for sel in ("#topbar", "#app", "#mdock", "#app.dock-float #dock", "#toasts", "#dw-strip"):
            self.assertRegex(css, re.escape(sel) + r" \{[^}]*var\(--status-h\)", sel)
        self.assertNotIn("#statusbar", read("css/leftmenu.css"))   # 접힌 메뉴에서 상태 글자를 숨기던 옛 규칙이 남지 않게

    def test_items_and_right_side(self):
        js = read("js/main.js")
        for item in ("'cool'", "'collect'", "'unread'", "'update'"):
            self.assertIn(f"statusItem({item}", js)
        self.assertRegex(js, r"statusItem\('ai', \{ right: true")
        self.assertRegex(js, r"statusItem\('version', \{ right: true")
        self.assertIn("statusBar.classList.add('bad')", js)
        self.assertIn("emit('memo-unread'", read("js/msgdock.js"))


if __name__ == "__main__":
    unittest.main()
