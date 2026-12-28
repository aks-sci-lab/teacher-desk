"""진도표 ↔ 평가계획서 잇기(desk/lessonevals.py) 시험. 학생 정보 없음."""
import unittest
from datetime import date

from desk import evalplan, evalrun, lessonevals, lessons
from tests.test_classroom_api import ApiBase


class LessonEvals(ApiBase):
    def setUp(self):
        super().setUp()
        self.db = self.env.db
        lessons.ensure_schema(self.db)
        self.cid = lessons.add_course(self.db, "통합과학", ["1-1", "1-3"])
        self.steps = lessons.add_steps(self.db, self.cid, [("Ⅰ", t) for t in "가나다라"])
        self.sub = evalplan.save_subject(self.db, None, {"name": "통합 과학", "grade": "1학년", "classes": "1~3반"})
        self.plan = evalplan.get_plan(self.db, self.sub["id"], *evalplan.current_term())["id"]
        add = lambda **k: evalplan.add_area(self.db, self.plan, k)["id"]   # noqa: E731
        self.w = add(kind="written", label="지필 1차", ratio=60, when_text="4/28")
        self.a = add(kind="perf", label="수행 A", title="탐구 보고서", ratio=20)
        self.b = add(kind="perf", label="수행 B", ratio=20, owner="split", my_classes="3반")
        self.other = add(kind="perf", label="수행 C", owner="other")

    def get(self):
        return next(c for c in self.req("GET", "/api/lessons")[1]["courses"] if c["id"] == self.cid)

    def order(self):
        """보이는 차례: 차시 글자와 평가 이름."""
        c, out = self.get(), []
        for s in c["steps"] + [None]:
            out += [e["name"] for e in c["evals"] if e["before"] == (s and s["id"])]
            out += [s["title"]] if s else []
        return " ".join(out)

    def put(self, area, **body):
        s, r = self.req("PUT", f"/api/lessons/courses/{self.cid}/evals/{area}", body)
        self.assertEqual(s, 200, r)

    def test_same_name_links_by_itself(self):
        c = self.get()
        self.assertEqual(c["plan"]["id"], self.plan)
        self.assertEqual(self.order(), "가 나 다 라 지필 1차 수행 A 수행 B")   # 공동 교사만 하는 수행 C 는 없음
        self.assertEqual([s["no"] for s in c["steps"]], [1, 2, 3, 4])
        b = c["evals"][2]["cells"]
        self.assertEqual((b["1-1"]["mine"], b["1-3"]["mine"]), (False, True))

    def test_other_name_needs_pick_and_can_unlink(self):
        cid = lessons.add_course(self.db, "과탐실", ["1-1"])
        c = lessons.course(self.db, cid)
        self.assertIsNone(lessonevals.plan_of(self.db, c))
        self.assertEqual(self.req("PUT", f"/api/lessons/courses/{cid}/plan", {"plan": self.plan})[0], 200)
        self.assertEqual(lessonevals.plan_of(self.db, c)["id"], self.plan)
        self.assertEqual(self.req("PUT", f"/api/lessons/courses/{cid}/plan", {"plan": 9999})[0], 400)
        self.req("PUT", f"/api/lessons/courses/{self.cid}/plan", {"plan": None})
        self.assertEqual((self.get()["plan"], self.get()["evals"]), (None, []))

    def test_step_dropped_below_unplaced_eval(self):
        """자리를 정한 적 없이 맨 끝에 보이는 평가 아래·사이로 끌어 놓은 차시는 그 자리에 (12-28 점검 N16)."""
        s = self.steps
        self.req("POST", f"/api/lessons/steps/{s[0]}/move", {"before": None, "evals": [self.w, self.a]})
        self.assertEqual(self.order(), "나 다 라 지필 1차 수행 A 가 수행 B")
        self.req("POST", f"/api/lessons/steps/{s[1]}/move", {"before": None, "evals": [self.b, 9999]})    # 없는 평가 번호는 넘어감
        self.assertEqual(self.order(), "다 라 지필 1차 수행 A 가 수행 B 나")

    def test_many_moves_keep_eval_order(self):
        """차시를 여러 번 옮겨도 평가끼리 앞뒤가 바뀌지 않음 (점검 33)."""
        s = self.steps
        for e in (self.w, self.a, self.b):
            self.put(e, before=s[1], ahead=None)
        for _ in range(3):
            self.req("POST", f"/api/lessons/steps/{s[1]}/move", {"before": s[0], "evals": []})
            self.req("POST", f"/api/lessons/steps/{s[1]}/move", {"before": s[2], "evals": [self.w]})
            names = [w for w in self.order().split() if w in ("1차", "A", "B")]
            self.assertEqual(names, ["1차", "A", "B"], self.order())

    def test_old_term_and_twin_subjects_are_not_guessed(self):
        self.db.execute("UPDATE eval_plan SET year = year - 1 WHERE id = ?", (self.plan,))
        self.assertIsNone(self.get()["plan"])
        self.db.execute("UPDATE eval_plan SET year = year + 1 WHERE id = ?", (self.plan,))
        twin = evalplan.save_subject(self.db, None, {"name": "통합과학", "grade": "2학년"})
        self.db.execute("UPDATE eval_subject SET grade = '', classes = ''")   # 가릴 것이 없으면 짐작하지 않음
        p2 = evalplan.get_plan(self.db, twin["id"], *evalplan.current_term())["id"]
        evalplan.add_area(self.db, p2, {"kind": "perf"})
        self.assertIsNone(self.get()["plan"])
        self.assertEqual(len(self.req("GET", "/api/lessons")[1]["courses"]), 1)   # 같은 이름을 또 만들지도 않음

    def test_place_and_move(self):
        s = self.steps
        self.put(self.a, before=s[2])
        self.put(self.b, before=s[2], ahead=self.a)
        self.assertEqual(self.order(), "가 나 수행 B 수행 A 다 라 지필 1차")
        # 차시를 옮기거나 지워도 평가 줄은 제자리, 되살리면 원래대로
        self.req("POST", f"/api/lessons/steps/{s[2]}/move", {"before": s[0]})
        self.assertEqual(self.order(), "다 가 나 수행 B 수행 A 라 지필 1차")
        self.req("POST", f"/api/lessons/steps/{s[2]}/move", {"before": s[3], "evals": [self.b]})   # 두 평가 사이로
        self.assertEqual(self.order(), "가 나 수행 B 다 수행 A 라 지필 1차")
        r = self.req("DELETE", f"/api/lessons/steps/{s[3]}")[1]
        self.assertEqual(self.order(), "가 나 수행 B 다 수행 A 지필 1차")
        self.req("POST", "/api/lessons/steps/restore", {"saved": r["saved"]})
        self.assertEqual(self.order(), "가 나 수행 B 다 수행 A 라 지필 1차")

    def test_end_place_stays_when_steps_added(self):
        self.put(self.a, before=None, ahead=self.w)
        self.assertEqual(self.order(), "가 나 다 라 수행 A 지필 1차 수행 B")
        self.req("POST", f"/api/lessons/courses/{self.cid}/steps", {"text": "마\n바"})
        self.assertEqual(self.order(), "가 나 다 라 수행 A 마 바 지필 1차 수행 B")

    def test_hide_and_back(self):
        self.put(self.a, before=self.steps[1])
        self.put(self.a, hidden=True)
        c = self.get()
        self.assertEqual([e["area_id"] for e in c["evals_off"]], [self.a])
        self.assertNotIn("수행 A", self.order())
        self.put(self.a, hidden=False)
        self.assertEqual(self.order(), "가 수행 A 나 다 라 지필 1차 수행 B")
        self.put(self.b, hidden=True)   # 자리를 안 정한 평가는 원래 차례로
        self.put(self.b, hidden=False)
        self.assertEqual(self.order(), "가 수행 A 나 다 라 지필 1차 수행 B")

    def test_marks_never_touch_dates(self):
        """진도 체크·되돌리기는 평가 날짜를 안 바꾸고, 평가 날짜는 진도를 안 바꿈."""
        self.put(self.a, before=self.steps[2])
        evalrun.set_run(self.db, self.a, "1-1", planned="2027-05-03", done="2027-05-04")
        before = lessons.mark(self.db, self.cid, "1-1", self.steps[3])
        lessons.set_done(self.db, self.cid, "1-1", before)
        self.put(self.a, before=self.steps[0])
        c = self.get()
        cell = next(e for e in c["evals"] if e["area_id"] == self.a)["cells"]["1-1"]
        self.assertEqual((cell["planned"], cell["done"], cell["key"]), ("2027-05-03", "2027-05-04", "1-1"))
        self.assertEqual(c["done"]["1-1"], {})
        self.assertEqual(c["next"]["1-1"], self.steps[0])

    def test_due_in_next_lesson(self):
        """다음 차시 바로 앞에 놓인 수행평가가 다음 수업. 지필은 수업이 아님. 보고 나면 차시로."""
        self.put(self.a, before=self.steps[1])
        self.put(self.w, before=self.steps[0])
        slot = lambda: self.req("GET", "/api/lessons/slots")[1]["slots"]["통합과학|1-1"]   # noqa: E731
        self.assertIsNone(slot()["eval"])
        lessons.mark(self.db, self.cid, "1-1", self.steps[0], day="2027-03-02")
        self.assertEqual((slot()["eval"]["area"], slot()["no"], slot()["done_today"]), (self.a, 2, False))
        self.assertEqual(self.get()["due"], {"1-1": self.a})
        evalrun.set_run(self.db, self.a, "1-1", done=date.today().isoformat())
        self.assertEqual((slot()["eval"], slot()["done_today"]), (None, True))

    def test_grade_missing(self):
        evalplan.save_subject(self.db, self.sub["id"], {"name": "통합과학", "grade": "", "classes": "1~3반"})
        evalrun.set_run(self.db, self.a, "3반", planned="2027-05-03")
        cells = next(e for e in self.get()["evals"] if e["area_id"] == self.a)["cells"]
        self.assertEqual((cells["1-3"]["key"], cells["1-3"]["planned"]), ("3반", "2027-05-03"))

    def test_no_matching_class_never_locks(self):
        """과목에 반을 안 적었거나 이름이 다르면, 한 반에 날짜를 넣은 뒤에도 나머지 반을 막지 않음 (12-25 점검 34)."""
        for classes in ("", "가온반, 하늘반"):
            self.db.execute("DELETE FROM eval_run")
            self.db.execute("UPDATE eval_subject SET classes = ? WHERE id = ?", (classes, self.sub["id"]))
            mine = lambda: {k: v["mine"] for k, v in self.get()["evals"][1]["cells"].items()}   # noqa: E731
            self.assertEqual(mine(), {"1-1": True, "1-3": True})
            evalrun.set_run(self.db, self.a, "1-3", planned="2026-12-15")
            self.assertEqual(mine(), {"1-1": True, "1-3": True})
            self.put(self.a, before=self.steps[0])
            self.assertEqual(self.get()["due"], {"1-1": self.a, "1-3": self.a})   # '다음 수행평가' 도 그대로

    def test_context_for_ai(self):
        self.put(self.a, before=self.steps[2])
        r = lessonevals.context(self.db, self.steps[0])
        year, term = evalplan.current_term()
        self.assertEqual(r, {"goal": "", "plan_id": self.plan, "subject_id": self.sub["id"], "subject": "통합 과학", "year": year, "term": term, "area_id": self.a})
        self.assertEqual(lessonevals.context(self.db, self.steps[2])["area_id"], self.w)
        cid = lessons.add_course(self.db, "물리", [])
        self.assertIsNone(lessonevals.context(self.db, lessons.add_steps(self.db, cid, [("", "가")])[0])["plan_id"])

    def test_kind_and_placed_for_slides(self):
        """차시 AI 원고가 kind·placed 로 '자리를 정한 수행평가'만 고름 — 이름과 뜻을 바꾸지 않기."""
        self.put(self.a, before=self.steps[2])
        rows = lessonevals.evals(self.db, lessons.course(self.db, self.cid))[0]
        self.assertEqual({e["name"]: (e["kind"], e["placed"]) for e in rows},
                         {"수행 A": ("perf", True), "지필 1차": ("written", False), "수행 B": ("perf", False)})

    def test_plan_gone_and_board_unchanged(self):
        from desk import lessonboard
        self.put(self.a, before=self.steps[1])
        snap = lessonboard.snapshot(self.db)
        self.assertEqual(len(snap["courses"][0]["steps"]), 4)
        self.assertNotIn("수행 A", str(snap))
        evalplan.delete_subject(self.db, self.sub["id"])
        self.assertEqual((self.get()["plan"], self.get()["evals"]), (None, []))


if __name__ == "__main__":
    unittest.main()
