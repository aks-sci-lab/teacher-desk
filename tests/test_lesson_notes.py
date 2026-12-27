import unittest
from datetime import date, datetime

from desk import bell, queries
from desk.holidays import is_closed
from desk import timetable as T
from desk.telegram import Bot
from tests.test_bell import FakeBot, PERIODS
from tests.test_collect import Env
from tests.test_timetable import sample_xlsx

MON = date(2026, 11, 2)   # 시간표: 김국어 월 1·2교시 (2-1, 2-2)


class DayNoteTests(unittest.TestCase):
    def evs(self, *texts):
        return {MON.isoformat(): list(texts)}

    def test_levels(self):
        note = lambda *t, g=2: T.day_note(self.evs(*t), MON, g)
        self.assertEqual(note("개교기념일")["level"], "off")                      # 휴일: 전교 수업 없음
        self.assertEqual(note("2학년 현장체험학습")["level"], "off")               # 그 학년이 적힌 행사
        self.assertIsNone(note("1학년 현장체험학습"))                              # 다른 학년
        self.assertEqual(note("체육대회")["level"], "maybe")                      # 학년이 없는 행사: 확인 필요
        self.assertEqual(note("체육대회", "개교기념일")["level"], "off")           # off 가 우선
        self.assertIsNone(note("학부모 상담주간"))
        self.assertIsNone(T.day_note({}, MON, 2))
        self.assertEqual(T.block_reason(self.evs("체육대회"), MON, 2, MON), "체육대회")   # 수업 교체는 예전처럼 막음

    def test_holiday_names_and_table(self):
        """학사일정에 이름만 적힌 공휴일, 아예 안 적힌 공휴일도 수업 없음 (12-25 점검 3·4)."""
        day = date(2026, 11, 4)
        note = lambda *texts: (T.day_note({day.isoformat(): list(texts)}, day, 2) or {}).get("level")   # noqa: E731
        for text in ("설날", "추석", "신정", "부처님오신날", "석가탄신일", "근로자의 날", "3·1절", "3.1절", "설 연휴", "대체공휴일", "개교 기념일", "제9회 전국동시지방선거"):
            self.assertEqual(note(text), "off", text)
        for text in ("겨울방학식", "학생회장 선거", "추석 맞이 행사", "크리스마스 행사"):
            self.assertEqual(note(text), "maybe", text)
        self.assertIsNone(note("서울신정고 방문"))
        # 쉬는 날 낱말이 들어 있어도 수업하는 날 (12-28 점검 N3)
        for text in ("수능 모의평가", "고3 수능 모의평가", "모의 수능", "방학 전 안전교육", "여름방학 방과후 신청", "한글날 기념 백일장", "광복절 계기교육",
                     "제헌절 계기교육", "성탄절 맞이 음악회", "수능 예비소집"):
            self.assertNotEqual(note(text), "off", text)
            self.assertFalse(is_closed(text), text)
        for text in ("여름방학", "겨울방학 시작", "재량휴업일", "대학수학능력시험", "수능", "2027학년도 수능시험일", "추석 연휴", "방학 전 안전교육, 재량휴업일"):
            self.assertEqual(note(text), "off", text)
        for d in (date(2026, 9, 24), date(2027, 3, 1), date(2027, 1, 1)):
            self.assertEqual(T.day_note({}, d, 2)["level"], "off")
            self.assertEqual(T.day_note({d.isoformat(): ["체육대회", "1학년 진단검사"]}, d, 2)["level"], "off")
            self.assertTrue(T.block_reason({}, d, 2, date(2026, 1, 5)))
        self.assertIsNone(T.block_reason({}, date(2027, 3, 3), 2, date(2026, 1, 5)))


class LessonNoteOutputTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        db = self.env.db
        db.set_meta("timetable", T.parse_file(sample_xlsx())[0])
        db.set_meta("timetable_me", 0)
        db.set_meta("timetable_periods", PERIODS)
        db.set_meta("timetable_bell", {"enabled": True, "lead": 0})
        self.bot = FakeBot()
        self.bell = bell.LessonBell(db, self.env.config, self.bot)
        self.tg = Bot(db, self.env.config)

    def tearDown(self):
        self.env.close()

    def add(self, text):
        self.env.db.execute("INSERT INTO events(item_id, date, kind, category, text) VALUES(NULL, ?, 'event', '학사', ?)",
                            (MON.isoformat(), text))

    def test_telegram_and_screen_use_the_same_judgment(self):
        self.add("체육대회")
        ls = queries.day_lessons(self.env.db, self.env.config, MON)
        self.assertEqual([l["note"]["level"] for l in ls], ["maybe", "maybe"])
        text = self.tg.lessons_text("월요일 수업", today=date(2026, 10, 28))
        self.assertIn("2-1 국어 ⚠ 학사일정 확인(체육대회)", text)
        self.add("개교기념일")
        text = self.tg.lessons_text("월요일 수업", today=date(2026, 10, 28))
        self.assertIn("⛔ 수업 없음(개교기념일)", text)
        self.assertIn("⛔ 수업 없음", self.tg.answer("today", MON))
        from desk import assist
        found = assist.gather(self.env.db, "다음 주 월요일 빈 시간 있어?", date(2026, 10, 28))
        prompt, _ = assist.build_prompt("다음 주 월요일 빈 시간 있어?", found, [], date(2026, 10, 28))
        self.assertIn("수업 없음(개교기념일)", prompt)

    def test_bell_skips_off_days_but_warns_on_uncertain_ones(self):
        self.add("체육대회")
        sent = self.bell.tick(datetime(2026, 11, 2, 8, 50))
        self.assertEqual(sent, ["1"])
        self.assertIn("⚠ 학사일정 확인: 체육대회", self.bot.sent[-1])                    # 수업이 있을 수도 있으니 보내되 확인하라고
        self.add("개교기념일")
        self.assertEqual(self.bell.tick(datetime(2026, 11, 2, 9, 50)), [])             # 수업 없는 날은 보내지 않음


if __name__ == "__main__":
    unittest.main()
