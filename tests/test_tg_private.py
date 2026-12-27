"""'학생 이름 가리기'(TG12)·'개수만'(TG15)이 모든 텔레그램 글에 지켜지는지 — 12-28 점검. 가짜 텔레그램만, 이름은 지어낸 것."""
import unittest

from desk import ai
from tests.test_tg_alert import AlertTestBase
from tests.test_telegram_more import msg, press

NAME = "최별빛"


class PrivateTests(AlertTestBase):
    def setUp(self):
        super().setUp()
        self.db.replace_students([{"number": 7, "name": NAME, "parent_phone": ""}])
        self.bot.alert_place = lambda now: ("away", None)   # 시험하는 요일·시각과 상관없이

    def all_text(self):
        return repr(self.fake.sent) + repr(self.fake.edited)

    def test_names_are_covered_in_every_answer(self):
        """검색·요약·브리핑·할 일처럼 글마다 가리지 않던 곳도. 달라고 한 원문만 그대로."""
        iid = self.memo(f"{NAME} 학생 상담 자료입니다. 다음 주에 뵙겠습니다")
        self.db.execute("INSERT INTO todos(text, created_at) VALUES(?, '2026-12-09')", (f"{NAME} 상담 준비",))
        self.env.config.values["telegram_mask_names"] = True
        for said in ("검색 상담", "브리핑", "요약", "쪽지", "안 읽은 자료"):
            self.bot.handle_update(msg(said))
        self.assertIn("상담", self.all_text())
        self.assertNotIn(NAME, self.all_text())
        self.bot.handle_update(press(f"o:{iid}"))
        self.assertIn(NAME, self.last()["text"])
        self.assertNotIn("\u2063", self.all_text())
        self.env.config.values["telegram_mask_names"] = False   # 끄면(처음 설정) 그대로
        self.bot.handle_update(msg("검색 상담"))
        self.assertIn(NAME, self.last()["text"])

    def test_counts_only_sends_nothing_else(self):
        iid = self.memo("내일 3시까지 명단 회신 부탁드립니다", ai="업무 내용: 명단 회신")
        self.env.config.values.update(telegram_detail="counts", telegram_cool_summary=True, telegram_cool_text=True, ai_enabled=True)
        self.bot.item_ai = ai.ItemJob(self.db, self.env.config)
        stats = {"items": 1, "new_ids": [iid], "deadlines": 0}
        self.bot.notify_collect(stats, "watch")
        self.assertEqual([m["text"] for m in self.fake.sent], ["📥 새 자료 1건"])
        self.assertFalse(self.last().get("disable_notification"))   # 답장할 쪽지면 소리는 남
        self.assertEqual(self.bot.digest_label(iid, "📥 새 자료 1건"), "📥 새 자료 1건")
        self.env.config.values["telegram_detail"] = "titles"
        self.bot.notify_collect(stats, "watch")
        self.assertIn("명단", self.last()["text"])


if __name__ == "__main__":
    unittest.main()
