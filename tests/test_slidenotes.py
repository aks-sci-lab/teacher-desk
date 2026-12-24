"""슬라이드에 의견 달아 고치기 (PR 4, desk/slidenotes.py·desk/api/slidenotes.py). 원고와 답은 지어낸 것, 진짜 AI 는 부르지 않음."""
import io
import json
import threading
import time
import unittest
import zipfile
from unittest.mock import patch

from desk import ai, lessons, lessonslides, slidenotes, slidestore, undo
from tests.test_classroom_api import ApiBase

T = lambda i, text, step=0, **k: {"id": i, "t": "text", "text": text, "step": step, **k}  # noqa: E731
DECK = {"v": 1, "title": "용수철", "ai": True, "symbols": [{"tex": "k", "mean": "용수철 상수", "unit": "N/m", "page": 3}], "skip": [{"page": 9, "no": "7"}], "rules": ["존댓말로"], "slides": [
    {"id": "s1", "kind": "explain", "title": "앞 장", "note": "", "cols": [[T("p1", "앞 장의 글")]]},
    {"id": "s2", "kind": "derive", "title": "가운데", "eye": "3쪽", "note": "메모", "cols": [[T("a1", "늘어난 길이 $x$"), {"id": "a2", "t": "eq", "tex": "F=-kx", "no": "(1-1)", "step": 1, "bubble": {"text": "음의 부호", "at": {"x": 9, "y": 9, "w": 200}}}],
                                                                               [{"id": "f1", "t": "fig", "ref": "그림 1-1", "say": "용수철", "page": 3, "step": 0, "src": "img:aa.png"}, T("a3", "끝", 2)]]},
    {"id": "s3", "kind": "explain", "title": "뒤 장", "note": "", "cols": [[T("q1", "뒤 장의 글")]]}]}


def slide(n=1):
    return lessonslides.check(json.loads(json.dumps(DECK)))[0]["slides"][n]


class Ops(unittest.TestCase):
    def read(self, *ops):
        return slidenotes.read_ops(list(ops), slide())

    def test_only_this_slide_and_known_things(self):
        """다른 장·없는 항목·모르는 칸·그림 파일은 받지 않음."""
        for bad in ({"op": "set", "id": "p1", "value": {"text": "앞 장을 바꿈"}}, {"op": "del", "id": "없음"}, {"op": "del"}, {"op": "delSlide"}, {"op": "merge"}, "글",
                    {"op": "set", "id": "f1", "value": {"src": "img:x.png", "cut": {}, "at": {"x": 1, "y": 1, "w": 100}}}, {"op": "set", "id": "a1", "value": {"id": "z", "t": "eq"}},
                    {"op": "set", "id": "a1", "value": {"text": "늘어난 길이 $x$"}}, {"op": "add", "col": 0, "value": {"t": "video"}}, {"op": "add", "col": 0, "before": "q1", "value": T("", "글")},
                    {"op": "newSlide", "value": {"cols": [[{"id": "p1"}]]}}, {"op": "set", "value": {"kind": "beyond", "id": "x"}}):
            self.assertEqual(self.read(bad), [], bad)
        got = self.read({"op": "set", "slide": "s1", "id": "a1", "value": {"text": "x_1 만큼", "src": "img:x"}})[0]
        self.assertEqual((got["slide"], got["value"]), ("s2", {"text": "$x_1$ 만큼"}))   # 장 번호는 앱이 붙이고, 글 속 기호는 $ 로

    def test_bubble_stays_where_the_teacher_put_it(self):
        self.assertEqual(self.read({"op": "set", "id": "a2", "value": {"bubble": {"text": "반대 방향"}}})[0]["value"]["bubble"], {"text": "반대 방향", "at": {"x": 9, "y": 9, "w": 200}})

    def test_nothing_moves_twice(self):
        new = {"op": "newSlide", "value": {"title": "새", "cols": [[{"id": "a3"}]]}}
        self.assertEqual([o["op"] for o in self.read({"op": "del", "id": "a3"}, {"op": "del", "id": "a3"}, new)], ["del"])
        self.assertEqual(self.read({"op": "newSlide", "value": {"cols": [[{"id": "a3"}, {"id": "a3"}]]}}), [])

    def test_which_are_on(self):
        """누른 곳과 새로 넣은 것은 켜고, 같은 장의 다른 곳은 끔. 까닭을 댄 꼭 필요한 것만 켬."""
        ops = self.read({"op": "set", "id": "a1", "value": {"text": "가"}}, {"op": "set", "id": "a3", "value": {"text": "나"}}, {"op": "set", "id": "a2", "value": {"tex": "F=-ky"}, "need": True, "why": "기호가 바뀜"},
                        {"op": "del", "id": "a3", "need": True}, {"op": "add", "col": 0, "value": T("", "새 글")})
        self.assertEqual([slidenotes._is_on(o, {"a1"}) for o in ops], [True, False, True, False, True])
        self.assertTrue(all(slidenotes._is_on(o, {""}) for o in ops))   # 장 전체에 단 의견
        self.assertEqual([slidenotes._say(o, slide()) for o in ops], ["글 고치기", "글 고치기", "식 고치기", "글 지우기", "글 넣기"])

    def test_applied(self):
        doc = lessonslides.check(json.loads(json.dumps(DECK)))[0]
        ops = self.read({"op": "del", "id": "a1"}, {"op": "add", "col": 0, "before": "a1", "value": T("", "사이에 넣음", 0.5)},
                        {"op": "newSlide", "value": {"title": "새 장", "cols": [[{"id": "a3"}, T("", "더 적음", 3)]]}}, {"op": "set", "value": {"title": "고친 제목"}})
        got, n = slidenotes.applied(doc, "s2", ops)
        self.assertEqual(([s["title"] for s in got["slides"]], n), (["앞 장", "고친 제목", "새 장", "뒤 장"], 2))
        one, two = got["slides"][1:3]
        self.assertEqual([(x.get("text") or x.get("tex") or x["say"], x["step"]) for c in one["cols"] for x in c], [("사이에 넣음", 1), ("F=-kx", 2), ("용수철", 0)])
        self.assertEqual([(x["text"], x["step"]) for x in two["cols"][0]], [("끝", 0), ("더 적음", 1)])
        self.assertEqual((one["id"], two["cols"][0][0]["id"], one["cols"][1][0]["src"]), ("s2", "a3", "img:aa.png"))
        self.assertEqual(doc["slides"][1]["title"], "가운데")   # 받은 원고는 그대로


class Flow(ApiBase):
    def setUp(self):
        super().setUp()
        self.config, self.db = self.env.config, self.env.db
        self.config.values.update(ai_enabled=True, ai_work_provider="anthropic", ai_anthropic_key="k", ai_anthropic_model="claude-x")
        self.req("POST", "/api/lessons/courses", {"subj": "가짜물리", "classes": ["2-1"]})
        lessons.add_steps(self.db, lessons.all_courses(self.db)[0]["id"], [("", "용수철")])
        self.step = self.db.one("SELECT id FROM lesson_steps")["id"]
        with patch.object(slidestore, "_sweep"):
            slidestore.put(self.db, self.config.data_dir, self.step, json.loads(json.dumps(DECK)), "시험")
        self.sid = self.deck()["id"]
        self.asked, self.replies, self.hold = [], [], None
        p = patch.object(ai, "ask", side_effect=self.ask)
        p.start()
        self.addCleanup(p.stop)

    def tearDown(self):
        if self.hold:
            self.hold.set()
        self.wait()
        super().tearDown()

    def ask(self, base, model, prompt, **k):
        self.asked.append({"prompt": prompt, **k})
        if self.hold:
            self.hold.wait(5)
        got = self.replies.pop(0)
        if isinstance(got, Exception):
            raise got
        return got if isinstance(got, str) else json.dumps(got, ensure_ascii=False)

    def deck(self):
        return slidestore.for_step(self.db, self.step)

    def call(self, tail="", **body):
        return self.req("POST", f"/api/slide-notes/{self.sid}{tail}", body)

    def view(self):
        return self.req("GET", f"/api/slide-notes/{self.sid}")[1]

    def wait(self):
        a, end = slidenotes.asker(self.db, self.config), time.time() + 10
        while a.thread and time.time() < end:
            time.sleep(0.01)

    def send(self, *notes, reply, page="s2"):
        for item, text in notes:
            self.assertEqual(self.call(pages=[page], item=item, text=text)[0], 200)
        self.replies.append(reply)
        self.assertEqual(self.call("/ask", page=page)[0], 200)
        self.wait()
        return self.view()

    def test_ask_look_and_use(self):
        v = self.send(("a1", "더 짧게"), ("", "제목을 할 일로"), reply={"reply": "짧게 줄였어요.", "ops": [
            {"op": "set", "id": "a1", "value": {"text": "늘어난 $x$"}}, {"op": "set", "value": {"title": "힘 구하기"}}, {"op": "set", "id": "p1", "value": {"text": "다른 장"}}]})
        a = v["answers"]["s2"]
        self.assertEqual((a["reply"], a["old"], [c["say"] for c in a["changes"]], len(a["notes"])), ("짧게 줄였어요.", False, ["글 고치기", "제목 고치기"], 2))
        self.assertEqual(self.deck()["rev"], 1)                 # 저절로 바뀌지 않음
        p = self.asked[0]["prompt"]
        for there in ("(항목 a1) 더 짧게", "(장 전체) 제목을 할 일로", "앞 장: 앞 장  뒤 장: 뒤 장", "k: 용수철 상수 (N/m)", "존댓말로", "9쪽 7번", "F=-kx"):
            self.assertIn(there, p)
        for no in ("앞 장의 글", "뒤 장의 글", "aa.png"):       # 다른 장의 글과 그림 파일은 보내지 않음
            self.assertNotIn(no, p)
        self.assertEqual(len(self.asked), 1)                    # 한 장의 의견은 한 번에
        look = self.call("/look", page="s2", pick=[1])[1]["slides"]
        self.assertEqual(([s["title"] for s in look], self.deck()["rev"]), (["힘 구하기"], 1))
        self.assertEqual(self.call("/use", page="s2", pick=[1], rev=9)[0], 409)
        self.assertEqual(self.call("/use", page="s2", pick=[7], rev=1)[0], 400)
        code, got = self.call("/use", page="s2", pick=[1], rev=1)
        s = got["slides"]["doc"]["slides"][1]
        self.assertEqual((code, got["slides"]["rev"], s["title"], s["cols"][0][0]["text"]), (200, 2, "힘 구하기", "늘어난 길이 $x$"))   # 끈 것은 안 바뀜
        v = self.view()
        self.assertEqual((v["notes"], v["answers"]), ([], {}))
        logs = " ".join(r["message"] for r in self.db.query("SELECT message FROM logs"))
        self.assertNotIn("더 짧게", logs)

    def test_other_slides_keep_their_numbers(self):
        """한 장에 글을 넣어도 다른 장의 답을 쓸 수 있고, 지운 항목의 번호를 새 항목이 받지 않음."""
        doc = json.loads(json.dumps(DECK))
        for x in (x for s in doc["slides"] for c in s["cols"] for x in c):
            x["id"] = ""   # 앱이 번호를 매기는 원고
        with self.db.lock:
            slidestore.put(self.db, self.config.data_dir, self.step, doc, "시험")
        deck = self.deck()
        last = deck["doc"]["slides"][2]
        self.send((last["cols"][0][0]["id"], "짧게"), page="s3", reply={"reply": "$x<0$", "ops": [{"op": "set", "id": last["cols"][0][0]["id"], "value": {"text": "짧은 글"}}]})
        edit = lambda *ops: self.req("POST", f"/api/lesson-slides/{deck['id']}/edit", {"ops": list(ops), "rev": self.deck()["rev"]})
        self.assertEqual(edit({"op": "add", "slide": "s1", "col": 0, "value": {"t": "text", "text": "새 글"}})[0], 200)
        self.assertEqual(self.deck()["doc"]["slides"][2], last)
        self.assertFalse(self.view()["answers"]["s3"]["old"])
        self.assertEqual(edit({"op": "add", "slide": "s3", "col": 0, "value": {"t": "text", "text": "남길 글"}}, {"op": "del", "slide": "s3", "id": last["cols"][0][0]["id"]})[0], 200)
        edit({"op": "add", "slide": "s3", "col": 0, "value": {"t": "text", "text": "또 새 글"}})
        self.assertNotIn(last["cols"][0][0]["id"], [x["id"] for x in self.deck()["doc"]["slides"][2]["cols"][0]])

    def test_question_needs_no_change(self):
        v = self.send(("a2", "왜 음수예요?"), reply={"reply": "힘이 늘어난 쪽과 반대라서요.", "ops": []})
        self.assertEqual((v["answers"]["s2"]["changes"], v["errors"]), ([], {}))
        v = self.call("/close", page="s2", done=True)[1]
        self.assertEqual((v["notes"], v["answers"], self.deck()["rev"]), ([], {}, 1))

    def test_slide_changed_meanwhile(self):
        """의견을 보낸 뒤 그 장을 고쳤으면 답을 쓰지 않음. 다른 장을 고친 것은 괜찮음."""
        self.send(("a1", "짧게"), reply={"reply": "", "ops": [{"op": "set", "id": "a1", "value": {"text": "짧음"}}]})
        edit = lambda s, i, rev: self.req("POST", f"/api/lesson-slides/{self.sid}/edit", {"rev": rev, "ops": [{"op": "set", "slide": s, "id": i, "value": {"text": "손으로 고침"}}]})
        edit("s1", "p1", 1)
        self.assertFalse(self.view()["answers"]["s2"]["old"])
        edit("s2", "a3", 2)
        self.assertTrue(self.view()["answers"]["s2"]["old"])
        self.assertIn("다시 보내", self.call("/use", page="s2", pick=[0], rev=3)[1]["error"])
        self.replies = [{"reply": "", "ops": [{"op": "set", "id": "a1", "value": {"text": "새 답"}}]}]
        self.call("/ask", page="s2")
        self.wait()
        self.assertEqual(self.call("/use", page="s2", pick=[0], rev=3)[1]["slides"]["doc"]["slides"][1]["cols"][0][0]["text"], "새 답")

    def test_picture_note_goes_to_the_list(self):
        self.call(pages=["s2"], item="f1", text="화살표를 크게")
        self.assertEqual(self.view()["notes"][0]["state"], "list")
        self.assertEqual(self.call("/ask", page="s2")[0], 400)   # 그림 의견만 있으면 묻지 않음
        z = lambda plain: zipfile.ZipFile(io.BytesIO(slidestore.bundle(self.db, self.config.data_dir, self.sid, plain, "" if plain else slidenotes.wish(self.db, self.sid))))
        text = z(False).read("부탁.md").decode()
        self.assertIn("2장 '가운데', 그림 1-1 용수철 (장 s2, 항목 f1): 화살표를 크게", text)
        self.assertNotIn("부탁.md", z(True).namelist())          # 다른 선생님께 줄 것에는 없음
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as out:
            out.writestr("원고.json", json.dumps(DECK))
            out.writestr("부탁.md", text)
        self.assertNotIn("원고가 쓰지 않는 파일 1개는 넣지 않았어요", slidestore.read_bundle(buf.getvalue())[2])

    def test_many_slides_are_asked_one_by_one(self):
        self.assertEqual(self.call(pages=["s1", "s3"], item="p1", text="존댓말로")[0], 200)
        self.assertEqual([(n["page"], n["item"]) for n in self.view()["notes"]], [("s1", ""), ("s3", "")])
        self.replies = [{"reply": "가", "ops": []}, {"reply": "나", "ops": []}]
        self.hold = threading.Event()
        self.call("/ask", page="s1")
        v = self.call("/ask", page="s3")[1]
        self.assertEqual(set(v["asking"]), {"s1", "s3"})
        self.call("/ask", page="s3")                             # 두 번 눌러도 한 번만
        self.hold.set()
        self.wait()
        self.assertEqual({k: a["reply"] for k, a in self.view()["answers"].items()}, {"s1": "가", "s3": "나"})
        self.assertEqual(len(self.asked), 2)

    def test_bad_answers_and_errors(self):
        v = self.send(("a1", "짧게"), reply={"reply": "고쳤어요", "ops": [{"op": "set", "id": "p1", "value": {"text": "다른 장"}}]})
        self.assertIn("쓸 수 없어요", v["errors"]["s2"])
        self.replies = [ai.AIError("생각만 함", kind="cut"), ai.AIError("한도를 다 썼어요")]
        for want in (slidenotes.CUT, "한도를 다 썼어요"):
            self.call("/ask", page="s2")
            self.wait()
            self.assertEqual(self.view()["errors"]["s2"], want)
        self.assertEqual(len(self.view()["notes"]), 1)          # 의견은 남음
        for body in ({"pages": ["s2"], "text": " "}, {"pages": [], "text": "가"}, {"pages": ["없음"], "text": "가"}, {"pages": ["s2"], "item": "p1", "text": "가"}, {"pages": "s2", "text": "가"}):
            self.assertEqual(self.call(**body)[0], 400, body)
        self.config.values["ai_work_provider"] = "local"
        self.assertEqual(self.call("/ask", page="s2")[0], 400)

    def test_beyond_slide_is_not_asked(self):
        doc = json.loads(json.dumps(DECK))
        doc["slides"].append({"id": "b1", "kind": "beyond", "title": "바깥 이야기", "cols": [[T("b1a", "글")]],
                              "beyond": {"type": "life", "page": 3, "min": 5, "sources": [{"org": "가", "title": "나", "url": "https://sci.go.kr/1", "quotes": ["다"]}]}})
        with patch.object(slidestore, "_sweep"):
            slidestore.put(self.db, self.config.data_dir, self.step, doc, "시험")
        self.assertEqual(self.call(pages=["b1"], text="고쳐")[0], 400)
        self.send(("", "짧게"), page="s3", reply={"reply": "", "ops": []})
        self.assertNotIn("바깥 이야기", self.asked[0]["prompt"])

    def test_delete_and_undo_keeps_notes(self):
        self.call(pages=["s2"], item="a1", text="짧게")
        token = slidestore.delete(self.db, self.config.data_dir, self.sid)
        self.assertEqual(self.db.query("SELECT * FROM lesson_slide_notes"), [])
        slidestore.undelete(self.db, undo.take(self.db, token)[1])
        self.assertEqual([n["text"] for n in self.view()["notes"]], ["짧게"])


if __name__ == "__main__":
    unittest.main()
