"""출결 자료 점검 (0.6.29, 가짜 자료): 저장된 기록을 다시 세어 월별 통계·목록·출석부와 맞는지.

선생님 "출결은 pc 의 실제 자료와도 검증하게해" — 같은 점검을 앱 [자료 점검]·tools/attendance_check.py 가 실제 desk.db 로 돌림.
"""
import io
import json
import shutil
import tempfile
from contextlib import redirect_stdout
from datetime import date
from pathlib import Path
from unittest import mock

from desk import attcheck, register, schoolcal
from tests.test_classroom_api import ApiBase


class AttendanceCheckTests(ApiBase):
    def setUp(self):
        super().setUp()
        self.env.db.replace_students([{"number": 1, "name": "가짜하나"}, {"number": 2, "name": "가짜둘"}])

    def issue(self, kind, number, name, day, time_out="13:00"):
        st, p = self.req("POST", "/api/passes", {"kind": kind, "student_name": name, "student_number": number,
                                                 "date": day, "time_out": time_out})
        self.assertEqual(st, 200, p)
        return p

    def mark(self, day, kind, number=1, name="가짜하나", **extra):
        st, r = self.req("POST", "/api/attendance/register",
                         {"student_number": number, "student_name": name, "date": day, "kind": kind, **extra})
        self.assertEqual(st, 200, r)

    def form(self, start, end, kind="질병", number=1, name="가짜하나"):
        st, a = self.req("POST", "/api/absences", {"student_number": number, "student_name": name, "start_date": start,
                                                   "end_date": end, "absence_type": kind, "reason": "가짜 사유"})
        self.assertEqual(st, 200, a)
        return a

    def check(self, month="2099-03"):
        st, r = self.req("GET", f"/api/attendance/check?month={month}")
        self.assertEqual(st, 200, r)
        return r

    def fill(self):
        self.issue("early", 1, "가짜하나", "2099-03-02")
        self.issue("early", 2, "가짜둘", "2099-03-07")                 # 토요일
        self.issue("out", 2, "가짜둘", "2099-03-04", "00:15")          # 이상한 시각
        cancelled = self.issue("early", 2, "가짜둘", "2099-03-05")
        self.req("PATCH", f"/api/passes/{cancelled['id']}", {"status": "cancelled"})   # 선생님께는 '삭제'
        self.mark("2099-03-03", "late")
        self.mark("2099-03-04", "early", type="기타")                  # 증 없이 체크
        self.mark("2099-03-02", "early", type="질병")                  # 증이 있는 날 → 한 번만
        self.mark("2099-03-09", "result", periods="3")
        for day in ("2099-03-10", "2099-03-11"):
            self.mark(day, "absent", number=2, name="가짜둘")
        self.form("2099-03-16", "2099-03-17")

    def test_all_numbers_match_and_notes_without_names(self):
        self.fill()
        r = self.check()
        self.assertTrue(r["ok"], [c for c in r["checks"] if not c["ok"]])
        got = {c["name"]: c["expected"] for c in r["checks"]}
        self.assertEqual(got["조퇴증 (조퇴·외출 목록, 취소 제외)"], 2)
        self.assertEqual(got["조퇴 합계 = 조퇴증 + 증 없는 체크"], 3)
        self.assertEqual(got["결석일 (한 날은 한 번만)"], 4)
        notes = "\n".join(n["text"] for n in r["notes"])
        self.assertIn("2099-03-07 2번 조퇴증: 수업일이 아닌 날", notes)
        self.assertIn("00:15", notes)
        self.assertIn("발급 취소한 증 1건", notes)
        self.assertIn("종류가 '미정'", notes)
        text = attcheck.text(r)
        self.assertNotIn("가짜", text)                                  # 이름 없음
        self.assertNotIn("가짜 사유", json.dumps(r, ensure_ascii=False))

    def test_cancel_is_reflected_everywhere(self):
        p = self.issue("early", 1, "가짜하나", "2099-03-02")
        self.assertEqual(self.req("GET", "/api/attendance/month?month=2099-03")[1]["totals"]["early_count"], 1)
        self.req("PATCH", f"/api/passes/{p['id']}", {"status": "cancelled"})
        st, report = self.req("GET", "/api/attendance/month?month=2099-03")
        self.assertEqual(report["totals"]["early_count"], 0)
        st, reg = self.req("GET", "/api/attendance/register?month=2099-03")
        self.assertNotIn("2099-03-02", reg["cells"].get("1|가짜하나", {}))
        from desk.telegram import Bot
        self.assertIn("조퇴 0건", Bot(self.env.db, self.env.config, None).month_stats_text(today=date(2099, 3, 20)))
        self.assertTrue(self.check()["ok"])
        # 지운 결석계도 바로 빠짐
        a = self.form("2099-03-16", "2099-03-17")
        self.req("DELETE", f"/api/absences/{a['id']}")
        r = self.check()
        self.assertTrue(r["ok"])
        self.assertEqual(r["counts"]["absences"], 0)

    def test_detects_mismatch(self):
        self.fill()
        real = register.month_report

        def broken(*args, **kwargs):
            out = real(*args, **kwargs)
            out["totals"]["early_count"] += 1          # 통계 셈이 틀렸다고 치면
            return out
        with mock.patch.object(register, "month_report", broken):
            r = self.check()
        self.assertFalse(r["ok"])
        self.assertIn("❌ 조퇴 합계", attcheck.text(r))

    def test_holiday_in_month_is_not_counted(self):
        """빠졌던 시험 1: 학사일정 휴업일이 낀 달 — 통계·출석부·결석계가 모두 그 날을 뺌."""
        schoolcal.save(self.env.db, 2098, [
            {"date": "2099-03-05", "end_date": None, "text": "재량휴업일", "kind": "event", "category": "학사"}], "나이스")
        a = self.form("2099-03-04", "2099-03-06")                     # 수·(목 휴업)·금 → 2일
        self.assertEqual(a["dates"], ["2099-03-04", "2099-03-06"])
        st, report = self.req("GET", "/api/attendance/month?month=2099-03")
        self.assertEqual(report["totals"]["total_absence_days"], 2)
        st, reg = self.req("GET", "/api/attendance/register?month=2099-03")
        self.assertNotIn("2099-03-05", reg["days"])
        self.issue("early", 2, "가짜둘", "2099-03-05")                 # 휴업일 증 → 따로 알림
        r = self.check()
        self.assertTrue(r["ok"])
        self.assertTrue(any("2099-03-05 2번 조퇴증" in n["text"] for n in r["notes"]))

    def test_form_across_months(self):
        """빠졌던 시험 2: 두 달에 걸친 결석계 — 결석계 탭은 총 일수, 통계는 그 달 몫만."""
        a = self.form("2099-03-30", "2099-04-02")                     # 월·화 | 수·목
        self.assertEqual(len(a["dates"]), 4)
        for month, days in (("2099-03", 2), ("2099-04", 2)):
            st, report = self.req("GET", f"/api/attendance/month?month={month}")
            self.assertEqual(report["totals"]["total_absence_days"], days)
            self.assertEqual(report["totals"]["absence_forms"], 1)
            r = self.check(month)
            self.assertTrue(r["ok"])
            self.assertTrue(any("총 4일" in n["text"] and "2일" in n["text"] for n in r["notes"]), r["notes"])

    def test_tool_reads_real_db_file_without_changing_it(self):
        self.fill()
        root = Path(tempfile.mkdtemp())
        try:
            (root / "data").mkdir()
            shutil.copy(self.env.config.data_dir / "desk.db", root / "data" / "desk.db")
            before = (root / "data" / "desk.db").read_bytes()
            from tools import attendance_check
            out = io.StringIO()
            with mock.patch.object(attendance_check, "ROOT", root), redirect_stdout(out):
                code = attendance_check.main(["x", "2099-03"])
            self.assertEqual(code, 0, out.getvalue())
            self.assertIn("모두 맞음", out.getvalue())
            self.assertNotIn("가짜", out.getvalue())
            self.assertEqual((root / "data" / "desk.db").read_bytes(), before)
        finally:
            shutil.rmtree(root)

    def test_notes_open_records_and_fix_absent_marks(self):
        """맞지 않는 것 고치기: 항목마다 그 증·결석계를 여는 단추, 결석인 날 남은 기록은 [정리하기]."""
        sat = self.issue("early", 2, "가짜둘", "2099-03-07")
        self.mark("2099-03-16", "late")
        self.form("2099-03-16", "2099-03-16")                        # 지각 기록이 있는 날을 결석계로 → 기록이 남음
        r = self.check()
        sat_note = next(n for n in r["notes"] if "2099-03-07" in n["text"])
        self.assertEqual(sat_note["open"], [{"kind": "pass", "id": sat["id"], "label": f"조퇴증 {sat['serial']} 열기"}])
        fix_note = next(n for n in r["notes"] if n["fix"])
        self.assertEqual(fix_note["fix"], "absent_marks")
        st, res = self.req("POST", "/api/attendance/check/fix", {"month": "2099-03", "fix": "absent_marks"})
        self.assertEqual((st, res["removed"]), (200, 1))
        self.assertFalse(any(n["fix"] for n in self.check()["notes"]))
        st, _ = self.req("POST", "/api/attendance/check/fix", {"month": "2099-03", "fix": "아무거나"})
        self.assertEqual(st, 400)
