"""평가 앱 옮기기 M4-3: 태블릿 답을 채점으로 넘기기 전에 볼 것(desk/evalhand.py)·이어진 채점 평가 찾기 한 규칙(evalexport.linked_ws).
가짜 이름만 씀. 진짜 평가 클라우드에는 닿지 않음."""

import json
import tempfile
import unittest
from pathlib import Path

from desk import evalcloud, evaldash, evalexport, evalhand, evaltake, evalwb, examstore
from desk.db import DB
from tests.test_evaltake import NOW, SHEET, answer, make_world


class FakeCloud:
    def __init__(self, bad=()):
        self.bad, self.asked = bad, []

    def pull(self, eval_id):
        self.asked.append(eval_id)
        if eval_id in self.bad:
            raise evalcloud.EvalCloudError("인터넷 끊김", "offline")


class HandTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = DB(Path(self.tmp.name) / "desk.db")
        self.d = make_world(self.db)
        self.area = self.d["area_id"]

    def tearDown(self):
        self.db.conn.close()
        self.tmp.cleanup()

    def put(self, store_db, key, value):
        examstore.apply(self.db, Path(self.tmp.name), store_db, "k", [{"op": "put", "key": key, "value": value}])

    def take(self, ws="tk1", **extra):
        """채점 앱이 받아 간 것처럼: 평가 목록에 draft·area, 쪽마다 tk."""
        pk = evaltake.pack(self.db, self.d["id"], NOW)
        self.put("essay-grader", "WS", {"list": [{"id": ws, "kind": "perf", "title": "넘긴 평가", "draft": self.d["id"], "area": self.area, **extra}]})
        self.put("essay-grader-ws", f"S:{ws}", {"qs": [], "pages": [
            {"cls": s["cls"], "res": {}, "tk": {"eval_id": s["eval_id"], "code": s["code"], "fp": s["fp"], "state": s["state"]}} for s in pk["students"]]})

    def test_brief_counts_without_names_or_answers(self):
        b = evalhand.brief(self.db, self.d["id"], NOW)
        self.assertEqual((b["ok"], b["none"], b["absent"], b["nosub"], b["fresh"]), (2, 1, 1, 1, 2))   # 새 답 = 답이 있는 학생만(점검 150)
        self.assertEqual([c["state"] for c in b["classes"]], ["closed", "open", "closed", "deleted"])
        self.assertEqual((b["ws"], b["taken"], b["other"], b["why"]), ("", "", "", ""))
        text = json.dumps(b, ensure_ascii=False)
        for secret in ("김가온", "이하늘", "붉게", "AAA111"):
            self.assertNotIn(secret, text)

    def test_after_take_only_changed_students_are_fresh(self):
        self.take()
        b = evalhand.brief(self.db, self.d["id"], NOW)
        self.assertEqual((b["ws"], b["taken"], b["fresh"]), ("tk1", "tk1", 0))
        answer(self.db, "EEE555", "q1", "다시 생각해 보니 산 때문이다")   # 답이 바뀐 학생 하나
        self.assertEqual(evalhand.brief(self.db, self.d["id"], NOW)["fresh"], 1)

    def test_no_rubric_stops_with_reason(self):
        self.db.execute("UPDATE eval_draft SET sheet = ? WHERE id = ?", (json.dumps({**SHEET, "rubric": []}), self.d["id"]))
        self.assertEqual(evalhand.brief(self.db, self.d["id"], NOW)["why"], "norubric")

    def test_other_linked_exam_is_reported(self):
        self.put("essay-grader", "WS", {"list": [{"id": "scan1", "kind": "perf", "title": "종이 채점"}]})
        evaldash.link(self.db, self.area, "scan1")
        self.assertEqual(evalhand.brief(self.db, self.d["id"], NOW)["other"], "종이 채점")

    def test_refresh_pulls_closed_classes_only_and_goes_on_when_offline(self):
        cloud = FakeCloud(bad=("ev-1",))
        failed = evalhand.refresh(self.db, cloud, self.d["id"])
        self.assertIn("ev-1", cloud.asked)
        self.assertNotIn("ev-4", cloud.asked)   # 지운 반
        self.assertNotIn("ev-5", cloud.asked)   # 아직 안 연 반
        self.assertEqual(failed, ["1학년 3반"])

    def test_one_link_rule(self):
        self.assertEqual(evalwb.get_draft(self.db, self.d["id"])["ws"], "")
        self.take()
        self.assertEqual(evalwb.get_draft(self.db, self.d["id"])["ws"], "tk1")   # ④ 채점이 넘긴 평가를 바로 엶
        self.assertEqual(evalexport.linked_ws(self.db, self.area), "tk1")
        evaldash.link(self.db, self.area, "scan1")
        self.assertEqual(evalexport.linked_ws(self.db, self.area, [self.d["id"]]), "scan1")   # 선생님이 이어 둔 것이 먼저

    def test_board_opens_the_draft_that_was_handed_over(self):
        old = evalwb.create_draft(self.db, "먼저 만든 평가", sheet=SHEET, area_id=self.area, subject_id=self.d["subject_id"])
        self.db.execute("UPDATE eval_draft SET id = 9000 WHERE id = ?", (self.d["id"],))
        self.db.execute("UPDATE eval_class SET draft_id = 9000 WHERE draft_id = ?", (self.d["id"],))
        self.d = {**self.d, "id": 9000}
        self.take()
        c = next(c for c in evaldash.board(self.db, 2027, 1)["cards"] if c["area_id"] == self.area)
        self.assertEqual((c["draft_id"], c["ws"]), (9000, "tk1"))
        self.assertNotEqual(old["id"], 9000)


if __name__ == "__main__":
    unittest.main()
