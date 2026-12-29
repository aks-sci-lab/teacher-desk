"""출석부 → 나이스 교과용 '그날 그 교시' 셈 (desk/attend_send.py, 가짜 자료)."""
import unittest
from datetime import date

from desk import attend_send, register
from tests.test_classroom_api import ApiBase


def mark(kind, periods, typ="질병"):
    return {"src": "mark", "kind": kind, "type": typ, "periods": periods}


class AtPeriodTests(unittest.TestCase):
    def out(self, entries, period):
        got = attend_send.at_period(entries, period)
        return got and (got["kind"], got["state"])

    def test_covers(self):
        late, early, result = mark("late", "3"), mark("early", "5"), mark("result", "3,4")
        self.assertEqual([self.out([late], p) for p in (1, 3, 4)], [("지각", "out"), ("지각", "out"), None])
        self.assertEqual([self.out([early], p) for p in (4, 5, 7)], [None, ("조퇴", "out"), ("조퇴", "out")])
        self.assertEqual([self.out([result], p) for p in (2, 3, 4)], [None, ("결과", "out"), ("결과", "out")])
        self.assertIsNone(self.out([mark("late", "조회")], 1))
        self.assertIsNone(self.out([mark("early", "종례")], 7))
        self.assertEqual(self.out([mark("late", "1,2")], 2), ("지각", "out"))   # 옛 기록: 적힌 교시 그대로
        self.assertIsNone(self.out([mark("late", "1,2")], 3))

    def test_unsure_is_check_with_why(self):
        for entries in ([mark("late", None)], [mark("early", "점심")], [mark("result", "")], [mark("late", "3", "미정")],
                        [{"src": "pass", "kind": "early", "time": "14:30"}], [{"src": "pass", "kind": "out", "time": "11:00"}],
                        [mark("late", "3"), mark("result", "2")]):
            got = attend_send.at_period(entries, 2)
            self.assertEqual(got["state"], "check", entries)
            self.assertTrue(got["why"])
        # 조퇴증이 있어도 출석부에 교시를 적었으면 그것으로
        both = [{"src": "pass", "kind": "early", "time": "14:30"}, mark("early", "6")]
        self.assertEqual((self.out(both, 5), self.out(both, 6)), (None, ("조퇴", "out")))


class ViewTests(ApiBase):
    def test_view(self):
        db = self.env.db
        db.replace_students([{"number": 1, "name": "김가온"}, {"number": 2, "name": "이하늘"}, {"number": 3, "name": "박다온"}])
        day = date(2099, 3, 3)
        register.mark_absent(db, 1, "김가온", day, "질병")
        register.set_mark(db, 2, "이하늘", day, "late", "기타", "2", note="비밀 사유")
        r = attend_send.view(db, {"grade": 1, "class_no": 1}, day, 2)
        self.assertEqual([(x["no"], x["kind"], x["type"], x["state"]) for x in r["rows"]], [(1, "결석", "질병", "out"), (2, "지각", "기타", "out")])
        self.assertEqual((r["grade"], r["cls"], r["school_day"], r["count"]), (1, 1, True, 3))
        self.assertNotIn("비밀", str(r))
        self.assertEqual([x["no"] for x in attend_send.view(db, {"grade": 1, "class_no": 1}, day, 3)["rows"]], [1])
        self.assertFalse(attend_send.view(db, {"grade": 1, "class_no": 1}, date(2099, 3, 7), 2)["school_day"])


if __name__ == "__main__":
    unittest.main()
