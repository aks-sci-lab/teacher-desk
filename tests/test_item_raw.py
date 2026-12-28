"""12-08 받은 자료 한글 원본을 한글 창으로 (GET /api/items/<id>/raw). 가짜 회의록(tests/fixtures/itemraw/)."""
import shutil
import types
import unittest
from pathlib import Path

from desk.server import ApiError
from tests.test_collect import Env

FIX = Path(__file__).resolve().parent / "fixtures" / "itemraw"


class ItemRawTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def test_raw_hwp_and_not_found(self):
        from desk.api import itemraw as api
        e = self.env
        dst = e.edu / "회의록.hwp"
        shutil.copy(FIX / "minutes.hwp", dst)
        e.collector.run("manual")
        it = e.db.one("SELECT id FROM items WHERE file_path = ?", (str(dst),))
        app = types.SimpleNamespace(db=e.db, config=e.config)
        status, data, ctype, _ = api.item_raw(app, {}, {}, str(it["id"]))
        self.assertEqual((status, ctype), (200, "application/x-hwp"))
        self.assertEqual(data, dst.read_bytes())
        # 파일 없는 항목·폴더 밖 경로는 주지 않음
        e.db.execute("UPDATE items SET file_path = ? WHERE id = ?", ("/etc/passwd.hwp", it["id"]))
        with self.assertRaises(ApiError):
            api.item_raw(app, {}, {}, str(it["id"]))

    def test_xlsx_opens_in_app_without_excel(self):
        """12-28 큰 엑셀 [원본 보기] 때 엑셀의 '게시 중' 창이 뜸 → 원본 바이트를 주고 PDF 로 바꾸는 표시(preview)는 끔."""
        from unittest.mock import patch
        from desk import server
        from desk.api import itemraw as api
        e = self.env
        dst = e.edu / "명단.xlsx"
        shutil.copy(FIX / "minutes.hwp", dst)   # 내용은 보지 않고 그대로 줌
        iid = e.db.execute("INSERT INTO items(source, title, body, file_path, received_at, created_at) "
                           "VALUES('edufine', '명단', '글', ?, '2026-12-28 09:00:00', '2026-12-28 09:00:00')", (str(dst),))
        app = types.SimpleNamespace(db=e.db, config=e.config)
        status, data, ctype, _ = api.item_raw(app, {}, {}, str(iid))
        self.assertEqual((status, data), (200, dst.read_bytes()))
        self.assertIn("spreadsheetml", ctype)
        with patch("desk.preview._convert") as convert, self.assertRaisesRegex(ApiError, "엑셀 창"):
            server.item_preview(app, {}, {}, str(iid))
        convert.assert_not_called()

    def test_raw_follows_tidy_move(self):
        """12-10 점검 고-4: 자료 정리가 공문 파일을 업무 폴더로 옮겨도 [원문 보기]가 원본을 찾음 (업무 폴더 밖은 여전히 안 줌)."""
        from desk import attachfile
        from desk.api import itemraw as api
        e = self.env
        src = e.edu / "연수 안내.hwp"
        shutil.copy(FIX / "minutes.hwp", src)
        e.collector.run("manual")
        it = e.db.one("SELECT id FROM items WHERE file_path = ?", (str(src),))
        work = Path(e.tmp.name) / "업무"
        (work / "연수").mkdir(parents=True)
        moved = work / "연수" / "연수 안내.hwp"
        shutil.move(str(src), moved)
        attachfile.ensure_schema(e.db)
        e.db.execute("INSERT INTO attach_files(item_id, name, src, path, category, how, at) VALUES(?,?,?,?,?,?,?)",
                     (it["id"], moved.name, str(src), str(moved), "연수", "낱말", "2026-12-10 09:30"))
        app = types.SimpleNamespace(db=e.db, config=e.config)
        e.config.values["folderdoc_folder"] = ""
        with self.assertRaises(ApiError):
            api.item_raw(app, {}, {}, str(it["id"]))
        e.config.values["folderdoc_folder"] = str(work)
        status, data, _, _ = api.item_raw(app, {}, {}, str(it["id"]))
        self.assertEqual((status, data), (200, moved.read_bytes()))


if __name__ == "__main__":
    unittest.main()
