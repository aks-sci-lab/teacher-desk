"""내 자료 관리 (0.6.152): 용량·백업·되살리기·비밀값 지우기. 가짜 이름 김가온·이하늘만 씀."""
import sqlite3
import tempfile
import unittest
from pathlib import Path

from desk import mydata
from desk.config import Config
from desk.db import DB


class Env:
    def __init__(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.config = Config(root / "config.json")
        self.config.values["data_dir"] = str(root / "data")
        self.db = DB(self.config.data_dir / "desk.db")

    def close(self):
        self.db.conn.close()
        self.tmp.cleanup()

    def add_student(self, name):
        with self.db.lock, self.db.conn:
            self.db.conn.execute("INSERT INTO students (number, name) VALUES (?, ?)", (1, name))

    def names(self):
        return [r["name"] for r in self.db.query("SELECT name FROM students ORDER BY id")]


class MyDataTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def test_summary_counts_and_never_lists_secrets(self):
        self.env.add_student("김가온")
        s = mydata.summary(self.env.db, self.env.config)
        self.assertEqual(s["counts"]["학생"], 1)
        self.assertGreater(s["total"], 0)
        self.assertTrue(all("bytes" in g for g in s["groups"]))
        self.assertNotIn("gdrive_passphrase", [x["key"] for x in s["secrets"]])
        self.assertNotIn("evalcloud_token", [x["key"] for x in s["secrets"]])

    def test_backup_then_restore_brings_back_old_data_and_keeps_current(self):
        self.env.add_student("김가온")
        data, name = mydata.backup_bytes(self.env.db, self.env.config)
        self.assertTrue(name.endswith(".db"))
        self.env.add_student("이하늘")
        self.assertEqual(self.env.names(), ["김가온", "이하늘"])
        kept = mydata.restore(self.env.db, self.env.config, data)
        self.assertEqual(self.env.names(), ["김가온"])
        before = sqlite3.connect(str(self.env.config.data_dir / "backups" / kept))
        self.assertEqual([r[0] for r in before.execute("SELECT name FROM students ORDER BY id")], ["김가온", "이하늘"])
        before.close()

    def test_restore_rejects_wrong_files_and_changes_nothing(self):
        self.env.add_student("김가온")
        for bad in (b"hello", b"SQLite format 3\x00" + b"\x00" * 200):
            with self.subTest(bad=bad[:8]):
                with self.assertRaises(mydata.MyDataError):
                    mydata.restore(self.env.db, self.env.config, bad)
        other = Path(self.env.tmp.name) / "other.db"
        c = sqlite3.connect(str(other))
        c.execute("CREATE TABLE x (a)")
        c.commit()
        c.close()
        with self.assertRaises(mydata.MyDataError):
            mydata.restore(self.env.db, self.env.config, other.read_bytes())
        self.assertEqual(self.env.names(), ["김가온"])

    def test_clear_secrets_keeps_drive_recovery_key(self):
        c = self.env.config
        c.set_value("telegram_token", "TEST:TOKEN")
        c.set_value("ai_openai_key", "sk-test")
        c.set_value("gdrive_passphrase", "keep-me")
        done = mydata.clear_secrets(c)
        self.assertIn("telegram_token", done)
        self.assertEqual(c["telegram_token"], "")
        self.assertEqual(c["ai_openai_key"], "")
        self.assertEqual(c["gdrive_passphrase"], "keep-me")
        self.assertEqual(mydata.clear_secrets(c, ["gdrive_passphrase"]), [])


if __name__ == "__main__":
    unittest.main()
