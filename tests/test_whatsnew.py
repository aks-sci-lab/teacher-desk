import tempfile
import unittest
from pathlib import Path

from desk import whatsnew


class FakeDB:
    def __init__(self):
        self.m = {}

    def get_meta(self, k, d=None):
        return self.m.get(k, d)

    def set_meta(self, k, v):
        self.m[k] = v


class WhatsNewTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = FakeDB()
        self.md = Path(self.tmp.name) / "w.md"
        self.md.write_text("# 제목\n- 0.6.9: 아홉\n- 0.6.10: 열\n- 0.6.11: 열하나\n설명 줄\n", encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def test_first_run_silent(self):
        r = whatsnew.pending(self.db, "0.6.11", self.md)
        self.assertEqual(r["items"], [])
        self.assertEqual(self.db.get_meta("whatsnew_seen"), "0.6.11")

    def test_shows_newer_numeric_order_then_seen(self):
        self.db.set_meta("whatsnew_seen", "0.6.9")
        r = whatsnew.pending(self.db, "0.6.11", self.md)
        self.assertEqual([i["v"] for i in r["items"]], ["0.6.11", "0.6.10"])
        whatsnew.mark_seen(self.db, "0.6.11")
        self.assertEqual(whatsnew.pending(self.db, "0.6.11", self.md)["items"], [])

    def test_developer_lines_only_in_developer_mode(self):
        self.md.write_text("- 0.6.10: 하나\n- 0.6.10: (개발자 모드) 둘\n- 0.6.10: 셋\n", encoding="utf-8")
        self.db.set_meta("whatsnew_seen", "0.6.9")
        self.assertEqual([i["text"] for i in whatsnew.pending(self.db, "0.6.10", self.md)["items"]], ["하나", "셋"])
        self.assertEqual(len(whatsnew.pending(self.db, "0.6.10", self.md, dev=True)["items"]), 3)

    def test_real_file_has_current_version(self):
        from desk import VERSION
        self.assertIn(VERSION, [v for v, _ in whatsnew.entries()])


if __name__ == "__main__":
    unittest.main()
