"""평가 날짜 후보와 한 번에 넣기·되돌리기(desk/evaldaypick.py) 시험. 가짜 시간표만."""
import unittest
from datetime import date

from desk import evaldash, evaldaypick, evalplan, evalrun
from tests import test_myclassdays as base

MON = date(2026, 11, 9)


class WhenSpan(unittest.TestCase):
    def test_reads(self):
        for text, a, b in (("12/17(목)", "2026-12-17", "2026-12-17"), ("12월 4주", "2026-12-21", "2026-12-27"), ("10월", "2026-10-01", "2026-10-31"),
                           ("11~12월", "2026-11-01", "2026-12-31"), ("10월~11월", "2026-10-01", "2026-11-30"), ("11월 3~4주", "2026-11-16", "2026-11-29"),
                           ("11월 3주~4주", "2026-11-16", "2026-11-29"), ("11월 4주 ~ 12월 1주", "2026-11-23", "2026-12-06"), ("10/12~10/16", "2026-10-12", "2026-10-16"),
                           ("10월 12일~16일", "2026-10-12", "2026-10-16"), ("11월 초", "2026-11-01", "2026-11-10"), ("11월 하순", "2026-11-21", "2026-11-30"),
                           ("2월", "2027-02-01", "2027-02-28"), ("12~1월", "2026-12-01", "2027-01-31")):
            self.assertEqual(evaldaypick.when_span(text, 2026), (date.fromisoformat(a), date.fromisoformat(b)), text)

    def test_does_not_guess(self):
        for text in ("", "3~4주", "학기 말", "중간고사 뒤", "13월", "12월~10월", "추후 안내"):
            self.assertIsNone(evaldaypick.when_span(text, 2026), text)


class Picks(base.Table):
    def setUp(self):
        super().setUp()
        self.plan = evalplan.get_plan(self.db, self.sid, 2026, 2)["id"]
        self.area = self.make("11월 3주")

    def make(self, when, classes="1-1, 1-2"):
        evalplan.add_area(self.db, self.plan, {"kind": "perf", "label": "수행", "when_text": when, "my_classes": classes})
        return self.db.one("SELECT MAX(id) AS id FROM eval_area")["id"]

    def picks(self, area=None, today=MON):
        return evaldaypick.picks(self.db, area or self.area, today)

    def item(self, cls, day, period="2", **more):
        return {"area_id": self.area, "cls": cls, "planned": day, "period": period, **more}

    def rows(self):
        return {r["cls"]: (r["planned"], r["period"], r["source"]) for r in evalrun.runs(self.db, self.area)["classes"]}

    def test_in_plan_week(self):
        """계획서 시기 안의 내 수업 날이 모두 나오고, 행사 없는 첫 날이 [모두 넣기] 후보."""
        self.event("2026-11-16", "체육대회")
        r = self.picks()["classes"]
        self.assertEqual([(d["date"], d["period"]) for d in r["1-1"]["days"]], [("2026-11-16", "2"), ("2026-11-18", "3")])
        self.assertEqual((r["1-1"]["best"], r["1-2"]["best"]), (1, 0))
        self.event("2026-11-18", "기말고사")
        r = self.picks()["classes"]["1-1"]
        self.assertEqual((len(r["days"]), r["best"]), (2, None))   # 행사 있는 날뿐이면 한 번에 넣지 않음

    def test_two_periods_one_day(self):
        self.table({"0-3": base.lesson(1, "통과", "1-1"), "0-4": base.lesson(2, "통과", "1-1")})
        self.assertEqual(self.picks()["classes"]["1-1"]["days"], [{"date": "2026-11-16", "period": "3~4", "note": ""}])

    def test_no_plan_time(self):
        """시기가 없거나 못 읽거나 그때 수업이 없으면 다음 수업 날만 보이고 한 번에 넣지는 않음."""
        for when, word in (("", ""), ("중간고사 뒤", "읽지 못해"), ("10월", "맞는 수업 날이 없어")):
            r = self.picks(self.make(when))
            c = r["classes"]["1-1"]
            self.assertEqual((len(c["days"]), c["best"]), (evaldaypick.NEXT, None), when)
            self.assertIn(word, r["text"])

    def test_reason_when_unknown(self):
        self.table({"0-2": base.lesson(1, "통과", "1-1")}, at="2026-03-05 08:00:00")
        r = self.picks()
        self.assertEqual((r["why"], r["classes"]["1-1"]["days"]), ("old_timetable", []))
        self.assertIn("그 학기 시간표", r["text"])

    def test_fill_and_undo(self):
        """빈 반만 채우고, 되돌리기 한 번에 모두 돌아오고, 그 사이 고친 반은 그대로."""
        evalrun.set_run(self.db, self.area, "1-2", planned="2026-11-30")
        done = evaldaypick.fill(self.db, [self.item("1-1", "2026-11-16"), self.item("1-2", "2026-11-17", "1")])
        self.assertEqual([d["cls"] for d in done], ["1-1"])
        self.assertEqual(self.rows()["1-1"], ("2026-11-16", "2", "pick"))
        self.assertEqual(self.picks()["classes"]["1-1"]["days"], [])
        self.assertEqual(evaldaypick.undo(self.db, done), 1)
        self.assertEqual(self.rows()["1-1"], ("", "", ""))
        self.assertEqual(self.rows()["1-2"], ("2026-11-30", "", "teacher"))
        done = evaldaypick.fill(self.db, [self.item("1-1", "2026-11-16")])
        evalrun.set_run(self.db, self.area, "1-1", planned="2026-11-20")
        self.assertEqual(self.rows()["1-1"], ("2026-11-20", "", "teacher"))   # 교시는 앞 날짜 것이라 비움
        self.assertEqual(evaldaypick.undo(self.db, done), 0)

    def test_fill_all_or_nothing(self):
        with self.assertRaises(evalrun.RunError):
            evaldaypick.fill(self.db, [self.item("1-1", "2026-11-16"), self.item("1-2", "11월")])
        self.assertEqual(self.rows()["1-1"], ("", "", ""))

    def test_lesson_gone(self):
        """넣은 뒤 휴업일이 되면 알리고 새 후보를 보여 줌. 선생님이 직접 넣은 날짜에는 달지 않음."""
        evaldaypick.fill(self.db, [self.item("1-1", "2026-11-16")])
        evalrun.set_run(self.db, self.area, "1-2", planned="2026-11-21")
        self.assertFalse(self.picks()["classes"]["1-1"]["gone"])
        self.event("2026-11-16", "재량휴업일")
        r = self.picks()["classes"]
        self.assertEqual((r["1-1"]["gone"], r["1-2"]["gone"], r["1-1"]["best"]), (True, False, None))
        self.assertEqual(r["1-1"]["days"][0]["date"], "2026-11-18")
        row = next(x for x in evaldash.board(self.db, 2026, 2, MON)["cards"][0]["rows"] if x["cls"] == "1-1")
        self.assertEqual((row["label"], row["gone"]), ("11/16 수업 없음", True))
        done = evaldaypick.fill(self.db, [self.item("1-1", "2026-11-18", "3", over=True)])
        self.assertEqual(self.rows()["1-1"][0], "2026-11-18")
        evaldaypick.undo(self.db, done)
        self.assertEqual(self.rows()["1-1"], ("2026-11-16", "2", "pick"))

    def test_api(self):
        code, r = self.req("GET", f"/api/evalrun/picks?areas={self.area}")[:2]
        self.assertEqual((code, list(r["areas"])), (200, [str(self.area)]))
        code, r = self.req("POST", "/api/evalrun/fill", {"items": [self.item("1-1", "2026-11-16")]})[:2]
        self.assertEqual((code, len(r["done"])), (200, 1))
        self.assertEqual(self.req("POST", "/api/evalrun/fill", {"undo": r["done"]})[1], {"undone": 1})
        for bad in ({}, {"items": []}, {"items": [{"cls": "1-1"}]}, {"undo": [self.item("1-1", "2026-11-16")]}):
            self.assertEqual(self.req("POST", "/api/evalrun/fill", bad)[0], 400, bad)
        self.assertEqual(self.req("GET", "/api/evalrun/picks?areas=x")[0], 400)

