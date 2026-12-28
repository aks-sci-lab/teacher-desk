"""평가 첫 화면 한눈에 보기(2026-12-11, desk/evaldash.py): 수행평가 반별 진행·결시자. 가짜 이름만."""

import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

from desk import evaldash, evalplan, evalrun, evalterm, examstore
from desk.db import DB

NOW = "2026-12-10T09:00:00"


class BoardTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.db = DB(self.dir / "desk.db")
        sub = evalplan.save_subject(self.db, None, {"name": "통합과학", "grade": "1학년", "classes": "1~3반"})
        self.plan = evalplan.get_plan(self.db, sub["id"], 2026, 2)
        add = lambda **b: evalplan.add_area(self.db, self.plan["id"], b)   # noqa: E731
        add(kind="written", label="지필 1차", ratio=30)
        add(kind="perf", label="수행 A", title="탐구 보고서", ratio=20)
        add(kind="perf", label="수행 B", title="발표", ratio=20, owner="other", teacher="이하늘")
        self.area = [a for a in evalplan.areas(self.db, self.plan["id"]) if a["label"] == "수행 A"][0]["id"]

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def board(self):
        return evaldash.board(self.db, 2026, 2, today=date(2026, 12, 10))

    def test_only_my_perf_areas_with_dates(self):
        evalrun.set_run(self.db, self.area, "1-1", "2026-12-11", "", "2", "teacher")
        evalrun.set_run(self.db, self.area, "1-2", "2026-12-20", "", "", "teacher")
        b = self.board()
        self.assertEqual([c["label"] for c in b["cards"]], ["수행 A"])   # 지필·공동 교사 몫은 뺌
        rows = {r["cls"]: r for r in b["cards"][0]["rows"]}
        self.assertEqual(list(rows), ["1-1", "1-2", "1-3"])
        self.assertEqual((rows["1-1"]["state"], rows["1-1"]["label"]), ("soon", "12/11"))
        self.assertEqual(rows["1-2"]["state"], "plan")
        self.assertEqual(rows["1-3"]["state"], "none")
        self.assertEqual(b["cards"][0]["head"], "1-1 12/11 2교시")
        self.assertEqual(b["counts"]["week"], 1)

    def test_subject_without_cards_is_todo(self):
        # 과목만 만들고 이 학기 계획서(내 수행평가 줄)가 없으면 브리핑에 '평가계획서 쓰기' 줄로 (12-22)
        new = evalplan.save_subject(self.db, None, {"name": "지구과학", "grade": "2학년", "classes": "1~2반"})
        evalterm.join(self.db, new["id"], 2026, 2)   # 과목 더하기 API 가 고른 학기에 넣음
        b = self.board()
        self.assertEqual([t["name"] for t in b["todo"]], ["지구과학"])
        self.assertEqual(b["todo"][0]["id"], new["id"])
        nxt = evaldash.board(self.db, 2027, 1, today=date(2027, 3, 2))   # 다른 학기엔 없고 '이어 쓰기' 칩으로 (12-22 학기 구분)
        self.assertEqual((nxt["todo"], [o["name"] for o in nxt["others"]]), ([], ["통합과학", "지구과학"]))
        self.assertEqual(nxt["others"][0]["last"], "2026 2학기")

    def test_plan_when_fills_class_without_date(self):
        """12-15 전체 점검 고-4: 계획서 시기 '12/11' 은 반 날짜가 빈 반의 예정으로, 반 날짜가 있으면 그것이 이김."""
        a = evalplan.get_area(self.db, self.area)
        evalplan.save_area(self.db, self.area, {**a, "when_text": "12/11"})
        evalrun.set_run(self.db, self.area, "1-2", "2026-12-20", "", "", "teacher")
        b = self.board()
        rows = {r["cls"]: r for r in b["cards"][0]["rows"]}
        self.assertEqual((rows["1-1"]["state"], rows["1-1"]["label"], rows["1-1"]["planned"]), ("soon", "12/11", "2026-12-11"))
        self.assertTrue(rows["1-1"].get("from_plan"))
        self.assertEqual(rows["1-2"]["label"], "12/20")
        self.assertEqual(b["counts"]["empty"], 2)   # 계획서 시기만 있는 1-1·1-3 은 반 날짜를 아직 안 정한 반 (12-28)
        self.assertEqual(b["counts"]["week"], 2)   # 1-1·1-3

    def test_draft_carries_linked_grading_ws(self):
        """12-15 어색 1: 평가 하나를 열면 이어 둔 채점 평가 번호가 같이 와서 ④ 채점이 그 평가로 바로 감."""
        from desk import evalwb
        d = evalwb.create_draft(self.db, "탐구 보고서", area_id=self.area)
        self.assertEqual(evalwb.get_draft(self.db, d["id"])["ws"], "")
        evaldash.link(self.db, self.area, "ws-abc")
        self.assertEqual(evalwb.get_draft(self.db, d["id"])["ws"], "ws-abc")

    def test_paper_class_name_and_missing_students(self):
        """점검 65·67: 스캔 파일 이름이 학급 이름이 된 옛 채점도 그 반으로, 다 채점한 반의 답안지 없는 학생은 결시 확인으로."""
        page = lambda no, **k: {"cls": "1학년 1반 중화 반응 스캔", "stu": {"id": f"101{no:02d}"}, "res": {"q1": {"score": 3}}, **k}   # noqa: E731
        put = lambda pages: examstore.apply(self.db, self.dir, "essay-grader-ws", "k",   # noqa: E731
                                            [{"op": "put", "key": "S:w1", "value": {"qs": [{"id": "q1"}], "pages": pages}}])
        roster = [{"no": 1, "name": "김가온"}, {"no": 2, "name": "이하늘"}, {"no": 3, "name": "박나래"}]
        with mock.patch.object(evaldash.evalroster, "for_class", lambda db, c, cls, year=None: roster if cls == "1-1" else []):
            put([page(1), page(3)])
            g = evaldash._grading(self.db, "w1", 1, {})
            self.assertEqual((list(g), g["1-1"]["done"], g["1-1"]["total"], g["1-1"]["absent"]), (["1-1"], 3, 3, [("r:1-1:2", 2, "이하늘")]))
            put([page(1), page(3, res={})])   # 아직 채점 중이면 결시로 보지 않음
            self.assertEqual(evaldash._grading(self.db, "w1", 1, {})["1-1"]["absent"], [])
            put([page(1), page(3, stu=None)])   # 누구 것인지 모르는 답안지가 있음
            self.assertEqual(evaldash._grading(self.db, "w1", 1, {})["1-1"]["absent"], [])

    def test_unlink_stops_auto_link(self):
        """점검 54: 태블릿 답으로 저절로 이어진 채점 평가도 [잇기 끊기]로 끊김."""
        evals = [{"id": "w9", "draft": 7, "area": self.area}]
        self.assertEqual(evaldash.evalexport.linked_ws(self.db, self.area, [7], evals), "w9")
        evaldash.link(self.db, self.area, "")
        self.assertEqual(evaldash.evalexport.linked_ws(self.db, self.area, [7], evals), "")
        evaldash.link(self.db, self.area, "w9")
        self.assertEqual(evaldash.evalexport.linked_ws(self.db, self.area, [7], evals), "w9")

    def test_plan_week_counts_as_this_week(self):
        """점검 71·2: '12월 4주'는 그 주, '12/17(목)'은 그 날."""
        self.assertEqual(evaldash.plan_week("12월 4주", 2026), ("2026-12-21", "2026-12-27"))
        self.assertEqual(evaldash.plan_week("8월 1주", 2026), ("2026-08-03", "2026-08-09"))   # 8/1 이 토요일
        self.assertIsNone(evaldash.plan_week("12월", 2026))
        self.assertEqual(evaldash.plan_day("12/17(목)", 2026), "2026-12-17")

    def test_loose_evals_are_listed(self):
        """점검 116: 계획서 없이 만든 평가도 브리핑에."""
        from desk import evalwb
        d = evalwb.create_draft(self.db, "혼자 만든 평가")
        self.assertEqual(self.board()["loose"], [{"id": d["id"], "title": "혼자 만든 평가"}])

    def test_plan_day_shapes(self):
        f = evaldash.plan_day
        self.assertEqual(f("12/17", 2026), "2026-12-17")
        self.assertEqual(f("12월 17일", 2026), "2026-12-17")
        self.assertEqual(f("2/3", 2026), "2027-02-03")   # 학년도 2026 의 2월은 2027년
        self.assertEqual(f("2026.12.17", 2026), "2026-12-17")
        for vague in ("12월", "12월 3주", "11~12월", "", "13/40"):
            self.assertEqual(f(vague, 2026), "")

    def test_vague_plan_when_is_plan_not_empty(self):
        a = evalplan.get_area(self.db, self.area)
        evalplan.save_area(self.db, self.area, {**a, "when_text": "12월 3주"})
        rows = self.board()["cards"][0]["rows"]
        self.assertEqual({(r["state"], r["label"]) for r in rows}, {("plan", "12월 3주")})

    def test_grading_progress_and_absent_from_exam_app(self):
        pages = [{"cls": "1반", "stu": {"name": "김가온"}, "res": {"q1": {"score": 3}}},
                 {"pid": "h", "cls": "1반", "stu": {"name": "이하늘"}, "absent": True},
                 {"cls": "1반", "stu": {"name": "박나래"}, "res": {}},
                 {"cls": "2반", "stu": {"name": "최다온"}, "res": {"q1": {"score": 2}}},
                 {"cls": "2반", "skip": True}]
        examstore.apply(self.db, self.dir, "essay-grader-ws", "k",
                        [{"op": "put", "key": "S:w1", "value": {"qs": [{"id": "q1"}], "pages": pages}}])
        evaldash.link(self.db, self.area, "w1")
        rows = {r["cls"]: r for r in self.board()["cards"][0]["rows"]}
        self.assertEqual((rows["1-1"]["count"], rows["1-1"]["total"], rows["1-1"]["state"]), (1, 2, "now"))   # 결시는 채점 수에 안 넣음(점검 29)
        self.assertEqual(rows["1-1"]["absent"], [{"who": "p:h", "no": 2, "name": "이하늘", "status": "", "retake": ""}])
        self.assertEqual((rows["1-2"]["count"], rows["1-2"]["total"], rows["1-2"]["label"]), (1, 1, "✓ 끝"))
        self.assertEqual(self.board()["counts"]["absent"], 1)
        evaldash.set_absence(self.db, self.area, "p:h", "1-1", 2, "재응시", "2026-12-16")
        a = {r["cls"]: r for r in self.board()["cards"][0]["rows"]}["1-1"]["absent"][0]
        self.assertEqual((a["status"], a["retake"]), ("재응시", "2026-12-16"))
        self.assertEqual(self.board()["counts"]["absent"], 0)
        evaldash.set_absence(self.db, self.area, "p:h", "1-1", 2, "")
        self.assertEqual(self.board()["counts"]["absent"], 1)
        with self.assertRaises(evaldash.DashError):
            evaldash.set_absence(self.db, self.area, "p:h", "1-1", 2, "몰라")
        with self.assertRaises(evaldash.DashError):
            evaldash.link(self.db, self.area, "../x")

    def _put(self, pages):
        examstore.apply(self.db, self.dir, "essay-grader-ws", "k",
                        [{"op": "put", "key": "S:w1", "value": {"qs": [{"id": "q1"}], "pages": pages}}])
        return {r["cls"]: r for r in self.board()["cards"][0]["rows"]}["1-1"]

    def test_absence_stays_with_student_when_earlier_page_is_skipped(self):
        """앞 답안지를 빼도 결시 '인정'이 다음 학생에게 가지 않음(12-24)."""
        pages = [{"pid": "a", "cls": "1반", "stu": {"name": "김가온"}, "res": {}},
                 {"pid": "b", "cls": "1반", "stu": {"name": "이하늘"}, "absent": True},
                 {"pid": "c", "cls": "1반", "stu": {"name": "박나래"}, "absent": True}]
        evaldash.link(self.db, self.area, "w1")
        self._put(pages)
        evaldash.set_absence(self.db, self.area, "p:b", "1-1", 2, "인정")
        row = self._put([{**pages[0], "skip": True}, *pages[1:]])
        self.assertEqual([(a["name"], a["status"]) for a in row["absent"]], [("이하늘", "인정"), ("박나래", "")])
        self.assertEqual(row["lost"], [])
        self.assertEqual(self._put([pages[0], {**pages[1], "skip": True}, pages[2]])["lost"], [])   # 뺀 학생의 표시는 남아 있음
        self.assertEqual(self._put(pages)["absent"][0]["status"], "인정")
        row = self._put([pages[0], pages[2]])   # 답안지를 지움 → 다른 학생에게 안 붙고 물어봄
        self.assertEqual((row["absent"][0]["status"], [m["who"] for m in row["lost"]]), ("", ["p:b"]))

    def test_old_order_marks_are_asked_not_guessed(self):
        self.db.execute("INSERT INTO eval_absence (area_id, cls, no, status, retake, updated_at) VALUES (?, '1-1', 2, '재응시', '2026-12-16', 'x')", (self.area,))
        evaldash.link(self.db, self.area, "w1")
        pages = [{"pid": "a", "cls": "1반", "stu": {"id": "10104", "name": "김가온"}, "res": {}},
                 {"pid": "b", "cls": "1반", "stu": {"id": "10105", "name": "이하늘"}, "absent": True}]
        row = self._put(pages)
        self.assertEqual((row["absent"][0]["no"], row["absent"][0]["status"]), (5, ""))   # 번호는 학번에서
        self.assertEqual(row["lost"], [{"no": 2, "status": "재응시", "retake": "2026-12-16"}])
        evaldash.settle_absence(self.db, self.area, "1-1", {"no": 2}, "p:b", 5)
        row = self._put(pages)
        self.assertEqual((row["absent"][0]["status"], row["absent"][0]["retake"], row["lost"]), ("재응시", "2026-12-16", []))
        with self.assertRaises(evaldash.DashError):
            evaldash.settle_absence(self.db, self.area, "1-1", {"no": 2}, "p:b", 5)

    def test_tablet_submissions_and_absent_after_close(self):
        did = self.db.execute("INSERT INTO eval_draft (title, sheet, updated_at, area_id) VALUES ('탐구', '{}', ?, ?)", (NOW, self.area))
        for eid, name, st in (("e1", "1학년 1반", "closed"), ("e2", "1학년 2반", "open")):
            self.db.execute("INSERT INTO eval_cloud (eval_id, title, sheet, status, created_at) VALUES (?, '탐구', '{}', ?, ?)", (eid, st, NOW))
            self.db.execute("INSERT INTO eval_class (draft_id, eval_id, name) VALUES (?,?,?)", (did, eid, name))
            for i, (lab, s) in enumerate((("김가온", "submitted"), ("이하늘", "in"))):
                self.db.execute("INSERT INTO eval_seat (eval_id, code, label, serial, status) VALUES (?,?,?,?,?)", (eid, f"c{i}", lab, i + 1, s))
        c = self.board()["cards"][0]
        rows = {r["cls"]: r for r in c["rows"]}
        self.assertEqual(c["draft_id"], did)
        self.assertEqual((rows["1-1"]["label"], rows["1-1"]["count"], rows["1-1"]["total"]), ("채점 전", 1, 2))
        self.assertEqual([a["name"] for a in rows["1-1"]["absent"]], ["이하늘"])   # 마감한 반만 결시
        self.assertEqual((rows["1-2"]["label"], rows["1-2"]["absent"]), ("진행 중", []))
        # 들어왔지만 안 낸 학생(uid 있음)은 결시 후보가 아님(미제출) — 선생님 12-10
        self.db.execute("UPDATE eval_seat SET uid = 'u1' WHERE eval_id = 'e1' AND label = '이하늘'")
        rows = {r["cls"]: r for r in self.board()["cards"][0]["rows"]}
        self.assertEqual(rows["1-1"]["absent"], [])

    def test_past_day_without_grading_is_left_to_grade(self):
        """점검 4: 날짜가 지났는데 채점 자료가 없으면 '채점 남은 반'."""
        evalrun.set_run(self.db, self.area, "1-1", "2026-12-02", "", "", "teacher")
        b = self.board()
        row = b["cards"][0]["rows"][0]
        self.assertEqual((row["state"], row["label"], b["counts"]["grading"], b["cards"][0]["head"]), ("now", "12/2 지남", 1, "1-1 채점 전"))

    def test_open_class_past_its_period_is_closed(self):
        """점검 35: 응답 기간이 끝난 반은 '진행 중'이 아님."""
        did = self.db.execute("INSERT INTO eval_draft (title, sheet, updated_at, area_id) VALUES ('탐구', '{}', ?, ?)", (NOW, self.area))
        self.db.execute("INSERT INTO eval_cloud (eval_id, title, sheet, status, closes_at, created_at) VALUES ('e1', '탐구', '{}', 'open', '2020-01-01 00:00:00', ?)", (NOW,))
        self.db.execute("INSERT INTO eval_class (draft_id, eval_id, name) VALUES (?, 'e1', '1-1')", (did,))
        self.assertEqual(self.board()["cards"][0]["rows"][0]["label"], "채점 전")

    def test_class_added_again_after_cloud_delete_is_one_class(self):
        """점검 144: 답을 받은 반을 지우고 같은 이름으로 다시 더해도 한 반, 앞에서 낸 학생은 결시 후보가 아님."""
        did = self.db.execute("INSERT INTO eval_draft (title, sheet, updated_at, area_id) VALUES ('탐구', '{}', ?, ?)", (NOW, self.area))
        for eid, st in (("e1", "deleted"), ("e2", "closed")):
            self.db.execute("INSERT INTO eval_cloud (eval_id, title, sheet, status, created_at) VALUES (?, '탐구', '{}', ?, ?)", (eid, st, NOW))
            self.db.execute("INSERT INTO eval_class (draft_id, eval_id, name) VALUES (?,?,'1-1')", (did, eid))
            for i, lab in enumerate(("김가온", "이하늘")):
                self.db.execute("INSERT INTO eval_seat (eval_id, code, label, serial, status, uid) VALUES (?,?,?,?,?,?)",
                                (eid, f"c{i}", lab, i + 1, "submitted" if eid == "e1" and i == 0 else "new", "u" if eid == "e1" and i == 0 else None))
        self.db.execute("INSERT INTO eval_answer (eval_id, code, item, t) VALUES ('e1', 'c0', 'q1', '\"답\"')")
        row = {r["cls"]: r for r in self.board()["cards"][0]["rows"]}["1-1"]
        self.assertEqual((row["count"], row["total"], [a["name"] for a in row["absent"]]), (1, 2, ["이하늘"]))
        st = evalplan.stages(self.db, self.db.one("SELECT * FROM eval_draft WHERE id = ?", (did,)), 1)
        self.assertIn("1/1반 끝", str(st["steps"]))

    def test_tablet_grading_links_itself(self):
        """태블릿 답을 넘겨받은 채점 평가(목록에 draft·area)는 ⋯ 로 잇지 않아도 칸에 이어짐."""
        did = self.db.execute("INSERT INTO eval_draft (title, sheet, updated_at, area_id) VALUES ('탐구', '{}', ?, ?)", (NOW, self.area))
        examstore.apply(self.db, self.dir, "essay-grader", "k", [{"op": "put", "key": "WS", "value": {"list": [
            {"id": "t1", "kind": "perf", "title": "탐구", "draft": did, "area": self.area}], "last": ""}}])
        pages = [{"cls": "1학년 1반", "stu": {"name": "김가온"}, "res": {"e1": {"score": 3}}},
                 {"cls": "1학년 1반", "stu": {"name": "이하늘"}, "absent": True, "res": {}}]
        examstore.apply(self.db, self.dir, "essay-grader-ws", "k",
                        [{"op": "put", "key": "S:t1", "value": {"qs": [{"id": "e1"}], "pages": pages}}])
        c = self.board()["cards"][0]
        self.assertEqual(c["ws"], "t1")
        r = {r["cls"]: r for r in c["rows"]}["1-1"]
        self.assertEqual((r["count"], r["total"], [a["name"] for a in r["absent"]]), (1, 1, ["이하늘"]))

    def test_self_card_rows_sorted_and_not_open_label(self):
        """자기 평가서 칸: 반은 1-1·1-2·1-3 차례로, 올렸지만 안 연 반은 '열기 전'(옛 '올림'은 뜻이 헷갈림) — 12-16 시뮬레이션."""
        did = self.db.execute("INSERT INTO eval_draft (title, sheet, updated_at) VALUES ('자기 평가서', '{}', ?)", (NOW,))
        self.db.execute("UPDATE eval_plan SET self_id = ? WHERE id = ?", (did, self.plan["id"]))
        for eid, name, st in (("s1", "1학년 1반", "open"), ("s3", "1학년 3반", "draft"), ("s2", "1학년 2반", "draft")):
            self.db.execute("INSERT INTO eval_cloud (eval_id, title, sheet, status, created_at) VALUES (?, '자기', '{}', ?, ?)", (eid, st, NOW))
            self.db.execute("INSERT INTO eval_class (draft_id, eval_id, name) VALUES (?,?,?)", (did, eid, name))
        c = [c for c in self.board()["cards"] if c["kind"] == "self"][0]
        self.assertEqual([r["cls"] for r in c["rows"]], ["1-1", "1-2", "1-3"])
        self.assertEqual([r["label"] for r in c["rows"]], ["받는 중", "열기 전", "열기 전"])
        self.assertEqual(evaldash._cls_key("1-10") > evaldash._cls_key("1-2"), True)


    def test_common_survey_counts_by_roster(self):
        """공통 QR 설문: 칸의 '/N' 은 그 반 명렬 학생 수, 미리 만든 옛 인증코드 자리는 안 셈(2026-12-21 '0/1'·'1/36')."""
        from desk import evalselfseat
        for n, name in ((1, "김가온"), (2, "이하늘"), (3, "박나래")):
            self.db.execute("INSERT INTO students (number, name) VALUES (?, ?)", (n, name))
        did = self.db.execute("INSERT INTO eval_draft (title, sheet, updated_at) VALUES ('자기 평가서', '{\"mode\":\"self\"}', ?)", (NOW,))
        self.db.execute("UPDATE eval_plan SET self_id = ? WHERE id = ?", (did, self.plan["id"]))
        self.db.execute("INSERT INTO eval_cloud (eval_id, title, sheet, status, created_at) VALUES ('s1', '자기', '{}', 'closed', ?)", (NOW,))
        self.db.execute("INSERT INTO eval_class (draft_id, eval_id, name) VALUES (?, 's1', '1-1')", (did,))
        for i in range(5):   # 옛 인증코드 자리(옛 명렬 이름이 붙었을 수 있음)
            self.db.execute("INSERT INTO eval_seat (eval_id, code, label, serial, status) VALUES ('s1', ?, ?, ?, 'new')", (f"OLD{i}", f"{i + 1} 옛이름", i + 1))
        self.db.execute("INSERT INTO eval_seat (eval_id, code, label, serial, status) VALUES ('s1', 'SELF1', '2 이하늘', 2, 'submitted')")
        self.db.execute("INSERT INTO eval_selfseat (eval_id, code, sid, nh) VALUES ('s1', 'SELF1', '10102', ?)",
                        (evalselfseat.name_hash("s1", "10102", "이하늘"),))
        c = [c for c in evaldash.board(self.db, 2026, 2, today=date(2026, 12, 10), config={"grade": 1, "class_no": 1})["cards"] if c["kind"] == "self"][0]
        r = c["rows"][0]
        self.assertEqual((r["count"], r["total"], c["head"]), (1, 3, "응답 1/3"))

if __name__ == "__main__":
    unittest.main()
