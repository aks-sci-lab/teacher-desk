"""개발 중 기능은 개발자 모드에서만 (12-09 선생님 "개발자 모드를 만들고 나이스 자동화 기능 개발한 뒤 필요한 메뉴에 넣는거").

나이스 입력은 왼쪽 메뉴에서 빠지고(개발자 모드에서만 '개발 중'), 설정 '개발 중 기능' 목록에서 열 수 있어야 한다.
"""
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "web"


def read(p):
    return (WEB / p).read_text(encoding="utf-8")


class DevFeatureTest(unittest.TestCase):
    def test_neis_fill_is_dev_only(self):
        self.assertIn("id: 'neis-fill', icon: '✍', label: '나이스 입력', dev: true", read("js/views/neisfill.js"))

    def test_shell_hides_dev_views(self):
        shell = read("js/shell.js")
        self.assertIn("if (view.dev) { btn.classList.add('dev-only')", shell)
        self.assertIn("export const devViews", shell)
        self.assertRegex(read("css/frame.css"), r"body:not\(\.dev\) \.dev-only \{ display: none")

    def test_slides_out_only_in_documents(self):
        """[문서 작성] 발표 슬라이드는 평소 화면(12-29 선생님 "평소 화면에 보내줘"), 진도표의 차시 슬라이드는 실제 수업 뒤에."""
        for p in ("js/views/hwpstart.js", "js/aidock-doccard.js", "js/slides/talk.js"):
            self.assertNotRegex(read(p), r"dev-only|contains\('dev'\)", p)
        for p in ("js/views/lesson-card.js", "js/views/lessons.js"):
            self.assertIn("lp-slides dev-only", read(p))
        self.assertIn("contains('dev') && { label: '슬라이드'", read("js/views/lessons.js"))
        self.assertIn("el('dt.dev-only', '슬라이드')", read("js/views/today-lessons.js"))
        self.assertIn("this.orphans = this.talk ? [] : r.orphans", read("js/slides/window.js"))

    def test_settings_lists_dev_views(self):
        s = read("js/views/settings-adv.js")
        self.assertIn("devOnly(item('개발 중 기능", s)
        self.assertIn("devViews().map", s)

    def test_dev_label(self):
        self.assertIn(".act[data-dev] .lbl::after", read("css/leftmenu.css"))


if __name__ == "__main__":
    unittest.main()
