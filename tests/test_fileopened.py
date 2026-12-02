"""0.6.65 열어본 파일 목록 기록·조회·정리 시험 (desk/fileopened.py + API)."""

import os
import tempfile
import unittest
from pathlib import Path

from urllib.parse import quote

from desk import fileopened, filetags, folderdoc
from desk.db import DB
from tests import test_server as _ts


def _put(root, rel, text):
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")
    return p


class FileOpenedTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / "업무"
        self.db = DB(Path(self.tmp.name) / "desk.db")
        _put(self.root, "2026학년도/교무/교육계획서.txt", "2026학년도 교육과정 운영 계획")
        _put(self.root, "2026학년도/과학과/협의회 회의록.txt", "과학과 협의회 실험 안전교육")
        _put(self.root, "2026학년도/행사/현장체험학습.txt", "현장체험학습 계획서")
        folderdoc.index_folder(self.db, self.root)
        filetags.retag(self.db)

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def test_record_recent_search_and_remove(self):
        self.assertEqual(fileopened.count(self.db), 0)
        self.assertFalse(fileopened.record(self.db, "없는파일.txt", "app", now=100))
        self.assertTrue(fileopened.record(self.db, "2026학년도/교무/교육계획서.txt", "app", now=1000))
        self.assertTrue(fileopened.record(self.db, "2026학년도/과학과/협의회 회의록.txt", "native", now=2000))
        # 다시 열면 맨 위로 올라오고 횟수가 늘어남
        self.assertTrue(fileopened.record(self.db, "2026학년도/교무/교육계획서.txt", "app", now=3000))

        self.assertEqual(fileopened.count(self.db), 2)
        r = fileopened.recent(self.db)
        self.assertEqual(r["total"], 2)
        self.assertEqual([f["path"] for f in r["files"]],
                         ["2026학년도/교무/교육계획서.txt", "2026학년도/과학과/협의회 회의록.txt"])
        self.assertEqual(r["files"][0]["open_count"], 2)
        self.assertEqual(r["files"][1]["how"], "native")

        # 검색어로 거르기
        found = fileopened.recent(self.db, q="안전교육")
        self.assertEqual([f["path"] for f in found["files"]], ["2026학년도/과학과/협의회 회의록.txt"])

        # 한 건 빼기 → 전체 비우기
        self.assertEqual(fileopened.remove(self.db, "2026학년도/교무/교육계획서.txt"), 1)
        self.assertEqual(fileopened.count(self.db), 1)
        self.assertEqual(fileopened.remove(self.db), 1)
        self.assertEqual(fileopened.count(self.db), 0)

    def test_rename_and_prune_follow_index(self):
        old = "2026학년도/교무/교육계획서.txt"
        new = "2026학년도/행사/교육계획서.txt"
        fileopened.record(self.db, old, "app", now=5000)
        # 파일 정리 등으로 이동하면 열어본 기록도 새 경로로 따라감
        self.db.execute("UPDATE folder_files SET path = ? WHERE path = ?", (new, old))
        filetags.rename_path(self.db, old, new)
        r = fileopened.recent(self.db)
        self.assertEqual([f["path"] for f in r["files"]], [new])

        # 색인에서 지워진 파일은 조회·prune 시 사라짐
        self.db.execute("DELETE FROM folder_files WHERE path = ?", (new,))
        self.assertEqual(fileopened.count(self.db), 0)
        fileopened.prune(self.db)
        self.assertIsNone(self.db.one("SELECT path FROM file_opened WHERE path = ?", (new,)))

    def test_folder_tree_includes_recent_count(self):
        fileopened.record(self.db, "2026학년도/행사/현장체험학습.txt", "app", now=100)
        tree = filetags.folder_tree(self.db)
        self.assertEqual(tree["recent_count"], 1)


class FileOpenedApiTests(unittest.TestCase):
    setUpClass = classmethod(_ts.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(_ts.ServerTests.tearDownClass.__func__)
    req = _ts.ServerTests.req

    def test_api_records_on_text_view_and_deletes(self):
        root = Path(self.env.tmp.name) / "업무"
        rel = "2026학년도/교무/안내문.txt"
        _put(root, rel, "가짜하나 안내문 내용")
        self.env.config.values["folderdoc_folder"] = str(root)
        folderdoc.index_folder(self.env.db, root)
        filetags.retag(self.env.db)

        # 앱 안 글자 보기를 호출하면 자동으로 열어본 파일에 기록됨
        st, d = self.req("GET", "/api/filetags/text?path=" + quote(rel))
        self.assertEqual(st, 200)
        self.assertIn("안내문", d["text"])

        st, rec = self.req("GET", "/api/filetags/recent")
        self.assertEqual(st, 200)
        self.assertEqual(rec["total"], 1)
        self.assertEqual(rec["files"][0]["name"], "안내문.txt")
        self.assertEqual(rec["files"][0]["how"], "app")

        st, tree = self.req("GET", "/api/filetags/folders")
        self.assertEqual(st, 200)
        self.assertEqual(tree["recent_count"], 1)

        # 목록에서 한 건 빼기
        st, res = self.req("DELETE", "/api/filetags/recent?path=" + quote(rel))
        self.assertEqual(st, 200)
        self.assertEqual(res["removed"], 1)

        st, rec2 = self.req("GET", "/api/filetags/recent")
        self.assertEqual(rec2["total"], 0)


if __name__ == "__main__":
    unittest.main()
