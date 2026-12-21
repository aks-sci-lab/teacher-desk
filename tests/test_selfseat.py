"""설문 공통 QR(학번·이름으로 들어가기, desk/evalselfseat.py, 2026-12-16 선생님 "설문에서 일련번호 없애고 큐알코드 하나만으로").
가짜 이름만(김가온·이하늘·박나래), 가짜 Firebase. 클라우드에는 학번·이름 지문만, 이름은 이 PC 에서만 붙는지 본다."""
import json
import unittest

from desk import evalcloud, evalselfseat
from tests import test_server
from tests.fake_firebase import FakeFirebase


class HashTests(unittest.TestCase):
    def test_same_as_student_page(self):
        # 학생 페이지(pass/eval/js/cloud/selfseat.js nameHash)와 같은 값 — tests/selfseat.test.mjs 에도 같은 줄
        self.assertEqual(evalselfseat.name_hash("abcdefghij0123456789", "10101", "김 가온"), "b77833a7ac2c")
        self.assertEqual(evalselfseat.class_key("21003"), "2-10")
        self.assertEqual(evalselfseat.who_key("abcdefghij0123456789", "10101", "김가온"), "80bd8d19d1327e8b9d45566d")

    def test_entry_meta_routes_only_grade_class_names(self):
        m = evalselfseat.entry_meta([{"eval_id": "a" * 20, "name": "1학년 3반"}, {"eval_id": "b" * 20, "name": "물리A"},
                                     {"eval_id": "c" * 20, "name": "1-3"}])
        self.assertEqual(m, {"open": True, "route": {"1-3": "a" * 20}})   # 선택 과목 반·겹친 이름은 길에 안 넣음


class ApiTests(test_server.ServerTests):
    def seat(self, fake, eid, code, sid, name):
        fake.docs[f"evals/{eid}/seats/{code}"] = {
            "uid": {"stringValue": "u" + code}, "status": {"stringValue": "submitted"},
            "sid": {"stringValue": sid}, "nh": {"stringValue": evalselfseat.name_hash(eid, sid, name)}}

    def meta(self, fake, eid):
        return evalcloud.dec_fields(fake.docs[f"evals/{eid}"])

    def test_survey_common_qr(self):
        st, d = self.req("POST", "/api/evalwb", {"mode": "self"})
        did = d["id"]
        self.req("POST", "/api/roster", {"text": "10101\t김가온\n10102\t이하늘\n10201\t박나래"})
        fake = FakeFirebase()
        try:
            self.env.config.values.update(fake.config_values())
            self.req("POST", "/api/evalcloud", {"action": "create", "email": "a@b.kr", "password": "pw-123456"})
            st, r = self.req("POST", f"/api/evalwb/{did}/publish", {"count": 35, "class_name": "1학년 1반"})
            self.assertEqual((st, r["codes"]), (200, []))   # 설문은 인증코드를 만들지 않음
            first = r["eval_id"]
            self.assertEqual(self.meta(fake, first)["route"], {"1-1": first})
            self.assertTrue(self.meta(fake, first)["open"])
            # 명렬 맞춰 보기(2026-12-16 "학번 이름 확인해서 다르면 바로 입력하라고"): 명렬 학생 지문 문서만, 이름은 없음
            who = sorted(k.rsplit("/", 1)[1] for k in fake.docs if k.startswith(f"evals/{first}/who/"))
            self.assertEqual(who, sorted(evalselfseat.who_key(first, sid, n) for sid, n in (("10101", "김가온"), ("10102", "이하늘"))))
            self.assertTrue(self.meta(fake, first)["check"])
            st, r = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "add", "names": ["1-2"], "count": 30})
            self.assertEqual(st, 200)
            second = r["classes"][-1]["eval_id"]
            self.assertEqual(r["classes"][-1]["seats"], 0)
            for eid in (first, second):   # 어느 반 QR 로 들어와도 학번의 반으로
                self.assertEqual(self.meta(fake, eid)["route"], {"1-1": first, "1-2": second})
            # 명렬을 바꾸면 지문 문서도 바뀜(빠진 학생 지움)
            self.req("POST", "/api/roster", {"text": "10101\t김가온\n10201\t박나래"})
            self.req("POST", f"/api/evalwb/{did}/classes", {"action": "refill"})
            self.assertEqual([k.rsplit("/", 1)[1] for k in fake.docs if k.startswith(f"evals/{first}/who/")], [evalselfseat.who_key(first, "10101", "김가온")])
            self.req("POST", "/api/roster", {"text": "10101\t김가온\n10102\t이하늘\n10201\t박나래"})
            self.req("POST", f"/api/evalwb/{did}/classes", {"action": "refill"})
            st, g = self.req("GET", f"/api/evalwb/{did}")
            self.assertEqual([c["expected"] for c in g["classes"]], [2, 1])   # 칩의 '/N' 은 명렬 학생 수
            self.assertTrue(g["common_url"].endswith("#" + first))   # 모든 반 같은 QR·주소(맨 처음 반)
            self.req("POST", f"/api/evalwb/{did}/classes", {"action": "pick", "eval_id": second})
            self.assertTrue(self.req("GET", f"/api/evalwb/{did}")[1]["common_url"].endswith("#" + first))   # 반을 바꿔도 같음
            # 학생 기기가 만든 자리(학번·이름 지문만) — 맞음·이름 다름·명렬에 없음·두 번·다른 반
            self.seat(fake, first, "AAAAAAAAAAAAA1", "10101", "김가온")
            self.seat(fake, first, "AAAAAAAAAAAAA2", "10102", "이하늘아님")
            self.seat(fake, first, "AAAAAAAAAAAAA3", "10199", "아무개")
            self.seat(fake, first, "AAAAAAAAAAAAA4", "10101", "김 가온")
            self.seat(fake, first, "AAAAAAAAAAAAA5", "10201", "박나래")
            self.assertNotIn("김가온", json.dumps(fake.docs, ensure_ascii=False))   # 클라우드에는 이름이 없음
            st, r = self.req("POST", "/api/evalcloud", {"action": "pull", "eval_id": first})
            self.assertEqual(st, 200)
            labels = {x["code"]: x["label"] for x in self.app.db.query("SELECT code, label FROM eval_seat WHERE eval_id = ?", (first,))}
            self.assertEqual(labels["AAAAAAAAAAAAA1"], "1 김가온")
            self.assertEqual(labels["AAAAAAAAAAAAA4"], "1 김가온 (두 번 냄)")
            self.assertEqual(labels["AAAAAAAAAAAAA2"], "10102 (이름이 명렬과 달라요)")
            self.assertEqual(labels["AAAAAAAAAAAAA3"], "10199 (명렬에 없음)")
            self.assertEqual(labels["AAAAAAAAAAAAA5"], "1 박나래 · 1-2 반")
            from desk import evalseats
            order = [s["label"] for s in evalseats.Seats(self.app.db, self.app.evalcloud).seat_map(first, refresh=False)["seats"]]
            self.assertEqual(order[0], "1 김가온")   # 명렬 번호 차례, 확인할 학생은 뒤로
            self.assertEqual(order[-1], "1 김가온 (두 번 냄)")
            logs = json.dumps([dict(x) for x in self.app.db.query("SELECT * FROM logs")], ensure_ascii=False)
            self.assertNotIn("김가온", logs)
            # 학급 명렬 바로 보기(2026-12-16 "설문에서도 학급 명렬 바로 불러오는 기능"): 반을 고르면 그 반 명렬 학생과 들어왔는지
            self.req("POST", f"/api/evalwb/{did}/classes", {"action": "pick", "eval_id": first})
            board = self.req("GET", f"/api/evalwb/{did}")[1]["class_roster"]
            self.assertEqual([(b["no"], b["name"], b["status"]) for b in board], [(1, "김가온", "submitted"), (2, "이하늘", "none")])
            self.req("POST", f"/api/evalwb/{did}/classes", {"action": "pick", "eval_id": second})
            board = self.req("GET", f"/api/evalwb/{did}")[1]["class_roster"]
            self.assertEqual([(b["name"], b["status"]) for b in board], [("박나래", "none")])   # 1-1 QR 로 들어온 박나래는 1-1 쪽에 '다른 반'
            # 반을 지우면 남은 반의 길도 바뀜, 이 PC 의 학번 기록도 지움
            st, r = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "remove", "eval_id": first})
            self.assertEqual(st, 200)
            self.assertEqual(self.meta(fake, second)["route"], {"1-2": second})
            self.assertIsNone(self.app.db.one("SELECT 1 FROM eval_selfseat WHERE eval_id = ?", (first,)))
            # 다시 채우기·정리는 설문에 자리를 만들지 않음
            st, r = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "refill"})
            self.assertEqual((st, r["filled"]), (200, 0))
            self.assertEqual(self.app.db.one("SELECT COUNT(*) AS n FROM eval_seat WHERE eval_id = ?", (second,))["n"], 0)
        finally:
            self.req("POST", "/api/evalcloud", {"action": "disconnect"})
            fake.close()

    def test_old_rules_say_republish(self):
        """옛 규칙(v3)이면 설문을 올리지 않고 '규칙 다시 게시'를 알림(2026-12-16 선생님 "인증코드를 입력하라고 그래")."""
        st, d = self.req("POST", "/api/evalwb", {"mode": "self"})
        did = d["id"]
        fake = FakeFirebase()
        try:
            self.env.config.values.update(fake.config_values())
            self.req("POST", "/api/evalcloud", {"action": "create", "email": "a@b.kr", "password": "pw-123456"})
            ec = self.app.evalcloud
            ec.rules_ok = lambda: False
            st, r = self.req("POST", f"/api/evalwb/{did}/publish", {"class_name": "1-1"})
            self.assertEqual(st, 400)
            self.assertIn("규칙을 새 판(v4)", r["error"])
            self.assertFalse(any(k.startswith("evals/") for k in fake.docs))   # 아무것도 올리지 않음
            # 규칙 확인을 못 한 채(None) 올렸는데 클라우드가 막으면 같은 안내
            ec.rules_ok = lambda: None
            def deny(rel):
                raise evalcloud.EvalCloudError("막힘", "denied")
            ec.list = deny
            st, r = self.req("POST", f"/api/evalwb/{did}/publish", {"class_name": "1-1"})
            self.assertEqual(st, 400)
            self.assertIn("올렸지만 학번·이름 입장을 켜지 못했어요", r["error"])
            self.assertIn("[규칙 복사]", r["error"])
            del ec.list
            ec.rules_ok = lambda: False
            self.assertIs(self.req("GET", f"/api/evalwb/{did}")[1]["rules_ok"], False)   # 설문 카드에 알림
        finally:
            self.app.evalcloud.__dict__.pop("rules_ok", None)   # 같은 앱을 쓰는 다른 시험에 남지 않게
            self.app.evalcloud.__dict__.pop("list", None)
            self.req("POST", "/api/evalcloud", {"action": "disconnect"})
            fake.close()

    def test_refresh_inserts_new_self_seats(self):
        st, d = self.req("POST", "/api/evalwb", {"mode": "self"})
        did = d["id"]
        self.req("POST", "/api/roster", {"text": "10101\t김가온"})
        fake = FakeFirebase()
        try:
            self.env.config.values.update(fake.config_values())
            self.req("POST", "/api/evalcloud", {"action": "create", "email": "a@b.kr", "password": "pw-123456"})
            eid = self.req("POST", f"/api/evalwb/{did}/publish", {"class_name": "1-1"})[1]["eval_id"]
            self.seat(fake, eid, "BBBBBBBBBBBBB1", "10101", "김가온")
            from desk import evalseats
            self.assertTrue(evalseats.Seats(self.app.db, self.app.evalcloud).refresh(eid, force=True))
            row = self.app.db.one("SELECT label, status FROM eval_seat WHERE eval_id = ? AND code = 'BBBBBBBBBBBBB1'", (eid,))
            self.assertEqual((row["label"], row["status"]), ("1 김가온", "submitted"))
            # 공통 QR 전에 미리 만든 인증코드 자리(옛 명렬 이름)는 받은 답 표에 안 나옴(2026-12-21 선생님 화면)
            self.app.db.execute("INSERT INTO eval_seat (eval_id, code, status, label, serial) VALUES (?, 'OLDCD1', 'new', '1 이하늘', 1)", (eid,))
            st, v = self.req("GET", f"/api/evalwb/{did}/selfview")
            self.assertEqual((st, [x["code"] for x in v["students"]]), (200, ["BBBBBBBBBBBBB1"]))
            from desk import selfeval
            self.assertEqual(len(selfeval.view(self.app.db, eid)["students"]), 2)   # 인증코드 평가는 그대로 다 보임
        finally:
            self.req("POST", "/api/evalcloud", {"action": "disconnect"})
            fake.close()


if __name__ == "__main__":
    unittest.main()
