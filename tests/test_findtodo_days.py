"""받은 자료·메신저 점검(12-28): 찾기에 내 할 일(S2)·여러 날 일정 날짜(TG3)·오늘 할 일(A10)·쉼표 든 첨부 이름(M6)."""
import unittest
from datetime import date, timedelta

from desk import collect, coolmsg, queries, weekplan
from desk.telegram import Bot
from desk.tg.common import fmt_event
from tests.test_collect import Env

TODAY = date(2026, 12, 9)   # 수요일


class FindTodoDaysTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.addCleanup(self.env.close)
        self.db = self.env.db

    def todo(self, text, day=None, done=0, note=None):
        with self.db.lock, self.db.conn:
            tid = self.db.conn.execute("INSERT INTO todos (text, date, done, created_at) VALUES (?, ?, ?, '2026-12-01 09:00')",
                                       (text, day, done)).lastrowid
            if note:
                self.db.conn.execute("INSERT INTO todo_notes (todo_id, text, created_at) VALUES (?, ?, '2026-12-01 09:00')", (tid, note))
        return tid

    def test_search_finds_my_todos_and_notes(self):
        done = self.todo("협의록 양식 받기", done=1)
        mine = self.todo("협의록 제출", "2026-12-10")
        noted = self.todo("부장님께 여쭙기", note="협의록 도장은 누가?")
        got = queries.search(self.db, "협의록")["todos"]
        self.assertEqual([t["id"] for t in got], [mine, noted, done])   # 안 끝낸 것 먼저
        self.assertEqual(got[1]["note"], "협의록 도장은 누가?")
        self.assertEqual(queries.search(self.db, "없는말")["todos"], [])
        self.assertEqual(queries.search(self.db, " ")["todos"], [])

    def test_many_day_dates(self):
        e = {"date": "2026-12-07", "end_date": "2026-12-16", "time": None, "category": "", "text": "원서 접수", "item_title": None}
        self.assertEqual(fmt_event({**e, "kind": "deadline"}, TODAY, "titles"), "⏰ 12/16(수) 원서 접수")
        self.assertEqual(fmt_event({**e, "kind": "event"}, TODAY, "titles"), "• 12/7~12/16 원서 접수")
        self.assertEqual(fmt_event({**e, "kind": "event", "end_date": None}, TODAY, "titles"), "• 12/7(월) 원서 접수")

    def test_week_shows_deadline_only_on_its_last_day(self):
        queries.insert_event(self.db, {"date": "2026-12-07", "end_date": "2026-12-16", "kind": "deadline", "text": "원서 접수"})
        find = lambda w: [c["date"] for c in w["cols"] + w["other"] for e in c["events"] if e["text"] == "원서 접수"]
        self.assertEqual(find(weekplan.week_plan(self.db, date(2026, 12, 7), 7)), [])   # 이번 주 일요일 마감으로 보였음
        self.assertEqual(find(weekplan.week_plan(self.db, date(2026, 12, 14), 7)), ["2026-12-16"])

    def test_today_answer_has_my_todos(self):
        self.todo("협의록 제출", TODAY.isoformat())
        self.todo("끝낸 것", done=1)
        bot = Bot(self.db, self.env.config)
        text = bot.answer("today", TODAY)
        self.assertIn("✅ 내 할 일 1건", text)
        self.assertIn("협의록 제출", text)
        self.assertNotIn("끝낸 것", text)
        self.assertEqual(bot.brief_text(TODAY).count("협의록 제출"), 1)   # 브리핑에 두 번 나오지 않음
        self.env.config.values["telegram_detail"] = "counts"
        text = bot.answer("today", TODAY)
        self.assertIn("✅ 내 할 일 1건", text)
        self.assertNotIn("협의록 제출", text)

    def test_file_names_with_commas(self):
        names = ["1, 2학년 고사 시간표.hwp", "고사장 배치, 최종.xlsx", "자료.7z"]
        body = f"확인 부탁드립니다.\n\n{coolmsg.FILES_LABEL} {', '.join(names)})\n\n(보낸 사람: 김가온)"
        self.assertEqual(coolmsg.files_in_text(body), names)
        self.assertEqual(collect.memo_files(body), set(names))
        self.assertEqual(coolmsg.split_names("안내 v1.2, 최종.hwp, 이름만"), ["안내 v1.2, 최종.hwp", "이름만"])


if __name__ == "__main__":
    unittest.main()
