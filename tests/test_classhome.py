"""학급 첫 화면 '우리 반 오늘'(2026-12-09): 자리마다 오늘 출결·역할·특징 메모·안 낸 제출물, 오른쪽 챙길 것.
가짜 명단(가짜1~12)만 씀. 특징 메모는 이 PC(class_data)에만 두고 길이를 자름."""
import re
import unittest
from datetime import date, timedelta
from pathlib import Path

from desk import classhome
from tests.test_classroom_api import ApiBase

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web" / "js"


class ClassHomeApiTests(ApiBase):
    def test_memo_saves_trims_and_deletes(self):
        st, r = self.req("PUT", "/api/class/memo", {"number": 3, "text": "  방송부   ·  앞자리 원함 "})
        self.assertEqual(st, 200)
        self.assertEqual(r["text"], "방송부 · 앞자리 원함")
        st, r = self.req("PUT", "/api/class/memo", {"number": 3, "text": "가" * 100})
        self.assertEqual(len(r["text"]), classhome.MEMO_MAX)
        st, h = self.req("GET", "/api/class/home")
        self.assertEqual(h["memo"]["3"], "가" * classhome.MEMO_MAX)
        self.req("PUT", "/api/class/memo", {"number": 3, "text": "  "})
        st, h = self.req("GET", "/api/class/home")
        self.assertNotIn("3", h["memo"])

    def test_memo_rejects_student_not_in_roster(self):
        st, r = self.req("PUT", "/api/class/memo", {"number": 99, "text": "없는 학생"})
        self.assertEqual(st, 400)
        st, r = self.req("PUT", "/api/class/memo", {"number": "3", "text": "글자 번호"})
        self.assertEqual(st, 400)

    def test_home_collects_today_status_tasks_and_todo(self):
        today = date.today().isoformat()
        self.req("POST", "/api/passes", {"kind": "early", "student_number": 2, "student_name": "가짜2", "date": today, "time_out": "11:30", "reason": "병원"})
        self.req("POST", "/api/passes", {"kind": "out", "student_number": 4, "student_name": "가짜4", "date": today, "time_out": "00:00", "time_return": "23:59", "reason": "치과"})   # 이미 나간 외출 (시작 전이면 '외출 예정')
        self.req("POST", "/api/absences", {"student_number": 5, "student_name": "가짜5", "start_date": today, "end_date": today, "absence_type": "질병", "reason": "감기"})
        due = (date.today() + timedelta(days=2)).isoformat()
        st, t = self.req("POST", "/api/class/tasks", {"title": "가정통신문 회신", "due": due})
        self.req("POST", f"/api/class/tasks/{t['id']}/marks", {"numbers": list(range(1, 11)), "status": "done"})
        st, h = self.req("GET", "/api/class/home")
        self.assertEqual(st, 200)
        self.assertEqual(len(h["students"]), 12)
        self.assertEqual(h["status"]["2"]["kind"], "early")
        self.assertEqual(h["status"]["2"]["label"], "조퇴 11:30")
        self.assertEqual(h["status"]["4"], {"kind": "out", "label": "외출 중", "back": False})
        self.assertEqual(h["status"]["5"]["kind"], "absent")
        self.assertEqual(h["counts"], {"absent": 1, "early": 1, "out": 1, "late": 0, "present": 11})
        self.assertEqual(h["missing"], {"11": ["가정통신문 회신"], "12": ["가정통신문 회신"]})
        kinds = [(x["kind"], x.get("number")) for x in h["todo"]]
        self.assertIn(("out", 4), kinds)
        self.assertIn(("task", None), kinds)
        self.assertEqual(h["tasks"][0]["done"], 10)
        # 조퇴 사유·결석 사유는 첫 화면 자료에 실리지 않음
        self.assertNotIn("병원", str(h))
        self.assertNotIn("감기", str(h))


class ClassHomeScreenTests(unittest.TestCase):
    def read(self, name):
        return (WEB / name).read_text(encoding="utf-8")

    def test_classroom_has_no_sub_menus_and_opens_home(self):
        js = self.read("views/classroom.js")
        self.assertNotIn("subs:", js)
        self.assertNotIn("openSub", js)
        self.assertIn("open: () => openClassroom('home')", js)
        self.assertIn("renderClassHome(", js)

    def test_attendance_lives_inside_classroom(self):
        js = self.read("views/attendance.js")
        reg = re.search(r"registerView\(\{(.*?)\}\);", js, re.S).group(1)
        self.assertIn("noMenu: true", reg)
        self.assertIn("parent: 'classroom'", reg)
        self.assertIn("showView('attendance', true)", self.read("views/classhome.js"))

    def test_home_memo_never_goes_out(self):
        home = self.read("views/classhome.js")
        for word in ("telegram", "/api/ai", "aiAsk", "fetch("):
            self.assertNotIn(word, home)
        py = (ROOT / "desk" / "classhome.py").read_text(encoding="utf-8")
        for word in ("ai.", "telegram", ".log(", "urllib"):
            self.assertNotIn(word, py)

    def test_student_popup_is_small_window_with_undo(self):
        js = self.read("views/classhome.js")
        self.assertIn("openPopover(anchor", js)          # 공통 규칙 7: 학생은 그 자리 옆 작은 창
        self.assertIn("label: '되돌리기'", js)           # 공통 규칙 5: 바로 하고 되돌리기
        self.assertIn("/api/attendance/register", js)
        self.assertNotIn("modal(", js)

    def test_student_without_seat_is_still_reachable(self):
        """12-25 점검 21: 자리를 정한 뒤 전입한 학생이 첫 화면에 없어 출결·상담을 못 쓰던 것."""
        js = self.read("views/classhome.js")
        self.assertIn("자리 없는 학생", js)
        self.assertRegex(js, r"ch-noseat[\s\S]{0,600}openStudent\(d, n, nameOf\(n\)")

    def test_list_popup_stays_open_while_searching(self):
        """12-25 점검 27: 상담 목록에서 이름 찾기를 누르면 목록이 닫히던 것 (줄·단추를 고를 때만 닫음)."""
        js = self.read("views/classnav.js")
        self.assertIn("closest('ul.list > li, button')", js)
        self.assertNotIn("addEventListener('click', () => setTimeout(closePopover", js)

    def test_saving_does_not_blank_the_popup(self):
        """12-25 점검 24·28: 저장한 뒤에는 redraw(보던 자리·쓰던 칸 그대로)로만 다시 그림."""
        self.assertNotIn("classTab()", self.read("views/classroom.js"))
        self.assertIn("redraw();", self.read("views/classrecords.js").split("async function mark(")[1][:500])

    def test_css_linked_and_calm(self):
        html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
        self.assertIn('href="css/classhome.css"', html)
        css = (ROOT / "web" / "css" / "classhome.css").read_text(encoding="utf-8")
        self.assertNotRegex(css, r"border-left\s*:\s*[2-9]px")   # 둥근 카드 한쪽 색 띠 금지


if __name__ == "__main__":
    unittest.main()
