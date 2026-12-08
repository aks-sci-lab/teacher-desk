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


if __name__ == "__main__":
    unittest.main()
