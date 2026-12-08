"""수업 진도표 (R1, desk/lessons.py·desk/api/lessons.py) 시험. 학생 정보 없음, 가짜 시간표."""
import unittest

from desk import lessons
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env


def fake_timetable(db):
    lesson = lambda cls, subj, locked=False: {"cls": cls, "subj": subj, "locked": locked}
    tt = {"days": ["월", "화", "수", "목", "금"], "slots": [],
          "teachers": [
              {"id": 0, "name": "정한결", "dept": "과학", "lessons": {
                  "0-1": lesson("2-1", "통합과학"), "0-2": lesson("2-3", "통합과학"), "1-1": lesson("203", "통합과학"),
                  "1-3": lesson("2-2", "과학탐구실험"), "2-5": lesson("2-1", "창체", True)}},
              {"id": 1, "name": "남", "dept": "", "lessons": {"0-1": lesson("1-1", "국어")}}]}
    db.set_meta("timetable", tt)
    db.set_meta("timetable_me", 0)


class LessonsCore(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        lessons.ensure_schema(self.db)

    def tearDown(self):
        self.env.close()

    def test_class_key(self):
        self.assertEqual(lessons.class_key("2학년 3반"), "2-3")
        self.assertEqual(lessons.class_key("203"), "2-3")
        self.assertEqual(lessons.class_key(" 물리 A "), "물리A")

    def test_parse_lines(self):
        rows = lessons.parse_lines("Ⅰ. 물질의 규칙성\n1차시 우주 초기 원소\n2. 별의 진화\n\n# 2단원\n- 지구 시스템\n대단원\t1\t판 구조론")
        self.assertEqual(rows, [("Ⅰ. 물질의 규칙성", "우주 초기 원소"), ("Ⅰ. 물질의 규칙성", "별의 진화"),
                                ("2단원", "지구 시스템"), ("대단원", "판 구조론")])

    def test_sync_from_timetable_and_hidden(self):
        fake_timetable(self.db)
        cs = lessons.all_courses(self.db)
        self.assertEqual([(c["subj"], c["classes"]) for c in cs],
                         [("과학탐구실험", ["2-2"]), ("통합과학", ["2-1", "2-3"])])   # 잠긴 창체는 빠짐
        sci = next(c for c in cs if c["subj"] == "통합과학")
        lessons.update_course(self.db, sci["id"], classes=["2-1"])      # 2-3 을 뺌 → 다시 저절로 안 들어옴
        lessons.delete_course(self.db, cs[0]["id"])                     # 과목을 지움 → 다시 안 생김
        cs = lessons.all_courses(self.db)
        self.assertEqual([(c["subj"], c["classes"]) for c in cs], [("통합과학", ["2-1"])])

    def test_progress_upto_and_undo(self):
        cid = lessons.add_course(self.db, "통합과학", ["2-1", "2-3"])
        ids = lessons.add_steps(self.db, cid, [("1", "가"), ("1", "나"), ("2", "다"), ("2", "라")])
        before = lessons.mark(self.db, cid, "2-1", ids[2], day="2026-12-08")
        self.assertEqual(before, {})
        c = lessons.course(self.db, cid)
        self.assertEqual(set(c["done"]["2-1"]), set(ids[:3]))
        self.assertEqual(c["next"], {"2-1": ids[3], "2-3": ids[0]})
        lessons.mark(self.db, cid, "2-1", ids[2])                       # 마지막 ✓ 다시 누름 → 한 칸 되돌림
        self.assertEqual(set(lessons.course(self.db, cid)["done"]["2-1"]), set(ids[:2]))
        lessons.mark(self.db, cid, "2-1", ids[3], mode="toggle")       # 건너뛰고 4차시만
        self.assertEqual(lessons.course(self.db, cid)["next"]["2-1"], None)
        lessons.set_done(self.db, cid, "2-1", before)                   # 되돌리기
        self.assertEqual(lessons.course(self.db, cid)["done"]["2-1"], {})
        with self.assertRaises(lessons.LessonError):
            lessons.mark(self.db, cid, "3-1", ids[0])

    def test_steps_move_delete_restore(self):
        cid = lessons.add_course(self.db, "물리", ["2-1"])
        a, b, c = lessons.add_steps(self.db, cid, [("", "가"), ("", "나"), ("", "다")])
        lessons.move_step(self.db, c, a)
        self.assertEqual([s["title"] for s in lessons.course(self.db, cid)["steps"]], ["다", "가", "나"])
        lessons.add_link(self.db, a, "https://docs.google.com/presentation/d/abc/edit")
        lessons.mark(self.db, cid, "2-1", a, day="2026-12-01")
        saved = lessons.delete_step(self.db, a)
        self.assertEqual([s["title"] for s in lessons.course(self.db, cid)["steps"]], ["다", "나"])
        lessons.restore_step(self.db, saved)
        st = lessons.course(self.db, cid)["steps"]
        self.assertEqual([s["title"] for s in st], ["다", "가", "나"])
        self.assertEqual(st[1]["links"][0]["kind"], "slide")
        self.assertEqual(st[1]["links"][0]["title"], "구글 슬라이드")
        self.assertIn(st[1]["id"], lessons.course(self.db, cid)["done"]["2-1"])

    def test_links_only_http(self):
        cid = lessons.add_course(self.db, "물리", [])
        (sid,) = lessons.add_steps(self.db, cid, [("", "가")])
        for bad in ("javascript:alert(1)", "file:///C:/a.hwp", "ftp://x", ""):
            with self.assertRaises(lessons.LessonError):
                lessons.add_link(self.db, sid, bad)
        lessons.add_link(self.db, sid, "https://youtu.be/xyz")
        with self.assertRaises(lessons.LessonError):
            lessons.add_link(self.db, sid, "https://youtu.be/xyz")

    def test_no_student_columns(self):
        """R3 에서 이 표 그대로 클라우드에 올리므로 학생 정보 칸이 없어야 함."""
        cols = set()
        for t in ("lesson_courses", "lesson_steps", "lesson_links", "lesson_done"):
            cols |= {r["name"] for r in self.db.query(f"PRAGMA table_info({t})")}
        self.assertFalse(cols & {"name", "number", "student", "students", "student_id"})


class LessonsApi(ApiBase):
    def test_flow(self):
        fake_timetable(self.env.db)
        s, r = self.req("GET", "/api/lessons")
        self.assertEqual(s, 200)
        sci = next(c for c in r["courses"] if c["subj"] == "통합과학")
        s, r = self.req("POST", f"/api/lessons/courses/{sci['id']}/steps", {"text": "# 1단원\n원소\n별"})
        self.assertEqual(s, 200)
        a, b = r["ids"]
        s, r = self.req("POST", f"/api/lessons/steps/{a}/links", {"url": "https://drive.google.com/file/d/1/view"})
        self.assertEqual(s, 200)
        s, r = self.req("POST", f"/api/lessons/steps/{a}/links", {"url": "javascript:1"})
        self.assertEqual(s, 400)
        s, r = self.req("POST", "/api/lessons/mark", {"course": sci["id"], "cls": "2-3", "step": a})
        self.assertEqual((s, r["before"]), (200, {}))
        s, r = self.req("GET", "/api/lessons/slots")
        self.assertEqual(r["slots"]["통합과학|2-3"]["no"], 2)
        self.assertEqual(r["slots"]["통합과학|2-1"]["no"], 1)
        s, r = self.req("POST", "/api/lessons/undo", {"course": sci["id"], "cls": "2-3", "done": {}})
        self.assertEqual(s, 200)
        s, r = self.req("DELETE", f"/api/lessons/steps/{b}")
        s, r = self.req("POST", "/api/lessons/steps/restore", {"saved": r["saved"]})
        self.assertEqual(s, 200)
        s, r = self.req("POST", "/api/lessons/courses", {"subj": "통합과학", "classes": []})
        self.assertEqual(s, 400)


if __name__ == "__main__":
    unittest.main()
