"""직접 쓴 할 일의 마감 말 (12-15 전체 점검 어색 6, desk/todowhen.py)."""

import unittest
from datetime import date

from desk.todowhen import split_due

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


if __name__ == "__main__":
    unittest.main()
