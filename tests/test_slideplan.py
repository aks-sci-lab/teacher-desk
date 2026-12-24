"""차시 원고에 평가 영역·성취기준 잇기(desk/slideplan.py·standards.py) 시험. 평가계획서 글은 지어낸 것, 학생 정보 없음."""
import unittest
from unittest.mock import patch

from desk import evalplan, evalplan_src, lessonevals, lessons, lessonslides, slidedraft, slideplan, slideprompt, standards
from tests.test_classroom_api import ApiBase

PLAN = """가. 성취기준
| [12고물01-01] | 용수철의 힘을 식으로 나타낼 수
있다. | 상 |
[12고물01-02] 진자의 주기를 실험으로 구한다.
수행 A 는 [12고물01-01], [12고물01-02] 를 평가한다. 만점 20점, 5월 3주
"""
LESSON = dict(course="물리", lesson="용수철", title="용수철", sections=["용수철"], level="same", hidden=[], dropped=[], size=8, first=True, last=True, eqs=[], symbols=[], pages=[(3, "글")])


class Standards(unittest.TestCase):
    def test_number_shapes(self):
        got = standards.codes("[12고물01-03] [12물리학Ⅰ01-03] [10통과1-01-03] [9과 01-02] [10공국1–02–03] [그림 1-2] [2026-05] [1] [탐구 1-1]")
        self.assertEqual(got, ["12고물01-03", "12물리학Ⅰ01-03", "10통과1-01-03", "9과01-02", "10공국1-02-03"])

    def test_sentences_word_for_word(self):
        self.assertEqual(standards.read(PLAN), [{"code": "12고물01-01", "text": "용수철의 힘을 식으로 나타낼 수 있다."}, {"code": "12고물01-02", "text": "진자의 주기를 실험으로 구한다."}])
        self.assertEqual(standards.read("[12고물01-01] | 상 | 다음이다."), [{"code": "12고물01-01", "text": ""}])   # 딴 칸의 글을 붙이지 않음
        self.assertEqual(standards.read(""), [])

    def test_near_sections_first(self):
        self.assertEqual(standards.near(standards.read(PLAN), ["02 진자"])[0]["code"], "12고물01-02")


class Look(ApiBase):
    def setUp(self):
        super().setUp()
        self.db, self.dir = self.env.db, self.env.config.data_dir
        lessons.ensure_schema(self.db)
        self.cid = lessons.add_course(self.db, "가짜물리", ["1-1"])
        self.steps = lessons.add_steps(self.db, self.cid, [("", t) for t in "가나다라"])
        sub = evalplan.save_subject(self.db, None, {"name": "가짜물리", "grade": "1학년", "classes": "1반"})
        self.plan = evalplan.get_plan(self.db, sub["id"], *evalplan.current_term())["id"]
        add = lambda **k: evalplan.add_area(self.db, self.plan, k)["id"]   # noqa: E731
        self.w = add(kind="written", label="지필 1차", ratio=60)
        self.a = add(kind="perf", label="수행 A", title="탐구 보고서", ratio=20, method="보고서", when_text="5월 3주")
        self.b = add(kind="perf", label="수행 B", ratio=20)

    def place(self, area, before):
        s, r = self.req("PUT", f"/api/lessons/courses/{self.cid}/evals/{area}", {"before": before})
        self.assertEqual(s, 200, r)

    def look(self, step=0, link=None, goal="", sections=()):
        real = lessonevals.context
        with patch.object(lessonevals, "context", side_effect=lambda db, s: {**real(db, s), "goal": goal}):
            return slideplan.look(self.db, self.dir, self.steps[step], slideplan.clean(link), sections)

    def test_only_a_placed_perf_after_this_step(self):
        self.assertEqual((self.look()["area"], [a["id"] for a in self.look()["areas"]]), (None, [self.a, self.b]))   # 자리를 안 정함 → 저절로 안 고름
        self.place(self.w, self.steps[1])
        self.assertIsNone(self.look()["area"])
        self.place(self.a, self.steps[2])
        self.place(self.b, self.steps[3])
        self.assertEqual([self.look(i)["area"] for i in range(4)], [self.a, self.a, self.b, None])   # 다음이 지필이어도 그 뒤 수행

    def test_teacher_choice_wins(self):
        self.place(self.a, self.steps[2])
        self.assertIsNone(self.look(link={"area": None})["area"])
        self.assertEqual(self.look(link={"area": self.b})["area"], self.b)
        self.assertIsNone(self.look(link={"area": 9999})["area"])
        self.assertEqual(slideplan.clean({"area": True, "std": [1, "가" * 90, "나", "나"], "x": 1}), {"std": ["가" * 30, "나"]})
        self.assertEqual(slideplan.clean("x"), {})

    def test_nothing_linked(self):
        self.db.execute("UPDATE eval_plan SET year = year - 1 WHERE id = ?", (self.plan,))   # 작년 계획서
        got = self.look()
        self.assertEqual((got["areas"], got["stds"], got["goal"], slideplan.tell(got)), ([], [], "", None))

    def test_standards_come_from_the_file_only_when_picked(self):
        evalplan_src.save_src(self.db, self.dir, self.plan, "가짜 계획서.txt", PLAN.encode())
        got = self.look(sections=["02 진자"])
        self.assertEqual(([s["code"] for s in got["stds"]], got["std"], got["file"]), (["12고물01-02", "12고물01-01"], [], "가짜 계획서.txt"))
        told = slideplan.tell(self.look(link={"std": ["12고물01-01", "12없는01-01"]}))
        self.assertEqual(told["std"], [{"code": "12고물01-01", "text": "용수철의 힘을 식으로 나타낼 수 있다."}])
        evalplan_src.save_src(self.db, self.dir, self.plan, "새 계획서.txt", "[12고물09-01] 새 글이다.".encode())   # 파일을 바꾸면 다시 읽음
        self.assertEqual([s["code"] for s in self.look()["stds"]], ["12고물09-01"])
        evalplan_src.save_src(self.db, self.dir, self.plan, "빈.txt", b" ")
        self.assertEqual((self.look()["stds"], self.look()["file"]), ([], ""))

    def test_goal_of_the_step_comes_first(self):
        evalplan_src.save_src(self.db, self.dir, self.plan, "가짜.txt", PLAN.encode())
        got = self.look(goal="[12고물01-01] 힘을 안다.")
        self.assertEqual((got["std"], got["stds"][0]["text"], len(got["stds"])), (["12고물01-01"], "힘을 안다.", 2))
        self.assertEqual(self.look(goal="[12고물01-01]")["stds"][0]["text"], "용수철의 힘을 식으로 나타낼 수 있다.")
        got = self.look(goal="힘과 늘어난 길이의 관계")   # 번호 없는 목표: 목표로만
        self.assertEqual((got["std"], slideplan.tell(got)["goal"]), ([], "힘과 늘어난 길이의 관계"))

    def test_what_goes_out(self):
        evalplan_src.save_src(self.db, self.dir, self.plan, "가짜.txt", PLAN.encode())
        self.place(self.a, self.steps[2])
        text = slideprompt.lesson(**LESSON, link=slideplan.tell(self.look(link={"std": ["12고물01-01"]})))
        for want in ("[이 차시와 이어지는 평가]", "수행 A 탐구 보고서 (방법: 보고서)", "성취기준 [12고물01-01] 용수철의 힘을", "짐작해 쓰지 않는다"):
            self.assertIn(want, text)
        for no in ("5월", "20점", "20%", "만점", "12고물01-02", "지필"):
            self.assertNotIn(no, text)
        self.assertNotIn("이어지는 평가", slideprompt.lesson(**LESSON))

    def test_choice_is_kept(self):
        slidedraft.set_plan(self.db, self.steps[0], {}, [], [], {"area": self.b, "std": ["12고물01-01"]})
        slidedraft.set_plan(self.db, self.steps[0], {"p2": "skip"}, [], [])   # 묶음 나누기는 고른 것을 안 건드림
        self.assertEqual(slidedraft._state(self.db, self.steps[0])["plan"]["link"], {"area": self.b, "std": ["12고물01-01"]})
        slidedraft.set_plan(self.db, self.steps[0], {}, [], [], {})
        self.assertEqual(slidedraft._state(self.db, self.steps[0])["plan"]["link"], {})


class Marks(unittest.TestCase):
    STD = [{"code": "12고물01-01", "text": "힘을 식으로 나타낸다."}]

    def said(self, eye, ai=True, std=STD):
        doc = {"v": 1, "title": "", "ai": ai, "source": {"pages": [], "area": "수행 A", "std": std}, "slides": [
            {"id": "g", "kind": "goal", "eye": eye, "title": "학습 목표", "cols": [[{"id": "a", "t": "text", "text": "가"}]]}]}
        got = lessonslides.check(doc)[0]
        self.assertEqual((got["source"]["area"], got["source"].get("std")), ("수행 A", std or None))
        return [m["text"] for m in lessonslides.marks(got)]

    def test_made_up_or_changed(self):
        self.assertEqual(self.said("[12고물01-01] 힘을  식으로 나타낸다."), [])
        self.assertIn("보내지 않은 성취기준", self.said("[12고물01-09]")[0])
        self.assertIn("보내지 않은 성취기준", self.said("[12고물01-01]", std=[])[0])
        self.assertIn("평가계획서와 달라요", self.said("[12고물01-01] 힘을 말로 나타낸다.")[0])
        self.assertEqual(self.said("[12고물01-09]", ai=False), [])   # 선생님·다른 곳에서 만든 원고

    def test_eye(self):
        self.assertEqual(slideplan.eye("학습 목표", self.STD), "학습 목표 [12고물01-01]")
        self.assertEqual(slideplan.eye("[12고물01-01]", self.STD), "[12고물01-01]")
        self.assertEqual(slideplan.eye(None, []), "")


if __name__ == "__main__":
    unittest.main()
