"""출결·수신함 기록이 조용히 틀어지던 곳 (2026-12-14 코드 분석 리포트 '먼저 고칠 것' ⑤, 가짜 자료).

- 발급 번호: 지우거나 날짜를 바꾼 뒤 새로 써도 남아 있는 번호와 겹치지 않음
- 같은 이름 학생: 번호가 다르면 다른 학생 — 출석부·월별 통계·자료 점검이 같은 기준
- 쿨메신저: 매주 같은 글로 오는 공지도 받고, 같은 쪽지를 다시 읽으면 한 번만
- 증 쓰기 화면: 날짜 기본값은 늘 오늘, 저장은 끝날 때까지 한 번만
"""
import os
import re
import sqlite3
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

from desk import absence, queries, register
from desk.collect import Collector, add_text_item
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env
from tests.test_cool_sent import add as add_memos, school_udb

VIEWS = Path(__file__).resolve().parent.parent / "web" / "js" / "views"


class SerialTests(ApiBase):
    def issue(self, day, number=1, name="가짜하나"):
        st, p = self.req("POST", "/api/passes", {"kind": "early", "student_name": name, "student_number": number,
                                                 "date": day, "time_out": "13:00"})
        self.assertEqual(st, 200, p)
        return p

    def form(self, start, end=None, number=1, name="가짜하나"):
        st, a = self.req("POST", "/api/absences", {"student_number": number, "student_name": name, "start_date": start,
                                                   "end_date": end or start, "absence_type": "질병", "reason": "가짜 사유"})
        self.assertEqual(st, 200, a)
        return a

    def test_pass_number_does_not_repeat_after_date_change(self):
        first, second = self.issue("2099-03-02"), self.issue("2099-03-02", 2, "가짜둘")
        self.assertEqual((first["serial"], second["serial"]), ("20990302-01", "20990302-02"))
        # 첫 장의 날짜를 다음 날로 고침 (번호는 그대로) → 전에는 그날 줄 수(1)+1 = 02 가 또 나왔음
        self.assertEqual(self.req("PATCH", f"/api/passes/{first['id']}", {"date": "2099-03-03"})[0], 200)
        third = self.issue("2099-03-02", 3, "가짜셋")
        self.assertEqual(third["serial"], "20990302-03")
        serials = [r["serial"] for r in self.env.db.query("SELECT serial FROM passes")]
        self.assertEqual(len(serials), len(set(serials)))
        self.assertEqual(self.issue("2099-03-03")["serial"], "20990303-01")   # 다른 날은 그날대로 1번부터

    def test_absence_number_does_not_repeat_after_delete(self):
        first, second = self.form("2099-03-04"), self.form("2099-03-04", number=2, name="가짜둘")
        self.assertEqual((first["serial"], second["serial"]), ("20990304-01", "20990304-02"))
        self.assertEqual(self.req("DELETE", f"/api/absences/{first['id']}")[0], 200)
        third = self.form("2099-03-04", number=3, name="가짜셋")
        self.assertEqual(third["serial"], "20990304-03")   # 전에는 남은 것과 같은 02
        serials = [r["serial"] for r in self.env.db.query("SELECT serial FROM absences")]
        self.assertEqual(len(serials), len(set(serials)))

    def test_same_pass_twice_on_purpose_still_makes_two(self):
        """같은 학생이 같은 날 두 번 나가는 일은 실제로 있음 — 서버는 막지 않고, 연달아 누른 것은 화면이 막음."""
        a, b = self.issue("2099-03-05"), self.issue("2099-03-05")
        self.assertNotEqual(a["id"], b["id"])
        self.assertEqual((a["serial"], b["serial"]), ("20990305-01", "20990305-02"))

    def test_next_serial_reads_the_largest_number(self):
        db = self.env.db
        self.assertEqual(queries.next_serial(db, "passes", "2099-04-01"), "20990401-01")
        absence.save(db, {"student_number": 1, "student_name": "가짜하나", "start_date": "2099-04-01",
                          "end_date": "2099-04-01", "absence_type": "질병", "reason": "가짜", "guardian_name": "",
                          "note": "", "status": "done"})
        db.execute("UPDATE absences SET serial = '20990401-07'")
        self.assertEqual(queries.next_serial(db, "absences", "2099-04-01"), "20990401-08")
        self.assertEqual(queries.next_serial(db, "absences", "2099-04-02"), "20990402-01")
        db.execute("UPDATE absences SET serial = '20990401-옛것'")   # 숫자가 아닌 옛 번호가 섞여도 멈추지 않음
        self.assertEqual(queries.next_serial(db, "absences", "2099-04-01"), "20990401-01")


class SameNameTests(ApiBase):
    """한 반에 이름이 같은 학생 둘(1번·2번 가짜하나)과 다른 학생(3번 가짜셋)."""

    def setUp(self):
        super().setUp()
        self.env.db.replace_students([{"number": 1, "name": "가짜하나"}, {"number": 2, "name": "가짜하나"},
                                      {"number": 3, "name": "가짜셋"}])

    def form(self, start, end, number, name="가짜하나"):
        st, a = self.req("POST", "/api/absences", {"student_number": number, "student_name": name, "start_date": start,
                                                   "end_date": end, "absence_type": "질병", "reason": "가짜 사유"})
        self.assertEqual(st, 200, a)
        return a

    def get(self, path):
        st, r = self.req("GET", path)
        self.assertEqual(st, 200, r)
        return r

    def test_both_students_show_and_audit_agrees(self):
        self.form("2099-03-16", "2099-03-17", 1)
        self.form("2099-03-17", "2099-03-17", 2)          # 이름만 같은 다른 학생이 같은 날 결석
        st, p = self.req("POST", "/api/passes", {"kind": "early", "student_name": "가짜하나", "student_number": 2,
                                                 "date": "2099-03-16", "time_out": "13:00"})   # 2번은 16일에 결석이 아님
        self.assertEqual(st, 200, p)
        st, m = self.req("POST", "/api/attendance/register", {"student_number": 2, "student_name": "가짜하나",
                                                              "date": "2099-03-16", "kind": "late"})
        self.assertEqual(st, 200, m)

        reg = self.get("/api/attendance/register?month=2099-03")
        absent = {key: sorted(day for day, entries in cells.items() if any(e["src"] == "absence" for e in entries))
                  for key, cells in reg["cells"].items()}
        self.assertEqual(absent["1|가짜하나"], ["2099-03-16", "2099-03-17"])
        self.assertEqual(absent["2|가짜하나"], ["2099-03-17"])        # 전에는 이 칸이 숨었음

        report = self.get("/api/attendance/month?month=2099-03")
        days = {r["student_number"]: r["total_absence_days"] for r in report["rows"]}
        self.assertEqual((days[1], days[2], report["totals"]["total_absence_days"]), (2, 1, 3))

        check = self.get("/api/attendance/check?month=2099-03")
        self.assertTrue(check["ok"], [c for c in check["checks"] if not c["ok"]])
        notes = "\n".join(n["text"] for n in check["notes"])
        self.assertNotIn("하나만 남기세요", notes)                    # 다른 학생의 결석계를 지우라고 하지 않음
        self.assertNotIn("결석인 날에", notes)                        # 2번의 조퇴증·지각을 1번의 결석과 엮지 않음
        self.assertNotIn("명단에 없는", notes)

    def test_record_without_number_joins_only_when_one_student_has_the_name(self):
        self.form("2099-03-18", "2099-03-18", 3, "가짜셋")
        self.form("2099-03-18", "2099-03-18", None, "가짜셋")        # 번호 없이 한 번 더 — 같은 학생으로 봄
        self.form("2099-03-19", "2099-03-19", 1)
        self.form("2099-03-19", "2099-03-19", None)                   # 가짜하나는 둘이라 누구 것인지 모름 → 따로

        reg = self.get("/api/attendance/register?month=2099-03")
        shown = sum(e["src"] == "absence" for cells in reg["cells"].values() for es in cells.values() for e in es)
        self.assertEqual(shown, 3)                                    # 18일 가짜셋은 한 칸만, 19일은 두 줄
        report = self.get("/api/attendance/month?month=2099-03")
        rows = {(r["student_number"], r["student_name"]): r["total_absence_days"] for r in report["rows"]}
        self.assertEqual((rows[(3, "가짜셋")], rows[(1, "가짜하나")], rows[(None, "가짜하나")]), (1, 1, 1))
        self.assertNotIn((None, "가짜셋"), rows)
        check = self.get("/api/attendance/check?month=2099-03")
        self.assertTrue(check["ok"], [c for c in check["checks"] if not c["ok"]])
        notes = "\n".join(n["text"] for n in check["notes"])
        self.assertEqual(notes.count("하나만 남기세요"), 1)           # 정말 겹친 18일만 알림
        self.assertIn("2099-03-18 3번", notes)

    def test_student_keys(self):
        who = register.student_keys(self.env.db, [{"student_number": 9, "student_name": "가짜전학"},
                                                  {"student_number": None, "student_name": "가짜전학"}])
        self.assertEqual(who(1, "가짜하나"), (1, "가짜하나"))
        self.assertEqual(who(None, "가짜하나"), (None, "가짜하나"))   # 둘이라 정하지 않음
        self.assertEqual(who(None, "가짜셋"), (3, "가짜셋"))
        self.assertEqual(who(None, "가짜전학"), (9, "가짜전학"))      # 명단에 없어도 기록의 번호가 하나면 그 학생
        self.assertEqual(who(None, "가짜없음"), (None, "가짜없음"))


class RepeatedMemoTests(unittest.TestCase):
    NOTICE = "<p>이번 주 주번은 종례 뒤 교실 청소 구역을 확인해 주세요</p>"

    def setUp(self):
        self.env = Env()
        self.local = Path(self.env.tmp.name) / "local"
        memo = self.local / "CoolMessenger" / "Memo"
        memo.mkdir(parents=True)
        self.path = memo / "홍길동.udb"
        self.env.config.values.update(coolmessenger_name="홍길동", coolmessenger_folder="", edufine_folder="")

    def tearDown(self):
        self.env.close()

    def when(self, **ago):
        return (datetime.now() - timedelta(**ago)).strftime("%Y-%m-%d %H:%M:%S")

    def collect(self):
        with patch.dict(os.environ, {"LOCALAPPDATA": str(self.local)}):
            stats = Collector(self.env.db, self.env.config).run("watch")
        self.assertEqual(stats["errors"], [])
        return stats

    def items(self):
        return self.env.db.query("SELECT * FROM items WHERE source = 'cool' ORDER BY received_at")

    def test_weekly_notice_arrives_every_time_but_reread_adds_nothing(self):
        school_udb(self.path, recv=[(self.NOTICE, "주번 안내", "이영희(이영희)", self.when(days=8)),
                                    (self.NOTICE, "주번 안내", "이영희(이영희)", self.when(days=1))])
        self.assertEqual(self.collect()["items"], 2)                  # 전에는 두 번째가 버려져 1
        conn = sqlite3.connect(self.path)
        add_memos(conn, recv=[(self.NOTICE, "주번 안내", "이영희(이영희)", self.when(hours=1))])
        conn.close()
        stats = self.collect()
        self.assertEqual((stats["items"], len(stats["new_ids"])), (1, 1))   # 이번 주 것도 새 쪽지로 알림
        self.assertEqual(len(self.items()), 3)
        self.assertEqual(len({r["received_at"] for r in self.items()}), 3)
        self.assertEqual({r["status"] for r in self.items()}, {"new"})

        # 같은 쪽지를 처음부터 다시 읽어도(쪽지 파일 경로가 바뀌었을 때처럼) 늘지 않음
        self.env.db.execute("DELETE FROM meta WHERE key LIKE 'cool_last_rowid:%'")
        self.assertEqual(self.collect()["items"], 0)
        self.assertEqual(len(self.items()), 3)

    def test_sent_right_again_keeps_one_line_in_the_inbox(self):
        """같은 사람이 곧바로 똑같이 또 보낸 쪽지: 둘 다 남기되 앞 것은 보관으로 (원래 있던 '곧바로 다시 보낸 쪽지' 규칙)."""
        school_udb(self.path, recv=[(self.NOTICE, "주번 안내", "이영희(이영희)", self.when(minutes=62)),
                                    (self.NOTICE, "주번 안내", "이영희(이영희)", self.when(minutes=60))])
        self.collect()
        self.assertEqual([r["status"] for r in self.items()], ["archived", "new"])

    def test_same_time_rule_only_when_the_time_is_known(self):
        db = self.env.db
        text = "가짜 공지입니다. 3월 20일까지 확인해 주세요."
        self.assertTrue(add_text_item(db, "cool", text, received_at="2099-03-02 09:00:00", same_time=True))
        self.assertIsNone(add_text_item(db, "cool", text, received_at="2099-03-02 09:00:00", same_time=True))
        repeat = lambda: db.one("SELECT COUNT(*) AS n FROM logs WHERE message = '되풀이 공지를 새 쪽지로 받음'")["n"]
        self.assertEqual(repeat(), 0)
        self.assertTrue(add_text_item(db, "cool", text, received_at="2099-03-09 09:00:00", same_time=True))
        self.assertEqual(repeat(), 1)   # 앱 점검이 읽는 줄
        self.assertIsNone(add_text_item(db, "cool", text, same_time=True))       # 받은 시각을 모르면 내용만으로
        self.assertIsNone(add_text_item(db, "paste", text))                       # 붙여넣기·폴더는 전처럼 내용만으로
        self.assertIsNone(add_text_item(db, "paste", text, received_at="2099-04-01 09:00:00"))
        self.assertEqual(db.one("SELECT COUNT(*) AS n FROM items")["n"], 2)


class FormScreenTests(unittest.TestCase):
    """화면 코드 글자 확인 (실제 눌러 보는 확인은 학교 PC 에서)."""

    def test_new_slip_date_is_today_every_time(self):
        passes = (VIEWS / "passes.js").read_text(encoding="utf-8")
        absences = (VIEWS / "absence.js").read_text(encoding="utf-8")
        self.assertRegex(passes, r"\n\s+date: todayIso\(\),")
        self.assertNotRegex(passes, r"\n\s+date: sideDate\b")
        self.assertRegex(absences, r"\n\s+start_date: todayIso\(\),")
        self.assertRegex(absences, r"\n\s+end_date: todayIso\(\),")
        self.assertNotRegex(absences, r"_date: selectedDate\b")

    def test_save_runs_once_at_a_time(self):
        for name in ("passes.js", "absence.js"):
            js = (VIEWS / name).read_text(encoding="utf-8")
            self.assertRegex(js, r"const save = oneAtATime\(async printAfter =>", name)
            self.assertTrue(re.search(r"import \{[^}]*\boneAtATime\b[^}]*\} from '\.\./ui\.js'", js), name)


if __name__ == "__main__":
    unittest.main()
