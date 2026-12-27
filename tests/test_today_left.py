"""브리핑 '오늘 남은 것' 위젯·'방금 끝난 수업 ✓' 칩 (12-21 디자인 B5, 흐름 검토 '5. 퇴근 전') 지킴이.

- 진도표 칸(slot_map)이 '오늘 그 반 진도를 체크했나'(done_today)를 알려 주는지 — 지난날 체크는 오늘로 세지 않음
- 위젯이 세 줄(받은 자료·오늘 마감 할 일·체크 안 한 수업)을 갖고 처음 배치에 들어 있는지
- 칩은 끝나고 10분 동안만, 나타나기 효과 없음(브리핑은 1분마다 다시 그림)
"""
import re
import unittest
from datetime import date, timedelta
from pathlib import Path

from desk import lessons
from tests.test_collect import Env

ROOT = Path(__file__).resolve().parents[1]


def read(p):
    return (ROOT / p).read_text(encoding="utf-8")


class DoneToday(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        lessons.ensure_schema(self.db)
        self.cid = lessons.add_course(self.db, "통합과학", ["2-1", "2-2"])
        self.a, self.b = lessons.add_steps(self.db, self.cid, [("1", "가"), ("1", "나")])

    def tearDown(self):
        self.env.close()

    def test_not_checked_yet(self):
        self.assertFalse(lessons.slot_map(self.db)["통합과학|2-1"]["done_today"])

    def test_checked_today_only_that_class(self):
        lessons.mark(self.db, self.cid, "2-1", self.a)
        m = lessons.slot_map(self.db)
        self.assertTrue(m["통합과학|2-1"]["done_today"])
        self.assertFalse(m["통합과학|2-2"]["done_today"])

    def test_counts_how_many_today(self):
        lessons.mark(self.db, self.cid, "2-1", self.a)
        self.assertEqual(lessons.slot_map(self.db)["통합과학|2-1"]["done_today"], 1)
        lessons.mark(self.db, self.cid, "2-1", self.b, mode="done")
        self.assertEqual(lessons.slot_map(self.db)["통합과학|2-1"]["done_today"], 2)

    def test_checked_yesterday_is_not_today(self):
        yday = (date.today() - timedelta(days=1)).isoformat()
        lessons.mark(self.db, self.cid, "2-1", self.a, day=yday)
        self.assertFalse(lessons.slot_map(self.db)["통합과학|2-1"]["done_today"])


class LeftWidget(unittest.TestCase):
    def setUp(self):
        self.today = read("web/js/views/today.js")
        self.lessons = read("web/js/views/today-lessons.js")
        self.board = read("web/js/views/today-widgets.js")
        self.css = read("web/css/widgets.css")

    def test_three_rows(self):
        block = self.today.split("defineWidget('left'", 1)[1].split("defineWidget(", 1)[0]
        for label in ("받은 자료", "오늘 마감 할 일", "체크 안 한 수업"):
            self.assertIn(f"'{label}'", block)
        self.assertIn("r.must.length", block, "오늘 마감 수는 '오늘까지 할 일' 위젯과 같은 셈")
        self.assertIn("u.total", block, "받은 자료 수는 '받은 자료 숫자' 위젯·상태 줄과 같은 셈")

    def test_after_last_lesson(self):
        """수업이 다 끝나면 넓은 '오늘 수업' 이 '오늘 남은 것' 으로, 작은 위젯은 수업 요약으로 (같은 것이 두 번 나오지 않게, 12-25)."""
        left = read("web/js/views/today-left.js")
        for label in ("체크 안 한 수업", "오늘 마감 할 일", "안 읽은 자료"):
            self.assertIn(f"'{label}'", left)
        self.assertIn("list.length > 0 && list.every(x => x.past)", left, "수업이 없는 날은 그대로")
        block = self.today.split("defineWidget('left'", 1)[1].split("defineWidget(", 1)[0]
        self.assertIn("leftIsWide(r)", block)
        self.assertIn("peekButton(redraw)", self.today, "끝난 교시 카드도 다시 볼 수 있음")

    def test_class_is_picked_in_one_place(self):
        """[수업] 반 고르기는 위 칩 줄 하나 (12-25)."""
        self.assertEqual(read("web/js/views/lessons.js").count("pickClass(k)"), 1)
        for name in ("lessonmap", "lesson-card"):
            self.assertNotIn("pick(", read(f"web/js/views/{name}.js"))

    def test_in_first_boards(self):
        for name in ("DEFAULT_BOARD", "HOMEROOM_BOARD"):
            self.assertIn("id: 'left'", re.search(name + r" = \[(.*?)\];", self.board, re.S).group(1))

    def test_ended_chip_window_and_no_entrance_motion(self):
        self.assertIn("<= 10", self.lessons, "칩은 수업 끝나고 10분 동안")
        self.assertIn("slot?.done_today", self.lessons, "오늘 이미 체크한 반은 빼기")
        self.assertIn("endedChip(r, redraw)", self.today)
        chip = re.search(r"\.ended-chip \{[^}]*\}", self.css).group(0)
        self.assertNotIn("animation", chip, "1분마다 다시 그리므로 나타나기 효과 없음")

    def test_past_card_keeps_check_button(self):
        """12-25: 10분 칩을 놓쳐도 지난 수업 카드에 [✓ N차시 했어요] 가 남고, 누르면 브리핑 전체를 다시 그림."""
        strip = self.lessons.split("export function lessonStrip", 1)[1].split("\nexport function", 1)[0]
        self.assertIn("uncheckedLessons(r)", strip)
        self.assertIn("button.tl-done", strip)
        self.assertIn("lessonStrip(r, s, redraw)", self.today)

    def test_check_has_undo(self):
        self.assertIn("label: '되돌리기'", self.lessons.split("const markSlot", 1)[1].split("// 수업 작은 창", 1)[0])


if __name__ == "__main__":
    unittest.main()
