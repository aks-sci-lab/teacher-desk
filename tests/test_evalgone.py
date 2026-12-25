"""클라우드에서 지운 평가도 받은 답이 있으면 그대로 보임(2026-12-25, desk/evalgone.py). 가짜 Firebase·가짜 이름만.

마감 반년 뒤 저절로 지워진 평가가 평가 브리핑·반 칩·자리표·모아 보기에서 사라져, 4월 평가가 이듬해 2월에 없던 것처럼 보이던 고장."""

import json
import unittest
from datetime import date

from desk import evalcloud as ec
from desk import evaldash, evalplan
from tests import test_server
from tests.fake_firebase import FakeFirebase


class GoneTests(test_server.ServerTests):
    def setUp(self):
        super().setUp()
        self.fake = FakeFirebase()
        self.addCleanup(self.fake.close)
        self.env.config.values.update(self.fake.config_values())
        self.cloud("create", email="a@b.kr", password="pw-123456")
        db = self.app.db
        self.sid = evalplan.save_subject(db, None, {"name": "물리학", "grade": "1학년", "classes": "1~2반"})["id"]
        plan = evalplan.get_plan(db, self.sid, 2026, 1)["id"]
        evalplan.add_area(db, plan, {"kind": "perf", "label": "수행 A", "title": "탐구 보고서", "ratio": 20})
        self.area = evalplan.areas(db, plan)[0]["id"]
        d = self.req("POST", "/api/evalwb", {"mode": "self"})[1]
        d["sheet"]["mode"] = "tablet"
        self.did = d["id"]
        self.req("PUT", f"/api/evalwb/{self.did}", {"sheet": d["sheet"]})
        self.req("PUT", f"/api/evalwb/{self.did}/link", {"area_id": self.area})
        self.a = self.wb("publish", count=2, class_name="1-1")["eval_id"]
        self.wb("classes", action="add", names=["1-2"], count=2)
        self.b = self.get()["eval_id"]

    def cloud(self, action, ok=200, **kw):
        st, r = self.req("POST", "/api/evalcloud", {"action": action, **kw})
        self.assertEqual(st, ok, r)
        return r

    def wb(self, path, ok=200, **body):
        st, r = self.req("POST", f"/api/evalwb/{self.did}/{path}", body)
        self.assertEqual(st, ok, r)
        return r

    def get(self, path=""):
        st, r = self.req("GET", f"/api/evalwb/{self.did}{path}")
        self.assertEqual(st, 200, r)
        return r

    def answered(self, eid):
        """이 반 첫 자리의 학생이 클라우드에 답을 내고, 데스크가 받아 둠."""
        code = self.app.db.one("SELECT code FROM eval_seat WHERE eval_id = ? ORDER BY rowid", (eid,))["code"]
        self.app.db.execute("UPDATE eval_seat SET label = '1 김가온', serial = 1 WHERE eval_id = ? AND code = ?", (eid, code))
        when = {"timestampValue": "2026-04-10T01:00:00Z"}
        self.fake.docs[f"evals/{eid}/seats/{code}"].update(uid=ec.enc("u1"), status=ec.enc("submitted"), done=ec.enc(1), total=ec.enc(5), savedAt=when, submittedAt=when)
        self.fake.docs[f"evals/{eid}/seats/{code}/ans/s2"] = {"t": ec.enc(json.dumps("그래프를 그렸다", ensure_ascii=False)), "at": when}
        self.cloud("pull", eval_id=eid)
        return code

    def finish(self, eid):
        self.cloud("open", eval_id=eid, hours=1)
        self.cloud("close", eval_id=eid)

    def test_answers_stay_visible_after_cloud_delete(self):
        for eid in (self.a, self.b):
            self.finish(eid)
            self.answered(eid)
        steps = lambda: {s["id"]: (s["state"], s["text"]) for s in self.get()["stages"]["steps"]}   # noqa: E731
        board = lambda: [(r["cls"], r["state"], r["count"], r["total"]) for r in   # noqa: E731
                         evaldash.board(self.app.db, 2026, 1, today=date(2026, 12, 25))["cards"][0]["rows"]]
        before, cards = steps(), board()
        self.assertEqual(before["run"], ("done", "2/2반 끝"))
        for eid in (self.a, self.b):
            self.cloud("delete", eval_id=eid)
        self.assertEqual([k for k in self.fake.docs if k.split("/")[1:2] in ([self.a], [self.b])], [])
        self.assertEqual((steps(), board()), (before, cards))            # 단계 막대·평가 브리핑이 지우기 전과 같음
        d = self.get()
        self.assertEqual((d["cloud_eval"]["status"], [(c["name"], c["status"], c["submitted"]) for c in d["classes"]]),
                         ("gone", [("1-1", "gone", 1), ("1-2", "gone", 1)]))
        m = self.get("/seatmap")
        self.assertEqual((m["status"], m["refreshed"], m["seats"][0]["label"]), ("gone", False, "1 김가온"))
        self.assertEqual(self.get(f"/seatlog?code={m['seats'][0]['code']}")["answers"][0]["text"], "그래프를 그렸다")
        self.assertEqual(self.get("/selfview")["students"][0]["answers"]["s2"], "그래프를 그렸다")
        self.assertEqual(self.get("/answers")["rows"][0][1], "1 김가온")
        up = {e["eval_id"] for e in self.req("GET", "/api/evalcloud")[1]["evals"]}
        self.assertFalse(up & {self.a, self.b})                          # 설정의 '올린 평가'에는 없음

    def test_gone_class_is_read_only_and_never_written_to_cloud(self):
        self.finish(self.a)
        code = self.answered(self.a)
        self.cloud("delete", eval_id=self.a)
        self.wb("classes", action="pick", eval_id=self.a)
        for path, body in (("publish", {"count": 0}), ("class", {"action": "pull"}), ("class", {"action": "extend", "minutes": 5}), ("class", {"action": "close"}),
                           ("seat", {"action": "reopen", "code": code}), ("seat", {"action": "release", "code": code}), ("roster", {"clear": True}),
                           ("roster", {"text": "1 이하늘"})):
            self.assertIn("클라우드에서 지운 평가", self.wb(path, 400, **body)["error"], path)
        self.cloud("open", 400, eval_id=self.a, hours=1)
        self.wb("classes", action="pick", eval_id=self.b)
        self.wb("publish", count=0)                                       # 다른 반의 '고친 문항 다시 올리기'가 지운 반을 되살리지 않음
        self.wb("classes", action="tidy")
        self.wb("classes", action="refill")
        self.assertEqual([k for k in self.fake.docs if k.startswith(f"evals/{self.a}")], [])
        self.assertEqual(self.get("/seatlog?code=" + self.app.db.one("SELECT code FROM eval_seat WHERE eval_id = ?", (self.b,))["code"])["answers"], [])
        r = self.wb("classes", action="add", names=["1-1"], count=2)      # 같은 반으로 다시 할 수 있음
        self.assertEqual([(c["name"], c["status"]) for c in r["classes"]], [("1-1", "gone"), ("1-2", "draft"), ("1-1", "draft")])
        self.cloud("disconnect")
        r = self.wb("classes", action="remove", eval_id=self.a)           # 지운 반은 인터넷 없이도 이 PC 에서 치움
        self.assertEqual([(c["name"], c["status"]) for c in r["classes"]], [("1-2", "draft"), ("1-1", "draft")])

    def test_deleted_without_answers_starts_over(self):
        self.cloud("delete", eval_id=self.b)                              # 보던 반이 답 없이 지워짐 → 남은 반으로
        d = self.get()
        self.assertEqual((d["eval_id"], [c["name"] for c in d["classes"]]), (self.a, ["1-1"]))
        self.cloud("delete", eval_id=self.a)
        self.assertIsNone(self.get()["cloud_eval"])
        r = self.wb("publish", count=2, class_name="1-1")                 # 옛 번호가 아니라 새로 올림(옛 인증코드는 클라우드에 없음)
        self.assertNotIn(r["eval_id"], (self.a, self.b))
        self.assertEqual(len(r["codes"]), 2)
        self.assertEqual([(c["name"], c["status"], c["seats"]) for c in self.get()["classes"]], [("1-1", "draft", 2)])


if __name__ == "__main__":
    unittest.main()
