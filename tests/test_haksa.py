"""12-09 학사 합치기 시험: 메뉴 '학급' → '학사', 시간표·달력은 메뉴 대신 큰 판 팝업, 브리핑 '오늘 수업'.
학생 정보 없음(가짜 과목·반만)."""
import re
import unittest
from pathlib import Path

from desk import lessons
from tests.test_collect import Env

ROOT = Path(__file__).resolve().parents[1]
JS = ROOT / "web" / "js"


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


class HaksaScreens(unittest.TestCase):
    def test_menu_is_haksa(self):
        src = read("web/js/views/classroom.js")
        self.assertIn("id: 'classroom', icon: '🏫', label: '학사'", src)

    def test_timetable_calendar_are_popups(self):
        for name in ("timetable", "calendar"):
            src = read(f"web/js/views/{name}.js")
            reg = re.search(r"registerView\(\{ id: '%s'[^\n]*" % name, src).group(0)
            self.assertIn("popup: true", reg, name)
            self.assertIn("parent: 'classroom'", reg, name)
            self.assertRegex(src, r"openPopup\(\{ id: '%s', title: '[^']+', size: 'big'" % name)
            self.assertNotIn("openTab({ id: '%s'" % name, src)

    def test_shell_popup_view(self):
        src = read("web/js/shell.js")
        self.assertIn("if (view.popup) view.noMenu = true;", src)
        self.assertIn("if (view.popup) { view.open?.(subMode || undefined); return; }", src)
        self.assertIn("export const findPopup", src)
        self.assertIn("size === 'big' ? 'big' : ''", read("web/js/ui.js"))
        self.assertIn(".modal.big {", read("web/css/parts.css"))

    def test_haksa_head_buttons(self):
        src = read("web/js/views/classhome.js")
        self.assertIn("showView('timetable')", src)
        self.assertIn("showView('calendar')", src)
        # 시간표·달력 단추가 증 쓰기 단추보다 앞
        self.assertLess(src.index("showView('calendar')"), src.index("'+ 조퇴증'"))

    def test_briefing_today_lessons(self):
        wg = read("web/js/views/today-widgets.js")
        self.assertIn("{ id: 'now', w: 4, h: 1 }", wg)
        self.assertIn("OLD_DEFAULT", wg)
        self.assertIn("brief: { v: 2", wg)
        today = read("web/js/views/today.js")
        self.assertIn("lessonStrip(r, s, redraw)", today)
        self.assertIn("max: [6, 2]", today)
        strip = read("web/js/views/today-lessons.js")
        self.assertIn("'/api/lessons/mark'", strip)
        self.assertIn("'/api/lessons/undo'", strip)   # 진도 체크는 알림의 [되돌리기]
        self.assertIn("openPopover(", strip)          # 수업 작은 창 = 학생 팝업과 같은 부품
        self.assertNotIn("student", strip)            # 학생 정보 없음

    def test_lessons_is_a_menu_for_everyone(self):
        # 12-24 선생님 "학사에서 수업 메뉴 따로 빼서": 팝업·개발 중이 아니라 왼쪽 메뉴 화면, 옛 길은 모두 openLessons
        src = read("web/js/views/lessons.js")
        reg = re.search(r"registerView\(\{ id: 'lessons'.*\}\);", src).group(0)
        self.assertNotIn("dev:", reg)
        self.assertNotIn("popup", reg)
        self.assertNotIn("modal(", src)
        self.assertIn(".page-head'", src)
        self.assertIn("showView('lessons')", read("web/js/views/search-actions.js"))
        for name in ("timetable.js", "today-lessons.js"):
            self.assertIn("openLessons(", read(f"web/js/views/{name}"))

    def test_lessons_menu_slot(self):
        # [수업] 메뉴 자리(학사 바로 다음)와 아이콘
        order = re.search(r"orderViews\(\[(.*?)\]\)", read("web/js/main.js")).group(1)
        ids = re.findall(r"'([\w-]+)'", order)
        self.assertEqual(ids[ids.index("classroom") + 1], "lessons")
        self.assertIn("    lessons: 'M3 4h18v12H3z", read("web/js/icons.js"))

    def test_search_actions(self):
        src = read("web/js/views/search-actions.js")
        self.assertIn("label: '시간표 열기'", src)
        self.assertIn("label: '달력 열기'", src)


class SlotMapForBriefing(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        lessons.ensure_schema(self.db)

    def tearDown(self):
        self.env.close()

    def test_slot_has_step_and_links(self):
        cid = lessons.add_course(self.db, "통합과학", ["2-1"])
        a, b = lessons.add_steps(self.db, cid, [("1", "가"), ("1", "나")])
        lessons.add_link(self.db, a, "https://docs.google.com/presentation/d/abc/edit")
        slot = lessons.slot_map(self.db)["통합과학|2-1"]
        self.assertEqual((slot["course"], slot["step"], slot["no"], slot["title"]), (cid, a, 1, "가"))
        self.assertEqual(len(slot["links"]), 1)
        self.assertTrue(slot["links"][0]["url"].startswith("https://docs.google.com/"))
        lessons.mark(self.db, cid, "2-1", b)
        slot = lessons.slot_map(self.db)["통합과학|2-1"]
        self.assertIsNone(slot["step"])
        self.assertIsNone(slot["no"])
        self.assertEqual(slot["links"], [])


if __name__ == "__main__":
    unittest.main()
