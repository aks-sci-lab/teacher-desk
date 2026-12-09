"""F-b (2026-12-09 업무 흐름 검토 '마'): 업무 폴더 창 파일을 폴더 나무에 끌어 놓아 옮기기 + [되돌리기].

옮기기는 서버 /api/tidy/waiting/move (한 줄씩 '직접 옮김' 기록·되돌리기 번호) 를 그대로 씀.
화면 끌어 놓기는 Playwright 로 따로 확인했고, 여기서는 서버 쪽 결과(옮김·못 옮김·되돌리기)와 연결만 봅니다.
"""

import unittest
from pathlib import Path

import os
import time

from desk import fileorg, tidy
from tests.test_classroom_api import ApiBase  # 가짜 서버

WEB = Path(__file__).resolve().parent.parent / "web" / "js"


def read(rel):
    return (WEB / rel).read_text(encoding="utf-8")


class DragMoveWiringTests(unittest.TestCase):
    def test_tree_takes_desk_files(self):
        js = read("attachdrag.js")
        self.assertIn("DESK_FILE_MIME", js)                    # 업무 폴더 파일 줄도 받음
        self.assertIn("moveDeskFiles(", js)
        self.assertIn("effectAllowed = 'copyMove'", read("filedrag.js"))   # 옮기기(move)로 놓을 수 있게

    def test_same_path_as_menu(self):
        # 공통 규칙 12: 끌어 놓기와 [다른 폴더로 옮기기…]가 같은 길·같은 [되돌리기]
        self.assertIn("moveDeskFiles([f]", read("views/files-actions.js"))
        js = read("tidydrag.js")
        self.assertIn("/api/tidy/waiting/move", js)
        self.assertIn("movedToast(", js)
        self.assertIn("8000", js)                               # 되돌리기 8초 (공통 규칙 5)
        self.assertIn("옮기지 못했어요", js)                     # 못 옮기면 그대로 두고 한 줄 알림


class DragMoveServerTests(ApiBase):
    """정리 기다리는 파일이 아닌, 이미 하위 폴더에 있는 업무 폴더 파일을 다른 폴더로 (폴더 창에서 끌어 놓기)."""

    def setUp(self):
        super().setUp()
        self.work = Path(self.env.tmp.name).resolve() / "업무"
        self.year = fileorg.school_year(time.time())
        (self.work / f"{self.year}학년도" / "평가").mkdir(parents=True)
        self.env.config.values.update(folderdoc_folder=str(self.work), tidy_use=True)
        self.app.auto_tidy.sync()
        tidy._summary_cache.clear()

    def put(self, rel, age=0):
        p = self.work / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"x")
        t = time.time() - age
        os.utime(p, (t, t))
        return p

    def test_move_folder_file_and_undo(self):
        src = f"{self.year}학년도/교무부/김가온 상담 기록 양식.hwp"
        self.put(src, age=86400 * 30)
        dst = f"{self.year}학년도/평가"
        code, r = self.req("POST", "/api/tidy/waiting/move", {"moves": [{"path": src, "dir": dst}]})
        self.assertEqual((code, r["moved"]), (200, 1), r)
        self.assertTrue((self.work / dst / "김가온 상담 기록 양식.hwp").is_file())
        self.assertFalse((self.work / src).exists())
        code, _ = self.req("POST", "/api/tidy/history/undo", {"id": r["done"][0]["undo"]})   # 알림의 [되돌리기]
        self.assertEqual(code, 200)
        self.assertTrue((self.work / src).is_file())

    def test_same_name_is_not_moved(self):
        src = f"{self.year}학년도/교무부/안내.hwp"
        self.put(src)
        self.put(f"{self.year}학년도/평가/안내.hwp")
        code, r = self.req("POST", "/api/tidy/waiting/move", {"moves": [{"path": src, "dir": f"{self.year}학년도/평가"}]})
        self.assertEqual((code, r["moved"]), (200, 0))
        self.assertIn("같은 이름", r["failed"][0]["why"])                   # 덮어쓰지 않고 한 줄 알림
        self.assertTrue((self.work / src).is_file())


if __name__ == "__main__":
    unittest.main()
