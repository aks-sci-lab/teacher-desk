"""연수·회의·학부모 안내 슬라이드 (desk/slidetalk.py·desk/api/slidetalk.py·desk/docask.py). 자료와 답은 지어낸 것, 진짜 AI 는 부르지 않음."""
import json
import time
import unittest
from unittest.mock import patch

from desk import ai, docask, docmeta, slidenotes, slidedraft, sliderules, slidestore, slidetalkask
from tests.test_classroom_api import ApiBase

T = lambda i, text: {"id": i, "t": "text", "text": text, "step": 0}  # noqa: E731
REPLY = {"title": "학부모 총회 안내", "slides": [
    {"id": "s01", "kind": "cover", "eye": "가짜고", "title": "학부모 총회 안내", "cols": [], "note": "인사"},
    {"id": "s02", "kind": "explain", "title": "총회는 3월 17일이에요", "note": "정원은 250명입니다.", "cols": [[T("a1", "3월 17일(화) 오후 2시, 강당"), T("a2", "주차는 (확인 필요)")]]},
    {"id": "s03", "kind": "없는것", "title": "준비물", "note": "", "cols": [[T("a3", "실내화"), {"id": "a4", "t": "fig", "say": "그림", "step": 0}]]}]}
TALK = "총회는 3월 17일 화요일 오후 2시 강당. 실내화를 가져온다. 담당 김가온"


class Numbers(unittest.TestCase):
    def doc(self, text):
        return {"slides": [{"id": "s1", "title": "", "cols": [[T("a", text)]]}]}

    def test_only_numbers_not_in_the_source(self):
        for text, source, odd in (("1,200명", "1200명", []), ("09시 30분", "9시 30분", []), ("12.10까지", "12월 10일", []), ("3가지", "", []), ("정원 250명", "정원 25명", ["250"]), ("3.5%", "3%와 5%", [])):
            with self.subTest(text=text):
                self.assertEqual(sliderules.strange(self.doc(text), source), odd)


    def test_check_marks_without_brackets(self):
        """메모 첫 줄의 '확인 필요: …' 도 발표 전에 볼 곳(12-28 학교 PC)."""
        said = lambda text, note="": [m["text"] for m in sliderules.unsure({"slides": [{**self.doc(text)["slides"][0], "note": note}]}, [])]
        self.assertEqual(said("장소 (확인 필요)", "확인 필요: 자료마다 날짜가 달라요.\n안녕하세요"), ["'(확인 필요)' 2곳을 채워 주세요. 발표자 메모에도 있어요"])
        self.assertEqual(said("가", "(확인 필요: 날짜가 달라요)"), ["'(확인 필요)' 1곳을 채워 주세요. 발표자 메모에도 있어요"])
        self.assertEqual(said("신청서 확인 필요합니다"), [])

    def test_hidden_values_are_explained(self):
        """가려 보낸 전화번호([전화1])를 빈 자리로 알고 지우지 않게."""
        for text in (slidetalkask.RULES, slidetalkask.REVIEW):
            self.assertIn(docmeta.HIDDEN, text)


class Asking(unittest.TestCase):
    def test_asked_in_chat(self):
        for text, task in (("학부모 총회 안내 슬라이드 만들어 줘", "학부모 총회 안내"), ("AI 활용 연수 피피티 만들어줘", "AI 활용 연수"), ("부장 회의 파워포인트 자료 작성해 줘", "부장 회의")):
            with self.subTest(text=text), patch("desk.chatact.doc_card", return_value={"kind": "doc", "files": [], "left": 0, "warn": []}):
                p = docask.plan(None, {}, text, {})[0]
                self.assertEqual((p["task"], p["slides"], p["go"], p["request"]), (task, True, False, text))
        for text in ("슬라이드 어떻게 만들어?", "슬라이드 넘기는 법 알려 줘"):
            self.assertIsNone(docask._slides(None, {}, text, {}, None))


class Flow(ApiBase):
    def setUp(self):
        super().setUp()
        self.config, self.db = self.env.config, self.env.db
        self.config.values.update(ai_enabled=True, ai_work_provider="anthropic", ai_anthropic_key="k", ai_anthropic_model="claude-x")
        self.asked, self.replies = [], []
        p = patch.object(ai, "ask", side_effect=self.ask)
        p.start()
        self.addCleanup(p.stop)

    def tearDown(self):
        self.wait()
        super().tearDown()

    def ask(self, base, model, prompt, **k):
        self.asked.append(prompt)
        got = self.replies.pop(0)
        if isinstance(got, Exception):
            raise got
        return json.dumps(got, ensure_ascii=False)

    def wait(self):
        end = time.time() + 10
        while (slidedraft.writer(self.db, self.config).thread or slidenotes.asker(self.db, self.config).thread) and time.time() < end:
            time.sleep(0.01)

    def make(self, reply=REPLY, **body):
        self.replies.append(reply)
        code, got = self.req("POST", "/api/slide-talk", {"task": "학부모 총회 안내", "who": "학부모 안내", "size": "short", "files": [], "talk": TALK, **body})
        self.assertEqual(code, 200, got)
        self.wait()
        return got["id"]

    def deck(self, sid):
        return self.req("GET", f"/api/lesson-slides?step=-{sid}")[1]["slides"]

    def test_make(self):
        sid = self.make(request="학년 총회 피피티 만들어 줘")
        self.assertNotIn("학년 총회 피피티", self.asked[0])                                            # 할 일 칸에서 고친 말이 이김
        for there in ("총회는 3월 17일", "듣는 사람은 학부모", "표지까지 5장", "학부모 총회 안내"):
            self.assertIn(there, self.asked[0])
        d = self.deck(sid)
        self.assertEqual(([s["title"] for s in d["doc"]["slides"]], d["rev"], d["doc"]["ai"]), ([s["title"] for s in REPLY["slides"]], 1, True))
        self.assertEqual([x["t"] for c in d["doc"]["slides"][2]["cols"] for x in c], ["text"])      # 그림 자리는 받지 않음
        page = d["doc"]["slides"][1]["id"]
        says = [(m["text"], m.get("odd")) for m in d["marks"] if m["slide"] == page]
        self.assertTrue(any("250" in t and odd for t, odd in says), says)                             # 자료에 없는 수
        self.assertTrue(any("(확인 필요)" in t for t, _ in says), says)
        self.assertFalse(any("17" in t for t, _ in says))
        code, got = self.req("POST", f"/api/slide-talk/{sid}/okay", {"slide": page})
        self.assertEqual((code, [m for m in got["slides"]["marks"] if m.get("odd")]), (200, []))
        self.assertEqual([(x["id"], x["n"], x["busy"]) for x in self.req("GET", "/api/slide-talk")[1]["decks"]], [(sid, 3, False)])
        logs = " ".join(r["message"] for r in self.db.query("SELECT message FROM logs"))
        self.assertNotIn("총회", logs)

    def test_failed_then_again(self):
        sid = self.make(ai.AIError("한도를 다 썼어요"))
        self.assertIsNone(self.deck(sid))
        self.assertEqual(self.req("GET", f"/api/slide-draft/status?step=-{sid}")[1]["job"]["error"]["text"], "한도를 다 썼어요")
        self.replies.append(REPLY)
        self.assertEqual(self.req("POST", f"/api/slide-talk/{sid}/again", {"task": "총회 안내", "who": "회의", "size": "long"})[0], 200)
        self.wait()
        self.assertIn("총회는 3월 17일", self.asked[1])                                              # 같은 자료로
        self.assertIn("표지까지 14장", self.asked[1])
        first = {s["id"] for s in self.deck(sid)["doc"]["slides"]}
        self.replies.append(REPLY)
        self.req("POST", f"/api/slide-talk/{sid}/again", {"task": "총회 안내", "who": "회의", "size": "mid"})
        self.wait()
        d = self.deck(sid)
        self.assertEqual((d["rev"], first & {s["id"] for s in d["doc"]["slides"]}), (2, set()))
        info = self.req("GET", f"/api/slide-talk/{sid}")[1]
        self.assertEqual((info["task"], info["who"], info["size"]), ("총회 안내", "회의", "mid"))
        self.assertNotIn("material", info)

    def test_wrong_asks(self):
        for body in ({"task": ""}, {"who": "수업"}, {"size": "huge"}):
            self.assertEqual(self.req("POST", "/api/slide-talk", {"task": "안내", "files": [], **body})[0], 400, body)
        self.assertEqual(self.req("GET", "/api/slide-talk/99")[0], 400)
        self.config.values["ai_enabled"] = False
        self.assertEqual(self.req("POST", "/api/slide-talk", {"task": "안내", "files": []})[0], 400)

    def test_list_tells_why_not(self):
        """쓸 수 없는 AI 면 카드가 까닭을 먼저 말하게 (화면 talk.js)."""
        ai_now = lambda: self.req("GET", "/api/slide-talk")[1]["ai"]  # noqa: E731
        self.assertEqual((ai_now()["why"], ai_now()["slow"]), ("", False))
        self.config.values["ai_work_provider"] = "local"
        self.assertIn("LM Studio 로는", ai_now()["why"])
        self.config.values["ai_enabled"] = False
        self.assertTrue(ai_now()["why"])

    def test_notes_and_review_use_the_same_material(self):
        sid = self.make()
        s = self.deck(sid)["doc"]["slides"][1]
        self.assertEqual(self.req("POST", f"/api/slide-notes/{sid}", {"pages": [s["id"]], "item": "", "text": "준비물도 넣어 줘"})[0], 200)
        self.replies.append({"reply": "넣었어요.", "ops": [{"op": "set", "value": {"title": "3월 17일 총회"}}]})
        self.assertEqual(self.req("POST", f"/api/slide-notes/{sid}/ask", {"page": s["id"]})[0], 200)
        self.wait()
        self.assertIn("실내화를 가져온다", self.asked[1])
        self.assertIn("발표 원고", self.asked[1])
        self.replies.append({"finds": [{"slide": s["id"], "item": "", "kind": "made", "quote": "정원은 250명입니다.", "say": "정원은 자료에 없어요.", "fix": "빼요."}]})
        self.assertEqual(self.req("POST", f"/api/slide-notes/{sid}/check", {})[0], 200)
        self.wait()
        self.assertIn("실내화를 가져온다", self.asked[2])
        self.assertIn("[자료에 없음]", json.dumps(self.req("GET", f"/api/slide-notes/{sid}")[1]["notes"], ensure_ascii=False))

    def test_delete_and_undo(self):
        sid = self.make()
        with patch.object(slidestore, "_sweep"):
            code, got = self.req("DELETE", f"/api/lesson-slides/{sid}")
        self.assertEqual((code, self.req("GET", "/api/slide-talk")[1]["decks"]), (200, []))
        self.assertEqual(self.req("POST", "/api/undo", {"undo": got["undo"]})[0], 200)
        d = self.deck(self.req("GET", "/api/slide-talk")[1]["decks"][0]["id"])
        self.assertTrue(any(m.get("odd") for m in d["marks"]))

    def test_not_in_the_lesson_list(self):
        self.make()
        self.assertNotIn("학부모 총회", json.dumps(self.req("GET", "/api/lesson-slides")[1], ensure_ascii=False))


if __name__ == "__main__":
    unittest.main()
