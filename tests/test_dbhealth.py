"""자료 파일 일부가 상했을 때: 온전한 백업을 지키고, 알리고, 누르면 되살아나는지 (2026-12-25). 가짜 이름만."""
import sqlite3
import unittest
from datetime import datetime

from desk import dbhealth, mydata
from desk.db import DB
from tests.test_classroom_api import ApiBase
from tests.test_mydata import Env


def spoil(path, table):
    """표 하나의 첫 쪽을 쓰레기로 덮음 (표 목록은 멀쩡해서 앱은 그대로 켜짐)."""
    conn = sqlite3.connect(str(path))
    conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    root = conn.execute("SELECT rootpage FROM sqlite_master WHERE name = ?", (table,)).fetchone()[0]
    size = conn.execute("PRAGMA page_size").fetchone()[0]
    conn.close()
    with open(path, "r+b") as f:
        f.seek((root - 1) * size)
        f.write(b"\xff" * size)


class DamagedTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.addCleanup(lambda: self.env.close())
        self.env.add_student("김가온")
        self.data = self.env.config.data_dir

    def day(self, n):
        return mydata.auto_backup(self.env.db, self.env.config, datetime(2026, 12, n, 9))

    def spoil(self, table):
        path = self.data / "desk.db"
        self.env.db.close()
        spoil(path, table)
        self.env.db = DB(path)   # 상했어도 앱은 켜짐

    def autos(self):
        return sorted(p.name for p in (self.data / "backups").glob("auto-*.db"))

    def test_damaged_data_never_pushes_out_good_backups(self):
        for table in ("absences", "students"):
            with self.subTest(table):
                self.setUp()
                for n in range(1, 8):
                    self.assertTrue(self.day(n))
                before = self.autos()
                self.spoil(table)
                for n in range(8, 20):
                    self.assertIsNone(self.day(n))
                self.assertEqual(self.autos(), before)
                st = dbhealth.status(self.data)
                self.assertEqual(st["good"]["name"], "auto-20261207.db")
                kept = mydata.restore_saved(self.env.db, self.env.config, st["good"]["name"])
                self.assertEqual(self.env.names(), ["김가온"])
                self.assertTrue(kept.startswith("damaged-"))       # 상한 자료도 지우지 않고 따로
                self.assertTrue((self.data / "backups" / kept).is_file())
                self.assertNotIn(kept, [b["name"] for b in mydata.saved_backups(self.env.config)])
                self.assertIsNone(dbhealth.status(self.data))
                self.assertEqual(self.day(20), "auto-20261220.db")  # 되살린 뒤 자동 백업이 다시 돎

    def test_old_damaged_backups_do_not_count(self):
        """이 고침 전에 이미 쌓인 상한 백업이 있어도 온전한 옛 백업을 지우지 않음."""
        for n in range(1, 8):
            self.day(n)
        for n in range(3, 8):
            spoil(self.data / "backups" / f"auto-2026120{n}.db", "students")
        self.day(8)
        self.assertIn("auto-20261201.db", self.autos())

    def test_checked_once_a_day(self):
        self.day(1)
        self.spoil("absences")
        self.day(2)
        real, calls = dbhealth.problem, []
        dbhealth.problem = lambda p: calls.append(p) or real(p)
        try:
            self.day(2)
        finally:
            dbhealth.problem = real
        self.assertEqual(calls, [])

    def test_download_and_clean_year_refuse_on_damaged_data(self):
        self.spoil("absences")
        with self.assertRaises(mydata.DamagedError):
            mydata.backup_bytes(self.env.db, self.env.config)
        with self.assertRaises(mydata.DamagedError):
            mydata.clean_year(self.env.db, self.env.config, 2020)

    def test_other_errors_are_not_damage(self):
        self.assertFalse(dbhealth.damaged_by(sqlite3.OperationalError("no such table: x"), self.env.db, self.data))
        self.assertFalse(dbhealth.damaged_by(sqlite3.DatabaseError("file is not a database"), self.env.db, self.data))  # 다른 파일
        self.assertIsNone(dbhealth.status(self.data))


class DamagedApiTests(ApiBase):
    def test_request_error_guides_to_restore(self):
        db, data = self.env.db, self.env.config.data_dir
        mydata.auto_backup(db, self.env.config)
        with db.lock:
            db.conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        spoil(data / "desk.db", "students")
        db.conn.execute("PRAGMA shrink_memory")
        st, r = self.req("GET", "/api/students")
        self.assertEqual(st, 500)
        self.assertTrue(r["damaged"], r)
        self.assertNotIn("DatabaseError", r["error"])
        d = self.req("GET", "/api/startnote")[1]["damaged"]
        st, r = self.req("POST", "/api/mydata/restore-saved", {"name": d["good"]["name"]})
        self.assertEqual(st, 200, r)
        self.assertEqual(self.req("GET", "/api/students")[0], 200)
        self.assertIsNone(self.req("GET", "/api/startnote")[1]["damaged"])
