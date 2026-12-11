"""평가 첫 화면 한눈에 보기(2026-12-11, desk/evaldash.py): 수행평가 반별 진행·결시자. 가짜 이름만."""

import tempfile
import unittest
from datetime import date
from pathlib import Path

from desk import evaldash, evalplan, evalrun, examstore
from desk.db import DB

NOW = "2026-12-10T09:00:00"


class BoardTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.db = DB(self.dir / "desk.db")
        sub = evalplan.save_subject(self.db, None, {"name": "통합과학", "grade": "1학년", "classes": "1~3반"})
        self.plan = evalplan.get_plan(self.db, sub["id"], 2026, 2)
        add = lambda **b: evalplan.add_area(self.db, self.plan["id"], b)   # noqa: E731
        add(kind="written", label="지필 1차", ratio=30)
        add(kind="perf", label="수행 A", title="탐구 보고서", ratio=20)
        add(kind="perf", label="수행 B", title="발표", ratio=20, owner="other", teacher="이하늘")
        self.area = [a for a in evalplan.areas(self.db, self.plan["id"]) if a["label"] == "수행 A"][0]["id"]

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def board(self):
        return evaldash.board(self.db, 2026, 2, today=date(2026, 12, 10))

    def test_only_my_perf_areas_with_dates(self):
        evalrun.set_run(self.db, self.area, "1-1", "2026-12-11", "", "2", "teacher")
        evalrun.set_run(self.db, self.area, "1-2", "2026-12-20", "", "", "teacher")
        b = self.board()
        self.assertEqual([c["label"] for c in b["cards"]], ["수행 A"])   # 지필·공동 교사 몫은 뺌
        rows = {r["cls"]: r for r in b["cards"][0]["rows"]}
        self.assertEqual(list(rows), ["1-1", "1-2", "1-3"])
        self.assertEqual((rows["1-1"]["state"], rows["1-1"]["label"]), ("soon", "12/11"))
        self.assertEqual(rows["1-2"]["state"], "plan")
        self.assertEqual(rows["1-3"]["state"], "none")
        self.assertEqual(b["cards"][0]["head"], "1-1 12/11 2교시")
        self.assertEqual(b["counts"]["week"], 1)

    def test_grading_progress_and_absent_from_exam_app(self):
        pages = [{"cls": "1반", "stu": {"name": "김가온"}, "res": {"q1": {"score": 3}}},
                 {"cls": "1반", "stu": {"name": "이하늘"}, "absent": True},
                 {"cls": "1반", "stu": {"name": "박나래"}, "res": {}},
                 {"cls": "2반", "stu": {"name": "최다온"}, "res": {"q1": {"score": 2}}},
                 {"cls": "2반", "skip": True}]
        examstore.apply(self.db, self.dir, "essay-grader-ws", "k",
                        [{"op": "put", "key": "S:w1", "value": {"qs": [{"id": "q1"}], "pages": pages}}])
        evaldash.link(self.db, self.area, "w1")
        rows = {r["cls"]: r for r in self.board()["cards"][0]["rows"]}
        self.assertEqual((rows["1-1"]["count"], rows["1-1"]["total"], rows["1-1"]["state"]), (2, 3, "now"))
        self.assertEqual(rows["1-1"]["absent"], [{"no": 2, "name": "이하늘", "status": "", "retake": ""}])
        self.assertEqual((rows["1-2"]["count"], rows["1-2"]["total"], rows["1-2"]["label"]), (1, 1, "✓ 끝"))
        self.assertEqual(self.board()["counts"]["absent"], 1)
        evaldash.set_absence(self.db, self.area, "1-1", 2, "재응시", "2026-12-16")
        a = {r["cls"]: r for r in self.board()["cards"][0]["rows"]}["1-1"]["absent"][0]
        self.assertEqual((a["status"], a["retake"]), ("재응시", "2026-12-16"))
        self.assertEqual(self.board()["counts"]["absent"], 0)
        evaldash.set_absence(self.db, self.area, "1-1", 2, "")
        self.assertEqual(self.board()["counts"]["absent"], 1)
        with self.assertRaises(evaldash.DashError):
            evaldash.set_absence(self.db, self.area, "1-1", 2, "몰라")
        with self.assertRaises(evaldash.DashError):
            evaldash.link(self.db, self.area, "../x")

    def test_tablet_submissions_and_absent_after_close(self):
        did = self.db.execute("INSERT INTO eval_draft (title, sheet, updated_at, area_id) VALUES ('탐구', '{}', ?, ?)", (NOW, self.area))
        for eid, name, st in (("e1", "1학년 1반", "closed"), ("e2", "1학년 2반", "open")):
            self.db.execute("INSERT INTO eval_cloud (eval_id, title, sheet, status, created_at) VALUES (?, '탐구', '{}', ?, ?)", (eid, st, NOW))
            self.db.execute("INSERT INTO eval_class (draft_id, eval_id, name) VALUES (?,?,?)", (did, eid, name))
            for i, (lab, s) in enumerate((("김가온", "submitted"), ("이하늘", "in"))):
                self.db.execute("INSERT INTO eval_seat (eval_id, code, label, serial, status) VALUES (?,?,?,?,?)", (eid, f"c{i}", lab, i + 1, s))
        c = self.board()["cards"][0]
        rows = {r["cls"]: r for r in c["rows"]}
        self.assertEqual(c["draft_id"], did)
        self.assertEqual((rows["1-1"]["label"], rows["1-1"]["count"], rows["1-1"]["total"]), ("채점 전", 1, 2))
        self.assertEqual([a["name"] for a in rows["1-1"]["absent"]], ["이하늘"])   # 마감한 반만 결시
        self.assertEqual((rows["1-2"]["label"], rows["1-2"]["absent"]), ("진행 중", []))
        # 들어왔지만 안 낸 학생(uid 있음)은 결시 후보가 아님(미제출) — 선생님 12-10
        self.db.execute("UPDATE eval_seat SET uid = 'u1' WHERE eval_id = 'e1' AND label = '이하늘'")
        rows = {r["cls"]: r for r in self.board()["cards"][0]["rows"]}
        self.assertEqual(rows["1-1"]["absent"], [])

    def test_tablet_grading_links_itself(self):
        """태블릿 답을 넘겨받은 채점 평가(목록에 draft·area)는 ⋯ 로 잇지 않아도 칸에 이어짐."""
        did = self.db.execute("INSERT INTO eval_draft (title, sheet, updated_at, area_id) VALUES ('탐구', '{}', ?, ?)", (NOW, self.area))
        examstore.apply(self.db, self.dir, "essay-grader", "k", [{"op": "put", "key": "WS", "value": {"list": [
            {"id": "t1", "kind": "perf", "title": "탐구", "draft": did, "area": self.area}], "last": ""}}])
        pages = [{"cls": "1학년 1반", "stu": {"name": "김가온"}, "res": {"e1": {"score": 3}}},
                 {"cls": "1학년 1반", "stu": {"name": "이하늘"}, "absent": True, "res": {}}]
        examstore.apply(self.db, self.dir, "essay-grader-ws", "k",
                        [{"op": "put", "key": "S:t1", "value": {"qs": [{"id": "e1"}], "pages": pages}}])
        c = self.board()["cards"][0]
        self.assertEqual(c["ws"], "t1")
        r = {r["cls"]: r for r in c["rows"]}["1-1"]
        self.assertEqual((r["count"], r["total"], [a["name"] for a in r["absent"]]), (2, 2, ["이하늘"]))


if __name__ == "__main__":
    unittest.main()
