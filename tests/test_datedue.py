"""한 줄에 날짜가 둘일 때 마감 고르기 (12-28 점검 M21, 가짜 쪽지)."""
import unittest
from datetime import date

from desk import collect, extract, quickreply
from tests.test_collect import Env

REF = date(2026, 12, 14)   # 월
TODAY = "오늘 회의에서 말씀드린 자료를 12/18(금)까지 제출해 주세요."


def kinds(text):
    return [(e["date"][5:], e["kind"]) for e in extract.extract_events(text, REF)]


class DueTests(unittest.TestCase):
    def test_only_the_until_date_is_a_deadline(self):
        self.assertEqual(kinds(TODAY), [("12-18", "deadline")])
        self.assertEqual(kinds("12/7(월)에 안내한 설문을 12/16(수)까지 내 주세요."), [("12-16", "deadline")])
        self.assertEqual(kinds("12/21(월) 연수 신청은 12/16(수) 17:00까지 해 주세요."), [("12-21", "event"), ("12-16", "deadline")])

    def test_day_and_weekday_side_by_side_are_one(self):
        """12-28 배포 전 점검: 같은 날을 두 번 적은 말이 일정과 마감 두 줄로 들어갔음."""
        for text in ("이번 주 금요일(12/18)까지 제출해 주세요", "12월 18일 금요일까지 제출해 주세요", "12/18 금요일까지 제출해 주세요",
                     "12/18(금)까지 제출해 주세요", "금요일, 12/18까지 회신 바랍니다"):
            self.assertEqual(kinds(text), [("12-18", "deadline")], text)
        self.assertEqual(kinds("내일 12월 15일까지 제출해 주세요"), [("12-15", "deadline")])
        self.assertEqual(kinds("12월 25일 금요일까지 제출"), [("12-25", "deadline")])   # 다음 주 금요일: 이번 금요일이 따로 안 나옴
        self.assertEqual(kinds("금요일(12/25)까지 제출"), [("12-25", "deadline")])
        ev = extract.extract_events("12월 18일 (금) 17시까지 제출해 주세요", REF)
        self.assertEqual([(e["date"], e["time"], e["kind"]) for e in ev], [("2026-12-18", "17:00", "deadline")])
        ev = extract.extract_events("12월 14일 월요일부터 12월 18일 금요일까지 신청", REF)
        self.assertEqual([(e["date"], e["end_date"]) for e in ev], [("2026-12-14", "2026-12-18")])

    def test_two_jobs_on_one_day_stay_apart(self):
        self.assertEqual(kinds("12/18 회의 후 12/18까지 제출"), [("12-18", "event"), ("12-18", "deadline")])
        self.assertEqual(kinds("내일, 금요일 회의"), [("12-15", "event"), ("12-18", "event")])

    def test_finished_words_are_not_deadlines(self):
        self.assertEqual(kinds("회신 주신 선생님들 고맙습니다. 결과는 금요일에 공유하겠습니다."), [("12-18", "event")])

    def test_usual_deadlines_stay(self):
        self.assertEqual(kinds("제출 기한: 12/18(금)"), [("12-18", "deadline")])
        self.assertEqual(kinds("12/18(금) 마감입니다"), [("12-18", "deadline")])
        self.assertEqual(kinds("오늘 5시까지 회신 바랍니다"), [("12-14", "deadline")])
        self.assertEqual(kinds("1학년 12/16(수), 2학년 12/17(목)까지 제출"), [("12-16", "deadline"), ("12-17", "deadline")])
        self.assertEqual(kinds("신청: 12/15(화) 09:00부터 17:00까지"), [("12-15", "deadline")])

    def test_hours_and_counts_are_not_deadlines(self):
        self.assertEqual(kinds("12/15(화) 2시부터 4시까지 원격 연수가 있습니다"), [("12-15", "event")])
        self.assertEqual(kinds("12/15(화) 5명까지 참가합니다"), [("12-15", "event")])

    def test_saved_event_and_quick_reply_use_the_right_day(self):
        env = Env()
        try:
            i = collect.add_text_item(env.db, "cool", TODAY, received_at="2026-12-14 09:00:00")["id"]
            self.assertEqual([(e["date"], e["kind"]) for e in env.db.query("SELECT date, kind FROM events WHERE item_id = ?", (i,))],
                             [("2026-12-18", "deadline")])
        finally:
            env.close()
        self.assertEqual(quickreply.deadline_reply(TODAY, "2026-12-14 09:00:00"), "네, 12/18(금)까지 하겠습니다.")


if __name__ == "__main__":
    unittest.main()
