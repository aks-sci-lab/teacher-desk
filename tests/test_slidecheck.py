"""차시 슬라이드 내용 점검 (PR 5, desk/sliderules.py·desk/slidecheck.py). 원고와 답은 지어낸 것, 진짜 AI 는 부르지 않음."""
import json
import unittest
from unittest.mock import patch

from desk import ai, lessonslides, slidecheck, slidedraft, slidenotes, slideprompt, sliderules, slidestore
from tests.test_slidedraft import Flow as DraftFlow, JPG
from tests.test_slidenotes import DECK, Flow as NotesFlow, T

E = lambda i, tex, step=0, **k: {"id": i, "t": "eq", "tex": tex, "step": step, **k}  # noqa: E731


def deck(*slides, **k):
    return lessonslides.check({"v": 1, "title": "가짜", "ai": True, "slides": [{"kind": "explain", "title": "가짜 장", "eye": "3쪽", "note": "", **s} for s in slides], **k})[0]


class Rules(unittest.TestCase):
    def said(self, *slides):
        return [(m["item"], m["text"][:12], m.get("bad", False)) for m in sliderules.look(deck(*slides))]

    def test_calc(self):
        for calc, want in (("0.5*200*0.1^2", 1.0), ("-3+2*(4-1)", 3.0), ("10*sin(30)", 5.0), ("sqrt(16)/2", 2.0), ("6e2/3", 200.0)):
            self.assertAlmostEqual(sliderules.value(calc), want)
        for bad in ("__import__('os')", "a+1", "1/0", "9^9^9^9", "sqrt(-1)", "", None, "(1,2)", "2 if 1 else 3", "True"):
            self.assertIsNone(sliderules.value(bad), bad)

    def test_written(self):
        for tex, want in (("U = 1.0\\ \\text{J}", 1.0), ("F=-3\\,\\text{N}", -3), ("\\lambda = 6.0\\times10^{-7}\\ \\text{m}", 6e-7), ("n = 1{,}200", 1200), ("v \\approx 12.5", 12.5)):
            self.assertAlmostEqual(sliderules.written(tex)[0], want)
        for tex in ("x = \\frac{1}{2}", "x = 2\\sqrt{3}", "x = L", "x = 3\\pi"):
            self.assertIsNone(sliderules.written(tex), tex)

    def test_wrong_answer(self):
        """셈한 값과 답이 다르면 고칠 곳. 반올림과 끝자리 하나는 봐줌."""
        eq = lambda calc, tex: self.said({"cols": [[E("a", tex, answer=True, calc=calc)]]})
        self.assertEqual(eq("0.5*200*0.1^2", "U = 2.0\\ \\text{J}"), [("a", "적어 둔 계산식으로 셈"[:12], True)])
        for calc, tex in (("0.5*200*0.1^2", "U = 1.0\\ \\text{J}"), ("2/3", "x = 0.67"), ("2/3", "x = 0.66"), ("2/3", "x = \\frac{2}{3}"), ("모름", "x = 9")):
            self.assertEqual(eq(calc, tex), [], tex)

    def test_answer_seen_first(self):
        s = {"kind": "example", "title": "늘어난 길이 구하기", "cols": [[T("q", "에너지는 12.5 J 이다"), T("g", "상수는 200 N/m"), E("a", "U = 12.5\\ \\text{J}", 1, answer=True, calc="0.5*200*0.3535534^2")]]}
        self.assertEqual(self.said(s), [("q", "답의 숫자가 답보다 먼저"[:12], False)])
        s["cols"][0][0]["text"] = "에너지를 구하자"
        self.assertEqual(self.said(s), [])

    def test_words_shapes_bubble_and_page(self):
        self.assertEqual([x[0] for x in self.said({"cols": [[T("a", "앞 장에서 본 식")]]}, {"cols": [[T("b", "단원의 앞에서 배운 식. 다음 장치")]]})], [""])
        self.assertEqual([x[0] for x in self.said({"cols": [[E("a", "\\phi=0")]]}, {"cols": [[E("b", "\\varphi=1")]]})], ["b"])
        self.assertEqual(self.said({"cols": [[E("a", "x=1", bubble={"text": "그래프 아래 넓이가 한 일의 크기"})]]}), [])
        self.assertEqual(len(self.said({"cols": [[E("a", "x=1", bubble={"text": "그래프 아래의 넓이가 용수철이 물체에 한 일의 크기와 같아지는 까닭"})]]})), 1)
        self.assertEqual(len(self.said({"kind": "example", "eye": "보기", "cols": [[T("a", "글")]]})), 1)


class Read(unittest.TestCase):
    def test_finds_must_quote_the_slide(self):
        s = deck({"id": "s1", "cols": [[T("a", "속력이 커지면 $F=ma$ 이다")]]}, {"id": "s2", "cols": [[T("b", "글")]]})["slides"]
        f = lambda **k: {"slide": "s1", "item": "a", "kind": "wrong", "quote": "커지면 F=ma", "say": "속력이 아니라 속도의 변화예요", "fix": "v_x 로 적어요", **k}
        got = slidecheck.finds([f(), f(), f(slide="s2"), f(slide="없음"), f(quote="없는 말"), f(quote=""), f(kind="취향"), f(say=""), "글",
                                f(kind="gap", quote="", item="z", fix="")], s, {"s1"})
        self.assertEqual(got, [("s1", "a", "[틀린 곳] 속력이 아니라 속도의 변화예요 → $v_x$ 로 적어요"), ("s1", "", "[빠진 설명] 속력이 아니라 속도의 변화예요")])
        self.assertEqual(slidecheck.finds([f(slide="s2", quote="글")], s, {"s1"}), [])   # 점검하지 않는 장

    def test_later_group_knows_earlier_equations(self):
        """뒤 묶음에 앞 장의 식·번호·조건이 감. 실제 AI: 앞 장에 있는 조건을 모르고 '처음 나오는데 조건이 없다'고 알림."""
        doc = deck({"id": "s1", "title": "얇은 용수철", "cols": [[T("a", "조금만 늘어날 때"), E("b", "F=kx", no="(1-1)", bubble={"text": "크기만"})]]}, {"id": "s2", "cols": [[T("c", "식 없는 장")]]},
                   {"id": "s3", "cols": [[E("d", "F=kx", again=True)]]}, {"id": "s4", "cols": [[E("e", "U=1")]]})
        got = slidecheck.before(doc, doc["slides"][2:])
        self.assertEqual(got, ["얇은 용수철: $F=kx$ (1-1) | 조금만 늘어날 때 / 크기만"])
        self.assertEqual(slidecheck.before(doc, doc["slides"]), [])
        ask = lambda b: slideprompt.review(course="", lesson="", slides=[], look=["s3"], titles=[], symbols=[], passed=[], pages=[], pics=[], before=b)
        self.assertIn("- " + got[0], ask(got))
        self.assertNotIn("이미 나온 식", ask([]))
        long = deck(*({"id": f"s{n}", "title": f"{n}장", "cols": [[T(f"t{n}", "가" * 3000), E(f"e{n}", "x=1")]]} for n in range(60)))
        got = slidecheck.before(long, long["slides"][-1:])
        self.assertLessEqual(sum(map(len, got)), slidecheck.MAX_BEFORE_ALL)
        self.assertTrue(got[-1].startswith("58장"))   # 가까운 장을 남김

    def test_problem_goes_without_the_solution(self):
        s = deck({"id": "s1", "kind": "example", "title": "일 구하기 (1/2)", "cols": [[T("q", "힘 3 N 으로 2 m 밀었다"), T("h", "먼저 식을 세운다", 1), E("e", "W=Fs", 1)]]},
                 {"id": "s2", "kind": "example", "title": "일 구하기 (2/2)", "cols": [[E("r", "W=Fs", again=True), E("a", "W = 6\\ \\text{J}", 1, answer=True, unit="J")]]},
                 {"id": "s3", "kind": "example", "title": "답이 글인 문제", "cols": [[T("t", "글")]]})["slides"]
        got = slidecheck.problems(s, {"s1", "s2", "s3"})
        self.assertEqual([(g["title"], g["slide"], g["item"], g["answers"]) for g in got], [("일 구하기", "s2", "a", [(6.0, "J", "W = 6\\ \\text{J}")])])
        text = slideprompt.solve("물리", [(g["title"], g["ask"], 1) for g in got])
        self.assertIn("힘 3 N", text)
        for no in ("먼저 식을", "W=Fs", "6\\"):
            self.assertNotIn(no, text)
        self.assertEqual(slidecheck.problems(s, {"s3"}), [])
        d = lambda *v: len(slidecheck.differs([{"n": 1, "values": [{"value": a, "unit": u} for a, u in v]}], got))
        self.assertEqual([d((6, "J")), d((6.05, "J")), d((600, "cJ")), d(), d((5, "J")), d((-6, "J")), d((60, "J")), d((5, "N"), (6, "J"))], [0, 0, 0, 0, 1, 1, 1, 0])
        self.assertEqual(slidecheck.differs(["글", {"n": 1, "values": ["글"]}], got), [])


class Check(NotesFlow):
    """의견 시험의 바탕(가짜 진도표·가짜 AI)을 같이 씀."""

    def check(self, *replies, **body):
        self.replies += replies
        code, got = self.call("/check", **body)
        self.wait()
        return code, got

    def find(self, **k):
        return {"slide": "s2", "item": "a1", "kind": "wrong", "quote": "늘어난 길이", "say": "까닭이 틀려요", "fix": "이렇게 고쳐요", **k}

    def test_check_then_ask_to_fix(self):
        self.assertEqual(self.view()["left"], 3)
        plan = self.req("GET", f"/api/slide-notes/{self.sid}/check")[1]
        self.assertEqual((plan["n"], plan["pages"], plan["book"]), (3, [], None))
        self.assertEqual(self.check({"finds": [self.find(), self.find(slide="s1", item="p1", quote="앞 장의 글")]})[0], 200)
        v = self.view()
        self.assertEqual(([(n["page"], n["state"], n["text"]) for n in v["notes"]], v["left"], v["check"], self.deck()["rev"]),
                         ([("s2", "found", "[틀린 곳] 까닭이 틀려요 → 이렇게 고쳐요"), ("s1", "found", "[틀린 곳] 까닭이 틀려요 → 이렇게 고쳐요")], 0, None, 1))
        self.assertEqual(self.asked[0]["system"], slideprompt.REVIEW)
        self.assertNotIn("aa.png", self.asked[0]["prompt"])
        self.assertIn("바뀐 장이 없어요", self.call("/check")[1]["error"])
        self.assertEqual(self.call("/ask", page="s2")[0], 400)   # 찾은 것은 고르기 전에는 의견이 아님
        n2, n1 = [n["id"] for n in v["notes"]]
        self.replies = [{"reply": "고쳤어요", "ops": [{"op": "set", "id": "a1", "value": {"text": "바른 글"}}]}]
        self.assertEqual(self.call(f"/{n2}/take")[0], 200)
        self.wait()
        self.assertIn("(항목 a1) [틀린 곳] 까닭이 틀려요", self.asked[1]["prompt"])
        self.assertEqual(self.view()["answers"]["s2"]["changes"][0]["on"], True)
        self.call("/use", page="s2", pick=[0], rev=1)
        self.assertEqual(self.view()["left"], 1)                 # 바뀐 장만 다시
        self.req("DELETE", f"/api/slide-notes/{self.sid}/{n1}")  # 넘기기
        self.assertEqual(self.view()["notes"], [])
        self.check({"finds": [self.find(quote="바른 글"), self.find(slide="s1", item="p1", quote="앞 장의 글")]})
        self.assertIn("[점검할 장] s2\n", self.asked[2]["prompt"])
        self.assertEqual([n["page"] for n in self.view()["notes"]], ["s2"])
        self.assertEqual(self.call("/999/take")[0], 400)

    def test_findings_of_another_version_are_marked(self):
        """점검한 뒤 글이 바뀌거나 앞 판으로 돌아가면 바랜 것으로(12-28 학교 PC). 같은 글로 돌아오면 다시 맞음."""
        self.check({"finds": [self.find()]})
        old = lambda: [n.get("old", False) for n in self.view()["notes"]]
        self.assertEqual(old(), [False])
        edit = lambda text, rev: self.req("POST", f"/api/lesson-slides/{self.sid}/edit", {"ops": [{"op": "set", "slide": "s2", "id": "a1", "value": {"text": text}}], "rev": rev})
        was = next(x["text"] for s in self.deck()["doc"]["slides"] for c in s["cols"] for x in c if x["id"] == "a1")
        self.assertEqual(edit("다른 글", self.deck()["rev"])[0], 200)
        self.assertEqual(old(), [True])
        edit(was, self.deck()["rev"])
        self.assertEqual(old(), [False])

    def test_passed_ones_are_told_and_not_shown_again(self):
        self.check({"finds": [self.find()]})
        self.req("DELETE", f"/api/slide-notes/{self.sid}/{self.view()['notes'][0]['id']}")
        self.req("POST", f"/api/lesson-slides/{self.sid}/edit", {"rev": 1, "ops": [{"op": "set", "slide": "s2", "id": "a3", "value": {"text": "바뀜"}}]})
        self.check({"finds": [self.find()]})
        self.assertIn("- [틀린 곳] 까닭이 틀려요", self.asked[1]["prompt"])
        self.assertEqual(self.view()["notes"], [])

    def test_picture_finding_goes_to_the_list(self):
        self.check({"finds": [self.find(item="f1", kind="gap", quote="용수철")]})
        self.call(f"/{self.view()['notes'][0]['id']}/take")
        self.wait()
        self.assertEqual((self.view()["notes"][0]["state"], len(self.asked)), ("list", 1))

    def test_errors_stop_and_are_shown(self):
        self.check(ai.AIError("한도를 다 썼어요"))
        v = self.view()
        self.assertEqual((v["errors"], v["check"], v["left"]), ({"": "한도를 다 썼어요"}, None, 3))
        self.check({"finds": []})
        self.assertEqual((self.view()["errors"], self.view()["left"]), ({}, 0))
        self.assertEqual(self.call("/check", texts={"가": "글"})[0], 400)

    def test_solves_again(self):
        doc = json.loads(json.dumps(DECK))
        doc["slides"].append({"id": "x1", "kind": "example", "title": "일 구하기", "eye": "3쪽", "cols": [[T("x2", "힘 3 N 으로 2 m 밀었다"), E("x3", "W = 9\\ \\text{J}", 1, answer=True)]]})
        with patch.object(slidestore, "_sweep"):
            slidestore.put(self.db, self.config.data_dir, self.step, doc, "시험")
        self.check({"finds": []}, {"solved": [{"n": 1, "values": [{"value": 6, "unit": "J"}]}]})
        self.assertEqual([(n["page"], n["item"], n["text"][:22]) for n in self.view()["notes"]], [("x1", "x3", "[답] 문제만 다시 풀어 보니 6 J 이"[:22])])
        self.assertNotIn("9\\", self.asked[1]["prompt"])


class WithBook(DraftFlow):
    """가짜 교과서(12쪽)를 고른 차시: 어느 쪽을 보내고 가린 문제를 어떻게 지키는지."""

    def test_pages_pictures_and_covered_problem(self):
        cover = {"step": self.step, "levels": {}, "covers": [{"page": 3, "no": "2", "box": [0.1, 0.5, 0.9, 0.7]}], "cuts": []}
        self.assertEqual(self.req("PUT", "/api/slide-draft", cover)[0], 200)
        with patch.object(slidestore, "_sweep"):
            slidestore.put(self.db, self.config.data_dir, self.step, deck({"id": "p2-a", "eye": "", "cols": [[T("t1", "앞 묶음의 글")]]}, {"id": "p5-a", "eye": "", "cols": [[T("t2", "뒤 묶음의 글")]]}), "시험")
        sid = self.deck()["id"]
        plan = self.req("GET", f"/api/slide-notes/{sid}/check")[1]
        self.assertEqual((plan["n"], plan["pages"], plan["book"], [c["page"] for c in plan["covers"]]), (2, [2, 3, 4, 5, 6], self.book, [3]))
        asker = slidenotes.asker(self.db, self.config)

        def go(texts):
            for p in plan["pages"]:
                slidedraft.writer(self.db, self.config).put_page(self.step, p, JPG + str(p).encode())
            self.db.execute("DELETE FROM lesson_slide_checks")
            self.asked.clear()
            self.replies = ['{"finds": []}'] * 2
            self.assertEqual(self.req("POST", f"/api/slide-notes/{sid}/check", {"texts": texts})[0], 200)
            asker.thread and asker.thread.join(10)
            self.assertEqual(slidedraft.writer(self.db, self.config).pics, {})
            return [[x[-1:] for x in a["images"]] for a in self.asked]
        self.assertEqual(go({"3": "가리고 남은 글"}), [[b"2", b"3", b"4"], [b"5", b"6"]])   # 묶음마다 제 쪽만
        self.assertIn("가리고 남은 글", self.asked[0]["prompt"])
        self.assertNotIn("page 3", self.asked[0]["prompt"])
        self.assertNotIn("뒤 묶음의 글", self.asked[0]["prompt"])
        self.assertEqual(go({}), [[b"2", b"4"], [b"5", b"6"]])   # 가린 글이 안 오면 그 쪽은 빼고
        self.assertNotIn("page 3", self.asked[0]["prompt"])


for made, base in ((Check, NotesFlow), (WithBook, DraftFlow)):   # 바탕의 시험은 제 파일에서만
    for name in [n for n in dir(base) if n.startswith("test_")]:
        setattr(made, name, None)
del NotesFlow, DraftFlow, made, base


if __name__ == "__main__":
    unittest.main()
