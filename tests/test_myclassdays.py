"""그 반의 앞으로 내 수업 날짜(desk/myclassdays.py) 시험. 가짜 시간표·가짜 선생님만."""
from datetime import date

from desk import evalplan, evalterm, lessons, myclassdays
from tests.test_classroom_api import ApiBase


def lesson(i, subj, cls, locked=False):
    return {"id": f"L{i}", "subj": subj, "cls": cls, "locked": locked}


class Table(ApiBase):
    """가짜 시간표를 넣은 앱 (tests/test_evaldaypick.py 도 씀)."""
    def setUp(self):
        super().setUp()
        self.db = self.env.db
        self.db.execute("DELETE FROM events")
        self.sid = self.sub("통합과학2", "1학년", "1~10반")
        # 나: 1-1 월 2교시·수 3교시, 1-2 화 1교시 / 다른 선생님: 1-1 을 화 2교시에 같은 과목으로 가르침
        self.table({"0-2": lesson(1, "통과", "1-1"), "2-3": lesson(2, "통과", "1-1"), "1-1": lesson(3, "통과", "1-2"),
                    "4-5": lesson(4, "동아리", "", True)},
                   {"1-2": lesson(5, "통과", "1-1"), "3-4": lesson(6, "통과", "1-3")})

    def sub(self, name, grade="", classes="", terms=((2026, 1), (2026, 2))):
        s = evalplan.save_subject(self.db, None, {"name": name, "grade": grade, "classes": classes})
        for t in terms:
            evalterm.join(self.db, s["id"], *t)
        return s["id"]

    def table(self, mine, other=None, at="2026-09-02 08:00:00"):
        self.db.set_meta("timetable", {"slots": [], "days": list("월화수목금"), "at": at, "teachers": [
            {"id": 0, "name": "가짜교사", "dept": "", "lessons": mine}, {"id": 1, "name": "다른교사", "dept": "", "lessons": other or {}}]})
        self.db.set_meta("timetable_me", 0)

    def event(self, day, text, end=None):
        self.db.execute("INSERT INTO events(date, end_date, text, category, kind) VALUES(?, ?, ?, '학사', 'event')", (day, end, text))

    def find(self, cls="1-1", today=date(2026, 11, 9), term=2, **kw):   # 2026-11-09 은 월요일
        return myclassdays.find(self.db, kw.pop("sid", self.sid), 2026, term, cls, today, **kw)

    def days(self, cls="1-1", **kw):
        r = self.find(cls, **kw)
        self.assertIsNone(r["why"], r)
        return [(x["date"][5:], x["p"]) for x in r["classes"][cls]]


class MyClassDays(Table):
    def test_only_my_lessons(self):
        """같은 반을 다른 선생님이 같은 과목으로 가르쳐도 내 시간만."""
        self.assertEqual(self.days(weeks=2), [("11-09", 2), ("11-11", 3), ("11-16", 2), ("11-18", 3)])
        r = self.find(None, weeks=1)
        self.assertEqual(sorted(r["classes"]), ["1-1", "1-2"])
        self.assertTrue(r["classes"]["1-1"][0]["start"])
        self.assertEqual(r["text"], "")

    def test_class_name_shapes(self):
        """반 이름은 견줄 때만 맞춤. 저장된 시간표 글은 그대로."""
        self.table({"0-2": lesson(1, "통과", "1학년 1반")})
        for name in ("1-1", "1학년 1반", "101", "1반"):
            self.assertEqual(len(self.find(name, weeks=1)["classes"]["1-1"]), 1, name)
        self.assertEqual(self.db.get_meta("timetable")["teachers"][0]["lessons"]["0-2"]["cls"], "1학년 1반")
        r = self.find("1-3")
        self.assertEqual((r["why"], r["found"]), ("no_class", ["1-1"]))

    def test_swap(self):
        """교체로 옮긴 수업은 옮긴 자리로."""
        self.db.set_meta("timetable_swaps", [{"id": "s", "moves": [
            {"tid": 0, "lesson": "L1", "from": "0-2", "to": "3-6", "from_date": "2026-11-09", "to_date": "2026-11-12"}]}])
        self.assertEqual(self.days(weeks=1), [("11-11", 3), ("11-12", 6)])
        self.assertTrue(self.find(weeks=1)["classes"]["1-1"][1]["moved"])

    def test_closed_days(self):
        """휴업·그 학년 행사·공휴일은 빼고, 고사는 남기고 알림, 다른 학년 행사는 상관없음."""
        self.event("2026-11-09", "재량휴업일")
        self.event("2026-11-11", "1학년 현장체험학습")
        self.event("2026-11-16", "2학년 현장체험학습")
        self.event("2026-11-18", "2학기 기말고사")
        r = self.find(weeks=2)["classes"]["1-1"]
        self.assertEqual([(x["date"], x["note"]) for x in r], [("2026-11-16", ""), ("2026-11-18", "2학기 기말고사")])
        self.table({"4-1": lesson(1, "통과", "1-1")})
        r = self.find(today=date(2026, 12, 25), weeks=1)   # 성탄절(금)은 학사일정에 없어도 뺌
        self.assertEqual(r["why"], "no_days")

    def test_vacation(self):
        """방학식 날까지는 수업, 다음 날부터 개학 전날까지는 방학. 종업식 뒤도 없음."""
        self.event("2026-12-30", "겨울방학식")
        self.event("2027-02-01", "개학식")
        self.event("2027-02-10", "종업식 및 졸업식")
        self.event("2027-01-11", "개학 준비 안내")
        self.assertEqual(self.days(today=date(2026, 12, 28), weeks=20),
                         [("12-28", 2), ("12-30", 3), ("02-01", 2), ("02-03", 3), ("02-10", 3)])

    def test_vacation_without_open_day(self):
        self.event("2026-12-30", "겨울방학식")
        self.assertEqual(self.days(today=date(2026, 12, 28), weeks=20), [("12-28", 2), ("12-30", 3)])

    def test_vacation_unknown(self):
        """방학식이 학사일정에 없으면 빼지 않되 알림."""
        r = self.find(today=date(2027, 1, 4), weeks=1)
        self.assertEqual({x["note"] for x in r["classes"]["1-1"]}, {"방학일 수 있음"})
        self.assertIn("방학식이 없어", r["text"])

    def test_grade_vacation(self):
        """3학년만의 졸업식·방학식은 1학년에 안 걸림."""
        self.event("2026-12-29", "3학년 방학식")
        self.event("2026-12-31", "1,2학년 방학식")
        self.assertEqual(self.days(today=date(2026, 12, 28), weeks=2), [("12-28", 2), ("12-30", 3)])

    def test_other_term(self):
        """지난 학기 시간표로는 후보를 만들지 않음."""
        mine = {"0-2": lesson(1, "통과", "1-1")}
        for at, why in (("2026-03-05 08:00:00", "old_timetable"), ("2025-10-01 08:00:00", "old_timetable"), (None, "unknown_term"),
                        ("2026-08-20 08:00:00", None), ("2027-01-10 08:00:00", None)):
            self.table(mine, at=at)
            self.assertEqual(self.find()["why"], why, at)
        self.table(mine, at="2026-08-20 08:00:00")
        self.assertIn("8월 20일", self.find()["text"])
        self.table(mine, at="2026-03-05 08:00:00")
        self.assertEqual(self.find(term=1)["why"], "term_over")

    def test_summer_opening_day(self):
        """8월에 개학하면 그날부터 2학기."""
        self.event("2026-07-20", "여름방학식")
        self.event("2026-08-19", "2학기 개학식")
        self.table({"0-2": lesson(1, "통과", "1-1")}, at="2026-08-20 08:00:00")
        self.assertEqual(self.days(today=date(2026, 8, 10), weeks=1), [("08-24", 2)])
        self.assertEqual(self.find(term=1, today=date(2026, 7, 1))["why"], "old_timetable")

    def test_subject(self):
        """줄임 이름이 두 과목에 맞으면 비우고 까닭, 진도표에서 골라 두면 그 과목으로."""
        other = self.sub("통합과학1", "1학년", "1~10반")
        self.assertEqual(self.find()["why"], "ambiguous")
        lessons.ensure_schema(self.db)
        cid = self.db.execute("INSERT INTO lesson_courses(subj, classes, ord, created) VALUES('통과', '[]', 0, '2026-01-01')")
        self.db.execute("INSERT INTO lesson_subjects(course_id, subject_id, made, own) VALUES(?, ?, 0, 0)", (cid, self.sid))
        self.assertIsNone(self.find()["why"])
        self.assertEqual(self.find(sid=other)["why"], "not_mine")

    def test_same_name_by_grade(self):
        two = self.sub("통합과학2", "2학년", "1~3반")
        self.table({"0-2": lesson(1, "통과", "1-1"), "1-2": lesson(2, "통과", "2-1")})
        self.assertEqual(self.days(weeks=1), [("11-09", 2)])
        self.assertEqual(self.days("2-1", sid=two, weeks=1), [("11-10", 2)])

    def test_nothing_to_read(self):
        self.assertEqual(self.find(sid=999)["why"], "no_subject")
        self.db.set_meta("timetable_me", None)
        self.assertEqual(self.find()["why"], "no_me")
        self.db.set_meta("timetable", None)
        self.assertEqual(self.find()["why"], "no_timetable")
        self.table({"0-2": lesson(1, "물리", "2-1")})
        self.assertEqual(self.find()["why"], "not_mine")
