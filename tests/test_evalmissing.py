"""미제출 명단(2026-12-28, desk/evalmissing.py): 제출 안 함·작성 안 함을 반마다. 가짜 Firebase·가짜 이름만."""
import json

from desk import evalcloud as ec
from desk import evaldash, evalplan, evalselfseat, examstore
from tests import test_server
from tests.fake_firebase import FakeFirebase

WHEN = {"timestampValue": "2026-12-20T01:00:00Z"}


class MissingTests(test_server.ServerTests):
    def setUp(self):
        super().setUp()
        self.fake = FakeFirebase()
        self.addCleanup(self.fake.close)
        self.env.config.values.update(self.fake.config_values())
        self.ok("POST", "/api/evalcloud", {"action": "create", "email": "a@b.kr", "password": "pw-123456"})
        self.ok("POST", "/api/roster", {"text": "10101\t김가온\n10102\t이하늘\n10103\t박나래\n10104\t최다솜\n10105\t정라온\n10201\t한마루"})

    def ok(self, method, path, body=None):
        st, r = self.req(method, path, body)
        self.assertEqual(st, 200, r)
        return r

    def seat(self, eid, code, status, text=None, done=0, **more):
        """학생 기기가 한 일을 클라우드에 적음."""
        rel = f"evals/{eid}/seats/{code}"
        self.fake.docs.setdefault(rel, {}).update({"uid": ec.enc("u" + code), "status": ec.enc(status), "done": ec.enc(done), "total": ec.enc(5), "savedAt": WHEN,
                                                   **({"submittedAt": WHEN} if status == "submitted" else {}), **{k: ec.enc(v) for k, v in more.items()}})
        if text is not None:
            self.fake.docs[f"{rel}/ans/s1"] = {"t": ec.enc(json.dumps(text, ensure_ascii=False)), "at": WHEN}

    def people(self, c):
        return {s["name"]: (s["state"], s["note"]) for s in c["students"]}

    def test_self_eval_common_qr(self):
        did = self.ok("POST", "/api/evalwb", {"mode": "self"})["id"]
        a = self.ok("POST", f"/api/evalwb/{did}/publish", {"count": 5, "class_name": "1-1"})["eval_id"]
        r = self.ok("GET", f"/api/evalmissing?draft={did}&fresh=1")
        self.assertEqual([(c["cls"], c["state"], c["students"]) for c in r["classes"]], [("1-1", "draft", [])])   # 안 연 반은 안 냈다고 하지 않음
        b = self.ok("POST", f"/api/evalwb/{did}/classes", {"action": "add", "names": ["1-2"]})["classes"][-1]["eval_id"]
        for e in (a, b):
            self.ok("POST", "/api/evalcloud", {"action": "open", "eval_id": e, "hours": 1})

        def me(eid, code, sid, name, status, text=None, done=0):
            self.seat(eid, code, status, text, done, sid=sid, nh=evalselfseat.name_hash(eid, sid, name))
        me(a, "AAAAAAAAAAAAA1", "10101", "김가온", "submitted", "다 썼다", 1)
        me(a, "AAAAAAAAAAAAA2", "10102", "이하늘", "writing", "쓰다 맒")           # 최소 글자 수를 못 채워 done 은 0
        me(a, "AAAAAAAAAAAAA3", "10103", "박나래", "in")
        me(a, "AAAAAAAAAAAAA4", "10104", "최다솔", "submitted", "이름을 틀리게 씀", 1)
        me(a, "AAAAAAAAAAAAA5", "10201", "한마루", "submitted", "다른 반 QR 로 냄", 1)
        r = self.ok("GET", f"/api/evalmissing?draft={did}&fresh=1")
        self.assertTrue(r["fresh"])
        c1, c2 = r["classes"]
        self.assertEqual((c1["cls"], c1["state"], c1["total"], c1["sent"]), ("1-1", "open", 5, 1))
        self.assertEqual(self.people(c1), {"이하늘": ("unsent", ""), "박나래": ("blank", "들어왔지만 안 씀"),
                                           "최다솜": ("blank", "같은 학번에 이름이 다른 답이 있어요"), "정라온": ("blank", "")})
        self.assertEqual(c1["odd"], ["10104 (이름이 명렬과 달라요)"])
        self.assertEqual((c2["cls"], c2["sent"], c2["students"]), ("1-2", 1, []))
        logs = json.dumps([dict(x) for x in self.app.db.query("SELECT * FROM logs")], ensure_ascii=False)
        self.assertNotIn("이하늘", logs)

    def perf(self):
        db = self.app.db
        sid = evalplan.save_subject(db, None, {"name": "물리학", "grade": "1학년", "classes": "1반"})["id"]
        plan = evalplan.get_plan(db, sid, 2026, 2)["id"]
        evalplan.add_area(db, plan, {"kind": "perf", "label": "수행 A", "title": "탐구 보고서", "ratio": 20})
        return evalplan.areas(db, plan)[0]["id"]

    def test_tablet_eval_with_absence_marks(self):
        area = self.perf()
        d = self.ok("POST", "/api/evalwb", {"mode": "self"})
        d["sheet"]["mode"] = "tablet"
        did = d["id"]
        self.ok("PUT", f"/api/evalwb/{did}", {"sheet": d["sheet"]})
        self.ok("PUT", f"/api/evalwb/{did}/link", {"area_id": area})
        e = self.ok("POST", f"/api/evalwb/{did}/publish", {"count": 5, "class_name": "1-1"})["eval_id"]
        self.ok("POST", "/api/evalcloud", {"action": "open", "eval_id": e, "hours": 1})
        code = {s["label"][2:]: s["code"] for s in self.app.db.query("SELECT code, label FROM eval_seat WHERE eval_id = ? AND label IS NOT NULL", (e,))}
        self.assertEqual(len(code), 5)
        self.seat(e, code["김가온"], "submitted", "답", 1)
        self.seat(e, code["이하늘"], "writing", "쓰는 중", 1)
        self.seat(e, code["박나래"], "submitted", "", 0)
        self.ok("POST", "/api/evalcloud", {"action": "close", "eval_id": e})
        evaldash.set_absence(self.app.db, area, f"t:{e}:{code['최다솜']}", "1-1", 4, "재응시", "2027-01-05")
        for q in (f"draft={did}", f"area={area}"):
            r = self.ok("GET", f"/api/evalmissing?{q}&fresh=1")
            self.assertEqual((r["kind"], len(r["classes"]), r["classes"][0]["sent"]), ("tablet", 1, 1))
            self.assertEqual(self.people(r["classes"][0]), {"이하늘": ("unsent", ""), "박나래": ("blank", "빈 채로 제출함"),
                                                            "최다솜": ("blank", "재응시 1/5"), "정라온": ("blank", "결시 확인 전")})
        self.fake.close()   # 인터넷이 끊겨도 받아 둔 기록으로 보이고 못 받은 반을 알림
        r = self.ok("GET", f"/api/evalmissing?draft={did}&fresh=1")
        self.assertEqual((r["classes"][0]["failed"], len(r["classes"][0]["students"])), (True, 4))

    def test_paper_eval_uses_grading_records(self):
        area = self.perf()
        page = lambda no, **k: {"pid": f"p{no}", "cls": "1-1", "stu": {"id": f"101{no:02d}", "name": f"가짜{no}"}, "res": {"q1": {"score": 3}}, **k}   # noqa: E731
        examstore.apply(self.app.db, self.app.config.data_dir, "essay-grader-ws", "k",
                        [{"op": "put", "key": "S:w1", "value": {"qs": [{"id": "q1"}], "pages": [page(1), page(2, absent=True, res={}), page(3), page(4)]}}])
        evaldash.link(self.app.db, area, "w1")
        r = self.ok("GET", f"/api/evalmissing?area={area}")
        self.assertEqual((r["kind"], r["classes"][0]["total"], r["classes"][0]["sent"]), ("paper", 5, 3))
        self.assertEqual(self.people(r["classes"][0]), {"가짜2": ("paper", "결시"), "정라온": ("paper", "답안지 없음")})

    def test_bad_request(self):
        self.assertEqual(self.req("GET", "/api/evalmissing")[0], 400)
        self.assertEqual(self.req("GET", "/api/evalmissing?draft=999")[0], 400)
        self.assertEqual(self.req("GET", "/api/evalmissing?area=999")[0], 400)
