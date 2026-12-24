"""내 자료 관리 (0.6.152): 용량·백업·되살리기·비밀값 지우기. 가짜 이름 김가온·이하늘만 씀."""
import sqlite3
import tempfile
import unittest
from datetime import date, datetime
from pathlib import Path

from desk import dbread, lessons, mydata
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


def db_copy(env):
    """예전 모양 백업 파일(desk.db 하나)."""
    path = Path(env.tmp.name) / "copy.db"
    dbread.backup_to(env.db, path)
    return path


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
        self.assertIn("evalcloud_token", [x["key"] for x in s["secrets"]])

    def test_summary_tells_what_the_backup_file_holds(self):
        """백업 파일에 담기는 것을 있는 것만 크기와 함께."""
        d = self.env.config.data_dir
        self.assertEqual(mydata.summary(self.env.db, self.env.config)["in_backup"], [])
        for name in ("exam-img", "eval_plan_src", "documents", "books"):
            (d / name).mkdir()
            (d / name / "a.bin").write_bytes(b"12345")
        s = mydata.summary(self.env.db, self.env.config)
        self.assertEqual([g["bytes"] for g in s["in_backup"]], [5, 5, 5])
        self.assertEqual(s["in_backup"][0]["label"], "채점 답안 그림")
        self.assertEqual(s["books"], 5)

    def test_backup_then_restore_brings_back_old_data_and_keeps_current(self):
        self.env.add_student("김가온")
        data = db_copy(self.env)
        self.env.add_student("이하늘")
        self.assertEqual(self.env.names(), ["김가온", "이하늘"])
        kept = mydata.restore(self.env.db, self.env.config, data)
        self.assertEqual(self.env.names(), ["김가온"])
        before = sqlite3.connect(str(self.env.config.data_dir / "backups" / kept))
        self.assertEqual([r[0] for r in before.execute("SELECT name FROM students ORDER BY id")], ["김가온", "이하늘"])
        before.close()

    def test_restore_keeps_exam_images_added_or_deleted_since_the_backup(self):
        """되살린 DB 가 모르는 채점 그림을 정리가 지우고, 가리키는 그림이 휴지통에 남던 것 (코드 분석 리포트 '그다음으로 볼 것')."""
        import base64
        from datetime import timedelta
        from desk import examstore
        db, data = self.env.db, self.env.config.data_dir
        put = lambda key, raw: examstore.apply(db, data, "essay-grader-ws", "img", [   # noqa: E731
            {"op": "put", "key": key, "blob": base64.b64encode(raw).decode(), "type": "image/jpeg"}])
        read = lambda key: (examstore.get(db, data, "essay-grader-ws", "img", key) or (None, None))[1]   # noqa: E731
        put("first", b"jpg-1")
        old = db_copy(self.env)
        put("later", b"jpg-2")                                                  # 백업 뒤에 넣은 그림
        examstore.apply(db, data, "essay-grader-ws", "img", [{"op": "delete", "key": "first"}])   # 백업 뒤에 지운 그림(휴지통)
        kept = mydata.restore(db, self.env.config, old)
        self.assertEqual(read("first"), b"jpg-1")                               # 되살린 DB 가 가리키는 그림은 휴지통에서 돌아옴
        self.assertIsNone(read("later"))
        r = examstore.sweep(db, data, mydata.today() + timedelta(days=8))       # 다시 켜도(여러 날 지나도) 치우지 않음
        self.assertEqual((r["orphans"], r["hold"]), (0, True))
        mydata.restore_saved(db, self.env.config, kept)                         # 마음이 바뀌어 되살리기 전 자료로 돌아감
        self.assertEqual(read("later"), b"jpg-2")                               # 그 뒤에 넣은 그림이 그대로

    def test_restore_backup_from_before_the_lesson_tables(self):
        # 진도표가 생기기 전 백업으로 되살려도 앱을 껐다 켜지 않고 수업 화면이 열림 (12-23 눌러 보기)
        self.env.add_student("김가온")
        old = db_copy(self.env)
        self.assertFalse(self.env.db.query("SELECT 1 FROM sqlite_master WHERE name = 'lesson_courses'"))
        lessons.add_course(self.env.db, "통합과학", ["2-1"])
        mydata.restore(self.env.db, self.env.config, old)
        self.assertEqual(self.env.names(), ["김가온"])
        self.assertEqual(lessons.all_courses(self.env.db), [])
        lessons.add_course(self.env.db, "통합과학", ["2-1"])
        self.assertEqual(len(lessons.all_courses(self.env.db)), 1)

    def test_restore_rejects_wrong_files_and_changes_nothing(self):
        self.env.add_student("김가온")
        for bad in (b"hello", b"SQLite format 3\x00" + b"\x00" * 200):
            with self.subTest(bad=bad[:8]):
                junk = Path(self.env.tmp.name) / "junk.db"
                junk.write_bytes(bad)
                with self.assertRaises(mydata.MyDataError):
                    mydata.restore(self.env.db, self.env.config, junk)
        other = Path(self.env.tmp.name) / "other.db"
        c = sqlite3.connect(str(other))
        c.execute("CREATE TABLE x (a)")
        c.commit()
        c.close()
        with self.assertRaises(mydata.MyDataError):
            mydata.restore(self.env.db, self.env.config, other)
        self.assertEqual(self.env.names(), ["김가온"])

    def test_clear_secrets_keeps_drive_recovery_key(self):
        c = self.env.config
        c.set_value("telegram_token", "TEST:TOKEN")
        c.set_value("ai_openai_key", "sk-test")
        c.set_value("gdrive_passphrase", "keep-me")
        for k in ("evalcloud_token", "evalcloud_email", "evalcloud_uid"):   # PC 를 넘기면 다음 사람이 평가를 볼 수 있었음(12-25)
            c.set_value(k, "x@example.com")
        done = mydata.clear_secrets(c)
        self.assertIn("telegram_token", done)
        self.assertEqual(c["telegram_token"], "")
        self.assertEqual(c["ai_openai_key"], "")
        self.assertEqual(c["gdrive_passphrase"], "keep-me")
        self.assertEqual([c[k] for k in ("evalcloud_token", "evalcloud_email", "evalcloud_uid")], ["", "", ""])
        self.assertNotIn("x@example.com", c.path.read_text(encoding="utf-8") + c.backup.read_text(encoding="utf-8"))
        self.assertEqual(mydata.clear_secrets(c, ["gdrive_passphrase"]), [])


    # ---- 공유 준비 ①: 자동 백업·저장된 백업·지난 학년도 정리 ----
    def add_records(self):
        with self.env.db.lock, self.env.db.conn:
            ex = self.env.db.conn.execute
            for d in ("2025-04-01", "2026-02-27", "2026-03-02"):   # 2025학년도 둘, 2026학년도 하나
                ex("INSERT INTO passes (serial, kind, student_name, date, created_at) VALUES ('1', 'early', '김가온', ?, ?)", (d, d))
            ex("INSERT INTO absences (serial, student_name, start_date, end_date, absence_type, reason, created_at) "
               "VALUES ('1', '이하늘', '2024-05-01', '2024-05-01', '질병', '가짜 사유', 'x')")
            ex("INSERT INTO class_counsel (number, student_name, date, method, with_whom, topic, created_at) "
               "VALUES (1, '김가온', '2025-06-01', '대면', '학생', '진로', 'x')")

    def count(self, table):
        return self.env.db.one(f"SELECT COUNT(*) AS n FROM {table}")["n"]

    def test_auto_backup_once_a_day_skips_empty_and_keeps_seven(self):
        self.assertIsNone(mydata.auto_backup(self.env.db, self.env.config, datetime(2026, 12, 1, 9)))   # 빈 새 설치
        self.env.add_student("김가온")
        for day in range(1, 11):
            self.assertEqual(mydata.auto_backup(self.env.db, self.env.config, datetime(2026, 12, day, 9)), f"auto-202612{day:02d}.db")
            self.assertIsNone(mydata.auto_backup(self.env.db, self.env.config, datetime(2026, 12, day, 15)))
        names = sorted(p.name for p in (self.env.config.data_dir / "backups").glob("auto-*.db"))
        self.assertEqual(len(names), mydata.KEEP_AUTO)
        self.assertEqual(names[-1], "auto-20261210.db")
        self.assertTrue(all(b["kind"] == "자동 백업" for b in mydata.saved_backups(self.env.config)))

    def test_past_years_and_clean_year_then_undo(self):
        self.env.add_student("김가온")
        self.add_records()
        old = mydata.today
        mydata.today = lambda: date(2026, 12, 7)
        try:
            years = {y["year"]: y for y in mydata.past_years(self.env.db)}
            self.assertEqual(sorted(years), [2024, 2025])
            self.assertEqual(years[2025]["counts"], {"조퇴·외출증": 2, "상담 기록": 1})
            with self.assertRaises(mydata.MyDataError):
                mydata.clean_year(self.env.db, self.env.config, 2026)   # 올해는 못 지움
            r = mydata.clean_year(self.env.db, self.env.config, 2025)
            self.assertEqual(r["deleted"], {"조퇴·외출증": 2, "상담 기록": 1})
            self.assertEqual(self.count("passes"), 1)        # 2026학년도 것은 그대로
            self.assertEqual(self.count("absences"), 1)      # 2024학년도 것도 그대로
            self.assertEqual(self.env.names(), ["김가온"])   # 명단은 지우지 않음
            mydata.restore_saved(self.env.db, self.env.config, r["kept"])   # [되돌리기]
            self.assertEqual(self.count("passes"), 3)
            self.assertEqual(self.count("class_counsel"), 1)
        finally:
            mydata.today = old

    def test_restore_saved_only_takes_app_backup_names(self):
        for bad in ("../desk.db", "auto-1.db/../../x", "other.db", None, "auto-20261207.db"):
            with self.subTest(name=bad), self.assertRaises(mydata.MyDataError):
                mydata.restore_saved(self.env.db, self.env.config, bad)


if __name__ == "__main__":
    unittest.main()
