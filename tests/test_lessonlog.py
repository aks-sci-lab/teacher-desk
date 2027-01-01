"""수업 기록(desk/lessonlog.py): 실제로 어디까지 했나 적기·지난 수업 셈. 가짜 시간표, 학생 정보 없음."""
import json
import unittest
from datetime import date
from unittest import mock
from urllib.parse import quote

from desk import lessonboard, lessonlog, lessons, undo
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env
from tests.test_lessons import fake_timetable

S = "통합과학"


class LessonLog(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        fake_timetable(self.db)
        self.sci = next(c for c in lessons.all_courses(self.db) if c["subj"] == S)
        p = mock.patch.object(lessonlog, "today", lambda: date(2026, 12, 30))
        p.start()
        self.addCleanup(p.stop)
        self.addCleanup(self.env.close)

    def put(self, day, p, text, cls="2-3", subj=S):
        return lessonlog.put(self.db, day, p, subj, cls, text)["before"]

    def test_write_fix_undo(self):
        self.assertEqual(self.put("2026-12-28", 2, "  전자의   이동까지 "), "")
        self.assertEqual(self.put("2026-12-28", 2, "광합성까지", cls="203"), "전자의 이동까지")   # 같은 수업이면 고쳐 씀
        self.assertEqual(lessonlog.latest(self.db)["통합과학|2-3"]["text"], "광합성까지")
        self.put("2026-12-28", 2, "전자의 이동까지")                                           # 되돌리기
        self.assertEqual(self.put("2026-12-28", 2, ""), "전자의 이동까지")                       # 비우면 지움
        self.assertEqual(lessonlog.latest(self.db), {})

    def test_board_line_fixed_by_hand(self):
        """전자칠판이 적은 줄: 고치면 선생님 글이 되고 장 자리는 남음. 지웠다 되돌리면 장 자리까지 그대로."""
        self.put("2026-12-28", 2, "충돌")
        self.db.execute("UPDATE lesson_log SET src = 'board-guess', deck = '3', slide = 'k_el1', no = 26, total = 82, uid = 'u1'")
        last = lambda: lessonlog.latest(self.db)["통합과학|2-3"]
        self.assertEqual((last()["src"], last()["no"]), ("board-guess", 26))
        fix = lessonlog.put(self.db, "2026-12-28", 2, S, "2-3", "충돌 예제까지")
        self.assertEqual((last()["src"], last()["text"], last()["deck"], last()["slide"]), ("hand", "충돌 예제까지", "3", "k_el1"))
        self.assertEqual(lessonlog.week(self.db, "2026-12-30")["logs"][0]["no"], 26)
        gone = lessonlog.put(self.db, "2026-12-28", 2, S, "2-3", "")
        for got, src in ((gone, "hand"), (fix, "board-guess")):
            lessonlog.restore(self.db, undo.take(self.db, got["undo"])[1])
            self.assertEqual((last()["src"], last()["no"]), (src, 26))
        self.assertIsNone(lessonlog.put(self.db, "2026-12-28", 2, S, "2-3", "충돌")["undo"])   # 그대로면 되돌릴 것 없음
        self.assertEqual(last()["src"], "board-guess")

    def test_refuses(self):
        for bad in (("2026-12-31", 1, "가"), ("2026-13-01", 1, "가"), (None, 1, "가"), ("2026-12-28", 0, "가"), ("2026-12-28", True, "가"),
                    ("2026-12-28", 1, "가" * 81), ("2026-12-28", 1, None)):
            with self.assertRaises(lessons.LessonError, msg=bad):
                self.put(*bad)
        with self.assertRaises(lessons.LessonError):
            self.put("2026-12-28", 1, "가", subj=" ")

    def test_same_class_twice_a_day(self):
        self.put("2026-12-29", 2, "가")
        self.put("2026-12-29", 5, "나")
        self.assertEqual(lessonlog.look(self.db, "2026-12-29", 5, S, "2-3")["last"]["text"], "가")
        self.assertEqual(lessonlog.look(self.db, "2026-12-30", 1, S, "2-3")["last"]["text"], "나")
        self.assertIsNone(lessonlog.look(self.db, "2026-12-29", 2, S, "2-3")["last"])

    def test_with_plan_the_later_one_wins(self):
        a, b, c = lessons.add_steps(self.db, self.sci["id"], [("", "원소"), ("", "별"), ("", "지구")])
        last = lambda: lessonlog.latest(self.db)["통합과학|2-3"]
        lessons.mark(self.db, self.sci["id"], "2-3", b, day="2026-12-28")
        self.assertEqual((last()["text"], last()["src"]), ("2차시 별", "plan"))
        self.put("2026-12-28", 2, "별의 진화 절반")
        self.assertEqual(last()["text"], "별의 진화 절반")                # 같은 날이면 직접 적은 글
        lessons.mark(self.db, self.sci["id"], "2-3", c, mode="done", day="2026-12-29")
        self.assertEqual(last()["text"], "3차시 지구")
        self.assertEqual(lessonlog.look(self.db, "2026-12-29", 1, S, "2-3")["last"]["text"], "별의 진화 절반")   # 그날 ✓ 는 이 수업 것일 수 있음
        self.assertEqual(lessonlog.week(self.db, "2026-12-30")["plan"]["2026-12-29|통합과학|2-3"], "3차시 지구")
        self.assertEqual(len(lessons.course(self.db, self.sci["id"])["done"]["2-3"]), 3)                        # 기록은 ✓ 를 안 건드림

    def test_other_classes(self):
        self.put("2026-12-28", 1, "전자의 이동까지", cls="2-1")
        self.put("2026-12-29", 1, "광합성까지", cls="2-2")
        self.put("2026-12-29", 3, "광합성까지", cls="2-4")
        self.put("2026-12-29", 4, "토크", cls="2-5", subj="물리학")
        self.assertEqual([(o["cls"], o["text"]) for o in lessonlog.look(self.db, "2026-12-30", 1, S, "2-3")["others"]],
                         [("2-4", "광합성까지"), ("2-1", "전자의 이동까지")])

    def test_lesson_not_in_timetable(self):
        self.put("2026-12-30", 3, "벡터 외적", cls="", subj="고급물리학")
        wk = lessonlog.week(self.db, "2026-12-30")
        self.assertEqual([(r["day"], r["p"], r["text"]) for r in wk["logs"]], [("2026-12-30", 3, "벡터 외적")])
        self.assertIn("고급물리학|", wk["last"])

    def test_only_this_school_year(self):
        self.put("2026-02-10", 1, "작년 것")
        self.assertEqual(lessonlog.latest(self.db), {})
        self.assertEqual(lessonlog.look(self.db, "2026-02-11", 1, S, "2-3")["last"]["text"], "작년 것")

    def test_free_text_stays_on_this_pc(self):
        """자유로 적은 글은 전자칠판 문서에 안 들어가고, 학생 칸이 없음."""
        self.put("2026-12-30", 1, "비밀글")
        self.assertNotIn("비밀글", json.dumps(lessonboard.snapshot(self.db), ensure_ascii=False))
        cols = {r["name"] for r in self.db.query("PRAGMA table_info(lesson_log)")}
        self.assertFalse(cols & {"name", "number", "student", "students", "student_id"})


class LessonLogApi(ApiBase):
    def test_flow(self):
        fake_timetable(self.env.db)
        day = date.today().isoformat()
        at = {"day": day, "p": 1, "subj": S, "cls": "2-1"}
        s, r = self.req("PUT", "/api/lessons/log", {**at, "text": "원소까지"})
        self.assertEqual((s, r["before"]), (200, ""))
        s, r = self.req("GET", f"/api/lessons/log?day={day}&p=1&subj={quote(S)}&cls=2-1")
        self.assertEqual((s, r), (200, {"text": "원소까지", "last": None, "others": []}))
        self.assertEqual(self.req("GET", "/api/lessons/slots")[1]["slots"]["통합과학|2-1"]["logged"], [1])   # '체크 안 한 수업'에서 빠짐
        self.assertEqual(self.req("GET", f"/api/lessons/log/week?day={day}")[1]["last"]["통합과학|2-1"]["text"], "원소까지")
        self.assertEqual(self.req("GET", "/api/lessons/log?day=x&p=1&subj=a")[0], 400)
        self.assertEqual(self.req("PUT", "/api/lessons/log", {})[0], 400)


if __name__ == "__main__":
    unittest.main()
