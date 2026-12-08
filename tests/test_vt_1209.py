"""12-09 가상 교사 점검에서 찾은 고장 (가짜 자료·가짜 텔레그램, 진짜 서버 접속 없음)."""
import unittest
from datetime import date

from desk import queries, sidechat
from desk import timetable as T
from desk.telegram import Bot
from tests.fake_telegram import FakeTelegram
from tests.test_bell import PERIODS
from tests.test_collect import Env
from tests.test_telegram_more import CHAT, msg
from tests.test_timetable import sample_xlsx

FRI = date(2026, 11, 6)


def add_item(db, title, status="new", at="2026-11-06 09:00:00"):
    db.execute("INSERT INTO items(source, title, body, received_at, created_at, status, category, summary) "
               "VALUES('cool', ?, ?, ?, ?, ?, '안내', '[]')", (title, f"{title} 본문", at, at, status))


class ServerFixTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def test_briefing_counts_all_unread_not_only_ten(self):
        """고-3: 12개 안 읽었는데 브리핑 칸 수가 10 이던 것 (보여 주는 줄은 10개 그대로)."""
        for n in range(12):
            add_item(self.env.db, f"안내 {n}", at=f"2026-11-06 09:{n:02d}:00")
        add_item(self.env.db, "읽은 안내", status="read")
        s = queries.today_summary(self.env.db, FRI)
        self.assertEqual(len(s["new_items"]), 10)
        self.assertEqual(s["new_total"], 12)

    def test_chat_log_column_added_twice_is_fine(self):
        """고-2: 처음 켤 때 두 요청이 같이 칸을 더하면 'duplicate column' 으로 500 이던 것."""
        db = self.env.db
        db.execute("CREATE TABLE chat_log (id INTEGER PRIMARY KEY AUTOINCREMENT, conv TEXT NOT NULL, at TEXT NOT NULL, "
                   "q TEXT NOT NULL DEFAULT '', a TEXT NOT NULL DEFAULT '', screen INTEGER NOT NULL DEFAULT 0, "
                   "note TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'ai')")
        sidechat._add_col(db, "menu")
        sidechat._add_col(db, "menu")   # 다른 요청이 먼저 더한 뒤 — 오류 없이 넘김
        sidechat.ensure_log(db)
        cols = {r["name"] for r in db.query("PRAGMA table_info(chat_log)")}
        self.assertLessEqual({"menu", "doc_key", "doc_title"}, cols)


class EvalPlanTitleTests(unittest.TestCase):
    def test_bracket_in_written_exam_title_kept_whole(self):
        """고-7: 작년 계획서 '지필평가(중간)' 이 '(중간' 으로 깨지던 것."""
        from desk.evalplan_src import _clean_title
        self.assertEqual(_clean_title("지필평가(중간)"), "중간")
        self.assertEqual(_clean_title("지필평가(기말) 30%"), "기말")
        self.assertEqual(_clean_title("보고서(개인)"), "보고서(개인)")
        self.assertEqual(_clean_title("토론 ("), "토론")


class TelegramFixTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.fake = FakeTelegram()
        self.env.config.values.update(telegram_token="TEST:TOKEN", telegram_api_base=self.fake.base)
        self.bot = Bot(self.env.db, self.env.config, self.env.collector)
        self.bot.sync = True
        db = self.env.db
        db.set_meta("telegram_chat_id", CHAT)
        db.set_meta("timetable", T.parse_file(sample_xlsx())[0])
        db.set_meta("timetable_me", 0)
        db.set_meta("timetable_periods", PERIODS)
        db.replace_students([{"number": 7, "name": "김가온"}])

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def test_friday_tomorrow_lessons_shows_monday_not_today(self):
        """고-5: 금요일 '내일 수업' 이 오늘(금) 수업을 보여 주던 것."""
        text = self.bot.lessons_text("내일 수업", today=FRI)
        self.assertIn("주말이라 다음 월요일", text)
        self.assertIn("11/9(월)", text)
        self.assertNotIn("11/6(금)", text)

    def test_single_word_searches_like_help_says(self):
        """고-4: 도움말은 '낱말만 보내면 검색' 인데 '알아듣지 못했습니다' + 40줄 도움말이 오던 것."""
        add_item(self.env.db, "기말고사 감독 배정표 안내")
        reply = self.bot.handle_update(msg("감독"))
        self.assertIn("🔍 '감독'", reply)
        self.assertIn("감독 배정표", reply)
        data = [b["callback_data"] for row in self.fake.sent[-1]["reply_markup"]["inline_keyboard"] for b in row]
        self.assertTrue(any(d.startswith("choice:") and d.endswith(":ai") for d in data))   # AI 로도 물을 수 있게
        reply = self.bot.handle_update(msg("학업성적"))
        self.assertIn("찾은 자료가 없습니다", reply)
        self.assertNotIn("업무 데스크 명령", reply)   # 긴 도움말을 붙이지 않음

    def test_other_words_end_pass_dialog(self):
        """고-6: '조퇴' 뒤에 '할 일' 을 보내면 10분 동안 '학생 번호만 보내세요' 만 되풀이하던 것."""
        self.bot.handle_update(msg("조퇴증"))
        self.assertIn("번호만", self.bot.handle_update(msg("잘못된 번호")))   # 답하려던 말은 다시 물음
        self.assertIsNotNone(self.bot.dialog)
        self.bot.handle_update(msg("할 일"))
        self.assertIsNone(self.bot.dialog)
        self.assertTrue(any("조퇴증 작성은 그만두었습니다" in m.get("text", "") for m in self.fake.sent))
        self.assertIsNone(self.env.db.one("SELECT * FROM passes"))


if __name__ == "__main__":
    unittest.main()
