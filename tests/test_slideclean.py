"""슬라이드 디자인 조각 거르기 (desk/slideclean.py)와, 원고를 고칠 때 디자인이 따라가는 규칙. 원고는 지어낸 것."""
import copy
import json
import re
import unittest

from desk import lessonslides, slidecheck, slideclean, slidedraft, slideedit
from desk.lessonslides import SlideError
from desk.slideclean import Reject
from tests.fake_slides import fake_deck

SYM = [{"tex": "k", "mean": "용수철 상수"}]
HTML = ('<div class="abs" style="left:128px;top:92px;width:1664px"><x-i id="eye" class="small main"/><x-i id="title" class="title"/></div>'
        '<x-i id="f1" class="abs" style="left:128px;top:300px;width:700px"/><x-i id="e1" class="body"/><x-i id="e2" class="eq"/><x-i id="e3" class="small"/>'
        '<svg class="abs" style="left:900px;top:300px" width="200" height="200" viewBox="0 0 200 200"><path data-step="1" d="M0 0L10 10" stroke="var(--main)"/></svg>'
        '<x-m data-step="2" class="small">k</x-m><p class="small">늘어난 길이</p>'
        '<x-bar data-step="1" kind="bar" v="1" max="2" style="width:100px;height:200px"/>')


def deck(html=HTML, sid="s04", **k):
    doc = fake_deck()
    next(s for s in doc["slides"] if s["id"] == sid)["design"] = {"html": html, **k}
    return doc


def check(doc):
    return lessonslides.check(copy.deepcopy(doc))[0]


def slide(doc, sid="s04"):
    return next(s for s in doc["slides"] if s["id"] == sid)


def done(doc, *ops):
    return check(slideedit.apply(copy.deepcopy(doc), list(ops)))


BASE = slide(check(fake_deck()))


class Clean(unittest.TestCase):
    def ok(self, extra="", html=HTML):
        return slideclean.clean(html + extra, BASE, SYM)

    def test_steps_become_items(self):
        body, told = self.ok()
        self.assertEqual((body.count('data-with="e2"'), body.count('data-with="e3"'), "data-step" in body, told), (2, 1, False, []))
        self.assertEqual(slideclean.clean(body, BASE, SYM)[0], body)             # 다시 걸러도 그대로
        self.assertIn('data-with="e3"', self.ok('<p data-step="9">힘</p>')[0])     # 없는 차례는 마지막에
        self.assertNotIn("data-", self.ok(html=HTML.replace('<x-i id="e2"', '<x-i data-step="2" id="e2"'))[0].split('id="e2"')[1].split("/x-i")[0])

    def test_what_shows_before_the_click(self):
        self.assertEqual(slideclean.early(self.ok()[0], BASE), ["이름표 '늘어난 길이'"])
        self.assertEqual(slideclean.early(self.ok(html=HTML.replace('<path data-step="1"', "<path"))[0], BASE)[0], "svg(left:900px, top:300px) 의 도형 1개 가운데 1개")
        still = copy.deepcopy(BASE)
        for x in (x for col in still["cols"] for x in col):
            x["step"] = 0
        whole = HTML.replace('<path data-step="1"', "<path").replace('<svg class="abs" style="left:900px', '<svg data-step="1" class="abs" style="left:900px')   # 그림 전체에 단 차례도 살림
        self.assertEqual(slideclean.early(self.ok(html=whole)[0], BASE), ["이름표 '늘어난 길이'"])
        self.assertEqual(slideclean.early(self.ok()[0], still), [])   # 누르기가 없는 장은 볼 것 없음

    def test_answer_in_a_code_box(self):
        self.assertEqual(self.ok(html=f"여기 있어요\n```html\n{HTML}\n```")[0], self.ok()[0])

    def test_dangerous_things_do_not_stay(self):
        for bad in ("<script>alert(1)</script>", '<div onclick="alert(1)"/>', '<div style="background:url(http://a.example/x)"/>', '<iframe src="http://a.example"/>',
                    '<svg><use href="http://a.example/#x"/></svg>', '<svg onload="x()"/>', '<div style="position:fixed;left:1px;behavior:url(x)"/>', "<style>*{}</style>",
                    '<svg><foreignObject><div/></foreignObject></svg>', '<svg><path fill="url(#a)" d="M0 0"/></svg>', '<div class="nav zoom" id="x"/>', '<div data-s="0"/>',
                    '<svg><animate attributeName="href" values="javascript:1"/></svg>', '<p>&lt;script&gt;x&lt;/script&gt;</p>'):
            with self.subTest(bad=bad):
                body = self.ok(bad)[0].lower()
                for word in ("<script", "onclick", "onload", "http", "url(", "<style", "<iframe", "foreignobject", "animate", "href", "nav", "data-s=", "fixed", 'id="x"'):
                    self.assertNotIn(word, body)
        for bad in ("<!DOCTYPE r [<!ENTITY a 'b'>]>", "<?xml version='1.0'?>", "<div>", '<div class="a" class="b"/>', "<div>" * 3000 + "</div>" * 3000, "가" * 70000):
            with self.subTest(bad=bad[:20]), self.assertRaises(Reject):
                self.ok(bad)

    def test_told_why_it_is_sent_back(self):
        for extra, why in (('<x-i id="p176-a3"/>', "p176-a3"), ('<x-i id="e1"/>', "두 번"), ('<x-i id="e1" part="head"/>', "e1/head"), ("<x-m>E=mc^3</x-m>", "원고에 없어요"),
                           ("<p>스물네 글자를 훌쩍 넘기는 긴 이름표는 문장이라 받지 않습니다</p>", "24자"), ("<svg><text>글</text></svg>", "text"), ("<table/>", "table"),
                           ('<svg><path d="M0 0 L"/></svg>', "path"), ("<path d='M0 0L1 1'/>", "자리"), ('<p><x-i id="e1"/></p>', "자리"),
                           ('<x-bar kind="bar" v="3" max="2" style="width:9px;height:9px"/>', "max"), ('<x-bar kind="bar" v="3"/>', "width"),
                           ('<x-bar kind="cells" v="2.5" style="width:9px;height:9px"/>', "정수"), ('<x-bar kind="pie" v="1" style="width:9px;height:9px"/>', "pie")):
            with self.subTest(extra=extra), self.assertRaisesRegex(Reject, why):
                self.ok(extra)

    def test_no_words_are_lost(self):
        with self.assertRaisesRegex(Reject, "e3"):
            self.ok(html=HTML.replace('<x-i id="e3" class="small"/>', ""))
        s = slide(check(fake_deck()), "s07")
        cells = "".join(f'<x-i id="t1" r="{r}" c="{c}"/>' for r in range(3) for c in range(3))
        html = f'<x-i id="title"/><x-i id="t2"/>{cells}'
        body, _ = slideclean.clean(html, s)
        self.assertEqual(slideclean.look({**s, "design": {"html": body}}), [("표의 머리글이 화면에 다 나오지 않아요", False)])
        body, _ = slideclean.clean(html + "".join(f'<x-i id="t1" r="head" c="{c}"/>' for c in range(3)), s)
        self.assertEqual(slideclean.look({**s, "design": {"html": body}}), [])
        with self.assertRaisesRegex(Reject, "t1/2/2"):
            slideclean.clean(html.replace('<x-i id="t1" r="2" c="2"/>', ""), s)

    def test_id_rule_is_the_same_as_the_deck(self):
        for v in ("p176-a3", "b1f2p3-i7r", "가", "a b", "a.b", ""):
            self.assertEqual(bool(slideclean.re.fullmatch(slideclean.P_ID, v)), bool(lessonslides.P_ID.fullmatch(v)))


class Deck(unittest.TestCase):
    def setUp(self):
        self.doc = check({**deck(), "look": "paper"})

    def off(self, *ops, sid="s04"):
        return slide(done(self.doc, *ops), sid)["design"].get("off", False)

    def test_kept_and_dropped(self):
        d = slide(self.doc)["design"]
        self.assertEqual((set(d), self.doc["look"], check(self.doc) == self.doc), ({"html"}, "paper", True))
        self.assertNotIn("look", check({**fake_deck(), "look": "x"}))
        for bad in ("<div>", "", 3, "<path d='M0 0L1 1'/>"):
            doc, said = lessonslides.check(deck(bad))
            self.assertNotIn("design", slide(doc))
            self.assertTrue(any("디자인" in t for t in said))
        self.assertTrue(slide(check(deck("<p>글</p>")))["design"]["off"])          # 원고와 안 맞는 것은 두고 지금 틀로

    def test_follows_the_deck(self):
        value = lambda **v: {"op": "set", "slide": "s04", "value": v}
        self.assertFalse(self.off(value(title="다른 제목", note="메모")))
        self.assertFalse(self.off({**value(text="고친 글"), "id": "e1"}))
        self.assertFalse(self.off({"op": "move", "slide": "s04", "id": "e3", "col": 0}, {"op": "moveSlide", "slide": "s04"}))
        add = {"op": "add", "slide": "s04", "col": 0, "value": {"t": "text", "text": "새 글"}}
        self.assertTrue(self.off(add))
        self.assertTrue(self.off({"op": "del", "slide": "s04", "id": "e3"}))
        self.assertTrue(self.off({"op": "merge", "slide": "s05"}))
        got = done(self.doc, add)
        new = next(x["id"] for c in slide(got)["cols"] for x in c if x.get("text") == "새 글")
        self.assertEqual(slide(done(got, {"op": "del", "slide": "s04", "id": new}))["design"], slide(self.doc)["design"])   # 도로 빼면 디자인도 돌아옴

    def test_pictures_follow_the_item(self):
        s = slide(done(self.doc, {"op": "set", "slide": "s04", "id": "e2", "value": {"step": 5}}))
        self.assertEqual((s["cols"][1][1]["step"], s["design"]), (2, slide(self.doc)["design"]))   # 숫자가 아니라 항목에 묶여 있음

    def test_copy_and_split(self):
        doc = done(self.doc, {"op": "copySlide", "slide": "s04"})
        a, b = doc["slides"][3:5]
        self.assertEqual((a, "off" in b["design"]), (slide(self.doc), False))
        for x in (x for c in b["cols"] for x in c):
            self.assertIn(f'<x-i id="{x["id"]}"', b["design"]["html"])
        self.assertIn(f'data-with="{b["cols"][1][1]["id"]}"', b["design"]["html"])
        s = slide(self.doc)
        pair = [{**s, "cols": [s["cols"][0]]}, {**s, "cols": [s["cols"][1]]}]
        doc = done(self.doc, {"op": "split", "slide": "s04", "pair": pair})
        self.assertEqual((doc["slides"][3]["design"]["off"], "design" in doc["slides"][4]), (True, False))

    def test_beyond_slide_keeps_its_source_line(self):
        s = {"id": "z", "kind": "beyond", "title": "가", "cols": [], "design": {"html": '<x-i id="title"/>'},
             "beyond": {"type": "life", "sources": [{"org": "가", "title": "나", "url": "https://www.nasa.gov/x"}]}}
        doc = check({"v": 1, "slides": [s]})
        self.assertNotIn("design", doc["slides"][0])

    def test_picture_check(self):
        says = lambda doc: [m["text"] for m in lessonslides.marks(doc) if m["slide"] == "s04" and "그림" in m["text"]]
        self.assertEqual(says(self.doc), ["AI 가 그린 그림이 있어요. 내용과 맞는지 봐 주세요"])
        seen = done(self.doc, {"op": "design", "slide": "s04", "value": "seen"})
        self.assertEqual(says(seen), [])
        self.assertEqual(says(done(seen, {"op": "set", "slide": "s04", "value": {"title": "글만 바꿈"}})), [])
        self.assertIn("숫자나 그림이 바뀌었어요", says(done(seen, {"op": "set", "slide": "s04", "value": {"title": "3배로 당긴다"}}))[0])
        self.assertEqual([m for m in lessonslides.marks(done(seen, {"op": "copySlide", "slide": "s04"})) if m.get("seen")], [])   # 복제한 장은 다시 묻지 않음
        odd = check(deck(HTML.replace('v="1" max="2"', 'v="7" max="8"')))
        self.assertIn("7", says(odd)[1])
        self.assertEqual([bool(m.get("seen")) for m in lessonslides.marks(odd) if m["slide"] == "s04"], [True, False])   # [그림 맞아요] 단추는 하나
        lessonslides.forget_checks(seen)                                          # 다른 데서 온 묶음은 다시 확인
        self.assertEqual(len(says(seen)), 1)

    def test_ops(self):
        self.assertNotIn("design", slide(done(self.doc, {"op": "design", "slide": "s04", "value": None})))
        self.assertEqual(done(self.doc, {"op": "look", "value": "warm"})["look"], "warm")
        for bad in ({"op": "design", "slide": "s05", "value": None}, {"op": "design", "slide": "s04", "value": "<p/>"}, {"op": "look", "value": "x"},
                    {"op": "set", "slide": "s04", "value": {"design": None}}):
            with self.subTest(bad=bad), self.assertRaises(SlideError):
                done(self.doc, bad)

    def test_ai_never_sees_or_writes_it_with_the_text(self):
        plain = slide(check(fake_deck()))
        quiet = copy.deepcopy(slide(self.doc))
        quiet["design"]["html"] = re.sub(r"<p\b.*?</p>", "", quiet["design"]["html"])
        self.assertEqual(slidecheck._sum(quiet), slidecheck._sum(plain))   # 모양만 바꿔도 내용 점검은 그대로 맞음. 새 이름표가 있으면 다시 봄(test_slidedress.py)
        self.assertNotIn("design", json.dumps(slidecheck.lean(slide(self.doc))))
        slides, _, _ = slidedraft.tidy({"slides": [copy.deepcopy(slide(self.doc))]}, "p1")
        self.assertNotIn("design", slides[0])


if __name__ == "__main__":
    unittest.main()
