"""텔레그램 작은 고장 (12-28 받은 자료·메신저 점검 TG1·TG5·TG6·TG10·TG14)."""
import unittest
from datetime import date

from desk import absence
from desk.telegram import Bot
from desk.tg.askai import plain
from tests.fake_telegram import FakeTelegram
from tests.test_collect import Env
from tests.test_telegram_more import CHAT, msg


class SmallTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.fake = FakeTelegram()
        self.env.config.values.update(telegram_token="TEST:TOKEN", telegram_api_base=self.fake.base, telegram_cool_send=True)
        self.bot = Bot(self.env.db, self.env.config, self.env.collector)
        self.bot.sync = True
        self.env.db.set_meta("telegram_chat_id", CHAT)

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def item(self, source, title, body=""):
        return self.env.db.execute("INSERT INTO items (source, received_at, title, body, category, created_at) VALUES (?, '2026-12-10 09:00', ?, ?, '참고', '2026-12-10')",
                                   (source, title, body))

    def test_same_work_once_in_today(self):
        day = date(2026, 12, 10)
        self.env.db.execute("INSERT INTO events (date, text, kind) VALUES ('2026-12-10', '성적 처리 자료 제출', 'deadline')")
        for text in ("성적처리 자료 제출", "교실 정리"):
            self.env.db.execute("INSERT INTO todos (text, date, created_at) VALUES (?, '2026-12-10', '2026-12-10')", (text,))
        out = self.bot.answer("today", day)
        self.assertIn("내 할 일 1건", out)
        self.assertIn("교실 정리", out)
        self.assertNotIn("성적처리 자료 제출", out)

    def test_summary_skips_sent(self):
        self.item("cool_sent", "내가 보낸 쪽지")
        self.item("cool", "받은 쪽지")
        out = self.bot.answer("summary")
        self.assertIn("받은 쪽지", out)
        self.assertNotIn("내가 보낸", out)

    def test_no_attachment_answers_at_once(self):
        self.bot.cool_attach_ui = None
        iid = self.item("cool", "회의 안내", "보낸 사람: 김가온\n안녕하세요")
        self.bot.set_refs([iid])
        self.assertIn("첨부 파일이 없습니다", self.bot.handle_update(msg("첨부 1")))

    def test_new_year_absence(self):
        f = absence.parse_command("김가온 7 병결 1/2~1/3", date(2026, 12, 28))
        self.assertEqual((f["start_date"], f["end_date"]), ("2027-01-02", "2027-01-03"))
        f = absence.parse_command("김가온 7 병결 10/29~11/3", date(2026, 12, 28))
        self.assertEqual(f["start_date"], "2026-10-29")

    def test_plain(self):
        self.assertEqual(plain("### 제목\n**굵게** 와 `코드`\n* 하나\n2 * 3 * 4"), "제목\n굵게 와 코드\n- 하나\n2 * 3 * 4")


if __name__ == "__main__":
    unittest.main()
