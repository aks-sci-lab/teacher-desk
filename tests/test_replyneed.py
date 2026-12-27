"""답장할 쪽지·보낸 쪽지 맞춰 보기 (0.6.134, 선생님 2026-12-04). 가짜 이름(김가온·이하늘)만."""

import unittest
from types import SimpleNamespace
from unittest import mock

from desk import ai, replyneed
from tests.test_collect import Env


class RuleTests(unittest.TestCase):
    def test_words_and_question(self):
        self.assertTrue(replyneed.rule_says("12/8(화)까지 회신 바랍니다.\n\n(보낸 사람: 이하늘)"))
        self.assertTrue(replyneed.rule_says("내일 3교시 바꿔 주실 수 있나요?\n\n(보낸 사람: 이하늘)"))
        self.assertTrue(replyneed.rule_says("참석 여부 알려 주세요"))
        self.assertFalse(replyneed.rule_says("협의회 자료 보내 드립니다.\n\n(보낸 사람: 이하늘)"))
        self.assertFalse(replyneed.rule_says("안내드립니다. 회신은 안 하셔도 됩니다."))

    def test_thanks_and_tell_others_are_not_asking(self):
        """12-28 점검 TG20: 흔한 안내에 답장 표시·소리가 나던 것."""
        for text in ("바뀐 급식 순서를 학생들에게 꼭 알려 주세요", "문의는 행정실로 연락 바랍니다", "회신 주신 선생님들 고맙습니다",
                     "답장 감사합니다", "알려 주신 대로 처리했습니다", "문의 사항은 연구부 김가온에게 연락 주세요"):
            self.assertFalse(replyneed.rule_says(text), text)
        for text in ("참석 여부 회신해 주시면 감사하겠습니다", "빠른 회신 고맙겠습니다", "변동이 있으면 저에게 알려 주세요",
                     "회신 주신 분들 고맙습니다. 안 하신 분은 오늘 회신 부탁드립니다", "학생들에게 안내하시고 결과를 알려 주세요"):
            self.assertTrue(replyneed.rule_says(text), text)

    def test_only_new_text_counts(self):
        """답장 아래 따라 붙은 예전 글·인터넷 주소·첨부 줄의 물음표는 세지 않음."""
        body = ("고맙습니다 잘 받았습니다.\n이하늘님이 보낸글 >>2026/11/30 15:35:49 (월)\n참석 가능하신가요?\n"
                "https://forms.gle/a?b=1\n\n(첨부 파일: 왜?.hwp)\n\n(보낸 사람: 이하늘)")
        self.assertFalse(replyneed.rule_says(body))

    def test_ai_line_wins(self):
        self.assertIs(replyneed.ai_says("업무 내용: 자료 확인\n답장 필요: 예"), True)
        self.assertIs(replyneed.ai_says("- **답장 필요**: 아니오"), False)
        self.assertIsNone(replyneed.ai_says("업무 내용: 자료 확인"))
        self.assertFalse(replyneed.needs_reply("참석 가능하신가요?", "답장 필요: 아니오"))
        self.assertTrue(replyneed.needs_reply("자료 보냅니다", "답장 필요: 예"))
        self.assertTrue(replyneed.needs_reply("참석 가능하신가요?", ""))

    def test_six_line_summary_still_reads_five_fields(self):
        """쪽지 AI 요약에 여섯째 줄 '답장 필요'가 붙어도 텔레그램 다섯 칸은 그대로."""
        labeled = "보낸 사람: 이하늘\n업무 내용: 참석 여부 회신\n마감 기한: 12/8\n첨부파일: 없음\n긴급 여부: 보통\n답장 필요: 예"
        self.assertEqual(ai.cool_fields(labeled)["task"], "참석 여부 회신")
        bare = "이하늘\n참석 여부 회신\n12/8\n없음\n보통\n예"
        got = ai.cool_fields(bare)
        self.assertEqual((got["sender"], got["urgent"]), ("이하늘", "보통"))
        self.assertIn("답장 필요", ai.COOL_INSTRUCTION)


class MarkRowsTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.app = SimpleNamespace(db=self.env.db, config=self.env.config)

    def tearDown(self):
        self.env.close()

    def add(self, source, body, at, n):
        from desk.collect import add_text_item
        return add_text_item(self.env.db, source, body, title=f"쪽지 {n}", received_at=at,
                             file_path=f"C:\\가짜.udb#{'sent:' if source == 'cool_sent' else ''}{n}")["id"]

    def due(self):
        from desk import server
        return {r["id"]: r["reply_due"] for r in server.list_items(self.app, {"source": "cool", "memo": "1"}, {})}

    def test_due_until_replied_or_done(self):
        ask = self.add("cool", "참석 여부 회신 바랍니다.\n\n(보낸 사람: 이하늘(이하늘))", "2026-12-04 09:00:00", 1)
        info = self.add("cool", "자료 보내 드립니다.\n\n(보낸 사람: 김가온)", "2026-12-04 09:10:00", 2)
        ask2 = self.add("cool", "몇 시에 오시나요?\n\n(보낸 사람: 김가온)", "2026-12-04 09:20:00", 3)
        self.assertEqual(self.due(), {ask: True, info: False, ask2: True})
        # 받기 전에 보낸 쪽지는 답장 아님, 받은 뒤 그분께 보내면 풀림
        self.add("cool_sent", "앞서 보낸 것\n\n(받는 사람: 이하늘)", "2026-12-04 08:00:00", 4)
        self.assertTrue(self.due()[ask])
        self.add("cool_sent", "참석합니다\n\n(받는 사람: 박서준, 이하늘(이하늘))", "2026-12-04 10:00:00", 5)
        self.assertFalse(self.due()[ask])
        self.assertTrue(self.due()[ask2])
        self.env.db.execute("UPDATE items SET status = 'done' WHERE id = ?", (ask2,))   # [✓ 끝냄]
        from desk import server
        rows = server.list_items(self.app, {"source": "cool", "memo": "1", "status": "all"}, {})
        self.assertFalse(next(x for x in rows if x["id"] == ask2)["reply_due"])
        self.assertNotIn("ai_summary", rows[0])

    def test_ai_summary_decides(self):
        ask = self.add("cool", "참석 가능하신가요?\n\n(보낸 사람: 이하늘)", "2026-12-04 09:00:00", 1)
        self.env.db.execute("UPDATE items SET ai_summary = ? WHERE id = ?", ("업무 내용: 참석 확인\n답장 필요: 아니오", ask))
        self.assertFalse(self.due()[ask])


class FakeSent:
    def __init__(self, rows_after):
        self.rows_after = list(rows_after)

    def read(self, path, top):
        return (self.rows_after.pop(0) if self.rows_after else []), None


class SentCheckTests(unittest.TestCase):
    def check(self, rows_after, names, files, body="내일 회의 있습니다", top=7):
        fake = FakeSent(rows_after)
        t = [0.0]
        c = replyneed.SentCheck(sleep=lambda s: t.__setitem__(0, t[0] + s), clock=lambda: t[0], wait=6)
        with mock.patch.object(replyneed.coolmsg, "resolve", lambda n, p: "가짜.udb"), \
                mock.patch.object(replyneed, "sent_top", lambda p: top), \
                mock.patch.object(replyneed.coolmsg, "read_new_sent", fake.read):
            return c.before().after(names, files, body)

    def test_ok_after_it_appears(self):
        memo = {"body": "내일 회의\n있습니다", "receiver": "이하늘(이하늘), 김가온", "files": ["회의록.hwp"]}
        r = self.check([[], [memo]], ["이하늘", "김가온"], ["회의록.hwp"])
        self.assertEqual(r["state"], "ok")
        self.assertIn("첨부 1개", r["text"])

    def test_differ_when_file_or_person_missing(self):
        memo = {"body": "내일 회의 있습니다", "receiver": "이하늘", "files": []}
        r = self.check([[memo]], ["이하늘", "김가온"], ["회의록.hwp"])
        self.assertEqual(r["state"], "differ")
        self.assertIn("2명", r["text"])
        self.assertIn("첨부", r["text"])

    def test_many_people_only_counts(self):
        memo = {"body": "내일 회의 있습니다", "receiver": "가, 나, 다, 라, 마 외 2명", "files": []}
        names = ["가", "나", "다", "라", "마", "바", "사"]
        self.assertEqual(self.check([[memo]], names, [])["state"], "ok")

    def test_with_school_style_udb(self):
        """학교 PC 모양 가짜 .udb(tbl_send): 보내기 전 마지막 줄 번호 → 보낸 뒤 새 줄로 받는 사람·첨부 맞춰 봄 (읽기만)."""
        import sqlite3
        import tempfile
        from pathlib import Path
        from tests.test_cool_sent import add, school_udb
        with tempfile.TemporaryDirectory() as d:
            udb = Path(d) / "가짜.udb"
            school_udb(udb, recv=[("<p>받은 쪽지 내용입니다</p>", "받음", "이하늘(이하늘)", "2026-12-03 08:00:00")],
                       sent=[("<p>예전에 보낸 것</p>", "예전", "이하늘(이하늘)", "2026-12-03 09:00:00", "")])
            c = replyneed.SentCheck(path=str(udb), sleep=lambda s: None, wait=0).before()
            self.assertEqual(c.top, 1)
            conn = sqlite3.connect(udb)
            add(conn, sent=[("<p>내일 회의 있습니다</p>", "회의", "이하늘(이하늘),김가온(김가온)", "2026-12-04 10:00:00", "회의록.hwp")])
            conn.close()
            r = c.after(["이하늘", "김가온"], ["회의록.hwp"], "내일 회의 있습니다")
            self.assertEqual(r["state"], "ok", r["text"])
            self.assertEqual(c.after(["이하늘"], [], "내일 회의 있습니다")["state"], "differ")

    def test_unknown_when_not_written_or_unreadable(self):
        self.assertEqual(self.check([], ["이하늘"], [])["state"], "unknown")
        c = replyneed.SentCheck()
        with mock.patch.object(replyneed.coolmsg, "resolve", side_effect=replyneed.coolmsg.CoolError("없음")):
            self.assertEqual(c.before().after(["이하늘"], [], "x")["state"], "unknown")


if __name__ == "__main__":
    unittest.main()
