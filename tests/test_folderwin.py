"""📂 업무 폴더 창 접기 (선생님 2026-12-07 "파일을 업로드하는 메뉴가 없으면 접고 있으면 esc로 접기", 가상 교사 점검 어-1·어-2).

화면 동작은 Playwright 로 따로 확인했고, 여기서는 연결이 빠지지 않았는지만 봅니다.
"""

import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def read(rel):
    return (WEB / rel).read_text(encoding="utf-8")


class FolderWinTests(unittest.TestCase):
    def test_fold_rules(self):
        js = read("js/views/folderwin.js")
        self.assertIn("export function hasUploadSpot", js)
        self.assertIn("input[type=file], [data-drop-desk]", js)      # 파일 고르기 칸 · 업무 폴더 파일을 받는 끌어 놓기 칸
        self.assertIn("contentDocument", js)                          # 교육과정 iframe 안 칸도
        self.assertIn("on('view'", js)                                # 메뉴를 바꾸면
        self.assertIn("'Escape'", js)
        self.assertIn("modalCount() > 0", js)                         # 팝업이 떠 있으면 팝업이 먼저

    def test_wired(self):
        self.assertIn("zone.dataset.dropDesk = '1'", read("js/filedrag.js"))
        files = read("js/views/files.js")
        self.assertIn("setFolderWin(exp)", files)
        self.assertIn("setFolderWin(null)", files)
        self.assertIn("wide: asWindow", files)                        # 창만 있을 때 넓게 (어-1)
        self.assertLessEqual(len(files.splitlines()), 600)
        self.assertIn(".dw-folder .fl2-quick { position: absolute;", read("css/files.css"))   # 단추는 이름 위에 겹쳐


if __name__ == "__main__":
    unittest.main()
