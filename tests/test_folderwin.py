"""📂 업무 폴더 창 접기.

12-07 '메뉴를 바꾸면 저절로 접기'를 만들었다가 12-11 선생님 결정으로 없앰(저절로 바뀌는 동작보다 예측 가능하게):
창은 Esc·✕·접기로만 접힘. 화면 동작은 Playwright 로 따로 확인했고, 여기서는 연결만 봅니다.
"""

import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def read(rel):
    return (WEB / rel).read_text(encoding="utf-8")


class FolderWinTests(unittest.TestCase):
    def test_fold_rules(self):
        js = read("js/views/folderwin.js")
        self.assertNotIn("on('view'", js)                             # 메뉴를 바꿔도 저절로 안 접힘 (12-11)
        self.assertNotIn("hasUploadSpot", js)
        self.assertIn("'Escape'", js)
        self.assertIn("modalCount() > 0", js)                         # 팝업이 떠 있으면 팝업이 먼저

    def test_wired(self):
        self.assertNotIn("dropDesk", read("js/filedrag.js"))
        files = read("js/views/files.js")
        self.assertIn("setFolderWin(exp)", files)
        self.assertIn("setFolderWin(null)", files)
        self.assertIn("wide: asWindow", files)                        # 창만 있을 때 넓게 (어-1)
        self.assertLessEqual(len(files.splitlines()), 600)
        self.assertIn(".dw-folder .fl2-quick { position: absolute;", read("css/files.css"))   # 단추는 이름 위에 겹쳐


class LayoutTrimTests(unittest.TestCase):
    """12-11 선생님: 아래 파란 줄 '화면 배치'·배치 모드와 문서 창 왼쪽 반·오른쪽 반 단추를 없앰 (끌어 붙이기만)."""

    def test_no_layout_mode(self):
        self.assertFalse((WEB / "js/layoutmode.js").exists())
        for rel in ("js/main.js", "js/views/settings.js", "js/shell.js"):
            js = read(rel)
            self.assertNotIn("toggleLayoutMode", js, rel)
            self.assertNotIn("layoutmode", js, rel)
        self.assertNotIn("#layout-panel", read("css/desk.css"))

    def test_docwin_drag_snap_only(self):
        js = read("js/docwin.js")
        self.assertNotIn("svgBtn('left'", js)
        self.assertNotIn("svgBtn('right'", js)
        self.assertIn("const SNAP = 24;", js)
        self.assertIn("'left' : ev.clientX >= b.right - SNAP ? 'right'", js)   # 끌어서 끝에 붙이기는 남김


if __name__ == "__main__":
    unittest.main()
