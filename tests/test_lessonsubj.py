"""평가계획서 과목이 [수업] 에 저절로(desk/lessonsubj.py) 시험. 학생 정보 없음."""
from desk import evalplan, evalterm, lessons, lessonsubj
from tests.test_classroom_api import ApiBase


class Names(ApiBase):
    def test_key(self):
        for a in ("통합 과학2", "통합과학Ⅱ", "통합과학 II", "통합과학·2"):
            self.assertEqual(lessonsubj.key(a), "통합과학2")

    def test_short(self):
        yes = [("통과", "통합과학2"), ("통과2", "통합과학Ⅱ"), ("물리", "물리학1"), ("물리A", "물리학1"), ("고물", "고급물리학"),
               ("과탐실", "과학탐구실험2"), ("B생환 공503", "생태와 환경"), ("확통", "확률과 통계")]
        no = [("통과1", "통합과학2"), ("통사", "통합과학2"), ("과학", "통합과학2"), ("물", "물리학1"), ("동아", "통합과학2"), ("물리", "고급물리학")]
        for a, b in yes:
            self.assertTrue(lessonsubj.is_short_of(a, b), (a, b))
        for a, b in no:
            self.assertFalse(lessonsubj.is_short_of(a, b), (a, b))


class LessonSubjects(ApiBase):
    def setUp(self):
        super().setUp()
        self.db = self.env.db

    def sub(self, name, grade="", classes=""):
        s = evalplan.save_subject(self.db, None, {"name": name, "grade": grade, "classes": classes})
        evalterm.join(self.db, s["id"], *evalplan.current_term())
        return s["id"]

    def timetable(self, **subjects):
        ls, n = {}, 0
        for subj, classes in subjects.items():
            for c in classes:
                ls[f"{n % 5}-{n // 5 + 1}"] = {"id": f"L{n}", "subj": subj, "cls": c, "locked": False}
                n += 1
        self.db.set_meta("timetable", {"slots": [], "teachers": [{"id": 0, "name": "가짜", "dept": "", "lessons": ls}], "days": list("월화수목금")})
        self.db.set_meta("timetable_me", 0)

    def get(self):
        return self.req("GET", "/api/lessons")[1]

    def seen(self):
        return {c["title"]: c["classes"] for c in self.get()["courses"]}

    def cid(self, title):
        return next(c["id"] for c in self.get()["courses"] if c["title"] == title)

    def test_school_pc_case(self):
        """시간표 '통과' 와 계획서 '통합과학2' 는 한 과목, 계획서에만 있는 과목은 저절로."""
        self.timetable(통과=["1-1", "1-2", "1-3"], 동아=[""])
        self.assertEqual(self.seen(), {"통과": ["1-1", "1-2", "1-3"]})
        a = self.sub("통합과학2", "1학년", "1~10반")
        plan = evalplan.get_plan(self.db, a, *evalplan.current_term())["id"]
        evalplan.add_area(self.db, plan, {"kind": "perf", "label": "수행 A"})
        self.sub("고급물리학", "3학년", "소인수")
        self.sub("물리학1", "2학년", "1~3")
        want = {"통합과학2": ["1-1", "1-2", "1-3"], "고급물리학": ["소인수"], "물리학1": ["2-1", "2-2", "2-3"]}
        self.assertEqual(self.seen(), want)
        self.assertEqual(self.seen(), want)   # 다시 열어도 그대로
        c = self.get()["courses"][0]
        self.assertEqual((c["subj"], c["plan"]["id"], [e["name"] for e in c["evals"]]), ("통과", plan, ["수행 A"]))
        self.assertIn("통과|1-1", self.req("GET", "/api/lessons/slots")[1]["slots"])   # 시간표 칸과는 그대로 이어짐

    def test_other_term_not_shown(self):
        s = evalplan.save_subject(self.db, None, {"name": "작년 과목"})
        y, t = evalplan.current_term()
        self.db.execute("INSERT INTO eval_term_subject (subject_id, year, term, created_at) VALUES (?, ?, ?, '')", (s["id"], y - 1, t))
        self.assertEqual(self.seen(), {})

    def test_rename_and_classes_follow(self):
        s = self.sub("물리학1", "2학년", "1~2반")
        cid = self.cid("물리학1")
        lessons.add_steps(self.db, cid, [("", "힘")])
        evalplan.save_subject(self.db, s, {"name": "물리학Ⅰ 심화", "grade": "2학년", "classes": "1~3반"})
        self.assertEqual(self.seen(), {"물리학Ⅰ 심화": ["2-1", "2-2", "2-3"]})
        self.assertEqual(self.cid("물리학Ⅰ 심화"), cid)
        self.req("PUT", f"/api/lessons/courses/{cid}", {"title": "우리 물리", "classes": ["2-1"]})   # 직접 고친 것이 이김
        evalplan.save_subject(self.db, s, {"name": "물리학", "grade": "2학년", "classes": "1~5반"})
        self.assertEqual(self.seen(), {"우리 물리": ["2-1"]})

    def test_removed_subject_keeps_records(self):
        a, b = self.sub("물리학1", "2학년"), self.sub("화학1", "2학년")
        lessons.add_steps(self.db, self.cid("물리학1"), [("", "힘")])
        evalterm.delete_subject(self.db, a)
        tid = evalterm.delete_subject(self.db, b)["trash_id"]
        self.assertEqual(list(self.seen()), ["물리학1"])   # 적어 둔 진도표는 남고 빈 것만 사라짐
        evalterm.restore(self.db, tid)
        self.assertEqual(sorted(self.seen()), ["물리학1", "화학1"])

    def test_deleted_course_stays_away_and_comes_back(self):
        self.timetable(통과=["1-1"])
        a, b = self.sub("통합과학2", "1학년"), self.sub("물리학1", "2학년", "1반")
        for t in ("통합과학2", "물리학1"):
            self.req("DELETE", f"/api/lessons/courses/{self.cid(t)}")
        self.assertEqual(self.seen(), {})
        self.assertEqual([x["id"] for x in self.get()["off"]], [a, b])
        self.assertEqual(self.req("POST", "/api/lessons/courses", {"subject": a})[0], 200)
        self.assertEqual(self.seen(), {"통합과학2": ["1-1"]})
        self.assertEqual(self.req("POST", "/api/lessons/courses", {"subj": "물리학Ⅰ", "classes": ["2-1"]})[0], 200)   # 이름을 다시 적어도
        self.assertEqual((len(self.seen()), self.get()["off"]), (2, []))

    def test_timetable_comes_later(self):
        """계획서로 먼저 만든 진도표에 차시를 적은 뒤 시간표를 불러와도 진도표는 하나, 차시는 그대로."""
        self.sub("통합과학2", "1학년", "1~2반")
        cid = self.cid("통합과학2")
        lessons.add_steps(self.db, cid, [("", "가")])
        self.timetable(통과=["1-1", "1-2"])
        c, = self.get()["courses"]
        self.assertEqual((c["id"], c["subj"], c["title"], len(c["steps"])), (cid, "통과", "통합과학2", 1))

    def test_unlink_wrong_guess(self):
        self.timetable(과학=["1-1"])
        self.sub("과학탐구실험2", "1학년")
        self.assertEqual(list(self.seen()), ["과학탐구실험2"])
        self.req("PUT", f"/api/lessons/courses/{self.cid('과학탐구실험2')}/plan", {"plan": None})
        self.assertEqual(sorted(self.seen()), ["과학", "과학탐구실험2"])

    def test_not_guessed(self):
        self.timetable(물리=["3-1"], 과탐실=["1-1"])
        self.sub("물리학1", "2학년", "1~3반")                      # 학년이 다름
        self.sub("과학탐구실험1", "1학년"), self.sub("과학탐구실험2", "1학년")   # 어느 쪽인지 모름
        self.assertEqual(sorted(self.seen()), ["과탐실", "과학탐구실험1", "과학탐구실험2", "물리", "물리학1"])

    def test_two_groups_of_one_subject(self):
        self.timetable(물리A=["2-1"], 물리B=["2-2"])
        self.sub("물리학1", "2학년")
        self.assertEqual(sorted(self.seen()), ["물리A", "물리B"])
        self.assertTrue(all(c["subject"]["name"] == "물리학1" for c in self.get()["courses"]))

    def test_same_name_two_grades(self):
        self.sub("진로", "1학년", "1반"), self.sub("진로", "2학년", "1반")
        self.assertEqual(self.seen(), {"진로": ["1-1"], "진로 (2학년)": ["2-1"]})
        self.assertEqual(self.seen(), {"진로": ["1-1"], "진로 (2학년)": ["2-1"]})

    def test_same_shown_name_refused(self):
        self.timetable(통과=["1-1"])
        self.sub("통합과학2", "1학년")
        self.seen()
        self.assertEqual(self.req("POST", "/api/lessons/courses", {"subj": "통합 과학Ⅱ", "classes": []})[0], 400)
