"""수행평가 D4 자리표(desk/evalseats.py·desk/api/evalseats.py) 시험: 명렬 짝·자리표·시간 연장·제출 다시 열기·질문 더 주기·답 표.
가짜 Firebase(tests/fake_firebase.py)와 가짜 이름(김가온·이하늘)만 씀."""
import json
import time
import unittest

from desk import evalcloud as ec
from desk import evalseats, studentai
from tests import test_server
from tests.fake_firebase import FakeFirebase
from tests.test_collect import Env

SHEET = {"v": 1, "title": "에너지 평가", "ai": {"n": 3, "qMin": 0, "qMax": 100},
         "pages": [{"acts": [{"items": [
             {"id": "a1", "kind": "ai", "ask": "AI 에게 묻기", "goal": "장점 찾기"},
             {"id": "q1", "kind": "lines", "ask": "자기 말로 정리"},
             {"id": "c1", "kind": "choice", "ask": "고르기", "opts": ["가", "나", "다"]}]}]}]}


class ParseTests(unittest.TestCase):
    def test_parse_roster_shapes(self):
        rows = evalseats.parse_roster("번호\t이름\n1\t김가온\n2 이하늘\n3) 박나래\n\n나혼자\n1\t김가온\n")
        self.assertEqual(rows, [{"no": 1, "name": "김가온"}, {"no": 2, "name": "이하늘"}, {"no": 3, "name": "박나래"}, {"no": None, "name": "나혼자"}])
        self.assertEqual(evalseats.label_of(rows[0]), "1 김가온")
        self.assertEqual(evalseats.label_of(rows[3]), "나혼자")

    def test_answer_text(self):
        it = {"kind": "choice", "opts": ["가", "나"]}
        self.assertEqual(evalseats.answer_text(it, json.dumps([1])), "나")
        sc = {"kind": "scale", "rows": ["이해", "참여"], "lv": ["아주 그렇다", "그렇다"]}
        self.assertEqual(evalseats.answer_text(sc, json.dumps([1, -1])), "이해: 그렇다")
        self.assertEqual(evalseats.answer_text({"kind": "ai"}, json.dumps({"log": [{"r": "me", "t": "질문1"}, {"r": "ai", "t": "답"}]})), "질문1")
        self.assertEqual(evalseats.answer_text({"kind": "lines"}, None), "")


class SeatsTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.fake = FakeFirebase()
        self.env.config.values.update(self.fake.config_values())
        self.cloud = ec.EvalCloud(self.env.db, self.env.config)
        self.cloud.sign_in("t@school.kr", "pw-123456", create=True)
        self.ans = studentai.Answerer(self.env.db, self.env.config, self.cloud, ask=lambda p: "힌트")
        self.seats = evalseats.Seats(self.env.db, self.cloud, self.ans)
        r = self.cloud.publish("에너지 평가", SHEET, count=1)
        self.eid = r["eval_id"]
        evalseats._last_refresh.clear()

    def tearDown(self):
        self.ans.stop()
        self.fake.close()
        self.env.close()

    def publish_more(self, n):
        self.cloud.publish("에너지 평가", SHEET, count=n, eval_id=self.eid)

    def test_roster_makes_more_codes_and_keeps_pairs(self):
        m = self.seats.set_roster(self.eid, [{"no": 1, "name": "김가온"}, {"no": 2, "name": "이하늘"}], self.publish_more)
        self.assertEqual([s["label"] for s in m["seats"]], ["1 김가온", "2 이하늘"])   # 자리 1개 → 하나 더 만듦
        self.assertEqual([s["serial"] for s in m["seats"]], [1, 2])
        codes = {s["label"]: s["code"] for s in m["seats"]}
        # 순서를 바꿔 다시 넣어도 같은 이름은 같은 코드
        m = self.seats.set_roster(self.eid, [{"no": 2, "name": "이하늘"}, {"no": 1, "name": "김가온"}], self.publish_more)
        self.assertEqual({s["label"]: s["code"] for s in m["seats"]}, codes)
        # 이름은 클라우드에 없음
        self.assertNotIn("김가온", json.dumps(self.fake.docs, ensure_ascii=False))
        self.seats.clear_roster(self.eid)
        self.assertEqual([s["label"] for s in self.seats.seat_map(self.eid, refresh=False)["seats"]], ["", ""])
        with self.assertRaises(ec.EvalCloudError):
            self.seats.set_roster(self.eid, [], self.publish_more)

    def test_seat_map_reads_cloud_counts_questions_and_checks(self):
        m = self.seats.set_roster(self.eid, [{"no": 1, "name": "김가온"}], self.publish_more)
        code = m["seats"][0]["code"]
        self.cloud.set_status(self.eid, "open", 1)
        key = f"evals/{self.eid}/seats/{code}"
        self.fake.docs[key].update({k: ec.enc(v) for k, v in {"uid": "dev1", "status": "writing", "done": 1, "total": 3,
                                                               "trace": {"away": 4, "awayMs": 9000, "pa": 1, "big": 0}}.items()})
        with self.env.db.lock:
            self.env.db.execute("INSERT INTO eval_question (eval_id, code, item, n, text, st) VALUES (?,?,?,?,?,?)", (self.eid, code, "a1", 2, "질문", "answered"))
            self.env.db.conn.commit()
        m = self.seats.seat_map(self.eid)
        s = m["seats"][0]
        self.assertTrue(m["refreshed"])
        self.assertEqual((s["status"], s["entered"], s["done"], s["asked"], s["limit"]), ("writing", True, 1, 2, 3))
        self.assertEqual(s["checks"], ["화면 벗어남 4번", "붙여넣기 시도 1번"])
        self.assertNotIn("uid", s)
        self.assertIn("waiting", m["ai"])
        self.assertFalse(self.seats.seat_map(self.eid)["refreshed"])     # 20초 안에는 클라우드를 다시 읽지 않음

    def test_seat_log_shows_questions_and_answers(self):
        """12-10 가상 교사 정-사: 학생 카드를 누르면 그 학생의 AI 질문·답과 받아 온 답."""
        code = self.seats.set_roster(self.eid, [{"no": 1, "name": "김가온"}], self.publish_more)["seats"][0]["code"]
        with self.env.db.lock:
            self.env.db.execute("INSERT INTO eval_question (eval_id, code, item, n, text, st, answer) VALUES (?,?,?,?,?,?,?)",
                                (self.eid, code, "a1", 1, "정답 알려줘", "answered", "순서를 먼저 생각해 봐요"))
            self.env.db.execute("INSERT INTO eval_answer (eval_id, code, item, t) VALUES (?,?,?,?)", (self.eid, code, "q1", json.dumps("열이 전달됨")))
            self.env.db.conn.commit()
        log = self.seats.seat_log(self.eid, code.lower())
        self.assertEqual(log["questions"], [{"n": 1, "item": "AI 에게 묻기", "text": "정답 알려줘", "st": "answered", "answer": "순서를 먼저 생각해 봐요", "at": ""}])
        self.assertEqual(log["answers"], [{"item": "자기 말로 정리", "text": "열이 전달됨"}])
        with self.assertRaises(ec.EvalCloudError):
            self.seats.seat_log(self.eid, "NOPE00")

    def test_extend_reopen_and_more_questions(self):
        code = self.seats.set_roster(self.eid, [{"no": 1, "name": "김가온"}], self.publish_more)["seats"][0]["code"]
        self.seats.extend(self.eid, 30)                                  # 닫혀 있던(준비 중) 평가 → 지금부터 30분 열림
        meta = ec.dec_fields(self.fake.docs[f"evals/{self.eid}"])
        self.assertEqual(meta["status"], "open")
        self.assertAlmostEqual(meta["closesAt"] / 1000, time.time() + 1800, delta=20)
        self.seats.extend(self.eid, 10)                                  # 열려 있으면 마감 시각에서 늘림
        self.assertAlmostEqual(ec.dec_fields(self.fake.docs[f"evals/{self.eid}"])["closesAt"] / 1000, time.time() + 2400, delta=20)
        with self.assertRaises(ec.EvalCloudError):
            self.seats.extend(self.eid, 0)

        key = f"evals/{self.eid}/seats/{code}"
        self.fake.docs[key].update({k: ec.enc(v) for k, v in {"status": "submitted", "submittedAt": ec.Ts(1764900000000)}.items()})
        self.seats.reopen(self.eid, code)
        d = ec.dec_fields(self.fake.docs[key])
        self.assertEqual((d["status"], d["submittedAt"]), ("writing", None))
        with self.assertRaises(ec.EvalCloudError):
            self.seats.reopen(self.eid, "NOPE99")

        self.assertEqual(self.seats.give_questions(self.eid, code, 2), {"code": code, "extra": 2})
        self.assertEqual(ec.dec_fields(self.fake.docs[key])["aiExtra"], 2)
        self.assertEqual(self.seats.seat_map(self.eid, refresh=False)["seats"][0]["limit"], 5)
        self.assertEqual(self.seats.give_questions(self.eid, None, 2), {"n": 5})   # 모두: 평가 ai.n 3 → 5
        self.assertEqual(ec.dec_fields(self.fake.docs[f"evals/{self.eid}"])["ai"]["n"], 5)
        self.assertEqual(json.loads(ec.dec_fields(self.fake.docs[f"evals/{self.eid}/pub/sheet"])["json"])["ai"]["n"], 5)
        with self.assertRaises(ec.EvalCloudError):
            self.seats.give_questions(self.eid, code, 99)

    def test_answers_table(self):
        code = self.seats.set_roster(self.eid, [{"no": 1, "name": "김가온"}], self.publish_more)["seats"][0]["code"]
        with self.env.db.lock:
            for item, t in (("q1", json.dumps("재생에너지는 깨끗해요")), ("c1", json.dumps([2]))):
                self.env.db.execute("INSERT INTO eval_answer (eval_id, code, item, t) VALUES (?,?,?,?)", (self.eid, code, item, t))
            self.env.db.conn.commit()
        t = self.seats.answers_table(self.eid)
        self.assertEqual(t["heads"][:5], ["일련번호", "학생", "인증코드", "상태", "제출 시각"])
        row = t["rows"][0]
        self.assertEqual(row[:3], [1, "1 김가온", code])
        self.assertIn("재생에너지는 깨끗해요", row)
        self.assertIn("다", row)

    def test_purge_daily_once_a_day(self):
        self.assertEqual(self.ans.purge_daily(now=1_000_000), 0)
        self.assertIsNone(self.ans.purge_daily(now=1_000_100))        # 하루 안에는 다시 안 함
        self.assertEqual(self.ans.purge_daily(now=1_000_000 + 86400), 0)


class ApiTests(test_server.ServerTests):
    def test_roster_seatmap_and_actions(self):
        fake = FakeFirebase()
        try:
            self.env.config.values.update(fake.config_values())
            self.req("POST", "/api/evalcloud", {"action": "create", "email": "a@b.kr", "password": "pw-123456"})
            st, d = self.req("POST", "/api/evalwb", {"title": "에너지"})
            did = d["id"]
            self.req("PUT", f"/api/evalwb/{did}", {"sheet": SHEET})
            self.assertEqual(self.req("GET", f"/api/evalwb/{did}/seatmap")[0], 400)     # 올리기 전
            self.req("POST", f"/api/evalwb/{did}/publish", {"count": 1})
            st, m = self.req("POST", f"/api/evalwb/{did}/roster", {"text": "1\t김가온\n2\t이하늘"})
            self.assertEqual(st, 200)
            self.assertEqual([s["label"] for s in m["seats"]], ["1 김가온", "2 이하늘"])
            code = m["seats"][1]["code"]
            st, d = self.req("GET", f"/api/evalwb/{did}")
            self.assertEqual(d["seats"][0]["label"], "1 김가온")
            st, m = self.req("GET", f"/api/evalwb/{did}/seatmap?refresh=0")
            self.assertEqual((st, m["has_ai"], m["seats"][0]["limit"]), (200, True, 3))
            st, m = self.req("POST", f"/api/evalwb/{did}/seat", {"action": "more", "code": code, "k": 2})
            self.assertEqual((st, m["seats"][1]["limit"]), (200, 5))
            self.assertEqual(self.req("POST", f"/api/evalwb/{did}/seat", {"action": "hack", "code": code})[0], 400)
            st, m = self.req("POST", f"/api/evalwb/{did}/class", {"action": "extend", "minutes": 10})
            self.assertEqual((st, m["status"]), (200, "open"))
            st, m = self.req("POST", f"/api/evalwb/{did}/class", {"action": "more", "k": 1})
            self.assertEqual(st, 200)
            self.assertEqual(self.req("GET", f"/api/evalwb/{did}")[1]["sheet"]["ai"]["n"], 4)   # 만드는 중 평가에도 적힘
            st, m = self.req("POST", f"/api/evalwb/{did}/class", {"action": "pull"})
            self.assertEqual((st, "pulled" in m), (200, True))
            st, t = self.req("GET", f"/api/evalwb/{did}/answers")
            self.assertEqual((st, len(t["rows"])), (200, 2))
            st, m = self.req("POST", f"/api/evalwb/{did}/class", {"action": "close"})
            self.assertEqual(m["status"], "closed")
            # 로그에 학생 이름이 남지 않음
            logs = json.dumps(self.app.db.query("SELECT message FROM logs"), ensure_ascii=False)
            self.assertIn("명렬 2명", logs)
            self.assertNotIn("김가온", logs)
            self.assertEqual(self.req("GET", f"/api/evalwb/{did}/seatmap", token=False)[0], 401)
        finally:
            self.req("POST", "/api/evalcloud", {"action": "disconnect"})
            fake.close()


for _name in [n for n in dir(test_server.ServerTests) if n.startswith("test_")]:
    if getattr(ApiTests, _name) is getattr(test_server.ServerTests, _name):
        setattr(ApiTests, _name, None)

if __name__ == "__main__":
    unittest.main()
