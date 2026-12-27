"""직접 쓴 할 일의 마감 말 (12-15 전체 점검 어색 6, desk/todowhen.py)."""

import unittest
from datetime import date

from desk import queries
from desk.josa import josa
from desk.tg import aitodo
from desk.todowhen import split_due
from tests.test_collect import Env

TODAY = date(2026, 12, 10)   # 목요일


class SplitDueTests(unittest.TestCase):
    def test_words(self):
        self.assertEqual(split_due("가정통신문 나눠주기 내일까지", TODAY), ("가정통신문 나눠주기", "2026-12-11"))
        self.assertEqual(split_due("오늘까지 출석부 확인", TODAY), ("출석부 확인", "2026-12-10"))
        self.assertEqual(split_due("상담 일지 모레까지", TODAY), ("상담 일지", "2026-12-12"))

    def test_weekdays(self):
        self.assertEqual(split_due("보고서 금요일까지", TODAY)[1], "2026-12-11")
        self.assertEqual(split_due("보고서 월요일까지", TODAY)[1], "2026-12-14")
        self.assertEqual(split_due("보고서 다음 주 월요일까지", TODAY)[1], "2026-12-14")
        self.assertEqual(split_due("보고서 다음주 금요일까지", TODAY)[1], "2026-12-18")

    def test_dates(self):
        self.assertEqual(split_due("성적 입력 12/17까지", TODAY), ("성적 입력", "2026-12-17"))
        self.assertEqual(split_due("성적 입력 12월 17일까지", TODAY)[1], "2026-12-17")
        self.assertEqual(split_due("방학 계획 1/5까지", TODAY)[1], "2027-01-05")

    def test_left_alone(self):
        for t in ("내일 회의 자료 만들기", "학급 게시판 바꾸기", "13/40까지 확인", "내일까지만"):
            self.assertEqual(split_due(t, TODAY), (t, None))
        self.assertEqual(split_due("내일까지", TODAY), ("내일까지", "2026-12-11"))   # 글이 다 빠지면 원래 글 그대로

    def test_day_only_and_time(self):
        """12-28 점검 B3: '25일까지'·'금요일 오전까지'·'내일 3시까지'·지난 '이번 주 월요일'"""
        self.assertEqual(split_due("보고서 25일까지", TODAY), ("보고서", "2026-12-25"))
        self.assertEqual(split_due("보고서 5일까지", TODAY)[1], "2027-01-05")
        self.assertEqual(split_due("보고서 금요일 오전까지", TODAY), ("보고서 오전까지", "2026-12-11"))
        self.assertEqual(split_due("보고서 내일 오후 3시까지 내기", TODAY), ("보고서 오후 3시까지 내기", "2026-12-11"))
        self.assertEqual(split_due("보고서 이번 주 월요일까지", TODAY)[1], "2026-12-07")
        self.assertEqual(split_due("보고서 99일까지", TODAY), ("보고서 99일까지", None))


class RangeEndTests(unittest.TestCase):
    def test_todo_range_uses_last_day(self):
        self.assertEqual(aitodo._day("12/7(월)~12/16(수)", TODAY)[0], date(2026, 12, 16))
        self.assertEqual(aitodo._day("12/7(월) 16:30", TODAY), (date(2026, 12, 7), "16:30"))


class JosaTests(unittest.TestCase):
    def test_by_last_letter(self):
        self.assertEqual(josa("할 일", "이/가"), "할 일이")
        self.assertEqual(josa("메모", "을/를"), "메모를")
        self.assertEqual(josa("PDF", "은/는"), "PDF은(는)")


class OldDeadlineTests(unittest.TestCase):
    def test_kept_apart(self):
        env = Env()
        self.addCleanup(env.close)
        for d, text in (("2026-12-01", "가까운 마감"), ("2026-11-10", "오래된 마감"), ("2026-01-10", "아주 옛 마감")):
            env.db.execute("INSERT INTO events (date, text, kind) VALUES (?, ?, 'deadline')", (d, text))
        s = queries.today_summary(env.db, TODAY)
        self.assertEqual([e["text"] for e in s["overdue"]], ["가까운 마감"])
        self.assertEqual([e["text"] for e in s["old_overdue"]], ["오래된 마감"])


if __name__ == "__main__":
    unittest.main()
