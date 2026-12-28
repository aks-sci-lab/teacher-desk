"""출석부 ↔ 결석계 연동, 지각·조퇴·결과 (0.5.95, 가짜 자료).

2099-03-02(월)~03-06(금), 03-09(월)~ 로 주말 건너뛰기를 시험한다.
"""
from desk import register
from tests.test_classroom_api import ApiBase

TYPES = ("질병", "출석인정", "기타", "미인정", "미정")


class RegisterTests(ApiBase):
    def setUp(self):
        super().setUp()
        self.env.db.replace_students([{"number": 1, "name": "가짜하나"}, {"number": 2, "name": "가짜둘"}])

    def set(self, day, kind, number=1, name="가짜하나", **extra):
        return self.req("POST", "/api/attendance/register",
                        {"student_number": number, "student_name": name, "date": day, "kind": kind, **extra})

    def absences(self, number=1):
        return self.env.db.query("SELECT * FROM absences WHERE student_number = ? ORDER BY start_date", (number,))

    def stats(self, month="2099-03"):
        st, report = self.req("GET", f"/api/attendance/month?month={month}")
        self.assertEqual(st, 200, report)
        for row in report["rows"]:            # 표 숫자 = 숫자를 누르면 나오는 목록 건수
            for metric in ("absence_forms", "early_count", "out_count", "late_count", "result_count"):
                self.assertEqual(row[metric], len(row["details"][metric]), (row["student_name"], metric))
            for kind in TYPES:
                self.assertEqual(row["absence_days"][kind],
                                 sum(d["kind"] == kind for d in row["details"]["absence_days"]))
        for metric in ("absence_forms", "early_count", "out_count", "late_count", "result_count"):
            self.assertEqual(report["totals"][metric], sum(r[metric] for r in report["rows"]))
        return report

    def test_form_without_number_sits_in_that_students_row(self):
        self.req("POST", "/api/passes", {"kind": "early", "student_name": "가짜둘", "date": "2099-03-03", "time_out": "11:30"})
        r = self.req("GET", "/api/attendance/register?month=2099-03")[1]
        self.assertEqual([s["student_number"] for s in r["students"]], [1, 2])
        self.assertEqual(r["cells"]["2|가짜둘"]["2099-03-03"][0]["kind"], "early")

    def test_absent_checks_make_one_draft_across_weekend(self):
        for day in ("2099-03-05", "2099-03-06", "2099-03-09"):        # 목·금·(주말)·월
            self.assertEqual(self.set(day, "absent")[0], 200)
        rows = self.absences()
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0]["start_date"], rows[0]["end_date"], rows[0]["status"], rows[0]["absence_type"]),
                         ("2099-03-05", "2099-03-09", "draft", "미정"))
        st, err = self.set("2099-03-07", "absent")                     # 토요일
        self.assertEqual(st, 400)
        # 가운데 날(금)을 풀면 둘로 나뉨, 끝날을 풀면 줄어듦, 다 풀면 초안이 없어짐
        self.assertEqual(self.set("2099-03-06", "clear")[0], 200)
        self.assertEqual([(r["start_date"], r["end_date"]) for r in self.absences()],
                         [("2099-03-05", "2099-03-05"), ("2099-03-09", "2099-03-09")])
        self.set("2099-03-05", "clear")
        self.set("2099-03-09", "clear")
        self.assertEqual(self.absences(), [])

    def test_fill_in_bridges_two_drafts_and_type(self):
        self.set("2099-03-02", "absent", type="질병")
        self.set("2099-03-04", "absent")
        self.set("2099-03-03", "absent")                               # 사이를 채우면 하나로
        rows = self.absences()
        self.assertEqual([(r["start_date"], r["end_date"], r["absence_type"]) for r in rows],
                         [("2099-03-02", "2099-03-04", "질병")])
        report = self.stats()
        one = next(r for r in report["rows"] if r["student_number"] == 1)
        self.assertEqual((one["absence_forms"], one["absence_days"]["질병"]), (1, 3))

    def test_fill_in_does_not_merge_drafts_of_different_kinds(self):
        """코드 분석 리포트: 질병 초안과 출석인정 초안 사이를 '미정'으로 채우면 둘이 출석인정 하나로 합쳐져 질병 날이 바뀜."""
        self.set("2099-03-02", "absent", type="질병")
        self.set("2099-03-04", "absent", type="출석인정")
        self.set("2099-03-03", "absent")                               # 종류를 고르지 않고 사이를 채움
        self.assertEqual([(r["start_date"], r["end_date"], r["absence_type"]) for r in self.absences()],
                         [("2099-03-02", "2099-03-03", "질병"), ("2099-03-04", "2099-03-04", "출석인정")])
        days = self.stats()["rows"][0]["absence_days"]
        self.assertEqual((days["질병"], days["출석인정"]), (2, 1))

    def spans(self):
        return [(r["start_date"][-2:], r["end_date"][-2:], r["absence_type"], r["status"]) for r in self.absences()]

    def three_days(self, **form):
        for day in ("2099-03-04", "2099-03-05", "2099-03-06"):
            self.set(day, "absent", type="질병")
        self.assertEqual(self.spans(), [("04", "06", "질병", "draft")])
        if form:
            self.assertEqual(self.req("PATCH", f"/api/absences/{self.absences()[0]['id']}", form)[0], 200)

    def test_changing_kind_moves_only_the_pressed_day(self):
        """사흘 이어진 질병 결석에서 하루만 인정으로 바꾸면 사흘이 모두 바뀌던 고장 (12-24)."""
        want = {"04": [("04", "04", "출석인정", "draft"), ("05", "06", "질병", "draft")],
                "05": [("04", "04", "질병", "draft"), ("05", "05", "출석인정", "draft"), ("06", "06", "질병", "draft")],
                "06": [("04", "05", "질병", "draft"), ("06", "06", "출석인정", "draft")]}
        for day, spans in want.items():
            with self.subTest(day=day):
                self.env.db.execute("DELETE FROM absences")
                self.three_days()
                st, r = self.set(f"2099-03-{day}", "absent", type="출석인정")
                self.assertEqual(st, 200)
                self.assertIn(f"3/{int(day)} 하루만", r["message"])
                self.assertEqual(self.spans(), spans)
                self.set(f"2099-03-{day}", "absent", type="질병")            # 되돌리면 다시 한 장
                self.assertEqual(self.spans(), [("04", "06", "질병", "draft")])

    def test_changing_kind_of_a_done_form_asks_and_keeps_the_rest(self):
        self.three_days(reason="감기", guardian_name="가짜보호자")
        st, err = self.set("2099-03-05", "absent", type="출석인정")
        self.assertEqual(st, 409)
        self.assertIn("3/5 하루만", err["error"])
        self.assertEqual(self.spans(), [("04", "06", "질병", "done")])
        self.assertEqual(self.set("2099-03-05", "absent", type="출석인정", force=True)[0], 200)
        self.assertEqual(self.spans(), [("04", "04", "질병", "done"), ("05", "05", "출석인정", "draft"),
                                        ("06", "06", "질병", "done")])
        self.assertEqual({(r["reason"], r["guardian_name"]) for r in self.absences()}, {("감기", "가짜보호자")})

    def test_late_or_clear_in_the_middle_keeps_other_days(self):
        for kind in ("late", "early", "clear"):
            with self.subTest(kind=kind):
                self.env.db.execute("DELETE FROM absences")
                self.three_days()
                self.assertEqual(self.set("2099-03-05", kind)[0], 200)
                self.assertEqual(self.spans(), [("04", "04", "질병", "draft"), ("06", "06", "질병", "draft")])

    def test_choosing_a_kind_does_not_change_undecided_neighbours(self):
        self.set("2099-03-04", "absent")
        self.set("2099-03-05", "absent")
        self.set("2099-03-06", "absent", type="출석인정")
        self.assertEqual(self.spans(), [("04", "05", "미정", "draft"), ("06", "06", "출석인정", "draft")])

    def test_drafts_with_different_writing_are_not_joined_or_deleted_silently(self):
        self.set("2099-03-04", "absent")
        self.set("2099-03-06", "absent")
        first, second = self.absences()
        for row, text in ((first, "가짜 사유 하나"), (second, "가짜 사유 둘")):
            self.req("PATCH", f"/api/absences/{row['id']}", {"reason": text})
        self.set("2099-03-05", "absent")
        self.assertEqual([(r["start_date"][-2:], r["end_date"][-2:], r["reason"]) for r in self.absences()],
                         [("04", "05", "가짜 사유 하나"), ("06", "06", "가짜 사유 둘")])
        st, err = self.set("2099-03-06", "late")                       # 글을 써 둔 마지막 하루 → 먼저 물음
        self.assertEqual(st, 409)
        self.assertIn("지웁니다", err["error"])
        self.assertEqual(len(self.absences()), 2)

    def test_pass_on_the_day_stays_when_kind_changes(self):
        self.three_days()
        self.req("POST", "/api/passes", {"kind": "early", "student_name": "가짜하나", "student_number": 1,
                                         "date": "2099-03-06", "time_out": "13:00"})
        n = len(self.env.db.query("SELECT id FROM passes"))
        self.assertEqual(n, 1)
        self.set("2099-03-06", "absent", type="출석인정")
        self.set("2099-03-06", "clear")
        self.assertEqual(len(self.env.db.query("SELECT id FROM passes WHERE status != 'cancelled'")), n)
        self.assertEqual(self.spans(), [("04", "05", "질병", "draft")])

    def test_absence_form_shows_on_register_and_delete_clears(self):
        st, a = self.req("POST", "/api/absences", {"student_name": "가짜둘", "student_number": 2,
                                                   "start_date": "2099-03-06", "end_date": "2099-03-09",
                                                   "absence_type": "출석인정", "reason": "가짜 사유"})
        self.assertEqual(st, 200, a)
        st, reg = self.req("GET", "/api/attendance/register?month=2099-03")
        cells = reg["cells"]["2|가짜둘"]
        self.assertEqual(sorted(cells), ["2099-03-06", "2099-03-09"])  # 주말은 칸이 없음
        self.assertEqual(cells["2099-03-06"][0]["type"], "출석인정")
        self.assertFalse(cells["2099-03-06"][0]["draft"])
        # 작성 완료 결석계는 출석부에서 풀 때 확인을 받음
        st, err = self.set("2099-03-06", "clear", number=2, name="가짜둘")
        self.assertEqual(st, 409)
        self.assertEqual(len(self.absences(2)), 1)
        self.assertEqual(self.set("2099-03-06", "clear", number=2, name="가짜둘", force=True)[0], 200)
        self.assertEqual([(r["start_date"], r["end_date"]) for r in self.absences(2)], [("2099-03-09", "2099-03-09")])
        # 인쇄한 초안도 보호 / 결석계를 지우면 출석부 결석도 없어짐
        self.req("DELETE", f"/api/absences/{a['id']}")
        st, reg = self.req("GET", "/api/attendance/register?month=2099-03")
        self.assertNotIn("2|가짜둘", reg["cells"])

    def test_printed_or_done_draft_not_merged_or_cleared(self):
        self.set("2099-03-02", "absent")
        draft = self.absences()[0]
        self.req("POST", f"/api/absences/{draft['id']}/printed", {})
        self.assertEqual(self.set("2099-03-02", "clear")[0], 409)
        self.set("2099-03-03", "absent")                               # 인쇄한 것은 늘리지 않고 새 초안
        self.assertEqual(len(self.absences()), 2)
        # 초안을 양식으로 채워 저장하면 작성 완료
        st, saved = self.req("PATCH", f"/api/absences/{self.absences()[1]['id']}",
                             {"absence_type": "질병", "reason": "가짜 사유"})
        self.assertEqual(self.env.db.one("SELECT status FROM absences WHERE id = ?", (saved["id"],))["status"], "done")

    def test_late_early_result_and_stats(self):
        self.assertEqual(self.set("2099-03-02", "late", type="질병", note="병원")[0], 200)
        self.assertEqual(self.set("2099-03-03", "result", type="미인정", periods="3,4")[0], 200)
        self.assertEqual(self.set("2099-03-04", "early", type="기타")[0], 200)   # 증 없음
        st, p = self.req("POST", "/api/passes", {"kind": "early", "student_name": "가짜하나", "student_number": 1,
                                                 "date": "2099-03-05", "time_out": "13:00"})
        self.set("2099-03-05", "early", type="질병")                   # 증이 있는 날의 체크는 두 번 세지 않음
        st, reg = self.req("GET", "/api/attendance/register?month=2099-03")
        cells = reg["cells"]["1|가짜하나"]
        self.assertTrue(next(e for e in cells["2099-03-04"] if e["kind"] == "early")["no_pass"])
        self.assertEqual({e["src"] for e in cells["2099-03-05"]}, {"pass", "mark"})
        report = self.stats()
        one = next(r for r in report["rows"] if r["student_number"] == 1)
        self.assertEqual((one["late_count"], one["result_count"], one["early_count"]), (1, 1, 2))
        self.assertIn("3,4교시", one["details"]["result_count"][0]["time"])
        # 결석으로 바꾸면 그 날의 지각 기록은 지워짐 (결석이 우선)
        self.set("2099-03-02", "absent")
        self.assertEqual(self.stats()["totals"]["late_count"], 0)
        # 결석인 날에 지각을 체크하면 결석을 풂 (초안이므로 확인 없이)
        self.set("2099-03-02", "late")
        self.assertEqual(self.absences(), [])
        # 초안 결석은 '미정' 칸으로 셈
        self.set("2099-03-10", "absent")
        self.assertEqual(self.stats()["totals"]["absence_days"]["미정"], 1)

    def test_stats_split_and_off_day_pass(self):
        """0.6.18 '통계도 안맞아': 월별 통계 조퇴 = 조퇴증 + 증 없이 체크, 주말 증은 출석부 위에 따로, 텔레그램도 같은 셈."""
        self.set("2099-03-04", "early", type="기타")                   # 증 없이 체크
        self.set("2099-03-03", "late")
        for day in ("2099-03-05", "2099-03-07"):                       # 목요일, 토요일
            st, _ = self.req("POST", "/api/passes", {"kind": "early", "student_name": "가짜하나", "student_number": 1,
                                                     "date": day, "time_out": "12:00"})
            self.assertEqual(st, 200)
        t = self.stats()["totals"]
        self.assertEqual((t["early_count"], t["early_pass"], t["early_mark"], t["off_day_passes"]), (3, 2, 1, 1))
        st, reg = self.req("GET", "/api/attendance/register?month=2099-03")
        self.assertEqual([(o["date"], o["kind"]) for o in reg["off_day"]], [("2099-03-07", "early")])
        from datetime import date
        from desk.telegram import Bot
        text = Bot(self.env.db, self.env.config, None).month_stats_text(today=date(2099, 3, 20))
        self.assertIn("조퇴 3건(증 없이 체크 1건 포함)", text)
        self.assertIn("지각 1건", text)
        self.assertNotIn("가짜하나", text)

    def undo(self, answer):
        return self.req("POST", "/api/undo", {"undo": answer[1]["undo"]})

    def saved(self):
        return [self.env.db.query(f"SELECT * FROM {t} ORDER BY id") for t in ("absences", "attendance_marks")]

    def test_undo_brings_back_everything_as_it_was(self):
        """[되돌리기]: 합쳐진 결석계·써 둔 사유·지워진 지각 메모까지 바꾸기 전 그대로 (12-25)."""
        self.set("2099-03-02", "absent", type="질병")
        self.set("2099-03-04", "absent", type="질병")
        self.env.db.execute("UPDATE absences SET reason = '가짜 사유' WHERE start_date = '2099-03-02'")
        self.set("2099-03-03", "late", type="기타", note="버스 지연")
        self.set("2099-03-03", "absent", number=2, name="가짜둘")          # 다른 학생 것은 안 건드림
        before = self.saved()
        for change in ({"kind": "absent", "type": "질병"}, {"kind": "clear"}, {"kind": "late", "type": "질병", "type_only": True},
                       {"kind": "result", "periods": "3,4"}):
            got = self.set("2099-03-03", **change)
            self.assertEqual(got[0], 200, got)
            self.assertNotEqual(self.saved(), before, change)
            self.assertEqual(self.undo(got)[0], 200)
            self.assertEqual(self.saved(), before, change)
        gone = self.set("2099-03-02", "clear", force=True)                   # 사유를 써 둔 결석계를 지워도 살아남
        self.assertEqual(self.undo(gone)[0], 200)
        self.assertEqual(self.saved(), before)
        self.assertEqual(self.undo(gone)[0], 404)                            # 한 번만

    def test_text_only_keeps_what_was_not_sent(self):
        """교시를 저장하는 사이에 쓴 메모: 보낸 글만 바뀌고 종류·교시는 그대로 (12-28)."""
        self.set("2099-03-02", "result", type="질병")
        self.set("2099-03-02", "result", periods="3,4", text_only=True)
        saved = self.set("2099-03-02", "result", note="가짜 메모", text_only=True)
        row = lambda: {k: self.saved()[1][0][k] for k in ("mark_type", "periods", "note")}
        self.assertEqual(row(), {"mark_type": "질병", "periods": "3,4", "note": "가짜 메모"})
        self.set("2099-03-02", "result", periods="", text_only=True)
        self.assertEqual(row(), {"mark_type": "질병", "periods": None, "note": "가짜 메모"})
        self.assertEqual(self.undo(saved)[0], 409)                           # 그 뒤에 또 바꿨으면 안 덮음
        for kind in ("late", "absent", "clear"):                             # 체크한 적 없는 출결에는 글을 못 붙임
            self.assertEqual(self.set("2099-03-02", kind, note="가짜", text_only=True)[0], 400)

    def test_late_and_early_periods(self):
        """지각은 '그 교시까지', 조퇴는 '그 교시부터' — 출석부에서 고르고 통계 자세히에도 같은 말로."""
        self.set("2099-03-02", "late", type="질병")
        self.assertEqual(self.set("2099-03-02", "late", periods="2", text_only=True)[0], 200)
        self.set("2099-03-03", "early", type="질병")
        self.set("2099-03-03", "early", periods="5", text_only=True)
        self.set("2099-03-04", "late")
        self.set("2099-03-04", "late", periods="조회", text_only=True)
        details = self.stats()["rows"][0]["details"]
        self.assertEqual([d["time"] for d in details["late_count"]], ["2교시까지", "조회"])
        self.assertEqual([d["time"] for d in details["early_count"]], ["5교시부터"])
        for kind, text, want in (("result", "3,4", "3,4교시"), ("early", "3,4", "3,4교시"), ("late", "2교시", "2교시까지"),
                                 ("late", "", None), ("early", None, None)):
            self.assertEqual(register.period_text(kind, text), want)

    def test_undo_does_not_overwrite_a_later_change(self):
        first = self.set("2099-03-02", "late")
        self.set("2099-03-02", "late", type="질병", type_only=True)
        now = self.saved()
        st, err = self.undo(first)
        self.assertEqual(st, 409, err)
        self.assertEqual(self.saved(), now)
        same = self.set("2099-03-02", "late", type="질병", type_only=True)   # 바뀐 것이 없으면 되돌릴 것도 없음
        self.assertIsNone(same[1]["undo"])

    def test_state_signal_changes(self):
        sig = lambda: self.req("GET", "/api/state")[1]["counts"]["passes"]
        before = sig()
        self.set("2099-03-02", "late")
        self.assertNotEqual(sig(), before)

    def test_state_signal_changes_when_the_last_absence_is_deleted(self):
        sig = lambda: self.req("GET", "/api/state")[1]["counts"]["absences"]
        self.set("2099-03-02", "absent")
        self.set("2099-03-09", "absent")
        last = self.absences()[-1]["id"]
        before = sig()
        self.assertEqual(self.req("DELETE", f"/api/absences/{last}")[0], 200)
        self.assertNotEqual(sig(), before)      # 마지막 번호 -1, 변경 번호 +1 이 서로 지워지지 않아야 화면이 새로 고침

    def test_unit_neighbor(self):
        from datetime import date
        self.assertEqual(register._neighbor_school_day(self.env.db, date(2099, 3, 9), -1), date(2099, 3, 6))

    # ---- 0.6.22: 출석부 초안과 같은 날 결석계를 새로 쓰면 통계가 두 배가 되던 것 ----
    def write_form(self, start, end, kind="질병", number=1, name="가짜하나"):
        st, saved = self.req("POST", "/api/absences", {
            "student_number": number, "student_name": name, "start_date": start, "end_date": end,
            "absence_type": kind, "reason": "가짜 사유"})
        self.assertEqual(st, 200, saved)
        return saved

    def test_new_form_absorbs_register_drafts(self):
        for day in ("2099-03-04", "2099-03-05", "2099-03-06", "2099-03-09", "2099-03-10"):
            self.set(day, "absent")
        self.write_form("2099-03-05", "2099-03-06")          # 가운데 이틀만 결석계로
        rows = self.absences()
        self.assertEqual([(r["start_date"], r["end_date"], r["status"]) for r in rows],
                         [("2099-03-04", "2099-03-04", "draft"), ("2099-03-05", "2099-03-06", "done"),
                          ("2099-03-09", "2099-03-10", "draft")])
        report = self.stats()
        row = next(r for r in report["rows"] if r["student_name"] == "가짜하나")
        self.assertEqual((row["total_absence_days"], row["absence_days"]["질병"], row["absence_days"]["미정"]), (5, 2, 3))
        self.assertEqual(report["totals"]["overlap_days"], 0)
        _, reg = self.req("GET", "/api/attendance/register?month=2099-03")
        cells = reg["cells"]["1|가짜하나"]
        self.assertTrue(all(len(cells[d]) == 1 for d in cells))

    def test_overlap_already_saved_counts_once_and_is_cleaned(self):
        from desk import absence
        from desk.server import App
        for day in ("2099-03-05", "2099-03-06"):
            self.set(day, "absent")
        absence.save(self.env.db, {"student_number": 1, "student_name": "가짜하나", "start_date": "2099-03-05",
                                   "end_date": "2099-03-06", "absence_type": "질병", "reason": "가짜",
                                   "guardian_name": "", "note": "", "status": "done"})   # 예전 판처럼 겹쳐 저장
        row = next(r for r in self.stats()["rows"] if r["student_name"] == "가짜하나")
        self.assertEqual((row["total_absence_days"], row["absence_forms"], row["absence_days"]["질병"]), (2, 1, 2))
        App(self.env.db, self.env.config, self.env.collector, self.app.bot)        # 앱을 켤 때 정리
        self.assertEqual([r["status"] for r in self.absences()], ["done"])

    def test_two_done_forms_overlap_counted_once(self):
        self.write_form("2099-03-05", "2099-03-06")
        self.write_form("2099-03-06", "2099-03-09", "기타")
        report = self.stats()
        row = next(r for r in report["rows"] if r["student_name"] == "가짜하나")
        self.assertEqual((row["total_absence_days"], row["absence_days"]["질병"], row["absence_days"]["기타"]), (3, 2, 1))
        self.assertEqual(report["totals"]["overlap_days"], 1)
