"""12번 DB 연결 나누기(2026-12-11): WAL·잠금이 바쁠 때 따로 읽기·백업 사본·지운 자료 비우기. 가짜 이름 김가온·이하늘만 씀."""
import json
import sqlite3
import tempfile
import threading
import time
import unittest
from pathlib import Path

from desk import classvote, dbread, mydata
from desk.config import Config
from desk.db import DB


class Env:
    def __init__(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.config = Config(root / "config.json")
        self.config.values["data_dir"] = str(root / "data")
        self.path = self.config.data_dir / "desk.db"
        self.db = DB(self.path)

    def wal_size(self):
        p = Path(str(self.path) + "-wal")
        return p.stat().st_size if p.exists() else 0

    def close(self):
        self.db.close()
        self.tmp.cleanup()


class HoldLock:
    """다른 스레드가 쓰기 잠금을 쥔 채 (거래를 열어 둔 채) 기다리게 함."""

    def __init__(self, db, write=None):
        self.db, self.write = db, write
        self.held, self.go = threading.Event(), threading.Event()
        self.thread = threading.Thread(target=self._run, daemon=True)

    def _run(self):
        with self.db.lock:
            for sql in self.write or ():
                self.db.conn.execute(sql)   # 저장하지 않은 쓰기(거래 열린 채)
            self.held.set()
            self.go.wait(10)
            if self.write:
                self.db.conn.commit()

    def __enter__(self):
        self.thread.start()
        self.held.wait(5)
        return self

    def __exit__(self, *exc):
        self.go.set()
        self.thread.join(5)


class DbReadTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        self.db.execute("INSERT INTO students (number, name) VALUES (1, '김가온')")

    def tearDown(self):
        self.env.close()

    def names(self):
        return [r["name"] for r in self.db.query("SELECT name FROM students ORDER BY id")]

    def test_wal_is_on(self):
        self.assertTrue(self.db.read.wal)
        self.assertEqual(self.db.conn.execute("PRAGMA journal_mode").fetchone()[0], "wal")

    def test_select_does_not_wait_while_another_thread_writes(self):
        with HoldLock(self.db, ["INSERT INTO students (number, name) VALUES (2, '이하늘')"]):
            started = time.monotonic()
            names = self.names()
            self.assertLess(time.monotonic() - started, 1.0, "잠금을 기다리지 않음")
            self.assertEqual(names, ["김가온"], "다른 스레드가 아직 저장하지 않은 것은 안 보임")
            self.assertEqual(self.db.read.side_reads, 1)
        self.assertEqual(self.names(), ["김가온", "이하늘"])

    def test_lock_owner_sees_its_own_unsaved_write(self):
        with self.db.lock:
            self.db.conn.execute("INSERT INTO students (number, name) VALUES (2, '이하늘')")
            self.assertEqual(self.names(), ["김가온", "이하늘"])
            self.db.conn.rollback()
        self.assertEqual(self.db.read.side_reads, 0)

    def test_only_plain_select_reads_aside(self):
        with HoldLock(self.db):
            got = []
            t = threading.Thread(target=lambda: got.append(self.db.query("PRAGMA table_info(students)")))
            t.start()
            t.join(0.3)
            self.assertTrue(t.is_alive(), "PRAGMA 는 쓰기 연결로 잠금을 기다림")
        t.join(5)
        self.assertTrue(got and got[0])
        self.assertFalse(dbread.is_plain_select("WITH x AS (SELECT 1) DELETE FROM students"))
        self.assertTrue(dbread.is_plain_select("  select 1"))

    def test_side_read_error_falls_back_to_waiting(self):
        with HoldLock(self.db, ["INSERT INTO students (number, name) VALUES (2, '이하늘')", "CREATE TABLE later (x)"]):
            got = []
            t = threading.Thread(target=lambda: got.append(self.db.query("SELECT COUNT(*) AS n FROM later")))
            t.start()
            t.join(0.3)
            self.assertTrue(t.is_alive(), "아직 없는 표는 따로 읽기가 실패 → 잠금을 기다려 다시")
        t.join(5)
        self.assertEqual(got, [[{"n": 0}]])

    def test_no_side_read_while_replacing(self):
        with self.db.read.hold_all():
            got = []
            t = threading.Thread(target=lambda: got.append(self.names()))
            t.start()
            t.join(0.3)
            self.assertTrue(t.is_alive(), "통째로 바꾸는 동안은 기다림")
        t.join(5)
        self.assertEqual(got, [["김가온"]])

    def test_backup_copy_is_one_file_with_latest_data(self):
        data, name = mydata.backup_bytes(self.db, self.env.config)
        self.assertTrue(name.endswith(".db"))
        self.assertEqual(data[18:20], b"\x01\x01", "사본은 rollback 저널(파일 하나)")
        out = Path(self.env.tmp.name) / "copy.db"
        out.write_bytes(data)
        conn = sqlite3.connect(str(out))
        try:
            self.assertEqual([r[0] for r in conn.execute("SELECT name FROM students")], ["김가온"])
            self.assertEqual(conn.execute("PRAGMA journal_mode").fetchone()[0], "delete")
        finally:
            conn.close()
        saved = mydata._save_copy(self.db, self.env.config, "auto", 3, stamp="20261211")
        self.assertEqual((self.env.config.data_dir / "backups" / saved).read_bytes()[18:20], b"\x01\x01")

    def test_restore_keeps_wal_and_reads_restored_data(self):
        data, _ = mydata.backup_bytes(self.db, self.env.config)
        self.db.execute("INSERT INTO students (number, name) VALUES (2, '이하늘')")
        mydata.restore(self.db, self.env.config, data)
        self.assertEqual(self.names(), ["김가온"])
        self.assertEqual(self.db.conn.execute("PRAGMA journal_mode").fetchone()[0], "wal")
        with HoldLock(self.db):
            self.assertEqual(self.names(), ["김가온"], "되살린 뒤 따로 읽어도 같은 자료")

    def test_backup_counts_changes_under_the_same_lock(self):
        tmp = Path(self.env.tmp.name) / "snap.tmp"
        self.assertEqual(dbread.backup_to(self.db, tmp), self.db.conn.total_changes)

    def test_clean_year_and_vote_leave_no_wal_residue(self):
        self.db.execute("UPDATE students SET name = '이하늘' WHERE number = 1")
        self.assertGreater(self.env.wal_size(), 0)
        mydata.clean_year(self.db, self.env.config, 2020)
        self.assertEqual(self.env.wal_size(), 0, "지운 뒤 -wal 을 비움")
        v = classvote.create(self.db, {"title": "반장", "options": ["가", "나"], "mode": "secret"})
        classvote.ballot(self.db, v["id"], {"number": 1, "choice": 1})
        self.assertEqual(self.env.wal_size(), 0, "표마다 중간 표 수가 -wal 에 남지 않음")
        row = self.db.one("SELECT counts FROM class_votes WHERE id = ?", (v["id"],))
        self.assertEqual(json.loads(row["counts"])[1], 1)

    def test_close_empties_wal(self):
        self.db.execute("INSERT INTO students (number, name) VALUES (2, '이하늘')")
        self.db.close()
        self.assertFalse(Path(str(self.env.path) + "-wal").exists() and self.env.wal_size())
        self.env.db = DB(self.env.path)
        self.assertEqual([r["name"] for r in self.env.db.query("SELECT name FROM students ORDER BY id")], ["김가온", "이하늘"])

    def test_memory_db_keeps_the_old_single_connection(self):
        db = DB(":memory:")
        try:
            self.assertFalse(db.read.wal)
            db.execute("INSERT INTO students (number, name) VALUES (1, '김가온')")
            with HoldLock(db):
                got = []
                t = threading.Thread(target=lambda: got.append(db.query("SELECT name FROM students")))
                t.start()
                t.join(0.3)
                self.assertTrue(t.is_alive(), "WAL 이 없으면 예전처럼 기다림")
            t.join(5)
            self.assertEqual(got, [[{"name": "김가온"}]])
        finally:
            db.close()


if __name__ == "__main__":
    unittest.main()
