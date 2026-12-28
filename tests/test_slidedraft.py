"""AI 가 차시 원고 쓰기 (PR 2b, desk/slidedraft.py·slideprompt.py·desk/api/slidedraft.py, providers 나눠 받기) 시험. 교과서와 답은 지어낸 것, 진짜 AI 는 부르지 않음."""
import io
import json
import threading
import time
import unittest
from unittest.mock import patch

from desk import ai, bookread, docmeta, lessons, lessonslides, privacy, providers, slidedraft, slideprompt, slidestore
from desk.slidedraft import DraftCut, DraftError
from tests.fake_slides import fake_deck
from tests.test_classroom_api import ApiBase
from tests.test_scanread import make_pdf, needs_pdf

JPG = b"\xff\xd8\xff\xe0 fake"
SECTIONS = [{"title": "01 용수철", "unit": "", "sub": "", "first": 2, "last": 4}, {"title": "02 진자", "unit": "", "sub": "", "first": 5, "last": 12}]


def answer(*slides, symbols=()):
    return json.dumps({"title": "가", "symbols": list(symbols), "slides": list(slides)}, ensure_ascii=False)


def page(n, *items, **k):
    return {"id": f"s{n:02d}", "kind": "explain", "eye": "", "title": f"장 {n}", "note": "", "cols": [list(items) or [{"id": "a1", "t": "text", "text": "본문", "step": 0}]], **k}


class Read(unittest.TestCase):
    def test_wrapping_words_and_single_backslashes(self):
        good = {"slides": [{"tex": r"\vec F=\frac{1}{2}\beta\theta\rho \nu \nabla x", "text": "첫 줄\n둘째 줄"}]}
        self.assertEqual(slidedraft.loads("원고입니다.\n```json\n" + json.dumps(good, ensure_ascii=False) + "\n```"), good)
        self.assertEqual(slidedraft.loads(json.dumps(good, ensure_ascii=False).replace("\\\\", "\\")), good)
        soft = {"slides": [{"tex": r"\frac{1}{2}\theta \nu"}]}          # \v 가 없으면 JSON 으로는 읽히지만 글자가 깨짐
        self.assertEqual(slidedraft.loads(json.dumps(soft).replace("\\\\", "\\")), soft)

    def test_cut_or_broken(self):
        with self.assertRaises(DraftCut):
            slidedraft.loads('{"slides": [{"id"\n\n' + docmeta.CUT_NOTE)
        for bad in ("", "미안해요", '{"slides": [', '{"slides": 3}', "[1]"):
            with self.subTest(bad=bad), self.assertRaises(DraftError):
                slidedraft.loads(bad)

    def test_tidy_ids_symbols_and_bare_subscripts(self):
        got = json.loads(answer(page(1, {"id": "a1", "t": "card", "head": "x_1 이란", "text": "$x_1$ 과 v_{0} 의 곱", "step": 0},
                                     {"id": "a2", "t": "table", "head": ["K_f"], "rows": [["값 a_1", "$b_1$"]], "step": 0},
                                     {"id": "a3", "t": "fig", "page": 3, "src": "img:x.png", "cut": {"p": 3}, "step": 0}, note="U_s 를 본다")))
        slides, _, said = slidedraft.tidy(got, "p3")
        a, b, c = slides[0]["cols"][0]
        self.assertEqual((slides[0]["id"], a["id"]), ("p3-s01", "p3-a1"))
        self.assertEqual((a["head"], a["text"], slides[0]["note"]), ("$x_1$ 이란", "$x_1$ 과 $v_{0}$ 의 곱", "$U_s$ 를 본다"))
        self.assertEqual((b["head"], b["rows"]), (["$K_f$"], [["값 $a_1$", "$b_1$"]]))
        self.assertFalse({"src", "cut"} & set(c))
        self.assertEqual(said, ["식으로 감싸지 않은 기호 5곳을 식으로 바꿨어요"])

    def test_units(self):
        book = {"sections": SECTIONS}
        got = slidedraft.units([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], book)
        self.assertEqual([(u["key"], u["title"], u["part"], u["pages"]) for u in got], [
            ("p1", "", "", [1]), ("p2", "01 용수철", "", [2, 3, 4]), ("p5", "02 진자", "1/2", [5, 6, 7]), ("p8", "02 진자", "2/2", [8, 9, 10])])
        self.assertEqual([u["pages"] for u in slidedraft.units([2, 3, 4], book, cuts=[4])], [[2, 3], [4]])

    def test_merge_keeps_page_order_and_other_slides(self):
        doc = {"slides": [{"id": "mine"}, {"id": "p5-s01"}, {"id": "p5-s02"}], "symbols": [{"tex": "m", "mean": "질량", "unit": "kg"}]}
        said = slidedraft.merge(doc, [{"id": "p2-s01"}], [{"tex": "m", "mean": "질량", "unit": "g"}, {"tex": "k", "mean": "상수", "unit": ""}], [2, 3])
        self.assertEqual([s["id"] for s in doc["slides"]], ["mine", "p2-s01", "p5-s01", "p5-s02"])
        self.assertEqual(([s["tex"] for s in doc["symbols"]], len(said)), (["m", "k"], 1))
        slidedraft.merge(doc, [{"id": "p5-s01", "new": 1}], [], [5, 6, 7])          # 다시 쓰면 그 자리에서 바뀜
        self.assertEqual([s["id"] for s in doc["slides"]], ["mine", "p2-s01", "p5-s01"])

    def test_rewriting_keeps_pictures_of_the_same_name(self):
        fig = lambda ref, page=3, **k: {"t": "fig", "ref": ref, "page": page, **k}
        pic = {"src": "img:a.png", "cut": {"p": 3}}
        doc = {"slides": [{"id": "p2-s01", "cols": [[fig("그림 Ⅲ. 1-2", **pic), fig("탐구 사진", src="img:b.png")]]}], "symbols": []}
        new = [fig("그림 III.1-2", 4), fig("그림 Ⅲ. 1-2(가)"), fig("탐구 사진", 9), fig("탐구 사진")]
        slidedraft.merge(doc, [{"id": "p2-s01", "cols": [new]}], [], [2, 3])
        self.assertEqual([x.get("src") for x in new], ["img:a.png", None, None, "img:b.png"])
        self.assertEqual((new[0]["cut"], new[0]["page"]), ({"p": 3}, 4))

    def test_fix_must_keep_numbers_answers_and_pictures(self):
        old = {"id": "p2-s01", "sec": "가", "cols": [[{"id": "e", "t": "eq", "tex": "a=b", "no": "(1)"}, {"id": "f", "t": "fig", "src": "img:1.png"}]]}
        fig = {"id": "f", "t": "fig", "page": 3}
        ok = [{"id": "x", "cols": [[{"id": "e", "t": "eq", "tex": "a=b", "no": "(1)"}]]}, {"id": "y", "cols": [[fig]]}]
        slidedraft.check_fix(old, ok)
        self.assertEqual((ok[0]["id"], ok[1]["sec"], fig["src"]), ("p2-s01", "가", "img:1.png"))
        for bad in ([], [{"id": "x", "cols": [[fig]]}], [{"id": "x", "cols": [[{"id": "e", "t": "eq", "tex": "a=b", "no": "(1)"}]]}]):
            with self.subTest(bad=bad), self.assertRaises(DraftError):
                slidedraft.check_fix(old, bad)


class Prompt(unittest.TestCase):
    def test_no_facts_from_outside_the_book(self):
        """확인 안 된 사실이 원고에 섞이지 않게(선생님 2026-12-24 "확인 된것만 출처를 밝히고")."""
        self.assertIn("교과서에 없는 사실(연도, 사람, 기관, 사례, 수치)은 쓰지 않는다", slideprompt.rules("한국사"))

    def test_answers_and_conditions_stay_on_screen(self):
        """실제 AI 로 써 보니 질문 18개 가운데 답이 화면에 온전한 것이 3개뿐이었음(2026-12-24)."""
        for want in ("답의 자리도 둔다", "note 에만 두지 말고", "두 줄의 step 을 같게", "note 첫 줄에 '확인 필요'와 까닭"):
            self.assertIn(want, slideprompt.rules("화학"))
        self.assertIn("질문의 답, 작도 단계는 하나도", slideprompt.fix("{}", [], "", 680))

    def test_name_masking_leaves_the_rules_alone(self):
        """늘 같은 지시 글이 이름·학번 가림에 걸리면 AI 가 규칙을 못 읽음."""
        for text in (slideprompt.rules("고급 물리학"), slideprompt.fix("{}", ["아래로 48px 넘쳐요"], '{"p25-a1": 113}', 680)):
            self.assertEqual(privacy.protect(text, None, students=["김가온", "이하늘"])[0], text)

    def test_lesson_text(self):
        k = dict(course="물리", lesson="용수철", title="01 용수철", sections=["01 용수철"], level="same", hidden=["3쪽 2번"], dropped=["02 진자"], size=8,
                 first=True, last=False, eqs=[("(1-1)", "F=-kx")], symbols=[{"tex": "k", "mean": "상수", "unit": "N/m"}], pages=[(3, "늘어난 길이"), (None, "")])
        text = slideprompt.lesson(**k)
        for want in ("문제: 3쪽 2번", "소단원: 02 진자", "(1-1): F=-kx", "k: 상수 (N/m)", "하얗게 덮인", "[교과서 3쪽에서 뽑은 글]\n늘어난 길이", "표지(cover)", "정리 장은 두지 않는다"):
            self.assertIn(want, text)
        self.assertIn("[물리]", slideprompt.rules("고급 물리학"))
        self.assertNotIn("[물리]", slideprompt.rules("화학"))


def sse(*events, tail=b""):
    return io.BytesIO(b"".join(b"event: x\ndata: " + json.dumps(e).encode() + b"\n\n" for e in events) + tail)


START = {"type": "message_start", "message": {"id": "m1", "content": [], "usage": {"input_tokens": 9}}}
BODY = [START, {"type": "ping"}, {"type": "content_block_start", "index": 0, "content_block": {"type": "thinking", "thinking": ""}},
        {"type": "content_block_delta", "index": 0, "delta": {"type": "signature_delta", "signature": "z"}},
        {"type": "content_block_start", "index": 1, "content_block": {"type": "text", "text": ""}},
        {"type": "content_block_delta", "index": 1, "delta": {"type": "text_delta", "text": "가"}},
        {"type": "content_block_delta", "index": 1, "delta": {"type": "text_delta", "text": "나"}}]


class Stream(unittest.TestCase):
    CONFIG = {"ai_anthropic_key": "k" * 20}

    def ask(self, reply, max_tokens=64000, model="claude-x", effort=None):
        class Opener:
            def open(_, req, timeout):
                self.sent = json.loads(req.data)
                return reply
        with patch("desk.providers.urllib.request.build_opener", return_value=Opener()):
            return providers.api_chat(self.CONFIG, "anthropic", model, "지시", "질문", max_tokens, 30, effort=effort)

    def test_long_answer_comes_in_pieces(self):
        end = lambda why: [{"type": "message_delta", "delta": {"stop_reason": why}, "usage": {"output_tokens": 5}}, {"type": "message_stop"}]
        self.assertEqual(self.ask(sse(*BODY, *end("end_turn"))), "가나")
        self.assertTrue(self.sent["stream"])
        self.assertTrue(self.ask(sse(*BODY, *end("max_tokens"))).endswith(docmeta.CUT_NOTE))
        with self.assertRaises(ai.AIError):
            self.ask(sse(*BODY, *end("refusal")))

    def test_thinking_ate_the_whole_answer(self):
        with self.assertRaises(ai.AIError) as e:
            self.ask(sse(*BODY[:4], {"type": "message_delta", "delta": {"stop_reason": "max_tokens"}, "usage": {}}, {"type": "message_stop"}))
        self.assertEqual(e.exception.kind, "cut")

    def test_effort_goes_only_to_models_that_know_it(self):
        whole = json.dumps({"id": "m", "content": [{"type": "text", "text": "답"}], "stop_reason": "end_turn", "usage": {}}).encode()
        sent = lambda model, effort="medium": self.ask(io.BytesIO(whole), 2500, model, effort) and self.sent.get("output_config")
        for model in ("claude-opus-5-6", "claude-opus-5", "claude-opus-4-5-20251101", "claude-sonnet-4-6", "claude-sonnet-5", "claude-haiku-5-5", "claude-fable-5-2"):
            self.assertEqual(sent(model), {"effort": "medium"}, model)
        for model in ("claude-haiku-4-5", "claude-sonnet-4-5-20250929", "claude-sonnet-4-20250514", "claude-opus-4-1", "claude-3-7-sonnet-latest"):
            self.assertIsNone(sent(model), model)
        self.assertIsNone(sent("claude-opus-5-6", None))   # 다른 기능은 전과 같음

    def test_short_answer_is_not_streamed(self):
        whole = {"id": "m", "content": [{"type": "text", "text": "짧은 답"}], "stop_reason": "end_turn", "usage": {}}
        self.assertEqual(self.ask(io.BytesIO(json.dumps(whole).encode()), 2500), "짧은 답")
        self.assertNotIn("stream", self.sent)

    def test_broken_streams(self):
        for reply, kind in ((sse(*BODY), "net"), (sse(START, {"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}}), "busy"),
                            (sse(START, tail=b"data: {oops\n"), "other"), (sse(START, {"type": "content_block_delta", "index": 7, "delta": {"type": "text_delta", "text": "a"}}), "other")):
            with self.subTest(kind=kind), self.assertRaises(ai.AIError) as e:
                self.ask(reply)
            self.assertEqual(e.exception.kind, kind)


@needs_pdf
class Flow(ApiBase):
    def setUp(self):
        super().setUp()
        self.config, self.db = self.env.config, self.env.db
        self.config.values.update(ai_enabled=True, ai_work_provider="claude_cli")
        self.req("POST", "/api/lessons/courses", {"subj": "가짜물리", "classes": ["2-1"]})
        lessons.add_steps(self.db, lessons.all_courses(self.db)[0]["id"], [("", "용수철과 진자")])
        self.step = self.db.one("SELECT id FROM lesson_steps")["id"]
        self.book = bookread.add(self.config.data_dir, "가짜.pdf", make_pdf([f"page {n}" for n in range(1, 13)]))
        bookread.set_pick(self.db, self.config.data_dir, self.step, self.book, [2, 3, 4, 5, 6])
        self.mock = patch.object(bookread, "sections", return_value=SECTIONS)
        self.mock.start()
        self.asked, self.replies, self.hold = [], [], None
        self.fake = patch.object(ai, "ask", side_effect=self.reply)
        self.fake.start()

    def tearDown(self):
        self.wait()
        while bookread._JOBS:
            time.sleep(0.01)
        self.fake.stop()
        self.mock.stop()
        super().tearDown()

    def reply(self, base, model, prompt, **k):
        self.asked.append({"prompt": prompt, **k})
        if self.hold:
            self.hold.wait(5)
        r = self.replies.pop(0)
        if isinstance(r, Exception):
            raise r
        return r

    def wait(self):
        end = time.time() + 10
        while slidedraft.writer(self.db, self.config).thread and time.time() < end:
            time.sleep(0.01)

    def start(self, units, texts=None, skip_page=None):
        w = slidedraft.writer(self.db, self.config)
        for p in (2, 3, 4, 5, 6):
            if p != skip_page:
                w.put_page(self.step, p, JPG + str(p).encode())
        return self.req("POST", "/api/slide-draft/start", {"step": self.step, "units": units, "texts": texts or {}})

    def view(self):
        return self.req("GET", f"/api/slide-draft?step={self.step}")[1]

    def deck(self):
        return slidestore.for_step(self.db, self.step)

    def test_two_sections_become_one_deck(self):
        eq = {"id": "e", "t": "eq", "tex": "F=-kx", "no": "(1-1)", "step": 0}
        self.replies = [answer(page(1, kind="cover", cols=[]), page(2, eq), symbols=[{"tex": "k", "mean": "상수", "unit": "N/m"}]), answer(page(1))]
        self.assertEqual(self.start(["p2", "p5"])[0], 200)
        self.wait()
        d = self.deck()
        self.assertEqual([s["id"] for s in d["doc"]["slides"]], ["p2-s01", "p2-s02", "p5-s01"])
        self.assertEqual([s["sec"] for s in d["doc"]["slides"]], ["01 용수철", "01 용수철", "02 진자"])
        self.assertEqual((d["doc"]["ai"], d["doc"]["source"]["book"], d["rev"], d["title"]), (True, self.book, 2, "용수철과 진자"))
        a, b = self.asked
        self.assertEqual([x[-1:] for x in a["images"]], [b"2", b"3", b"4"])
        self.assertEqual(a["max_tokens"], slidedraft.MAX_TOKENS)
        self.assertIn("표지(cover)", a["prompt"])
        self.assertIn("(1-1): F=-kx", b["prompt"])
        self.assertIn("k: 상수 (N/m)", b["prompt"])
        v = self.view()
        self.assertEqual(([u["done"] for u in v["units"]], v["job"]["now"], sorted(v["fit"])), ([2, 1], None, ["p2-s01", "p2-s02", "p5-s01"]))
        self.assertEqual(slidedraft.writer(self.db, self.config).pics, {})
        self.assertFalse(any("page 2" in r["message"] or "F=-kx" in r["message"] for r in self.db.query("SELECT message FROM logs")))

    def test_goal_slide_gets_the_standard_number_from_the_app(self):
        std = [{"code": "12고물01-01", "text": "힘을 식으로 나타낸다."}]
        found = {"areas": [{"id": 7, "name": "수행 A", "ratio": 20, "method": "보고서"}], "area": 7, "stds": std, "std": ["12고물01-01"], "goal": "", "file": "", "picked": {}}
        self.replies = [answer(page(1, kind="goal", eye="학습 목표"), page(2, eye="[12고물09-09]"))]
        with patch.object(slidedraft.slideplan, "look", return_value=found):
            self.assertEqual(self.start(["p2"])[0], 200)
            self.wait()
        self.assertIn("수행평가 영역: 수행 A (방법: 보고서)", self.asked[0]["prompt"])
        doc = self.deck()["doc"]
        self.assertEqual((doc["slides"][0]["eye"], doc["source"]["area"], doc["source"]["std"]), ("학습 목표 [12고물01-01]", "수행 A", std))
        self.assertEqual([m["slide"] for m in lessonslides.marks(doc) if "성취기준" in m["text"]], ["p2-s02"])

    def test_no_words_at_all_can_be_split(self):
        self.replies = [ai.AIError("생각만 함", kind="cut")]
        self.start(["p2"])
        self.wait()
        self.assertEqual(self.asked[0]["effort"], "medium")
        e = self.view()["job"]["error"]
        self.assertEqual((e["cut"], e["key"]), (True, "p2"))
        self.assertIn("둘로 나눠", e["text"])

    def test_skip_cover_and_plan(self):
        box = [0.1, 0.5, 0.9, 0.7]
        plan = {"step": self.step, "levels": {"p5": "skip"}, "covers": [{"page": 3, "no": "2", "box": box}], "cuts": []}
        self.assertEqual(self.req("PUT", "/api/slide-draft", plan)[0], 200)
        self.assertEqual(self.req("PUT", "/api/slide-draft", {**plan, "covers": [{"page": 3, "box": [0, 0, 2, 1]}]})[0], 400)
        self.assertEqual(self.start(["p2"])[0], 400)                    # 가린 쪽은 가린 글을 함께 보내야 함
        self.replies = [answer(page(1, {"id": "a", "t": "text", "text": "문제 2 를 풀자", "step": 0}))]
        self.assertEqual(self.start(["p2", "p5"], {"3": "가리고 남은 글"})[0], 200)
        self.wait()
        text = self.asked[0]["prompt"]
        self.assertEqual(len(self.asked), 1)                            # 뺀 소단원은 묻지 않음
        self.assertIn("가리고 남은 글", text)
        self.assertNotIn("page 3", text)
        self.assertIn("소단원: 02 진자", text)
        self.assertIn("쪽 2번", text)
        self.assertTrue([m for m in self.deck()["marks"] if "빼기로 한 문제" in m["text"]])
        saved = json.loads(json.dumps(lessons.delete_step(self.db, self.step)))    # 차시를 지웠다 되살려도 가린 문제가 남음
        self.step, _ = lessons.restore_step(self.db, saved)
        self.assertEqual((self.view()["covers"][0]["box"], self.view()["units"][1]["level"]), (box, "skip"))

    def pick(self, pages, book=None):
        bookread.set_pick(self.db, self.config.data_dir, self.step, book or self.book, pages)

    def plan(self, **k):
        v = self.view()
        return self.req("PUT", "/api/slide-draft", {"step": self.step, "levels": {u["key"]: u["level"] for u in v["units"]}, "cuts": v["cuts"],
                                                    "covers": [{x: c[x] for x in ("page", "no", "box")} for c in v["covers"]], **k})[0]

    def test_covered_problem_survives_leaving_the_page_out(self):
        self.plan(covers=[{"page": 3, "no": "2", "box": [0.1, 0.5, 0.9, 0.7]}])
        self.pick([2, 4])                                               # 가린 쪽을 잠깐 빼고 다른 것을 저장
        self.assertEqual((self.view()["covers"], self.plan(levels={"p2": "more"})), ([], 200))
        self.pick([2, 3, 4])
        self.assertEqual([c["no"] for c in self.view()["covers"]], ["2"])
        self.assertEqual(self.plan(covers=[]), 200)                     # 보이는 것은 풀 수 있음
        self.assertEqual(self.view()["covers"], [])

    def test_other_book_starts_clean_and_comes_back(self):
        self.plan(covers=[{"page": 3, "no": "2", "box": [0.1, 0.5, 0.9, 0.7]}], levels={"p2": "more", "p5": "skip"})
        self.replies = [answer(page(1))]
        self.start(["p2"], {"3": "남은 글"})
        self.wait()
        other = bookread.add(self.config.data_dir, "둘째.pdf", make_pdf([f"other {n}" for n in range(1, 13)]))
        self.pick([2, 3, 4], other)
        v = self.view()
        self.assertEqual(([(u["level"], u["done"]) for u in v["units"]], v["covers"]), ([("same", 0)], []))
        self.replies = [answer(page(1))]
        self.assertEqual(self.start(["p2"])[0], 200)
        self.wait()
        self.assertEqual([s["id"] for s in self.deck()["doc"]["slides"]], ["p2-s01", f"b{other[:4]}p2-s01"])   # 앞 책으로 쓴 장은 그대로
        self.assertEqual(self.view()["units"][0]["done"], 1)
        self.pick([2, 3, 4])
        v = self.view()
        self.assertEqual((v["units"][0]["done"], [c["no"] for c in v["covers"]]), (1, ["2"]))

    def test_first_page_left_out_still_finds_its_slides(self):
        cover = lambda n: page(n, kind="cover", cols=[])
        self.replies = [answer(cover(1), page(2, kind="goal"), page(3))]
        self.start(["p2"])
        self.wait()
        self.pick([3, 4, 5, 6])
        self.assertEqual([(u["key"], u["done"]) for u in self.view()["units"]], [("p3", 3), ("p5", 0)])
        self.replies = [answer(cover(1), page(2, kind="goal"), page(3))]
        self.start(["p3"])
        self.wait()
        self.assertEqual([s["id"] for s in self.deck()["doc"]["slides"]], ["p3-s01", "p3-s02", "p3-s03"])

    def test_written_unit_keeps_its_first_page(self):
        """앞쪽을 빼면 똑같이 나누는 자리가 밀려, 이미 쓴 쪽이 앞 묶음에 또 들어갔음 (12-28)."""
        self.pick(list(range(5, 13)))
        self.assertEqual([u["pages"] for u in self.view()["units"]], [[5, 6, 7, 8], [9, 10, 11, 12]])
        self.replies = [answer(page(1), page(2))]
        for p in range(9, 13):
            slidedraft.writer(self.db, self.config).put_page(self.step, p, JPG)
        self.assertEqual(self.start(["p9"])[0], 200)
        self.wait()
        self.pick(list(range(7, 13)))
        got = self.view()
        self.assertEqual(([u["pages"] for u in got["units"]], got["cuts"]), ([[7, 8], [9, 10, 11, 12]], []))

    def test_written_unit_keeps_its_last_page(self):
        """원고를 쓴 뒤 쪽을 더해도, 이미 쓴 쪽이 새 묶음에 또 들어가지 않음 (12-28 7차 점검)."""
        self.pick(list(range(5, 10)))
        self.assertEqual([u["pages"] for u in self.view()["units"]], [[5, 6, 7, 8, 9]])
        self.replies = [answer(page(1), page(2))]
        for p in range(5, 10):
            slidedraft.writer(self.db, self.config).put_page(self.step, p, JPG)
        self.assertEqual(self.start(["p5"])[0], 200)
        self.wait()
        self.pick(list(range(5, 11)))
        self.assertEqual([u["pages"] for u in self.view()["units"]], [[5, 6, 7, 8, 9], [10]])

    def test_only_one_opening(self):
        self.plan(levels={"p2": "skip"})                                # 뒤 소단원을 먼저 쓰고
        self.replies = [answer(page(1, kind="cover", cols=[]), page(2, kind="goal"), page(3))]
        self.start(["p5"])
        self.wait()
        self.plan(levels={})                                            # 앞 소단원을 나중에
        self.replies = [answer(page(1, kind="cover", cols=[]), page(2, kind="goal"), page(3))]
        self.start(["p2"])
        self.wait()
        self.assertEqual([s["id"] for s in self.deck()["doc"]["slides"]], ["p2-s01", "p2-s02", "p2-s03", "p5-s03"])
        self.plan(levels={"p2": "skip"})                                # 뒤 소단원만 다시 써도 표지는 앞의 것
        self.replies = [answer(page(1, kind="cover", cols=[]), page(2, kind="goal"), page(3))]
        self.start(["p5"])
        self.wait()
        self.assertEqual([s["id"] for s in self.deck()["doc"]["slides"]], ["p2-s01", "p2-s02", "p2-s03", "p5-s03"])

    def test_half_of_a_section_left_out(self):
        self.pick([5, 6, 7, 8, 9, 10])
        self.plan(levels={"p8": "skip"})
        self.replies = [answer(page(1))]
        w = slidedraft.writer(self.db, self.config)
        for p in (5, 6, 7):
            w.put_page(self.step, p, JPG)
        self.assertEqual(self.req("POST", "/api/slide-draft/start", {"step": self.step, "units": ["p5"], "texts": {}})[0], 200)
        self.wait()
        self.assertRegex(self.asked[0]["prompt"], r"소단원: 02 진자 가운데 교과서 [^\n]*쪽 내용만")
        self.assertEqual(self.start(["p5", "p99"])[0], 400)              # 모르는 묶음이 있으면 말없이 빼지 않음

    def test_error_stops_the_rest_and_keeps_what_is_written(self):
        self.replies = [answer(page(1)), "{\n\n" + docmeta.CUT_NOTE]
        self.start(["p2", "p5"])
        self.wait()
        e = self.view()["job"]["error"]
        self.assertEqual((e["key"], e["cut"], len(self.deck()["doc"]["slides"])), ("p5", True, 1))
        self.replies = [ai.AIError("한도를 다 썼어요"), answer(page(1))]
        self.start(["p2", "p5"])
        self.wait()
        self.assertEqual((self.view()["job"]["error"]["text"], len(self.replies)), ("한도를 다 썼어요", 1))
        self.req("POST", "/api/slide-draft/seen", {"step": self.step})
        self.assertIsNone(self.view()["job"]["error"])

    def test_stop_finishes_only_the_current_one(self):
        self.hold, self.replies = threading.Event(), [answer(page(1))]
        self.start(["p2", "p5"])
        end = time.time() + 10
        while not self.asked and time.time() < end:
            time.sleep(0.01)
        self.assertEqual(self.start(["p2"])[1]["job"]["wait"], [{"kind": "unit", "key": "p5"}])   # 두 번 눌러도 한 번만
        self.assertEqual(self.req("POST", "/api/slide-draft/stop", {"step": self.step})[1]["job"]["wait"], [])
        self.hold.set()
        self.wait()
        self.assertEqual(len(self.deck()["doc"]["slides"]), 1)

    def test_fit_ok_split_and_ask(self):
        self.replies = [answer(page(1), page(2), page(3, {"id": "e", "t": "eq", "tex": "a=b", "no": "(1)", "step": 0}))]
        self.start(["p2"])
        self.wait()
        d = self.deck()
        two = d["doc"]["slides"][1]
        half = lambda i: {**two, "title": f"장 2 ({i}/2)", "cols": [[{"id": f"h{i}", "t": "text", "text": "반", "step": 0}]]}
        ask = {"slide": "p2-s03", "say": ["식 1개가 단보다 넓어요"], "sizes": {"p2-e": 110}, "room": 680}
        fixed = [page(3, {"id": "p2-e", "t": "eq", "tex": "a=b", "no": "(1)", "step": 0}), page(4, {"id": "z", "t": "text", "text": "나머지", "step": 0})]
        self.replies = [answer(*fixed)]
        body = {"step": self.step, "rev": d["rev"], "ok": ["p2-s01"], "swap": {"p2-s02": [half(1), half(2)]}, "asks": [ask]}
        self.assertEqual(self.req("POST", "/api/slide-draft/fit", {**body, "rev": 99})[0], 409)
        self.assertEqual(self.req("POST", "/api/slide-draft/fit", {**body, "ok": 3})[0], 400)
        self.assertEqual(self.req("POST", "/api/slide-draft/fit", body)[0], 200)
        self.wait()
        self.assertEqual([s["id"] for s in self.deck()["doc"]["slides"]], ["p2-s01", "p2-s02", "p2-s02b", "p2-s03", "p2-s03b"])
        self.assertEqual(self.view()["fit"], {"p2-s02": 0, "p2-s02b": 0, "p2-s03": 1, "p2-s03b": 1})
        self.assertIn("단보다 넓어요", self.asked[-1]["prompt"])
        self.replies = [answer(page(3))]                                 # 식을 잃은 답은 버리고 그대로 둠
        self.req("POST", "/api/slide-draft/fit", {**body, "rev": self.deck()["rev"], "ok": [], "swap": {}})
        self.wait()
        self.assertEqual(len(self.deck()["doc"]["slides"]), 5)
        self.assertNotIn("p2-s03", self.view()["fit"])
        self.assertIn("그대로 두었어요", self.view()["said"][-1])

    def test_who_can_write(self):
        for provider, ok in (("claude_cli", True), ("local", False), ("agy_cli", False)):
            self.config.values["ai_work_provider"] = provider
            self.assertEqual(not self.view()["ai"]["why"], ok, provider)
        self.assertEqual(self.start(["p2"])[0], 400)

    def test_appends_to_a_teacher_deck(self):
        slidestore.open_bundle(self.db, self.config.data_dir, self.step, json.dumps(fake_deck()).encode())
        n = len(self.deck()["doc"]["slides"])
        self.replies = [answer(page(1))]
        self.start(["p2"])
        self.wait()
        self.assertEqual((len(self.deck()["doc"]["slides"]), self.deck()["doc"]["slides"][-1]["id"]), (n + 1, "p2-s01"))


if __name__ == "__main__":
    unittest.main()
