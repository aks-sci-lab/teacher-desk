"""응답 기간(시작·마감)·예약 열기(desk/evalsched.py, 2026-12-21 선생님 "설문 응답 기간을 지정할 수 있도록") 시험 — 가짜 클라우드."""
import json
import tempfile
import unittest
from pathlib import Path

from desk import evalsched
from desk.db import DB
from tests import test_server
from tests.fake_firebase import FakeFirebase

H = 3600_000
NOW = 1_800_000_000_000


class FakeCloud:
    def __init__(self, db):
        self.db, self.calls, self.on = db, [], True

    def connected(self):
        return self.on

    def set_status(self, eid, status, hours=None):
        self.calls.append((eid, status, round(hours, 2) if hours else None))
        self.db.execute("UPDATE eval_cloud SET status = ? WHERE eval_id = ?", (status, eid))

    def summary(self, eid):
        return {"eval_id": eid, "status": self.db.one("SELECT status FROM eval_cloud WHERE eval_id = ?", (eid,))["status"]}


class SchedTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = DB(Path(self.tmp.name) / "desk.db")
        self.db.execute("INSERT INTO eval_cloud (eval_id, title, sheet, status, created_at) VALUES ('e1', 't', '{}', 'draft', 'x')")
        self.cloud = FakeCloud(self.db)

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def test_plan_checks(self):
        self.assertEqual(evalsched.plan(None, NOW + H, NOW), (NOW, NOW + H))
        self.assertEqual(evalsched.plan(NOW - H, NOW + H, NOW), (NOW, NOW + H))      # 지난 시작 = 지금
        for o, c in ((None, None), (None, NOW + 60_000), (NOW + 2 * H, NOW + H), (None, NOW + 31 * 24 * H), ("x", NOW + H), (True, NOW + H)):
            with self.assertRaises(evalsched.SchedError):
                evalsched.plan(o, c, NOW)

    def test_open_now_uses_hours_until_close(self):
        r = evalsched.open_period(self.cloud, self.db, "e1", None, NOW + 2 * H, NOW)
        self.assertEqual(self.cloud.calls, [("e1", "open", 2.0)])
        self.assertEqual((r["status"], r["opens_at"]), ("open", ""))

    def test_later_start_is_kept_then_opened_by_run_due(self):
        self.db.execute("UPDATE eval_cloud SET status = 'open' WHERE eval_id = 'e1'")
        r = evalsched.open_period(self.cloud, self.db, "e1", NOW + 24 * H, NOW + 26 * H, NOW)
        self.assertEqual(self.cloud.calls, [("e1", "closed", None)])             # 열려 있던 것은 그때까지 닫음
        self.assertTrue(r["opens_at"])
        self.assertEqual(evalsched.run_due(self.cloud, self.db, NOW + H), 0)     # 아직
        self.cloud.on = False
        self.assertEqual(evalsched.run_due(self.cloud, self.db, NOW + 24 * H), 0)  # 끊겼으면 남겨 둠
        self.assertIsNotNone(evalsched.get(self.db, "e1"))
        self.cloud.on = True
        opened = []
        self.assertEqual(evalsched.run_due(self.cloud, self.db, NOW + 24 * H, on_open=opened.append), 1)
        self.assertEqual(self.cloud.calls[-1], ("e1", "open", 2.0))
        self.assertEqual(opened, ["e1"])
        self.assertIsNone(evalsched.get(self.db, "e1"))

    def test_expired_schedule_is_dropped(self):
        evalsched.open_period(self.cloud, self.db, "e1", NOW + H, NOW + 2 * H, NOW)
        self.assertEqual(evalsched.run_due(self.cloud, self.db, NOW + 3 * H), 0)   # PC 가 꺼져 마감까지 지남
        self.assertIsNone(evalsched.get(self.db, "e1"))
        self.assertEqual(self.cloud.calls, [])


class ApiTests(test_server.ServerTests):
    def test_period_api(self):
        fake = FakeFirebase()
        try:
            self.env.config.values.update(fake.config_values())
            self.req("POST", "/api/evalcloud", {"action": "create", "email": "a@b.kr", "password": "pw-123456"})
            did = self.req("POST", "/api/evalwb", {"mode": "self"})[1]["id"]
            st, r = self.req("POST", f"/api/evalwb/{did}/publish", {"count": 1, "class_name": "1반"})
            eid = r["eval_id"]
            import time
            now = int(time.time() * 1000)
            st, r = self.req("POST", "/api/evalcloud", {"action": "open", "eval_id": eid, "opens_at": now + 5 * H, "closes_at": now + 6 * H})
            self.assertEqual(st, 200)
            self.assertTrue(r["opens_at"])
            self.assertEqual(r["status"], "draft")
            self.assertEqual(self.req("POST", "/api/evalcloud", {"action": "open", "eval_id": eid, "closes_at": now})[0], 400)
            st, r = self.req("POST", "/api/evalcloud", {"action": "unsched", "eval_id": eid})
            self.assertEqual(r["opens_at"], "")
            st, r = self.req("POST", "/api/evalcloud", {"action": "open", "eval_id": eid, "opens_at": None, "closes_at": now + 2 * H})
            self.assertEqual((st, r["status"], r["opens_at"]), (200, "open", ""))
            meta = fake.docs[f"evals/{eid}"]
            self.assertIn("closesAt", json.dumps(meta, default=str))
        finally:
            self.req("POST", "/api/evalcloud", {"action": "disconnect"})
            fake.close()


if __name__ == "__main__":
    unittest.main()
