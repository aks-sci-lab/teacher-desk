"""시간표를 다시 불러와도 수업 교체 기록·달력 일정이 지워지지 않는지 (desk/ttswaps.py, 12-24 점검). 가짜 시간표."""
import base64
import copy
import json
import unittest
from datetime import date, timedelta

from desk import schoolshare, timetable as T, ttswaps
from tests import test_server
from tests.test_timetable import sample_xlsx

MON = date(2026, 11, 2)
BEFORE = date(2026, 10, 28)


def renumber(tt):
    """선생님 차례가 바뀌고 수업 번호가 모두 달라진 같은 시간표."""
    new = copy.deepcopy(tt)
    new["teachers"].reverse()
    n = 100
    for i, t in enumerate(new["teachers"]):
        t["id"] = i
        for l in t["lessons"].values():
            l["id"], n = n, n + 1
    return new


class CarryTests(unittest.TestCase):
    def setUp(self):
        self.tt, _ = T.parse_file(sample_xlsx())
        cand = T.find_candidates(self.tt, 0, "0-1", MON, today=BEFORE)[0]   # 김국어 월1 ↔ 박영어 월3
        self.swap = {"id": "a1", "at": "", "moves": cand["moves"], "event_ids": [7]}

    def carry(self, new, swaps=None, old=None, today=BEFORE):
        return ttswaps.carry(old or self.tt, new, swaps or [self.swap], today)

    def test_fits_with_new_numbers(self):
        new = renumber(self.tt)
        swaps, check = self.carry(new)
        self.assertEqual(check, {"kept": 1, "off": []})
        self.assertEqual(swaps[0]["event_ids"], [7])
        kim = T.find_teacher(new, "김국어")
        self.assertEqual([(l["p"], l["moved"]) for l in T.lessons_on(new, kim, MON, swaps)], [(2, False), (3, True)])

    def test_reasons_when_not_fit(self):
        gone = renumber(self.tt)
        gone["teachers"] = [t for t in gone["teachers"] if t["name"] != "박영어"]
        moved = renumber(self.tt)
        kim = moved["teachers"][T.find_teacher(moved, "김국어")]["lessons"]
        kim["3-1"] = kim.pop("0-1")
        busy = renumber(self.tt)
        busy["teachers"][T.find_teacher(busy, "김국어")]["lessons"]["0-3"] = {"id": 999, "cls": "2-2", "subj": "국어", "locked": False}
        short = renumber(self.tt)
        short["slots"] = [s for s in short["slots"] if s["key"] != "0-3"]
        for new, why in ((gone, "박영어 선생님이 없어요"), (moved, "김국어 선생님의 월요일 1교시 2-1 국어 수업이 없어요"),
                         (busy, "11/2(월) 3교시에 2-2 국어 수업이 있어요"), (short, "그 교시가 없어요")):
            before = T.week_state(new, MON)
            swaps, check = self.carry(new)
            self.assertIn(why, check["off"][0]["why"])
            self.assertEqual((len(swaps), swaps[0]["event_ids"], check["kept"]), (1, [7], 0))   # 기록은 남음
            self.assertEqual(T.week_state(new, MON, swaps), before)                              # 시간표에는 안 넣음

    def test_comes_back_with_old_timetable(self):
        gone = renumber(self.tt)
        gone["teachers"] = gone["teachers"][:2]
        swaps, _ = self.carry(gone)
        swaps, _ = self.carry(gone, swaps, old=gone)
        self.assertTrue(swaps[0]["off"])
        swaps, check = self.carry(self.tt, swaps, old=gone)
        self.assertEqual((check, "off" in swaps[0]), ({"kept": 1, "off": []}, False))
        self.assertEqual(T.week_state(self.tt, MON, swaps), T.week_state(self.tt, MON, [self.swap]))

    def test_chained_swaps(self):
        """바꾼 수업을 한 번 더 바꾼 기록: 앞 교체가 맞으면 이어지고, 앞 교체가 안 맞으면 함께 빠짐."""
        chain = T.find_candidates(self.tt, 0, "0-3", MON, [self.swap], today=BEFORE)[0]
        second = {"id": "b2", "at": "", "moves": chain["moves"], "event_ids": []}
        new = renumber(self.tt)
        swaps, check = self.carry(new, [self.swap, second])
        self.assertEqual(check, {"kept": 2, "off": []})
        name = lambda tt, st: {t["name"]: {k: (l["cls"], l["subj"]) for k, l in st[t["id"]].items()} for t in tt["teachers"]}
        self.assertEqual(name(new, T.week_state(new, MON, swaps)), name(self.tt, T.week_state(self.tt, MON, [self.swap, second])))
        new = renumber(self.tt)
        new["teachers"][T.find_teacher(new, "박영어")]["lessons"].pop("0-3")
        self.assertEqual(len(self.carry(new, [self.swap, second])[1]["off"]), 2)

    def test_past_swap_is_not_asked(self):
        gone = renumber(self.tt)
        gone["teachers"] = gone["teachers"][:2]
        swaps, check = self.carry(gone, today=date(2026, 11, 3))
        self.assertEqual((check, len(swaps)), ({"kept": 0, "off": []}, 1))


class ReimportApiTests(unittest.TestCase):
    setUpClass = classmethod(test_server.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(test_server.ServerTests.tearDownClass.__func__)
    req = test_server.ServerTests.req

    def test_reimport_keeps_swaps_events_and_me(self):
        db = self.env.db
        self.env.config.values["teacher_name"] = "설정이름"
        load = lambda: self.req("POST", "/api/timetable", {"filename": "시간표.xlsx", "data": base64.b64encode(sample_xlsx()).decode()})
        self.assertIsNone(load()[1]["me"])
        self.req("PUT", "/api/timetable/me", {"teacher": 0})
        mon = date.today() - timedelta(days=date.today().weekday()) + timedelta(days=7)
        cands = self.req("GET", f"/api/timetable/candidates?teacher=0&key=0-1&date={mon.isoformat()}")[1]["candidates"]
        s, sw = self.req("POST", "/api/timetable/swaps", {"moves": cands[0]["moves"]})
        self.assertEqual((s, sw["moves"][0]["base"]), (200, "0-1"))
        week = lambda: self.req("GET", f"/api/timetable/week?teacher=0&date={mon.isoformat()}")[1]["grid"]
        before = week()
        s, tt = load()
        self.assertEqual((s, tt["me"], tt["swap_check"]), (200, 0, {"kept": 1, "off": []}))   # 직접 고른 '나' 도 그대로
        self.assertEqual([x["id"] for x in tt["swaps"]], [sw["id"]])
        self.assertTrue(db.one("SELECT id FROM events WHERE id = ?", (sw["event_ids"][0],)))
        self.assertEqual(week(), before)
        # 학교 공통 설정으로 바꿀 때도 같음: 박영어 선생님이 빠진 시간표
        share = schoolshare.build(db, self.env.config, ["timetable"])
        share["parts"]["timetable"]["teachers"] = [t for t in share["parts"]["timetable"]["teachers"] if t["name"] != "박영어"]
        s, r = self.req("POST", "/api/share/apply", {"text": json.dumps(share), "parts": ["timetable"], "overwrite": ["timetable"]})
        self.assertEqual((s, r["applied"]), (200, ["timetable"]))
        self.assertEqual([(o["id"], o["names"]) for o in r["swap_check"]["off"]], [(sw["id"], ["김국어", "박영어"])])
        self.assertTrue(db.one("SELECT id FROM events WHERE id = ?", (sw["event_ids"][0],)))
        self.assertEqual(self.req("DELETE", f"/api/timetable/swaps/{sw['id']}")[0], 200)
        self.assertIsNone(db.one("SELECT id FROM events WHERE id = ?", (sw["event_ids"][0],)))


if __name__ == "__main__":
    unittest.main()
