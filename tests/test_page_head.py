"""디자인 P4 2차(12-21): 큰 제목 머리·칸 떠오름 지킴이 (DESIGN.md '움직임', '부품 이름')."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"


class PageHeadTests(unittest.TestCase):
    def setUp(self):
        self.css = (WEB / "css" / "parts.css").read_text(encoding="utf-8")
        self.js = (WEB / "js" / "pagemotion.js").read_text(encoding="utf-8")

    def test_loaded_once_from_main(self):
        main = (WEB / "js" / "main.js").read_text(encoding="utf-8")
        self.assertEqual(main.count("import './pagemotion.js'"), 1)

    def test_big_title_uses_t3xl_and_folds_to_t_lg(self):
        self.assertRegex(self.css, r"\.page-head h1 \{[^}]*font-size: var\(--t-3xl\)")
        self.assertRegex(self.css, r"\.page-head\.page-head-collapsed h1 \{ font-size: var\(--t-lg\)")

    def test_screens_use_one_head(self):
        for name in ("classhome.js", "settings.js", "evaldash.js", "attendance.js", "edufine.js", "search.js"):
            code = (WEB / "js" / "views" / name).read_text(encoding="utf-8")
            self.assertIn(".page-head'", code, name)

    def test_messenger_drawer_and_search_head_b_parts(self):
        dock_js = (WEB / "js" / "msgdock.js").read_text(encoding="utf-8")
        self.assertIn("mdock-head-title", dock_js)
        self.assertIn("headCount.hidden", dock_js)
        msgr_css = (WEB / "css" / "messenger.css").read_text(encoding="utf-8")
        self.assertIn(".mdock-cnt", msgr_css)
        self.assertIn("#mdock .msgr .mcol-stack > .seg button.on", msgr_css)
        sr_css = (WEB / "css" / "search.css").read_text(encoding="utf-8")
        self.assertIn(".sr-top.page-head .sr-box", sr_css)
        self.assertIn("border-radius: var(--r-pill)", sr_css)

    def test_embedded_app_head_is_quiet(self):
        # 교육과정·채점 앱 머리 줄(.cur-bar): 안쪽 앱 자리가 좁아 36px 대신 ④, 줄 없이 바탕색
        frame = (WEB / "css" / "frame.css").read_text(encoding="utf-8")
        bar = re.search(r"\.cur-bar \{([^}]*)\}", frame).group(1)
        self.assertIn("var(--bg)", bar)
        self.assertNotIn("border-bottom", bar)
        self.assertRegex(frame, r"\.cur-bar-left b \{[^}]*var\(--t-xl\)")

    def test_motion_only_transform_opacity_and_respects_reduce(self):
        rise = re.search(r"@keyframes motion-rise \{([^}]*)\}", self.css).group(1)
        self.assertNotRegex(rise, r"height|top|margin|width")
        self.assertIn("var(--dur-rise)", self.css)
        self.assertRegex(self.css, r"prefers-reduced-motion: reduce\)[^@]*\.rise-in \.card[^{]*\{ animation: none")
        self.assertIn("prefers-reduced-motion: reduce", self.js)
        self.assertIn("--dur-fold", self.js)

    def test_rise_only_when_view_opens(self):
        # 1분마다 새로 그리기에는 안 움직임: 떠오름은 화면 바꿈('view' 소식)에서만 켜짐
        self.assertIn("on('view'", self.js)
        self.assertEqual(self.js.count("classList.add('rise-in')"), 1)


if __name__ == "__main__":
    unittest.main()
