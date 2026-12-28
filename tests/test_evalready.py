"""점수를 나이스로 보내도 되는지 가리기(desk/evalready.py, 2026-12-28). 가짜 이름(김가온·이하늘)만 씀."""

import json
import tempfile
import unittest
from pathlib import Path

from desk import evalexport, evalplan, evalready, evalwb, examstore
from desk.db import DB

CASES = json.loads((Path(__file__).parent / "exam_rv_cases.json").read_text(encoding="utf-8"))
Q = {"id": "1", "pts": 10, "text": "쓰시오", "crit": "① 10점"}
RV = evalready.rubric_key(Q)


def done(score=8, **over):
    return {"score": score, "rv": RV, "text": "가짜 답", "gt": "가짜 답", "ocr": True, **over}


def paper(sid="10101", name="김가온", res=None, **over):
    """답안지에서 읽은 글자가 명렬과 똑같은 종이 답안."""
    return {"cls": "1반", "pid": "p" + sid, "stu": {"id": sid, "name": name, "how": "read", "conf": 1},
            "hd": {"id": sid, "nm": name}, "res": {"1": done() if res is None else res}, **over}


class SameAsExamAppTests(unittest.TestCase):
    def test_same_table_as_exam_app(self):
        for q, want in CASES["rv"]:
            self.assertEqual(evalready.rubric_key(q), want)
        for r, q, want in CASES["off"]:
            self.assertEqual(evalready._sum_off(r, q, r["score"]), want, r)
        for r, want in CASES["part"]:
            self.assertEqual(evalready._half_picked(r, r["score"]), want, r)


class ScoreTests(unittest.TestCase):
    def why(self, **over):
        return evalready.score_reason(done(**over), Q)

    def test_finished_scores_pass(self):
        for over in ({}, {"score": 0}, {"amb": True, "checked": True}, {"chg": 3, "checked": True}, {"tEdit": True, "checked": True},
                     {"text": "모름", "gt": "모름", "idk": True, "score": 0},
                     {"text": "", "gt": "", "blank": True, "score": 0, "tok": True},          # 선생님이 빈칸이라고 확인
                     {"text": "", "gt": "", "blank": True, "score": 2, "tEdit": True}):
            self.assertEqual(self.why(**over), "", over)

    def test_unfinished_scores_are_held(self):
        for over, want in (({"score": ""}, "채점 안 한"), ({"score": None}, "채점 안 한"), ({"score": 11}, "배점과"), ({"score": -1}, "배점과"),
                           ({"amb": True}, "모호"), ({"chg": 3}, "달라진"), ({"rv": "옛 기준"}, "바꾸기 전"), ({"rv": ""}, "바꾸기 전"),
                           ({"text": "고친 글"}, "바꾸기 전"), ({"rv": "옛 기준", "tEdit": True}, "바꾸기 전"),
                           ({"elems": [{"got": 3}, {"got": 4}]}, "합과 다른"), ({"score": 3, "elems": [{"got": 3}, {"got": None}]}, "다 고르지"),
                           ({"err": "오류"}, "다시 읽"), ({"areaChanged": True}, "다시 읽"),
                           ({"text": "", "gt": "", "blank": True, "score": 0}, "빈 답안"),
                           ({"text": "", "gt": "", "blank": True, "score": 2, "tok": True, "src": "tablet"}, "빈 답안"),
                           ({"text": "모름", "gt": "모름", "score": 0, "tok": True, "autoTok": True}, "빈 답안")):
            self.assertIn(want, self.why(**over), over)

    def test_reasons_are_grouped_by_question(self):
        qs = [Q, {**Q, "id": "2"}, {**Q, "id": "3"}]
        self.assertEqual(evalready.score_reasons({"1": done()}, qs), ["채점 안 한 문항: 2번, 3번"])
        self.assertTrue(evalready.score_reasons({}, []))


class ExportTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)
        self.db = DB(self.dir / "desk.db")
        self.addCleanup(self.db.close)
        sub = evalplan.save_subject(self.db, None, {"name": "물리학", "grade": "1학년", "classes": "1~2반"})
        plan = evalplan.get_plan(self.db, sub["id"], 2027, 1)
        self.sub, self.area = sub, evalplan.add_area(self.db, plan["id"], {"kind": "perf", "label": "수행 A", "ratio": 20})

    def put(self, pages, evals=({"id": "w1"},)):
        examstore.apply(self.db, self.dir, "essay-grader", "k", [{"op": "put", "key": "WS", "value": {"list": [
            {"kind": "perf", "year": 2027, **w} for w in evals]}}])
        examstore.apply(self.db, self.dir, "essay-grader-ws", "k", [{"op": "put", "key": "S:w1", "value": {"qs": [Q], "pages": pages}}])

    def rows(self, *pages):
        self.put(pages)
        return evalexport.export(self.db, "w1")["students"]

    def states(self, *pages):
        return [(s["state"], " / ".join(s["why"])) for s in self.rows(*pages)]

    def test_only_exact_reading_or_teacher_pick_is_sure(self):
        copied = paper(hd={"id": "10107", "nm": "김가은"})                          # 닮아서 명렬에서 베껴 온 학생
        copied["stu"]["conf"] = .7
        ok, wrong = self.states(paper(), {**copied, "stu": {**copied["stu"], "id": "10102", "name": "이하늘"}})
        self.assertEqual(ok, ("ready", ""))
        self.assertEqual(wrong[0], "check")
        self.assertIn("이름 확인", wrong[1])
        picked = {**copied, "stu": {**copied["stu"], "how": "man", "man": True}}       # 선생님이 확인함
        self.assertEqual(self.states(picked), [("ready", "")])
        self.assertEqual(self.states({**copied, "hd": {"id": "10101", "nm": "김가은"}})[0][0], "check")   # 하나만 같아도 아님
        self.assertEqual(self.states(paper(hd=None))[0][0], "check")

    def test_number_is_never_guessed_from_order(self):
        no_name, tablet = self.rows({"cls": "1반", "res": {"1": done()}}, {"cls": "1반", "stu": {"id": "", "name": "이하늘", "how": "tablet"},
                                                                          "tk": {"eval_id": "ev", "code": "A", "serial": 3}, "res": {"1": done()}})
        self.assertEqual([(s["no"], s["state"]) for s in (no_name, tablet)], [(None, "check")] * 2)
        self.assertIn("번호 확인", no_name["why"][0])

    def test_tablet_number_made_from_class_name(self):
        """선택 과목 '1반' 의 15번은 1학년 1반 15번이 아님: 명렬에 학번으로 적혔거나 학교 명렬과 맞을 때만."""
        def page(sid, code):
            return paper(sid, stu={"id": sid, "name": "김가온", "man": True, "conf": 1, "how": "tablet"}, hd=None,
                         tk={"eval_id": "ev", "code": code, "serial": 1})
        self.db.execute("INSERT INTO eval_seat (eval_id, code, label, serial) VALUES ('ev', 'A', '1 김가온', 1), ('ev', 'B', '10102 김가온', 2)")
        self.assertEqual([s[0] for s in self.states(page("10101", "A"), page("10102", "B"))], ["check", "ready"])
        self.assertEqual(evalready.who_reasons(self.db, page("10101", "A"), "10101", {"10101": {"김가온"}}), [])
        self.assertTrue(evalready.who_reasons(self.db, page("10101", "A"), "10101", {"10101": {"이하늘"}}))

    def test_missing_score_is_not_zero(self):
        a, b, c = self.rows(paper(), paper("10102", res={}), paper("10103", res=done(0)))
        self.assertEqual([(s["total"], s["state"]) for s in (a, b, c)], [(8, "ready"), (None, "check"), (0, "ready")])

    def test_same_student_twice_and_retake(self):
        self.assertEqual([s[0] for s in self.states(paper(), paper(), paper("10102"))], ["check", "check", "ready"])
        gone, again = self.states(paper(absent=True, res={}), paper())                   # 재응시: 결시 장은 빼고 셈
        self.assertEqual((gone[0], again), ("check", ("ready", "")))
        self.assertIn("다른 답안지", gone[1])
        (row,) = self.rows(paper(absent=True, res={}))
        self.assertEqual((row["state"], row["total"], row["why"]), ("absent", None, []))

    def test_area_with_several_evals_stops(self):
        aid = self.area["id"]
        self.put([paper()], [{"id": "w1", "area": aid}])
        self.assertEqual(evalexport.export(self.db, "w1", aid)["stops"], [])
        evalwb.create_draft(self.db, "해설지 2회", area_id=aid, subject_id=self.sub["id"])   # 아직 채점으로 안 넘긴 평가도 셈
        self.assertIn("2번", evalexport.export(self.db, "w1", aid)["stops"][0])
        self.put([paper()], [{"id": "w1"}, {"id": "w2", "area": aid}])
        self.assertTrue(any("이어 둔" in s for s in evalexport.export(self.db, "w1", aid)["stops"]))


if __name__ == "__main__":
    unittest.main()
