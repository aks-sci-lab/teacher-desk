import unittest
from datetime import date

from desk import timetable as T
from tests.xlsx_fixture import build_xlsx

DAYS = ["월", "화", "수", "목", "금"]


def sample_xlsx(extra_fill=None):
    """교사마다 2줄(학급·과목), 이름은 세로 병합. 요일 머리는 첫 칸에만 (나머지는 병합 흉내로 빈칸)."""
    head = ["이름", "교과"]
    per = ["", ""]
    for d in DAYS:
        head += [d, "", ""]
        per += [1, 2, 3]
    col = lambda d, p: 2 + DAYS.index(d) * 3 + (p - 1)
    rows = [head, per]
    merges = []
    fills = {}
    teachers = [
        ("김국어", "국어", {("월", 1): ("2-1", "국어"), ("월", 2): ("2-2", "국어"), ("화", 1): ("2-1", "국어"),
                         ("금", 3): ("2-1", "자율")}),
        ("박영어", "영어", {("월", 3): ("2-1", "영어"), ("화", 2): ("2-1", "영어"), ("수", 1): ("2-2", "영어")}),
        ("최수학", "수학", {("월", 1): ("2-3", "수학"), ("수", 2): ("2-1", "수학"), ("목", 1): ("2-3", "수학")}),
        ("정과학", "과학", {("수", 3): ("2-3", "과학"), ("월", 2): ("2-3", "과학"), ("월", 3): ("2-3", "과학"),
                         ("월", 4 - 3): None}),
    ]
    for i, (name, dept, lessons) in enumerate(teachers):
        r1 = [name, dept] + [""] * 15
        r2 = ["", ""] + [""] * 15
        for k, v in lessons.items():
            if v:
                r1[col(*k)], r2[col(*k)] = v
        rows += [r1, r2]
        top = 3 + i * 2
        merges += [f"A{top}:A{top + 1}", f"B{top}:B{top + 1}"]
    letter = lambda c: chr(65 + c)
    fills[f"{letter(col('화', 2))}5"] = "FFF2A0B6"          # 박영어 화2: 배경색 → 잠금
    if extra_fill:
        fills.update(extra_fill)
    return build_xlsx([("2학기 시간표", rows, merges, fills)])


class ParseTests(unittest.TestCase):
    def test_class_written_other_ways(self):
        """반을 '203'·'2학년 3반' 으로 적은 시간표도 '2-3' 으로 읽음 (12-25 점검 7)."""
        head = ["이름"] + [x for d in DAYS for x in (d, "")]
        per = [""] + [1, 2] * 5
        def sheet(cells):   # noqa: E306
            rows = [head, per]
            for name, a, b in cells:
                rows += [[name, a, "", b] + [""] * 7, ["", "국어", "", "국어"] + [""] * 7]
            return {"rows": rows, "merges": [(2 + i * 2, 0, 3 + i * 2, 0) for i in range(len(cells))]}
        got = lambda cells: [[(l["cls"], l["subj"]) for l in t["lessons"].values()] for t in T.parse_sheet(sheet(cells))["teachers"]]   # noqa: E731
        self.assertEqual(got([("김국어", 203, "210"), ("박영어", 301, "102")]),
                         [[("2-3", "국어"), ("2-10", "국어")], [("3-1", "국어"), ("1-2", "국어")]])
        self.assertEqual(got([("김국어", "2학년 3반", "2-4반")]), [[("2-3", "국어"), ("2-4", "국어")]])
        # '2-3' 처럼 적는 시트의 '203' 은 교실 번호
        self.assertEqual(got([("김국어", "2-3", "203")]), [[("2-3", "국어"), ("", "203 국어")]])
        self.assertEqual(got([("김국어", "200", "745")]), [[("", "200 국어"), ("", "745 국어")]])

    def test_reads_teachers_lessons_and_locks(self):
        tt, sheets = T.parse_file(sample_xlsx())
        self.assertEqual(sheets, ["2학기 시간표"])
        self.assertEqual(tt["days"], DAYS)
        self.assertEqual(len(tt["slots"]), 15)
        names = [t["name"] for t in tt["teachers"]]
        self.assertEqual(names, ["김국어", "박영어", "최수학", "정과학"])
        kim = tt["teachers"][0]
        self.assertEqual(kim["dept"], "국어")
        self.assertEqual(kim["lessons"]["0-1"]["cls"], "2-1")
        self.assertEqual(kim["lessons"]["0-1"]["subj"], "국어")
        self.assertEqual((kim["lessons"]["4-3"]["locked"], kim["lessons"]["4-3"]["why"]), (True, "고정 과목"))
        park = tt["teachers"][1]["lessons"]
        self.assertEqual((park["1-2"]["locked"], park["1-2"]["why"], park["1-2"]["color"]), (True, "배경색", "#F2A0B6"))
        self.assertFalse(park["0-3"]["locked"])
        self.assertEqual(T.find_teacher(tt, "김 국어"), 0)

    def test_bad_sheet(self):
        with self.assertRaises(T.TimetableError):
            T.parse_file(build_xlsx([("빈 시트", [["아무것도"], ["없음"]], [])]))


class CandidateTests(unittest.TestCase):
    def setUp(self):
        self.tt, _ = T.parse_file(sample_xlsx())
        self.mon = date(2026, 11, 2)   # 월요일

    def test_swap_and_two_step(self):
        cands = T.find_candidates(self.tt, 0, "0-1", self.mon, today=date(2026, 10, 28))
        kinds = {(c["kind"], c["moves"][0]["to"]) for c in cands}
        # 맞교환: 박영어 월3 2-1 (박영어는 월1 이 비어 있음)
        self.assertIn(("swap", "0-3"), kinds)
        # 박영어 화2 는 배경색으로 잠겨 후보가 아님
        self.assertNotIn(("swap", "1-2"), kinds)
        first = cands[0]
        self.assertEqual(first["kind"], "swap")
        self.assertEqual([(m["name"], m["from_label"], m["to_label"]) for m in first["moves"]],
                         [("김국어", "11/2(월) 1교시", "11/2(월) 3교시"), ("박영어", "11/2(월) 3교시", "11/2(월) 1교시")])
        # 2단계: 최수학 수2 2-1 ↔ 내 월1, 최수학의 월1(2-3)은 2-3 수업이 있는 정과학과 한 번 더
        two = [c for c in cands if c["kind"] == "two"]
        self.assertTrue(two)
        self.assertEqual({m["name"] for m in two[0]["moves"]}, {"김국어", "최수학", "정과학"})
        text = T.request_text(first, "김국어")
        self.assertIn("박영어 선생님", text)
        self.assertIn("11/2(월) 1교시 2-1 국어 수업을 11/2(월) 3교시", text)

    def test_runs_blocks_and_locked(self):
        with self.assertRaises(T.TimetableError):
            T.find_candidates(self.tt, 0, "4-3", self.mon)            # 잠긴 수업 (자율)
        with self.assertRaises(T.TimetableError):
            T.find_candidates(self.tt, 0, "2-3", self.mon)            # 수업 없는 칸
        # 학사일정: 그날 행사가 있으면 막음 (학년이 맞을 때만), 지난 날도
        ev = {"2026-11-02": ["2학년 현장체험학습"]}
        cands = T.find_candidates(self.tt, 0, "0-1", self.mon, day_events=ev, today=date(2026, 10, 28))
        self.assertTrue(all(c["block"] for c in cands))
        ev = {"2026-11-02": ["1학년 현장체험학습"]}
        self.assertFalse(T.find_candidates(self.tt, 0, "0-1", self.mon, day_events=ev, today=date(2026, 10, 28))[0]["block"])
        self.assertEqual(T.find_candidates(self.tt, 0, "0-1", self.mon, today=date(2026, 11, 3))[0]["block"], "지난 날짜")
        # 연속 수업: 정과학 월2·3 이 있어 월1 이 들어가면 3교시 연속 (기준 4 미만이면 경고 없음)
        two = [c for c in T.find_candidates(self.tt, 0, "0-1", self.mon, today=date(2026, 10, 28))
               if c["kind"] == "two" and c["moves"][3]["from"] == "2-3"]    # 정과학 수3 → 월1
        board = next(b for b in two[0]["boards"] if b["name"] == "정과학" and b["day"] == "월")
        self.assertEqual((board["run_before"], board["run_after"]), (2, 3))
        self.assertFalse(two[0]["worse"])
        self.assertEqual([c["in"] for c in board["cells"]][:3], [True, False, False])

    def test_swaps_change_week_and_today(self):
        cand = T.find_candidates(self.tt, 0, "0-1", self.mon, today=date(2026, 10, 28))[0]
        swaps = [{"moves": cand["moves"]}]
        today_lessons = T.lessons_on(self.tt, 0, self.mon, swaps)
        self.assertEqual([(l["p"], l["cls"], l["moved"]) for l in today_lessons], [(2, "2-2", False), (3, "2-1", True)])
        self.assertEqual([l["p"] for l in T.lessons_on(self.tt, 1, self.mon, swaps)], [1])
        # 다음 주에는 교체가 없음
        self.assertEqual([l["p"] for l in T.lessons_on(self.tt, 0, date(2026, 11, 9), swaps)], [1, 2])
        self.assertEqual(T.lessons_on(self.tt, 0, date(2026, 11, 7), swaps), [])   # 토요일
        # 이어서 한 번 더 바꾼 뒤 앞 기록만 지우면: 같은 수업이 두 칸에 나오지 않고 원래 자리 하나 (12-28 점검 11)
        move = cand["moves"][0]
        again = [{"moves": [{**move, "from": move["to"], "from_date": move["to_date"], "to": "3-5", "to_date": "2026-11-05"}]}]
        spots = lambda sw: [k for k, l in T.week_state(self.tt, self.mon, sw)[move["tid"]].items() if l["id"] == move["lesson"]]   # noqa: E731
        self.assertEqual((spots(swaps + again), spots(again)), (["3-5"], [move["from"]]))
        # 비운 자리에 다른 수업을 바꿔 넣은 뒤 앞 기록을 지우면: 덮어써 사라지는 수업이 없고, 못 넣은 교체라고 알림
        tid = move["tid"]
        mine = T.week_state(self.tt, self.mon)[tid]
        other = next(k for k in mine if k != move["from"])
        into = {"id": "b", "moves": [{**move, "lesson": mine[other]["id"], "from": other, "to": move["from"]}]}
        first = {"id": "a", "moves": [move]}
        ids = lambda sw: sorted(l["id"] for l in T.week_state(self.tt, self.mon, sw)[tid].values())   # noqa: E731
        self.assertEqual(ids([into]), ids([]))
        self.assertEqual((T.idle_swaps(self.tt, [into]), T.idle_swaps(self.tt, [first, into])), ({"b"}, set()))


if __name__ == "__main__":
    unittest.main()


from tests import test_server  # noqa: E402  (ServerTests 를 이름으로 가져오면 그 시험이 여기서 또 돔)


class TimetableApiTests(unittest.TestCase):
    setUpClass = classmethod(test_server.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(test_server.ServerTests.tearDownClass.__func__)
    req = test_server.ServerTests.req

    def test_import_week_candidates_and_swap(self):
        import base64
        from datetime import timedelta
        self.assertEqual(self.req("GET", "/api/timetable")[1], {"loaded": False})
        self.assertEqual(self.req("GET", "/api/timetable/week?teacher=0")[0], 404)
        self.env.config.values["teacher_name"] = "김국어"
        status, tt = self.req("POST", "/api/timetable", {"filename": "시간표.xlsx",
                                                          "data": base64.b64encode(sample_xlsx()).decode()})
        self.assertEqual(status, 200, tt)
        self.assertEqual((tt["me"], len(tt["teachers"]), tt["locked"]), (0, 4, 2))   # 설정의 담임 이름으로 나를 찾음
        # 선생님 찾기용: 가르치는 과목·맡은 반 (0.5.60)
        kim = tt["teachers"][0]
        self.assertEqual((kim["subjects"], kim["classes"]), (["국어", "자율"], ["2-1", "2-2"]))
        self.assertEqual(tt["teachers"][3]["classes"], ["2-3"])
        self.assertEqual(self.req("POST", "/api/timetable", {"filename": "x.xlsx", "data": "!!"})[0], 400)
        # 다음 주 월요일
        today = date.today()
        mon = today - timedelta(days=today.weekday()) + timedelta(days=7)
        # 학사일정: 그 주 수요일 2학년 체험학습
        self.env.db.execute("INSERT INTO events(item_id, date, kind, category, text) VALUES(NULL, ?, 'event', '학사', '2학년 현장체험학습')",
                            ((mon + timedelta(days=2)).isoformat(),))
        status, wk = self.req("GET", f"/api/timetable/week?teacher=0&date={mon.isoformat()}")
        self.assertEqual(status, 200, wk)
        self.assertEqual(wk["grid"]["0-1"]["cls"], "2-1")
        self.assertEqual(wk["days"][2]["events"], ["2학년 현장체험학습"])
        self.assertEqual(self.req("GET", f"/api/timetable/candidates?teacher=0&key=0-1&date={(mon + timedelta(days=1)).isoformat()}")[0], 400)  # 요일이 다름
        status, res = self.req("GET", f"/api/timetable/candidates?teacher=0&key=0-1&date={mon.isoformat()}")
        self.assertEqual(status, 200, res)
        cands = res["candidates"]
        self.assertTrue(any(c["block"] == "2학년 현장체험학습" for c in cands))   # 수요일로 옮기는 2단계는 막힘
        first = cands[0]
        self.assertIn("박영어 선생님", first["request"])
        status, sw = self.req("POST", "/api/timetable/swaps", {"moves": first["moves"]})
        self.assertEqual(status, 200, sw)
        self.assertEqual(len(sw["event_ids"]), 1)                       # 내 수업이 옮겨진 날만 달력에
        ev = self.env.db.one("SELECT * FROM events WHERE id = ?", (sw["event_ids"][0],))
        self.assertIn("시간표 교체: 3교시 2-1 국어", ev["text"])
        self.assertEqual(self.req("POST", "/api/timetable/swaps", {"moves": first["moves"]})[0], 400)   # 같은 교체 두 번
        wk = self.req("GET", f"/api/timetable/week?teacher=0&date={mon.isoformat()}")[1]
        self.assertNotIn("0-1", wk["grid"])
        self.assertTrue(wk["grid"]["0-3"]["moved"])
        self.assertEqual(self.req("DELETE", f"/api/timetable/swaps/{sw['id']}")[0], 200)
        self.assertIsNone(self.env.db.one("SELECT * FROM events WHERE id = ?", (sw["event_ids"][0],)))
        # 오늘 내 수업 (브리핑)
        lessons = self.req("GET", "/api/today")[1]["lessons"]
        from desk.bell import DEFAULT_PERIODS   # 12-10 종 시각을 안 넣었으면 기본 교시표 (queries.lessons_today)
        expected = [{**l, "start": DEFAULT_PERIODS.get(str(l["p"]), {}).get("start"), "end": DEFAULT_PERIODS.get(str(l["p"]), {}).get("end"),
                     "note": T.day_note({}, today, T.grade_of(l.get("cls")))} for l in T.lessons_on(T.parse_file(sample_xlsx())[0], 0, today)]
        self.assertEqual(lessons, expected)
        self.assertEqual(self.req("PUT", "/api/timetable/me", {"teacher": 9})[0], 404)
        self.assertEqual(self.req("PUT", "/api/timetable/me", {"teacher": 1})[0], 200)
        self.assertEqual(self.req("DELETE", "/api/timetable")[0], 200)
        self.assertIsNone(self.req("GET", "/api/today")[1]["lessons"])


class TelegramLessonTests(unittest.TestCase):
    def test_lessons_reply_and_question_context(self):
        from desk import assist
        from desk.telegram import Bot
        from tests.test_collect import Env
        env = Env()
        try:
            tt, _ = T.parse_file(sample_xlsx())
            bot = Bot(env.db, env.config)
            self.assertIn("불러온 시간표가 없습니다", bot.lessons_text("내일 수업"))
            env.db.set_meta("timetable", tt)
            env.db.set_meta("timetable_me", 0)
            mon = date(2026, 11, 2)
            text = bot.lessons_text("월요일 수업", today=date(2026, 10, 28))
            self.assertIn("11/2(월) 내 수업 2시간", text)
            self.assertIn("1교시 08:50 2-1 국어", text)   # 12-10 점검 정할 것 다: 종 시각이 없으면 기본 교시표
            self.assertIn("📚 내 수업", bot.answer("today", mon))
            self.assertEqual(assist.intent("내일 수업 뭐야"), ("lessons", ["내일 수업 뭐야"]))
            found = assist.gather(env.db, "다음 주 월요일 빈 시간 있어?", date(2026, 10, 28))
            self.assertEqual(list(found["lessons"]), ["2026-11-02"])
            prompt, _ = assist.build_prompt("다음 주 월요일 빈 시간 있어?", found, [], date(2026, 10, 28))
            self.assertIn("내 수업 (시간표):\n- 11/2(월) 1교시 2-1 국어, 2교시 2-2 국어", prompt)
        finally:
            env.close()


class ClassDayApiTests(unittest.TestCase):
    """그날 우리 반 수업 (증 쓰기 '빠지는 수업'·결과 교시 고르기, 12-28 가9)."""
    setUpClass = classmethod(test_server.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(test_server.ServerTests.tearDownClass.__func__)
    req = test_server.ServerTests.req

    def test_class_day(self):
        db, get = self.env.db, lambda d: self.req("GET", f"/api/timetable/class-day?date={d}")
        db.set_meta("timetable", None)
        self.env.config.values.update(grade="2", class_no="1")
        self.assertEqual(get("2026-11-02"), (200, {"cls": None, "lessons": []}))   # 시간표 없음 → 손으로
        tt, _ = T.parse_file(sample_xlsx())
        tt["teachers"][2]["lessons"]["0-1"] = {**tt["teachers"][0]["lessons"]["0-1"], "subj": "화학"}   # 같은 교시에 나뉘어 듣는 과목
        db.set_meta("timetable", tt)
        r = get("2026-11-02")[1]
        self.assertEqual((r["cls"], r["lessons"][0]), ("2-1", {"p": 1, "subj": "국어·화학", "start": "08:50", "end": "09:40"}))
        self.assertEqual(get("2026-11-07")[1]["lessons"], [])   # 토요일
        db.execute("INSERT INTO events(date, kind, category, text) VALUES('2026-11-02', 'event', '학사', '재량휴업일')")
        self.assertEqual(get("2026-11-02")[1]["lessons"], [])   # 수업 없는 날
        self.assertEqual(get("11/2")[0], 400)
        self.env.config.values.update(grade="", class_no="")
        self.assertEqual(get("2026-11-03")[1], {"cls": None, "lessons": []})   # 담임 아님


class ClassAndFreeTests(unittest.TestCase):
    def setUp(self):
        self.tt, _ = T.parse_file(sample_xlsx())
        self.mon = date(2026, 11, 2)

    def test_class_names_and_numerical_order(self):
        lessons = self.tt["teachers"][0]["lessons"]
        for i, cls in enumerate(["2-10", "1-12", "2-", "", "2-03"]):
            lessons[f"3-{i + 2}"] = {"cls": cls}
        self.assertEqual(T.class_list(self.tt), ["1-12", "2-1", "2-2", "2-3", "2-10"])
        for value in ["2-3", "2학년 3반", "203", " 2 - 03 "]:
            self.assertEqual(T.find_class(self.tt, value), "2-3")
        for value in ["", "2-", "2-0", "000", "299", "2학년"]:
            self.assertIsNone(T.find_class(self.tt, value))

    def test_class_week_swaps_locks_and_purity(self):
        import copy
        before = copy.deepcopy(self.tt)
        candidate = T.find_candidates(self.tt, 0, "0-1", self.mon, today=self.mon)[0]
        swaps = [{"moves": candidate["moves"]}]
        lessons = T.class_lessons_on(self.tt, "201", self.mon, swaps)
        self.assertEqual(lessons, [
            {"period": 1, "subj": "영어", "tid": 1, "teacher": "박영어", "moved": True, "locked": False},
            {"period": 3, "subj": "국어", "tid": 0, "teacher": "김국어", "moved": True, "locked": False},
        ])
        week = T.class_week(self.tt, "2학년 1반", date(2026, 11, 4), swaps)
        self.assertEqual(list(week), ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"])
        self.assertTrue(week["2026-11-03"][1]["locked"])
        self.assertFalse(T.class_week(self.tt, "2-1", date(2026, 11, 9), swaps)["2026-11-09"][0]["moved"])
        self.assertEqual(T.class_lessons_on(self.tt, "2-1", date(2026, 11, 7)), [])
        self.assertEqual(T.class_lessons_on(self.tt, "9-9", self.mon), [])
        self.assertEqual(self.tt, before)

    def test_team_teaching_and_real_slots(self):
        self.tt["teachers"][2]["lessons"]["0-1"]["cls"] = "2-1"
        self.assertEqual([l["tid"] for l in T.class_lessons_on(self.tt, "2-1", self.mon)][:2], [0, 2])
        self.tt["slots"] = [s for s in self.tt["slots"] if s["key"] != "0-3"]
        self.tt["slots"].append({"key": "5-1", "d": 5, "p": 1})
        self.assertEqual([l["period"] for l in T.class_lessons_on(self.tt, "2-1", self.mon)], [1, 1])
        rows = T.common_free(self.tt, [0, 1], self.mon)
        self.assertEqual(len(rows), 14)
        self.assertNotIn(("월", 3), [(r["day"], r["period"]) for r in rows])
        self.assertNotIn("토", [r["day"] for r in rows])

    def test_free_uses_swaps_and_does_not_mutate_inputs(self):
        import copy
        candidate = T.find_candidates(self.tt, 0, "0-1", self.mon, today=self.mon)[0]
        swaps = [{"moves": candidate["moves"]}]
        original = copy.deepcopy((self.tt, swaps))
        rows = T.common_free(self.tt, [0, 0, 1], self.mon, swaps)
        self.assertEqual((rows[0]["free"], rows[0]["busy"]), ([0], [1]))
        self.assertEqual((rows[2]["free"], rows[2]["busy"]), ([1], [0]))
        self.assertIsNone(rows[0]["note"])
        self.assertEqual((self.tt, swaps), original)
        self.assertEqual(T.common_free(self.tt, [], self.mon), [])
        with self.assertRaises(T.TimetableError):
            T.common_free(self.tt, [99], self.mon)

    def test_rank_free_orders_by_most_free_then_time(self):
        rows = T.common_free(self.tt, [0, 1, 2], self.mon)
        ranked = T.rank_free(rows)
        self.assertTrue(ranked)
        self.assertTrue(all(r["free"] for r in ranked))                       # 아무도 안 비는 칸은 뺀다
        keys = [(-r["free_n"], r["date"], r["period"]) for r in ranked]
        self.assertEqual(keys, sorted(keys))                                  # 많이 빌수록 먼저, 같으면 날짜·교시 순
        self.assertTrue(all(r["total"] == 3 and r["free_n"] + len(r["busy"]) == 3 for r in ranked))
        busy = next(r for r in ranked if r["busy"])
        self.assertEqual([b["tid"] for b in busy["busy_lessons"]], busy["busy"])
        self.assertTrue(all("cls" in b and "subj" in b for b in busy["busy_lessons"]))
        # 교체 반영은 common_free 와 같고, 수업 없는 날·지난 날은 빠진다
        evs = {"2026-11-02": ["공휴일"]}
        off = T.rank_free(T.common_free(self.tt, [0, 1, 2], self.mon, day_events=evs))
        self.assertNotIn("2026-11-02", {r["date"] for r in off})
        later = T.rank_free(rows, today=date(2026, 11, 4))
        self.assertTrue(later and min(r["date"] for r in later) >= "2026-11-04")
        self.assertEqual(T.rank_free([]), [])

    def test_partial_grade_off_is_not_school_off(self):
        evs = {"2026-11-02": ["2학년 현장체험학습"]}
        self.assertEqual(T.common_free(self.tt, [0, 1], self.mon, day_events=evs)[0]["note"]["level"], "off")
        self.tt["teachers"][2]["lessons"]["0-1"]["cls"] = "1-1"
        row = T.common_free(self.tt, [0, 1], self.mon, day_events=evs)[0]
        self.assertEqual(row["note"], {"level": "maybe", "text": "2학년 현장체험학습"})
        self.assertEqual((row["free"], row["busy"]), ([1], [0]))
        evs["2026-11-02"].append("1학년 현장체험학습")
        row = T.common_free(self.tt, [0, 1], self.mon, day_events=evs)[0]
        self.assertEqual(row["note"]["level"], "off")
        self.assertEqual((row["free"], row["busy"]), ([], []))
        for text, expected in [("공휴일", "off"), ("체육대회", "maybe"), ("3학년 현장체험학습", None)]:
            row = T.common_free(self.tt, [0, 1], self.mon, day_events={"2026-11-02": [text]})[0]
            self.assertEqual(row["note"]["level"] if row["note"] else None, expected)


class ClassAndFreeApiTests(unittest.TestCase):
    setUpClass = classmethod(test_server.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(test_server.ServerTests.tearDownClass.__func__)
    req = test_server.ServerTests.req

    def test_class_and_free_routes(self):
        from urllib.parse import quote
        self.assertEqual(self.req("GET", "/api/timetable/class")[0], 404)
        self.assertEqual(self.req("GET", "/api/timetable/free?tids=0")[0], 404)
        tt, _ = T.parse_file(sample_xlsx())
        self.env.db.set_meta("timetable", tt)
        self.env.config.values.update(grade="2", class_no="3")
        info = self.req("GET", "/api/timetable")[1]
        self.assertEqual((info["classes"], info["default_class"]), (["2-1", "2-2", "2-3"], "2-3"))
        status, wk = self.req("GET", "/api/timetable/class?week=2026-11-04")
        self.assertEqual(status, 200, wk)
        self.assertEqual((wk["monday"], wk["cls"]), ("2026-11-02", "2-3"))
        self.assertEqual(wk["week"]["2026-11-02"][0]["teacher"], "최수학")
        self.assertIsInstance(wk["days"][0]["past"], bool)
        for alias in ["203", "2-3", quote("2학년 3반")]:
            status, alias_week = self.req("GET", f"/api/timetable/class?cls={alias}&week=2026-11-02")
            self.assertEqual(status, 200, alias_week)
            self.assertEqual(alias_week["cls"], "2-3")
            self.assertEqual(alias_week["week"], wk["week"])
        self.env.db.execute("INSERT INTO events(item_id, date, kind, category, text) VALUES(NULL, ?, 'event', '학사', ?)",
                            ("2026-11-02", "2학년 현장체험학습"))
        status, wk = self.req("GET", f"/api/timetable/class?cls={quote('2학년 1반')}&week=2026-11-02")
        self.assertEqual(status, 200, wk)
        self.assertEqual(wk["cls"], "2-1")
        self.assertEqual(wk["days"][0]["note"]["level"], "off")
        status, free = self.req("GET", "/api/timetable/free?tids=0,1&week=2026-11-04")
        self.assertEqual(status, 200, free)
        self.assertEqual(free["tids"], [0, 1])
        self.assertEqual(len(free["slots"]), 15)
        self.assertEqual(free["days"][0]["note"], free["slots"][0]["note"])
        self.assertEqual(free["slots"][0]["free"], [])
        for path, code in [
            ("/class?cls=299", 404), ("/class?week=2026-02-30", 400),
            ("/free?tids=99", 400), ("/free?tids=a", 400), ("/free?tids=0,", 400),
            ("/free?tids=%C2%B2", 400),
            ("/free?tids=0&week=no", 400),
        ]:
            self.assertEqual(self.req("GET", "/api/timetable" + path)[0], code, path)
        for path in ["/free", "/free?tids=", "/free?tids=%20"]:
            separator = "&" if "?" in path else "?"
            status, empty = self.req("GET", "/api/timetable" + path + separator + "week=2026-11-02")
            self.assertEqual(status, 200, empty)
            self.assertEqual(empty["slots"], [])
            self.assertEqual(empty["monday"], "2026-11-02")
            self.assertEqual(len(empty["days"]), 5)
        self.assertEqual(self.req("GET", "/api/timetable/free?tids=0", token=False)[0], 401)
        self.env.config.values.update(grade="", class_no="")
        self.assertEqual(self.req("GET", "/api/timetable/class")[1]["cls"], "2-1")
        self.assertIsNone(self.req("GET", "/api/timetable")[1]["default_class"])

    def test_swapped_class_and_free_queries_are_read_only(self):
        from unittest.mock import patch
        mon = date(2026, 11, 2)
        tt, _ = T.parse_file(sample_xlsx())
        self.env.db.set_meta("timetable", tt)
        self.env.db.execute("DELETE FROM events")
        candidate = T.find_candidates(tt, 0, "0-1", mon, today=mon)[0]
        swaps = [{"moves": candidate["moves"]}]
        self.env.db.set_meta("timetable_swaps", swaps)
        before = self.env.db.conn.total_changes
        with patch.object(self.env.db, "set_meta", wraps=self.env.db.set_meta) as save, \
                patch.object(self.env.db, "execute", wraps=self.env.db.execute) as write:
            status, cls = self.req("GET", "/api/timetable/class?cls=201&week=2026-11-02")
            self.assertEqual(status, 200, cls)
            self.assertEqual([(l["period"], l["teacher"], l["moved"]) for l in cls["week"]["2026-11-02"]],
                             [(1, "박영어", True), (3, "김국어", True)])
            status, free = self.req("GET", "/api/timetable/free?tids=0,1&week=2026-11-02")
            self.assertEqual(status, 200, free)
            self.assertEqual((free["slots"][0]["free"], free["slots"][0]["busy"]), ([0], [1]))
            self.assertEqual((free["slots"][2]["free"], free["slots"][2]["busy"]), ([1], [0]))
            status, next_week = self.req("GET", "/api/timetable/class?cls=201&week=2026-11-09")
            self.assertEqual(status, 200, next_week)
            self.assertEqual(next_week["week"]["2026-11-09"][0]["teacher"], "김국어")
            self.assertFalse(next_week["week"]["2026-11-09"][0]["moved"])
            save.assert_not_called()
            write.assert_not_called()
        self.assertEqual(self.env.db.conn.total_changes, before)
        self.assertEqual(self.env.db.get_meta("timetable"), tt)
        self.assertEqual(self.env.db.get_meta("timetable_swaps"), swaps)
