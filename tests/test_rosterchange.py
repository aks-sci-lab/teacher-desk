"""새 명단·번호 바꾸기·이름 고침 때 학급 자료가 다른 학생에게 붙지 않게(12-25 점검 54)와 작년 진도 ✓ 넘기기(점검 8). 가짜 이름만."""
import unittest
from datetime import date

from desk import classhome, classrecords, classroom, lessons, lessonyear, mydata, rosterchange
from tests.test_classroom_api import ApiBase

OLD = [{"number": n, "name": f"헌이름{chr(0xAC00 + n * 28)}"} for n in range(1, 13)]
NEW = [{"number": n, "name": f"새이름{chr(0xB098 + n * 28)}"} for n in range(1, 13)]


def swap(rows, a, b):
    names = {r["number"]: r["name"] for r in rows}
    names[a], names[b] = names[b], names[a]
    return [{"number": n, "name": names[n]} for n in names]


class Base(ApiBase):
    DAY = date(2027, 2, 20)   # 새 명단이 나오는 2월

    def setUp(self):
        super().setUp()
        self.db = self.env.db
        self.keep = [(m, m.today) for m in (rosterchange, lessonyear, classrecords, mydata)]
        self.day(self.DAY)
        self.db.replace_students([{**r, "parent_phone": f"010-1111-{r['number']:04d}"} for r in OLD])
        self.req("PUT", "/api/class/memo", {"number": 10, "text": "방송부 · 앞자리 원함"})
        cells = [*range(1, 13)] + [None] * 18
        self.req("PUT", "/api/class/seats", {"seats": {"rows": 5, "cols": 6, "cells": cells, "locked": [9], "front": [10], "apart": [[10, 11]]}})
        self.req("PUT", "/api/class/rot/role/config", {"items": [{"name": "칠판", "count": 1}], "period": "month"})
        self.req("PUT", "/api/class/rot/role/assign", {"assign": {"칠판": [10]}})
        self.task = self.req("POST", "/api/class/tasks", {"title": "동의서"})[1]["id"]
        self.req("POST", f"/api/class/tasks/{self.task}/marks", {"numbers": [10], "status": "done"})
        self.counsel = self.req("POST", "/api/class/counsel", {"number": 10, "topic": "진로"})[1]["id"]

    def tearDown(self):
        for m, f in self.keep:
            m.today = f
        super().tearDown()

    def day(self, d):
        for m in (rosterchange, lessonyear, classrecords, mydata):
            m.today = lambda: d

    def put(self, rows, how=None, same=None):
        return self.req("PUT", "/api/students", {"rows": rows, "how": how, "same": same})

    def check(self, rows):
        st, r = self.req("POST", "/api/students/check", {"rows": rows})
        self.assertEqual(st, 200, r)
        return r

    def home(self):
        return self.req("GET", "/api/class/home")[1]

    def marks(self):
        return {r["number"] for r in self.db.query("SELECT number FROM class_task_marks")}

    def role(self):
        return self.req("GET", "/api/class/rot/role")[1]["current"]["assign"]["칠판"]

    def state(self):
        """되돌린 뒤 견줄 것."""
        t = {k: self.db.query(f"SELECT * FROM {k}") for k in (*rosterchange.TABLES, "passes", "absences", "attendance_marks", "class_counsel")}
        t["students"] = [{k: v for k, v in s.items() if k != "id"} for s in t["students"]]
        return t

    def back(self):
        aid = self.db.one("SELECT MAX(id) AS n FROM class_archive")["n"]
        st, r = self.req("POST", f"/api/class/archive/{aid}/restore", {})
        self.assertEqual(st, 200, r)
        return r


class AskTests(Base):
    def test_no_question_when_nothing_moves(self):
        self.assertFalse(self.check(OLD)["ask"])
        self.assertFalse(self.check([*OLD, {"number": 13, "name": "전학생"}])["ask"])
        self.assertFalse(self.check(OLD[:-1])["ask"])
        self.assertEqual(self.put(OLD)[0], 200)
        self.assertEqual(self.db.query("SELECT id FROM class_archive"), [])

    def test_leaving_out_most_of_the_class_is_asked_and_can_be_undone(self):
        """두 명만 붙여넣으면 나머지 열 명이 묻지 않고, 연락처째 사라졌음 (12-28)."""
        before, two = self.state(), OLD[:2]
        self.assertEqual(self.check(two), {"ask": False, "drop": list(range(3, 13)), "back": [], "votes": 0, "out": True})
        self.assertEqual(self.check([OLD[0], {"number": 2, "name": "딴사람"}])["drop"], list(range(3, 13)))
        self.assertEqual(self.put(two)[0], 200)
        self.assertEqual([s["parent_phone"] for s in self.db.students()], ["010-1111-0001", "010-1111-0002"])
        self.assertEqual(self.put(OLD, same=True)[0], 200)                        # 다시 붙여넣어도 연락처는 안 돌아오므로
        self.assertIsNone(self.db.students()[5]["parent_phone"])
        self.back()                                                               # 다시 붙여넣기 전으로
        first = self.db.one("SELECT id FROM class_archive WHERE kind = 'drop'")["id"]
        self.req("POST", f"/api/class/archive/{first}/restore", {})               # 그 앞, 연락처가 있던 때로
        self.assertEqual(self.state(), before)

    def test_phones_only_class_does_not_hand_them_to_new_students(self):
        """학급 자료가 없는 반: 새 명단을 연락처 없이 붙여넣으면 작년 같은 번호의 연락처가 묻지 않고 붙었음 (12-28)."""
        for t in ("class_data", "class_tasks", "class_task_marks", "class_history", "class_counsel"):
            self.db.execute(f"DELETE FROM {t}")
        new = [{**r, "name": OLD[1]["name"]} if r["number"] == 5 else r for r in NEW]         # 5번은 작년 2번과 이름만 같음
        q = self.check(new)
        self.assertEqual((q["ask"], q["suggest"], self.put(new)[0]), (True, "new", 409))
        self.put(new, "new")
        self.assertEqual([s["parent_phone"] for s in self.db.students()], [None] * 12)
        self.back()
        fixed = [{**r, "parent_phone": f"010-1111-{r['number']:04d}", "name": r["name"][:-1] + "힣" if r["number"] == 3 else r["name"]} for r in OLD]
        self.assertEqual(self.check(fixed)["suggest"], "name")                               # [직접 고치기]에서 글자만 고침
        self.put(fixed, "name")
        self.assertEqual(self.db.students()[2], {**self.db.students()[2], "number": 3, "name": fixed[2]["name"], "parent_phone": "010-1111-0003"})

    def test_same_name_newcomer_does_not_take_over_who_left(self):
        """10번이 전학 간 뒤 이름이 같은 학생이 오면 묻고, 다른 학생이면 메모·역할·제출물·기록을 잇지 않음 (12-28)."""
        day = self.DAY.isoformat()
        self.req("POST", "/api/passes", {"kind": "early", "student_number": 10, "student_name": OLD[9]["name"], "date": day, "time_out": "11:00"})
        self.put([r for r in OLD if r["number"] != 10])
        gone = self.state()
        for n in (10, 13):
            came = [r for r in OLD if r["number"] != 10] + [{"number": n, "name": OLD[9]["name"]}]
            with self.subTest(number=n):
                self.assertEqual(self.check(came)["back"], [{"old": 10, "number": n, "name": OLD[9]["name"]}])
                self.assertEqual((self.put(came)[0], self.state()), (409, gone))
                self.assertEqual(self.put(came, same=False)[0], 200)
                self.assertEqual((self.home()["memo"], self.role(), self.marks()), ({}, [], set()))
                old = self.db.one("SELECT student_number AS n, student_name AS name FROM passes")
                self.assertEqual((old["n"], old["name"]), (10, OLD[9]["name"] + ("(전출)" if n == 10 else "")))   # 번호까지 같으면 이름으로 나눔
                counsel = self.req("GET", f"/api/class/counsel?number={n}")[1]
                self.assertEqual((counsel["records"], counsel["counts"].get(str(n))), ([], None))
                self.assertEqual(self.home()["status"].get(str(n)), None)
                self.back()
                self.assertEqual(self.state(), gone)
                self.assertEqual(self.put(came, same=True)[0], 200)
                self.assertEqual((list(self.home()["memo"]), self.role(), self.marks()), ([str(n)], [n], {n}))
                self.assertEqual(self.db.one("SELECT student_number AS n FROM passes")["n"], n)
                self.back()
                self.assertEqual(self.state(), gone)
        # 다른 번호의 이름도 달라져 '이름만 고쳤어요'를 골라도 앞 학생 것은 안 붙음
        came = [{**r, "name": "헌이름윤"} if r["number"] == 3 else r for r in OLD]
        self.assertEqual(self.put(came, "name", same=False)[0], 200)
        self.assertEqual((self.home()["memo"], self.marks()), ({}, set()))

    def test_same_number_and_name_is_asked_even_after_others_moved(self):
        """둘 사이에 이름을 묻는 저장이 있어 자료가 이미 보관된 뒤라도, 올해 기록이 남아 있으면 같은 학생인지 물음."""
        self.put([r for r in OLD if r["number"] != 10])
        rest = swap([r for r in OLD if r["number"] != 10], 1, 2)
        self.put(rest, "move")
        came = [*rest, OLD[9]]
        self.assertEqual([b["number"] for b in self.check(came)["back"]], [10])
        self.put(came, same=False)
        self.assertEqual(self.req("GET", "/api/class/counsel?number=10")[1]["records"], [])
        self.back()
        self.put(came, same=True)
        self.assertEqual(len(self.req("GET", "/api/class/counsel?number=10")[1]["records"]), 1)

    def test_returning_one_by_one(self):
        """둘을 뺐다가 하나씩 다시 넣어도 둘째 것이 이어지고, 상담이 '상담 없음'이 되지 않음 (12-28)."""
        self.put(OLD[:8] + OLD[10:])                                   # 9·10번
        self.put(OLD[:9] + OLD[10:], same=True)
        self.assertEqual([b["old"] for b in self.check(OLD)["back"]], [10])
        self.put(OLD, same=True)
        self.assertEqual((list(self.home()["memo"]), self.role(), self.marks()), (["10"], [10], {10}))
        rest = [r if r["number"] != 7 else {**r, "number": 28} for r in OLD if r["number"] != 10]
        self.put([r for r in OLD if r["number"] != 10])
        self.put(rest)
        self.put([*rest, OLD[9]], same=True)
        self.assertEqual(len(self.req("GET", "/api/class/counsel?number=10")[1]["records"]), 1)

    def test_counsel_comes_back_with_the_old_list(self):
        """새 학년도로 저장했다가 옛 명단을 다시 넣으면 묻지 않고 저장되면서 반 전체가 '상담 없음'이었음 (12-28)."""
        self.put([{**r, "parent_phone": ""} for r in NEW], "new")
        self.assertEqual(self.put(OLD)[0], 200)
        self.assertEqual(len(self.req("GET", "/api/class/counsel?number=10")[1]["records"]), 1)

    def test_twin_left_behind_keeps_the_own_records(self):
        """이름이 같은 둘 가운데 3번이 떠난 뒤 10번을 옮기면, 떠난 학생이 아니라 10번 것이 따라감."""
        two = [{**r, "name": OLD[9]["name"]} if r["number"] == 3 else r for r in OLD]
        self.put(two, "name")
        self.put([r for r in two if r["number"] != 3])
        for n in (3, 20):
            with self.subTest(number=n):
                q = [r if r["number"] != 10 else {**r, "number": n} for r in two if r["number"] != 3]
                self.assertEqual(self.check(q)["back"], [])
                self.put(q)
                self.assertEqual((list(self.home()["memo"]), self.marks()), ([str(n)], {n}))
                self.assertEqual(next(s for s in self.db.students() if s["number"] == n)["parent_phone"], "010-1111-0010")
                self.back()

    def test_same_name_student_moving_into_the_number_of_who_left(self):
        """3번이 떠난 뒤 이름이 같은 10번이 3번으로 옮기면, 떠난 3번의 기록은 10번 것과 섞이지 않음."""
        two = [{**r, "name": OLD[9]["name"]} if r["number"] == 3 else r for r in OLD]
        self.put(two, "name")
        gone = self.req("POST", "/api/class/counsel", {"number": 3, "topic": "떠난 학생 상담"})[1]["id"]
        self.put([r for r in two if r["number"] != 3])
        before = self.state()
        self.put([r if r["number"] != 10 else {**r, "number": 3} for r in two if r["number"] != 3])
        self.assertEqual([r["id"] for r in self.req("GET", "/api/class/counsel?number=3")[1]["records"]], [self.counsel])
        self.assertEqual(self.db.one("SELECT student_name AS n FROM class_counsel WHERE id = ?", (gone,))["n"], OLD[9]["name"] + "(전출)")
        self.back()
        self.assertEqual(self.state(), before)

    def test_name_fix_with_another_student_moving(self):
        rows = [{**r, "name": r["name"][:-1] + "힣"} if r["number"] == 3 else {**r, "number": 20} if r["number"] == 10 else r for r in OLD]
        before = self.state()
        self.assertEqual(self.check(rows)["suggest"], "name")
        self.put(rows, "name")
        self.assertEqual((list(self.home()["memo"]), self.role(), self.marks()), (["20"], [20], {20}))
        self.assertEqual(self.db.one("SELECT number AS n FROM class_counsel")["n"], 20)
        self.back()
        self.assertEqual(self.state(), before)

    def test_names_without_numbers_take_the_number_on_the_list(self):
        """'이름 연락처' 몇 줄만 붙여넣으면 1번부터 매겨 다른 학생의 이름을 바꾸려 했음 (12-28)."""
        read = lambda t: [(r["number"], r["parent_phone"]) for r in self.req("POST", "/api/students/parse", {"text": t})[1]]
        a, b = OLD[9]["name"], OLD[4]["name"]
        self.assertEqual(read(f"{a} 010-2222-3333\n{b}"), [(10, "010-2222-3333"), (5, None)])
        self.assertEqual(read(f"{a}\n박전학"), [(1, None), (2, None)])                       # 모르는 이름이 섞이면 전처럼 차례대로
        self.assertEqual([n for n, _ in read("\n".join(r["name"] for r in reversed(OLD)))], list(range(1, 13)))   # 반 전체는 새 차례

    def test_one_or_two_leaving_is_kept_without_a_question(self):
        before = self.state()
        self.assertEqual((self.check(OLD[:-2])["drop"], self.check(OLD[:-2])["out"], self.check(OLD)["out"]), ([], True, False))
        self.put(OLD[:-2])
        self.assertEqual(self.req("GET", "/api/class/archive")[1][0]["label"], "명단에서 빼기 전")
        self.back()
        self.assertEqual(self.state(), before)

    def test_new_year_list_with_fewer_students_is_not_asked_twice(self):
        self.assertEqual([self.check(NEW[:8])[k] for k in ("suggest", "drop")], ["new", []])

    def test_check_tells_whether_something_is_kept(self):
        """알림의 [되돌리기]는 미리 물은 out 으로 정하므로 실제 보관과 늘 같아야 함. 자료가 있는 반과 없는 반 모두."""
        n = lambda: self.db.one("SELECT COALESCE(MAX(id), 0) AS n FROM class_archive")["n"]
        lists = (OLD, OLD[:-1], swap(OLD, 10, 11), NEW, OLD, [r if r["number"] != 5 else {**r, "number": 20} for r in OLD], OLD[:4], OLD,
                 [*OLD, {"number": 30, "name": "박전학"}])
        for empty in (False, True):
            if empty:
                for t in ("class_data", "class_tasks", "class_task_marks", "class_history", "class_counsel"):
                    self.db.execute(f"DELETE FROM {t}")
                self.db.execute("UPDATE students SET parent_phone = NULL")
            for i, rows in enumerate(lists):
                with self.subTest(empty=empty, i=i):
                    q, was = self.check(rows), n()
                    how, same = (q["suggest"] or "move") if q["ask"] else None, True if q["back"] else None
                    self.assertEqual(self.put(rows, how, same)[0], 200)
                    self.assertEqual(n() > was, q["out"])

    def test_moving_closes_open_votes_and_says_so(self):
        vid = self.req("POST", "/api/class/votes", {"title": "회장", "options": ["가", "나"]})[1]["id"]
        self.req("POST", f"/api/class/votes/{vid}/ballot", {"number": 10, "choice": 0})
        self.assertEqual([self.check(r)["votes"] for r in (OLD, OLD[:-1], [r if r["number"] != 5 else {**r, "number": 20} for r in OLD])], [0, 0, 1])

    def test_space_in_the_name_does_not_split_the_records(self):
        """이름에 빈칸만 넣어 저장해도 앞서 쓴 상담·증이 새 이름을 따라감 (12-28)."""
        spaced = "헌 " + OLD[9]["name"][1:]
        self.assertFalse(self.check([r if r["number"] != 10 else {**r, "name": spaced} for r in OLD])["ask"])
        self.put([r if r["number"] != 10 else {**r, "name": spaced} for r in OLD])
        self.assertEqual(self.db.one("SELECT student_name AS n FROM class_counsel WHERE id = ?", (self.counsel,))["n"], spaced)
        self.assertEqual(self.db.students()[9]["parent_phone"], "010-1111-0010")

    def test_moving_to_an_empty_number_takes_the_records_along(self):
        """10번이 아무도 안 쓰던 13번으로 가도 메모·역할·제출물·연락처가 따라감."""
        self.put([r if r["number"] != 10 else {**r, "number": 13} for r in OLD])
        self.assertEqual((self.home()["memo"], self.role(), self.marks()), ({"13": "방송부 · 앞자리 원함"}, [13], {13}))
        self.assertEqual(self.db.students()[-1]["parent_phone"], "010-1111-0010")

    def test_save_without_answer_is_refused_and_changes_nothing(self):
        before = self.state()
        st, r = self.put(NEW)
        self.assertEqual(st, 409, r)
        self.assertEqual(self.state(), before)

    def test_suggestions(self):
        self.assertEqual(self.check(NEW)["suggest"], "new")
        self.assertEqual(self.check([*OLD[:2], *NEW[2:]])["suggest"], "new")                  # 작년 학생 몇 명이 또 우리 반
        self.assertEqual(self.check(swap(OLD, 10, 11))["suggest"], "move")
        two = [*OLD[:10], {"number": 11, "name": "박전학"}, {"number": 12, "name": "최전입"}]   # 한두 명 전입·전출
        self.assertIsNone(self.check(two)["suggest"])                                          # 이름을 바꾼 학생일 수도 있어 고르게 함
        pulled = [{"number": i + 1, "name": r["name"]} for i, r in enumerate(OLD[1:])]          # 1번이 전학 가 모두 한 칸씩 당김
        self.assertEqual(self.check(pulled)["suggest"], "move")
        typo = [{**r, "name": r["name"][:-1] + "윤"} if r["number"] == 10 else r for r in OLD]
        self.assertEqual(self.check(typo)["suggest"], "name")
        short = [{**r, "name": r["name"][:1] + r["name"][2:]} if r["number"] == 10 else r for r in OLD]   # 한 글자 빠뜨림
        self.assertEqual(self.check(short)["suggest"], "name")

    def test_same_number_twice_is_refused(self):
        st, r = self.put([*OLD, {"number": 10, "name": "겹침"}])
        self.assertEqual(st, 400)
        self.assertIn("번호가 같은 학생", r["error"])

    def test_number_left_empty_then_taken_by_newcomer(self):
        """10번이 전학 간 뒤 며칠 있다 새 학생이 10번으로 와도 물음."""
        self.assertEqual(self.put([r for r in OLD if r["number"] != 10])[0], 200)
        came = [r if r["number"] != 10 else {"number": 10, "name": "박전학"} for r in OLD]
        self.assertEqual(self.check(came)["suggest"], "move")
        self.assertEqual(self.put(came, "move")[0], 200)
        self.assertNotIn("10", self.home()["memo"])


class ChangeTests(Base):
    def test_new_year_keeps_old_and_starts_empty(self):
        before = self.state()
        st, saved = self.put(NEW, "new")
        self.assertEqual(st, 200, saved)
        self.assertIsNone(saved[0]["parent_phone"])
        h = self.home()
        self.assertEqual((h["memo"], h["missing"], h["tasks"]), ({}, {}, []))
        self.assertFalse(any(h["seats"]["cells"]))
        self.assertEqual((h["seats"]["rows"], h["seats"]["front"], h["seats"]["apart"]), (5, [], []))
        self.assertEqual(self.req("GET", "/api/class/rot/role")[1]["config"]["items"], [{"name": "칠판", "count": 1}])   # 역할 이름은 그대로
        c = self.req("GET", "/api/class/student/10")[1]                                     # 아직 2월: 같은 학년도라도 작년 학생 상담이 안 붙음
        self.assertEqual(c["records"], [])
        self.assertEqual(self.req("GET", "/api/class/counsel")[1]["counts"], {})
        self.assertEqual(self.db.one("SELECT student_name FROM class_counsel")["student_name"], OLD[9]["name"])
        a = self.req("GET", "/api/class/archive")[1]
        self.assertEqual((a[0]["kind"], a[0]["year"]), ("new", 2026))
        v = self.req("GET", f"/api/class/archive/{a[0]['id']}")[1]
        self.assertEqual(v["students"][9], {"number": 10, "name": OLD[9]["name"], "memo": "방송부 · 앞자리 원함", "roles": ["칠판"], "missing": []})
        self.assertTrue(any(b["name"].startswith("before-roster-") for b in mydata.saved_backups(self.env.config)))
        self.assertEqual(self.back()["skipped"], 0)
        self.assertEqual(self.state(), before)

    def test_undo_can_be_undone(self):
        self.put(NEW, "new")
        self.req("PUT", "/api/class/memo", {"number": 3, "text": "새 메모"})
        after = self.state()
        self.back()
        self.assertEqual(self.home()["memo"], {"10": "방송부 · 앞자리 원함"})
        self.back()
        self.assertEqual(self.state(), after)

    def test_last_year_kept_after_two_undos(self):
        """두 번 되돌린 뒤에도 작년 자료는 30일짜리가 아니라 그 학년도 보관으로."""
        self.put(NEW, "new")
        self.back()
        self.back()
        a = self.req("GET", "/api/class/archive")[1]
        self.assertEqual([(x["kind"], x["year"]) for x in a], [("new", 2026)])

    def test_new_year_duty_starts_on_first_school_day(self):
        self.req("PUT", "/api/class/duty", {"day": {"on": True, "per": 2, "start": "2026-11-09", "first": 5},
                                            "week": {"on": True, "per": 3, "start": "2026-11-09", "first": 5}, "exclude": []})
        self.put(NEW, "new")
        cfg = classroom.get(self.db, "duty")
        self.assertEqual(classroom.duty_on(self.db, cfg, "day", date(2027, 3, 2)), [1, 2])
        self.assertEqual(classroom.duty_on(self.db, cfg, "week", date(2027, 3, 2)), [1, 2, 3])

    def test_swap_follows_the_student(self):
        day = self.DAY.isoformat()
        self.req("POST", "/api/passes", {"kind": "early", "student_number": 10, "student_name": OLD[9]["name"], "date": day, "time_out": "11:00", "reason": "병원"})
        before = self.state()
        rows = swap(OLD, 10, 11)
        self.assertEqual(self.put(rows, "move")[0], 200)
        h = self.home()
        self.assertEqual(h["memo"], {"11": "방송부 · 앞자리 원함"})
        self.assertEqual((h["seats"]["cells"][9], h["seats"]["cells"][10], h["seats"]["front"]), (11, 10, [11]))
        self.assertEqual((self.marks(), self.role()), ({11}, [11]))
        self.assertEqual(self.db.one("SELECT student_number AS n FROM passes")["n"], 11)
        self.assertEqual(len(self.req("GET", "/api/class/student/11")[1]["records"]), 1)
        self.assertEqual(self.db.students()[10]["parent_phone"], "010-1111-0010")          # 연락처도 학생을 따라감
        self.back()
        self.assertEqual(self.state(), before)

    def test_name_answer_tells_what_really_happens_on_a_swap(self):
        """두 줄의 이름을 서로 바꿔 적고 '이름만 고쳤어요'를 골라도 자료는 이름을 따라감: 글도 그렇게 (12-28 7차 점검)."""
        swap = [{**r, "name": {9: OLD[9]["name"], 10: OLD[8]["name"]}.get(r["number"], r["name"])} for r in OLD]
        text = " ".join(self.check(swap)["lines"]["name"])
        self.assertIn("명단 안에서 번호가 바뀐 학생 2명", text)
        self.assertNotIn("빈 번호", text)
        self.assertNotIn("그대로", text)
        self.assertEqual(self.put(swap, "name")[0], 200)
        self.assertEqual((self.home()["memo"].get("9"), self.home()["memo"].get("10")), ("방송부 · 앞자리 원함", None))
        # 한 명은 정말 이름만 고침: 그 학생 것만 그대로
        fix = [{**r, "name": "한다온"} if r["number"] == 3 else r for r in OLD]
        self.assertIn("이름을 고친 학생 1명", " ".join(self.check(fix)["lines"]["name"]))

    def test_swapping_names_keeps_a_phone_only_one_of_them_has(self):
        rows = [{**r, "parent_phone": "010-1111-0009" if r["number"] == 9 else "", "parent_phone2": ""} for r in OLD]
        self.put(rows)
        self.put([{**r, "name": {9: OLD[9]["name"], 10: OLD[8]["name"]}.get(r["number"], r["name"])} for r in rows], "move")
        phone = {s["name"]: s["parent_phone"] or "" for s in self.db.students()}
        self.assertEqual((phone[OLD[8]["name"]], phone[OLD[9]["name"]]), ("010-1111-0009", ""))

    def test_transfer_in_same_number_starts_empty(self):
        rows = [r if r["number"] != 10 else {"number": 10, "name": "박전학"} for r in OLD]
        self.put(rows, "move")
        h = self.home()
        self.assertEqual((h["memo"], h["seats"]["cells"][9], h["seats"]["cells"][8]), ({}, None, 9))
        self.assertEqual((self.marks(), self.role()), (set(), []))
        self.assertEqual(self.req("GET", "/api/class/student/10")[1]["records"], [])

    def test_phone_left_in_the_row_does_not_go_to_other_parent(self):
        """[직접 고치기]에서 이름만 바꿔 쓴 줄: 칸에 남은 앞 학생 연락처를 새 학생 것으로 저장하지 않음."""
        kept = [{**r, "parent_phone": f"010-1111-{r['number']:04d}"} for r in swap(OLD, 10, 11)]
        self.put(kept, "move")
        self.assertEqual([s["parent_phone"] for s in self.db.students()[9:11]], ["010-1111-0011", "010-1111-0010"])
        self.put([{**r, "parent_phone": s["parent_phone"]} for r, s in zip(NEW, self.db.students())], "new")
        self.assertEqual({s["parent_phone"] for s in self.db.students()}, {None})

    def test_name_fix_keeps_everything(self):
        rows = [r if r["number"] != 10 else {"number": 10, "name": "헌이름윤"} for r in OLD]
        before = self.state()
        self.put(rows, "name")
        self.assertEqual(self.home()["memo"], {"10": "방송부 · 앞자리 원함"})
        self.assertEqual(self.db.one("SELECT student_name AS n FROM class_counsel")["n"], "헌이름윤")
        self.assertEqual(self.db.students()[9]["parent_phone"], "010-1111-0010")
        self.back()
        self.assertEqual(self.state(), before)

    def test_undo_leaves_records_changed_since(self):
        self.put(swap(OLD, 10, 11), "move")
        self.db.execute("UPDATE class_counsel SET student_name = '손으로고침'")
        self.assertEqual(self.back()["skipped"], 1)
        self.assertEqual(self.db.one("SELECT student_name AS n FROM class_counsel")["n"], "손으로고침")

    def test_open_vote_is_closed_so_newcomer_is_not_marked_voted(self):
        vid = self.req("POST", "/api/class/votes", {"title": "회장", "options": ["가", "나"]})[1]["id"]
        self.req("POST", f"/api/class/votes/{vid}/ballot", {"number": 10, "choice": 0})
        self.put(NEW, "new")
        self.assertEqual(self.db.one("SELECT status FROM class_votes")["status"], "closed")

    def test_editing_old_counsel_does_not_take_new_name(self):
        self.put(NEW, "new")
        st, r = self.req("PATCH", f"/api/class/counsel/{self.counsel}", {"number": 10, "topic": "진로 2"})
        self.assertEqual((st, r["student_name"], r["topic"]), (200, OLD[9]["name"], "진로 2"))

    def test_today_attendance_does_not_move_to_other_student(self):
        d = date(2027, 2, 20)
        self.req("POST", "/api/absences", {"student_number": 10, "student_name": OLD[9]["name"], "start_date": d.isoformat(),
                                           "end_date": d.isoformat(), "absence_type": "질병", "reason": "감기"})
        self.assertIn("10", classhome.home(self.db, d)["status"])
        self.put(NEW, "new")
        self.assertEqual(classhome.home(self.db, d)["status"], {})

    def test_clean_year_removes_archive_too(self):
        self.put(NEW, "new")
        self.day(date(2027, 3, 5))
        self.assertEqual([y["counts"].get("보관한 학급 자료") for y in mydata.past_years(self.db) if y["year"] == 2026], [1])
        mydata.clean_year(self.db, self.env.config, 2026)
        self.assertEqual(self.db.query("SELECT id FROM class_archive"), [])


class LessonYearTests(Base):
    def setUp(self):
        super().setUp()
        self.timetable(["2-1", "2-3"])
        lessons.all_courses(self.db)
        self.cid = self.db.one("SELECT id FROM lesson_courses")["id"]
        self.steps = lessons.add_steps(self.db, self.cid, [("I", "힘"), ("I", "운동")])
        lessons.mark(self.db, self.cid, "2-1", self.steps[1], day="2026-11-01")
        lessons.mark(self.db, self.cid, "2-3", self.steps[0], day="2026-11-01")

    def timetable(self, classes):
        self.db.set_meta("timetable", {"days": ["월"], "slots": [{"key": f"0-{i}", "d": 0, "p": i} for i in range(1, 8)],
                                       "teachers": [{"id": 0, "name": "가짜", "lessons": {
                                           f"0-{i + 1}": {"id": i, "locked": False, "subj": "물리학", "cls": c} for i, c in enumerate(classes)}}]})
        self.db.set_meta("timetable_me", 0)

    def course(self):
        return lessons.all_courses(self.db)[0]

    def test_marks_move_away_after_march_and_old_class_drops(self):
        self.timetable(["2-1", "2-5"])
        self.assertEqual(self.course()["classes"], ["2-1", "2-3", "2-5"])        # 2월에는 그대로
        self.day(date(2027, 3, 2))
        c = self.course()
        self.assertEqual((c["classes"], c["done"], len(c["steps"])), (["2-1", "2-5"], {"2-1": {}, "2-5": {}}, 2))
        self.assertEqual(self.db.query("SELECT kind, year FROM class_archive"), [{"kind": "lesson", "year": 2026}])
        self.assertIsNone(self.req("GET", "/api/lessons")[1]["rolled"])
        self.assertEqual(self.req("GET", "/api/lessons?screen=1")[1]["rolled"]["year"], 2026)   # [수업] 화면에 한 번만 알림
        self.assertIsNone(self.req("GET", "/api/lessons?screen=1")[1]["rolled"])
        self.back()                                                              # 되돌리면 이번 학년도에는 다시 넘기지 않음
        self.assertEqual(len(self.course()["done"]["2-1"]), 2)

    def test_late_timetable_drops_old_class_when_it_comes(self):
        self.day(date(2027, 3, 2))
        self.assertEqual(self.course()["classes"], ["2-1", "2-3"])
        lessons.mark(self.db, self.cid, "2-1", self.steps[0], day="2027-03-02")
        self.timetable(["2-5"])
        self.assertEqual(self.course()["classes"], ["2-1", "2-5"])               # 올해 ✓ 가 있는 반은 안 뺌

    def test_class_typed_by_teacher_stays(self):
        self.day(date(2027, 3, 2))
        self.course()
        lessons.update_course(self.db, self.cid, classes=["2-1", "2-3"])
        self.timetable(["2-5"])
        self.assertEqual(self.course()["classes"], ["2-1", "2-3", "2-5"])

    def test_class_hidden_last_year_comes_back(self):
        lessons.update_course(self.db, self.cid, classes=["2-1"])
        self.day(date(2027, 3, 2))
        self.assertEqual(self.course()["classes"], ["2-1", "2-3"])

    def test_new_year_answer_moves_marks_and_undo_brings_back(self):
        self.assertTrue(any("진도 ✓ 3개" in t for t in self.check(NEW)["lines"]["new"]))
        self.put(NEW, "new")
        self.assertEqual(self.course()["done"], {"2-1": {}, "2-3": {}})
        a = self.req("GET", "/api/class/archive")[1][0]
        self.assertEqual(self.req("GET", f"/api/class/archive/{a['id']}")[1]["lessons"][0]["classes"][0], {"cls": "2-1", "done": 2})
        self.back()
        self.assertEqual(len(self.course()["done"]["2-1"]), 2)

    def test_this_year_marks_stay_when_answered_in_march(self):
        self.day(date(2027, 3, 4))
        self.course()
        lessons.mark(self.db, self.cid, "2-1", self.steps[0], day="2027-03-03")
        self.put(NEW, "new")
        self.assertEqual(len(self.course()["done"]["2-1"]), 1)

    def test_other_answers_do_not_touch_lessons(self):
        self.put(swap(OLD, 10, 11), "move")
        self.assertEqual(len(self.course()["done"]["2-1"]), 2)


if __name__ == "__main__":
    unittest.main()
