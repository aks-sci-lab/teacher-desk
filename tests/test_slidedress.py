"""AI 가 슬라이드에 디자인 입히기 (PR 3, desk/slidedress.py·desk/api/slidedress.py). 원고와 답은 지어낸 것, 진짜 AI 는 부르지 않음."""
import base64
import json
import unittest

from desk import ai, lessonslides, slidecheck, slideclean, slidedress, slidedressask, slidestore
from tests import test_slidenotes

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 20
SPOTS = {"s1": '<x-i id="title" class="title"/><x-i id="p1" class="body"/>', "s3": '<x-i id="title" class="title"/><x-i id="q1" class="body"/>'}
PIC = '<svg class="abs" style="left:900px;top:300px" width="400" height="300" viewBox="0 0 400 300"><rect x="0" y="0" width="90" height="90" fill="var(--main)"/></svg>'
SEE = {"s1": {"p1": [5.5, 0]}, "s2": {"a1": [5.5, 0]}, "s3": {"q1": [5.5, 0]}}


class Flow(test_slidenotes.Flow):
    """앞 준비(가짜 교과·차시·AI)는 의견 시험의 것을 그대로 씀. 그 시험들은 다시 돌리지 않음."""

    def wait(self):
        """뒤에서 쓰는 것이 끝날 때까지."""
        d = slidedress.dresser(self.db, self.config)
        for _ in range(500):
            if not d.threads:
                return
            test_slidenotes.time.sleep(.01)
        self.fail("끝나지 않음")

    def go(self, *pages):
        got = self.req("POST", "/api/slide-dress", {"id": self.sid, "sizes": {p: SEE[p] for p in pages}})
        self.wait()
        return got

    def run_now(self):
        return self.req("GET", f"/api/slide-dress?id={self.sid}")[1]["run"]

    def seen(self, page, turn, say=(), pic=PNG):
        self.req("POST", "/api/slide-dress/seen", {"id": self.sid, "page": page, "round": turn, "say": list(say), **({"pic": base64.b64encode(pic).decode()} if pic else {})})
        self.wait()

    def design(self, n):
        return self.deck()["doc"]["slides"][n].get("design")

    def test_write_look_fix_save(self):
        """쓰고 → 화면이 재고 찍고 → 그림과 함께 한 번 고치고 → 새 판. 한 번에 입힌 것은 판 하나."""
        self.config.values["ai_work_provider"] = "claude_cli"   # 한 줄로만 도는 연결이라 차례가 늘 같음
        self.replies = [SPOTS["s1"], "```html\n" + SPOTS["s3"] + "\n```", SPOTS["s1"] + PIC, SPOTS["s3"]]
        before = self.deck()["rev"]
        self.go("s1", "s3")
        run = self.run_now()
        self.assertEqual(([x["page"] for x in run["see"]], run["done"], run["total"]), (["s1", "s3"], 0, 2))
        self.assertIn("너비 5.5em", self.asked[0]["prompt"])
        self.seen("s1", 1, ["'앞 장' 이 겹침"])
        self.assertEqual((self.asked[2]["images"], "'앞 장' 이 겹침" in self.asked[2]["prompt"], self.asked[2]["system"]), ([PNG], True, slidedressask.RULES))
        self.assertIsNone(self.design(0))   # 다 잰 뒤에만 넣음
        self.seen("s1", 2)
        self.seen("s1", 2)                  # 늦게 다시 온 답은 못 들은 것으로
        self.assertIn("<svg", self.design(0)["html"])
        self.seen("s3", 1)
        self.seen("s3", 2)
        run = self.run_now()
        self.assertEqual((run["done"], run["kept"], run["busy"], run["said"]), (2, 2, False, []))
        self.assertEqual([r["why"] for r in slidestore.revs(self.db, self.sid)], [slidedress.WHY, "시험"])
        self.assertEqual((run["revs"][-1], slidestore.revs(self.db, self.sid)[-1]["rev"]), (self.deck()["rev"], before))

    def test_worse_fix_is_not_used(self):
        self.replies = [SPOTS["s1"], SPOTS["s1"] + PIC]
        self.go("s1")
        self.seen("s1", 1)
        self.seen("s1", 2, ["겹침"])
        self.assertNotIn("<svg", self.design(0)["html"])

    def test_never_fits(self):
        self.replies = [SPOTS["s1"], SPOTS["s1"]]
        self.go("s1")
        self.seen("s1", 1, ["나감"], None)
        self.seen("s1", 2, ["나감"], None)
        self.assertIsNone(self.design(0))
        self.assertIn("기본 모양", self.run_now()["said"][0]["text"])

    def test_says_the_real_reason(self):
        """버린 까닭은 잰 그대로. 괄호 안 AI 에게 하는 말은 뺌."""
        self.replies = [SPOTS["s1"], SPOTS["s1"]]
        self.go("s1")
        self.seen("s1", 1, ["나감", "겹침"], None)
        self.seen("s1", 2, ["'가' 글자색과 바탕색이 비슷함 (더 진하게)"], None)
        self.assertEqual(self.run_now()["said"][0]["text"], "고칠 곳이 남아 기본 모양으로 두었어요: '가' 글자색과 바탕색이 비슷함")

    def test_told_what_shows_before_the_click(self):
        """누르기 전에 보이는 그림은 문제로 세지 않고, 한 번 살펴보게만 함."""
        html = "".join(f'<x-i id="{k}" class="body"/>' for k in ("eye", "title", "a1", "a2", "f1", "a3")) + PIC
        self.replies = [html, html]
        self.go("s2")
        self.seen("s2", 1, (), None)
        self.assertIn("svg(left:900px, top:300px) 의 도형 1개 가운데 1개", self.asked[1]["prompt"])
        self.assertIn("잰 것으로는 문제없음", self.asked[1]["prompt"])
        self.seen("s2", 2, (), None)
        self.assertIn("<svg", self.design(1)["html"])

    def test_bad_answers(self):
        """못 쓸 답은 까닭과 함께 한 번 더. 고친 것이 못 쓸 것이면 처음 것."""
        self.replies = ['<x-i id="title"/>', SPOTS["s1"], "죄송하지만 <p>"]
        self.go("s1")
        self.assertIn("p1 이(가) 빠졌어요", self.asked[1]["prompt"])
        self.seen("s1", 1)
        self.assertTrue(self.design(0))
        self.replies = ["<b>", "<b>"]
        self.go("s3")
        self.assertIsNone(self.design(2))
        self.assertIn("쓸 수 없어", self.run_now()["said"][0]["text"])

    def test_edited_meanwhile(self):
        self.replies = [SPOTS["s1"], SPOTS["s1"]]
        self.go("s1")
        d = self.deck()
        self.req("POST", f"/api/lesson-slides/{self.sid}/edit", {"ops": [{"op": "set", "slide": "s1", "id": "p1", "value": {"text": "고친 글"}}], "rev": d["rev"]})
        self.seen("s1", 1)
        self.seen("s1", 2)
        self.assertIsNone(self.design(0))
        self.assertIn("그사이 내용이 바뀌어", self.run_now()["said"][0]["text"])

    def test_names_keep_the_picture_home(self):
        """가릴 이름이 있는 장은 그림을 보내지 않고, 잰 문제가 없으면 한 번으로 끝."""
        self.db.replace_students([{"number": 1, "name": "김가온"}])
        d = self.deck()
        self.req("POST", f"/api/lesson-slides/{self.sid}/edit", {"ops": [{"op": "set", "slide": "s1", "id": "p1", "value": {"text": "김가온 모둠의 결과"}}], "rev": d["rev"]})
        self.replies = [SPOTS["s1"], SPOTS["s1"]]
        self.go("s1")
        self.seen("s1", 1, ["나감"])
        self.assertEqual(self.asked[1]["images"], ())
        self.seen("s1", 2)
        self.assertTrue(self.design(0))

    def test_model_without_eyes(self):
        self.config.values.update(ai_work_provider="compat", ai_compat_model="m", ai_compat_url="https://ai.example.kr/v1", ai_compat_key="k")
        self.replies = [SPOTS["s1"], ai.AIError("그림을 받지 않는 모델"), SPOTS["s1"], SPOTS["s3"]]
        self.go("s1")
        self.seen("s1", 1)
        self.assertEqual([a["images"] for a in self.asked], [(), [PNG], ()])
        self.go("s3")
        self.seen("s3", 1)   # 이제부터는 재기만
        self.assertEqual(len(self.asked), 4)

    def test_stops_when_the_rest_would_fail_too(self):
        self.config.values["ai_work_provider"] = "claude_cli"
        self.replies = [ai.AIError("잔액이 부족해요", fatal=True)]
        self.go("s1", "s3")
        run = self.run_now()
        self.assertEqual((run["error"], run["busy"], len(self.asked)), ("잔액이 부족해요", False, 1))
        self.req("POST", "/api/slide-dress/clear", {"id": self.sid})
        self.assertIsNone(self.run_now())

    def test_stop(self):
        self.replies = [SPOTS["s1"]]
        self.go("s1")
        got = self.req("POST", "/api/slide-dress/stop", {"id": self.sid})[1]["run"]
        self.assertEqual((got["busy"], got["see"]), (False, []))
        self.seen("s1", 1)
        self.assertIsNone(self.design(0))

    def test_who(self):
        who = lambda name: (self.config.values.update(ai_work_provider=name), slidedress.who(self.config))[1]
        self.assertEqual((who("agy_cli")["why"], who("agy_cli")["sees"], who("agy_cli")["slow"]), ("", False, True))
        self.assertIn("LM Studio", who("local")["why"])
        self.assertEqual((who("anthropic")["lines"], who("claude_cli")["lines"]), (3, 1))
        self.config.values["ai_enabled"] = False
        self.assertTrue(who("agy_cli")["why"])
        self.assertEqual(self.req("POST", "/api/slide-dress", {"id": self.sid, "sizes": {"s1": {}}})[0], 400)
        self.assertEqual(self.req("POST", "/api/slide-dress", {"id": self.sid, "sizes": {"s1": {"p1": ["넓음"]}}})[0], 400)


for _name in [n for n in dir(test_slidenotes.Flow) if n.startswith("test_") and n not in vars(Flow)]:
    setattr(Flow, _name, None)


class Ask(unittest.TestCase):
    def test_every_spot_is_named(self):
        """부탁 글의 자리표를 그대로 다 놓으면 거르기를 지나감. 본보기와 색 분위기도 거르기와 맞음."""
        s = test_slidenotes.slide()
        s["cols"][0] += [{"id": "t1", "t": "table", "step": 0, "head": ["길이", "힘"], "rows": [["1", "2"], ["2", ""]]}, {"id": "c1", "t": "card", "step": 0, "head": "이름", "text": "글"},
                         {"id": "l1", "t": "list", "step": 0, "items": ["하나", "둘"]}]
        said = slidedressask.spots(s, {"a1": [3, 0], "a2": [4, 1.2]})
        body = "".join(slideclean.re.findall(r"<x-i [^>]*/>", said))
        self.assertEqual(slideclean.clean(body, s)[1], [])
        self.assertIn("너비 4em 높이 1.2em", said)
        self.assertEqual(set(slidedressask.LOOKS), set(slideclean.LOOKS))
        cover = lessonslides.check({"slides": [{"id": "z", "kind": "cover", "title": "표지", "eye": "단원", "cols": [[{"id": "e1", "t": "text", "text": "글", "step": 0}]]}]})[0]["slides"][0]
        self.assertEqual(slideclean.clean(slidedressask.EXAMPLE, cover)[1], [])

    def test_new_words_in_pictures_are_checked(self):
        """AI 가 그림에 새로 적은 이름표는 내용 점검에 들어가고, 글 없는 디자인은 점검한 장을 낡게 하지 않음."""
        s = test_slidenotes.slide()
        plain = slidecheck._sum(s)
        s["design"] = {"html": '<x-i id="title"></x-i>'}
        self.assertEqual(slidecheck._sum(s), plain)
        s["design"] = {"html": "<p class=\"small\">늘인 길이 &amp; 힘</p>"}
        self.assertEqual(slidecheck.shown(s)["pic_words"], ["늘인 길이 & 힘"])
        self.assertNotEqual(slidecheck._sum(s), plain)
        self.assertTrue(slidecheck.finds([{"slide": s["id"], "kind": "wrong", "quote": "늘인 길이 & 힘", "say": "틀린 이름표"}], [s], {s["id"]}))
        s["design"]["off"] = True
        self.assertEqual(slidecheck._sum(s), plain)


