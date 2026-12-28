"""디자인을 입힌 장에 모양 의견 달기 (디자인 입히기 PR 4, desk/slidewish.py). 원고와 답은 지어낸 것, 진짜 AI 는 부르지 않음."""
import base64
import json

from desk import ai, lessonslides, slidedress, slidestore
from tests import test_slidedress
from tests.test_slidedress import PIC, PNG, SPOTS

BIG = SPOTS["s1"] + PIC.replace('width="90"', 'width="300"')


class Wish(test_slidedress.Flow):
    """앞 준비는 디자인 입히기 시험의 것. s1 장에만 디자인이 있음."""

    def setUp(self):
        super().setUp()
        self.config.values["ai_work_provider"] = "claude_cli"   # 한 줄로만 돌아 차례가 늘 같음
        doc = self.deck()["doc"]
        doc["slides"][0]["design"] = {"html": SPOTS["s1"] + PIC}
        with self.db.lock:
            slidestore.save(self.db, self.config.data_dir, slidestore._row(self.db, self.sid), doc, "시험")

    def note(self, text="그림을 더 크게", item="", page="s1", shape=True):
        return self.call(pages=[page], item=item, text=text, shape=shape)

    def ask_shape(self, *replies, say=(), pic=PNG, page="s1"):
        self.replies += replies
        got = self.call("/shape", page=page, sizes={"p1": [5.5, 0]}, say=list(say), **({"pic": base64.b64encode(pic).decode()} if pic else {}))
        self.wait()
        return got

    def test_only_the_look_of_that_slide(self):
        """지금 조각·그림·의견을 보내고 → 화면이 재면 → 답 → [적용] 은 판 하나, ↶ 한 번에 돌아감."""
        self.note(item="@950,340")
        self.note("제목은 그대로", "p1")
        before = self.deck()
        self.assertEqual(self.ask_shape("답: 그림을 세 배로 키웠어요.\n" + BIG)[0], 200)
        p = self.asked[0]
        for there in ("(누른 곳: 왼쪽 950, 위 340) 그림을 더 크게", "(항목 p1) 제목은 그대로", 'width="90"', "너비 5.5em"):
            self.assertIn(there, p["prompt"])
        self.assertEqual(p["images"], [PNG])
        v = self.view()
        self.assertEqual((list(v["asking"]), [x["page"] for x in v["see"]], v["answers"]), (["s1"], ["s1"], {}))
        self.assertIsNone(self.run_now())                     # [디자인 입히기] 진행 줄에는 안 나옴
        self.seen("s1", 1)
        self.assertEqual(len(self.asked), 1)                  # 문제가 없으면 한 번으로 끝
        v = self.view()
        a = v["answers"]["s1"]
        self.assertEqual((a["reply"], a["old"], [c["say"] for c in a["changes"]], v["see"], v["asking"]), ("그림을 세 배로 키웠어요.", False, ["모양 고치기"], [], {}))
        self.assertEqual(self.deck()["rev"], before["rev"])   # 저절로 바뀌지 않음
        self.assertIn('width="300"', self.call("/look", page="s1", pick=[0])[1]["slides"][0]["design"]["html"])
        self.assertEqual(self.call("/use", page="s1", pick=[0], rev=before["rev"])[0], 200)
        now = self.deck()
        self.assertEqual(([lessonslides.plain(s) for s in now["doc"]["slides"]], now["rev"]), ([lessonslides.plain(s) for s in before["doc"]["slides"]], before["rev"] + 1))
        self.assertIn('width="300"', self.design(0)["html"])
        self.assertEqual(self.view()["notes"], [])

    def test_fixed_once_more_or_told_why(self):
        self.note()
        self.ask_shape("답: 키웠어요.\n" + BIG, "답: 다시 옮겼어요.\n" + SPOTS["s1"] + PIC)
        self.seen("s1", 1, ["'앞 장' 위를 도형이 가림"])
        self.assertIn("그림을 더 크게", self.asked[1]["prompt"])
        self.assertIn("위를 도형이 가림", self.asked[1]["prompt"])
        self.assertNotIn("다시 옮겼어요", str(self.view()["see"]))
        self.seen("s1", 2, ["'앞 장' 이 겹침"])
        v = self.view()
        self.assertEqual((v["answers"], len(v["notes"])), ({}, 1))
        self.assertIn("그대로 두었어요", v["errors"]["s1"])
        self.ask_shape("답: 키웠어요.\n" + BIG)               # 다시 보내면 지난 까닭은 지움
        self.assertEqual(self.view()["errors"], {})

    def test_answer_without_a_change(self):
        """글을 바꿔 달라는 의견처럼 못 하는 것은 답만."""
        self.note("제목 글을 바꿔 줘")
        self.ask_shape("답: 글은 [내용] 의견으로 고칠 수 있어요.")
        a = self.view()["answers"]["s1"]
        self.assertEqual((a["changes"], a["reply"]), ([], "글은 [내용] 의견으로 고칠 수 있어요."))
        self.call("/close", page="s1", done=True)
        self.assertEqual(self.view()["notes"], [])

    def test_bad_answer_and_error(self):
        self.note()
        self.ask_shape("답: 했어요\n<b>", "<b>")
        self.assertIn("다시 보내 주세요", self.view()["errors"]["s1"])
        self.ask_shape(ai.AIError("한도를 다 썼어요"))
        self.assertEqual(self.view()["errors"]["s1"], "한도를 다 썼어요")

    def test_where_it_is_not_allowed(self):
        self.assertEqual(self.note(page="s3")[0], 400)        # 디자인이 없는 장
        self.assertEqual(self.note(item="@95000,1")[0], 400)
        self.assertEqual(self.note(item="@95,1", shape=False)[0], 400)
        self.assertEqual(self.ask_shape()[0], 400)            # 의견이 없음

    def test_one_answer_at_a_time(self):
        """모양의 답이 와 있거나 쓰는 중이면 내용 의견을 보내 답을 덮지 않음."""
        self.note()
        self.note("더 짧게", shape=False)
        self.ask_shape("답: 키웠어요.\n" + BIG)
        self.assertEqual(self.call("/ask", page="s1")[0], 400)
        self.seen("s1", 1)
        self.assertEqual(self.call("/ask", page="s1")[0], 400)
        self.assertTrue(self.view()["answers"]["s1"]["changes"])

    def test_design_changed_meanwhile(self):
        self.note()
        self.ask_shape("답: 키웠어요.\n" + BIG)
        self.seen("s1", 1)
        d = self.deck()
        self.req("POST", f"/api/lesson-slides/{self.sid}/edit", {"ops": [{"op": "design", "slide": "s1", "value": None}], "rev": d["rev"]})
        self.assertTrue(self.view()["answers"]["s1"]["old"])
        self.assertEqual(self.call("/use", page="s1", pick=[0], rev=d["rev"] + 1)[0], 400)

    def test_names_keep_the_picture_home(self):
        self.db.replace_students([{"number": 1, "name": "김가온"}])
        d = self.deck()
        self.req("POST", f"/api/lesson-slides/{self.sid}/edit", {"ops": [{"op": "set", "slide": "s1", "id": "p1", "value": {"text": "김가온 모둠의 결과"}}], "rev": d["rev"]})
        self.note()
        self.ask_shape("답: 키웠어요.\n" + BIG)
        self.assertFalse(self.asked[0]["images"])

    def test_dressing_and_wish_do_not_mix(self):
        """의견을 고치는 장은 [입히기]가 건드리지 않고, 입히기를 멈춰도 의견은 남음."""
        self.note()
        self.ask_shape("답: 키웠어요.\n" + BIG)
        self.replies.append(SPOTS["s3"])
        self.go("s1", "s3")
        self.assertEqual(self.run_now()["total"], 1)
        self.req("POST", "/api/slide-dress/stop", {"id": self.sid})
        self.assertEqual(list(self.view()["asking"]), ["s1"])


for _name in [n for n in dir(test_slidedress.Flow) if n.startswith("test_") and n not in vars(Wish)]:   # 물려받은 시험은 거기서 돎
    setattr(Wish, _name, None)
