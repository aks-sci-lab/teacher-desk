"""설문 공통 QR(학번·이름으로 들어가기, desk/evalselfseat.py, 2026-12-16 선생님 "설문에서 일련번호 없애고 큐알코드 하나만으로").
가짜 이름만(김가온·이하늘·박나래), 가짜 Firebase. 클라우드에는 학번·이름 지문만, 이름은 이 PC 에서만 붙는지 본다."""
import json
import tempfile
import unittest
from pathlib import Path

from desk import evalcloud, evalexport, evalseats, evalselfseat, selfeval, seteuk
from desk.db import DB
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


class MergeTests(unittest.TestCase):
    """여러 기기로 들어온 학생을 한 줄로(선생님 2026-12-29 화면: 한 학생이 '(두 번 냄)' 여러 줄, 글이 나뉨). 세특·엑셀도 같은 글을 읽어야 함."""
    ITEMS = [{"id": "ar", "kind": "choice", "ask": "영역", "opts": ["물리", "생명"]}, {"id": "s1", "kind": "lines", "ask": "배운 것"}, {"id": "s2", "kind": "lines", "ask": "능력"}]

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db = DB(Path(self.tmp.name) / "desk.db")
        self.addCleanup(self.db.close)
        sheet = json.dumps({"mode": "self", "pages": [{"acts": [{"items": [it]} for it in self.ITEMS]}]})
        self.db.execute("INSERT INTO eval_cloud (eval_id, title, sheet, status, created_at) VALUES ('e1','t',?,'open','x')", (sheet,))
        self.db.execute("INSERT INTO eval_draft (id, title, sheet, plan_name, updated_at) VALUES (9, 't', ?, '', 'x')", (sheet,))
        self.db.execute("INSERT INTO eval_class (draft_id, eval_id, name) VALUES (9, 'e1', '1-1')")

    def seat(self, code, no, label, name, serial, status="writing", sent="", saved="", **answers):
        self.db.execute("INSERT INTO eval_seat (eval_id, code, uid, status, label, serial, submitted_at, saved_at) VALUES ('e1',?,?,?,?,?,?,?)",
                        (code, "u" + code, status, label, serial, sent, saved))
        self.db.execute("INSERT INTO eval_selfseat (eval_id, code, sid, nh) VALUES ('e1',?,?,?)", (code, f"101{no:02d}", evalselfseat.name_hash("e1", f"101{no:02d}", name)))
        for k, v in answers.items():
            self.db.execute("INSERT INTO eval_answer (eval_id, code, item, t) VALUES ('e1',?,?,?)", (code, k, json.dumps(v)))

    def test_split_answers_become_one_row_everywhere(self):
        # 첫 줄은 빈 채, 글은 예전 판이 붙인 '(두 번 냄)' 1000번대 두 줄에 나뉨
        self.seat("A", 11, "11 김가온", "김가온", 11, "in")
        self.seat("B", 11, "11 김가온 (두 번 냄)", "김가온", 1011, ar=[1], s1="항원을 배움")
        self.seat("C", 11, "11 김가온 (두 번 냄)", "김가온", 1011, ar=[1], s2="자료를 읽음")
        self.seat("D", 12, "12 이하늘", "이하늘", 12, "submitted", "2026-12-28 10:00:00", s1="하나")
        v = selfeval.view(self.db, "e1")["students"]
        self.assertEqual([(s["serial"], s["label"]) for s in v], [(11, "11 김가온"), (12, "12 이하늘")])
        self.assertEqual(v[0]["answers"], {"ar": [1], "s1": "항원을 배움", "s2": "자료를 읽음"})
        self.assertEqual((len(v[0]["seats"]), v[0]["others"]), (3, {}))
        self.assertNotIn("seats", v[1])
        self.assertEqual(seteuk._self_desk(self.db, 9, 1)[("1-1", 11)]["lines"], ["영역: 생명", "배운 것: 항원을 배움", "능력: 자료를 읽음"])
        self.assertEqual(evalexport._self_answers(self.db, {"self_id": 9})[0][("1-1", 11)], {"배운 것": "항원을 배움", "능력": "자료를 읽음"})
        rows = evalseats.Seats(self.db, FakeCloud()).answers_table("e1")["rows"]
        self.assertEqual([r[0] for r in rows], [11, 12])
        self.assertEqual(rows[0][5:8], ["생명", "항원을 배움", "자료를 읽음"])
        self.assertIn("3곳", rows[0][-1])
        self.assertEqual(self.db.one("SELECT COUNT(*) AS n FROM eval_answer")["n"], 5)   # 저장된 답은 그대로

    def test_submitted_first_and_different_text_is_kept(self):
        self.seat("A", 11, "11 김가온", "김가온", 11, "writing", "2026-12-28 10:00:00", s1="낸 글")   # 낸 뒤 고치는 중
        self.seat("B", 11, "11 김가온 (다시 들어옴)", "김가온", 1011, ar=[0], s1="더 길게 쓴 다른 글", s2="능력")
        s = selfeval.view(self.db, "e1")["students"][0]
        self.assertEqual((s["code"], s["answers"]["s1"], s["answers"]["s2"]), ("A", "낸 글", "능력"))
        self.assertEqual(s["others"], {"s1": ["더 길게 쓴 다른 글"]})
        self.assertIn("더 길게 쓴 다른 글", evalseats.Seats(self.db, FakeCloud()).answers_table("e1")["rows"][0][6])

    def test_other_area_is_not_mixed(self):
        """고른 영역이 다르면 물리 줄에 생명 글이 섞이지 않게 — 대신 따로 보여 줌."""
        self.seat("A", 11, "11 김가온", "김가온", 11, ar=[0], s1="운동량을 배움")
        self.seat("B", 11, "11 김가온 (다시 들어옴)", "김가온", 1011, ar=[1], s2="자연선택")
        s = selfeval.view(self.db, "e1")["students"][0]
        self.assertEqual(s["answers"], {"ar": [0], "s1": "운동량을 배움"})
        self.assertEqual(s["others"], {"ar": [[1]], "s2": ["자연선택"]})

    def test_same_number_other_name_stays_apart(self):
        self.seat("A", 11, "11 김가온", "김가온", 11, s1="가")
        self.seat("B", 11, "10111 (이름이 명렬과 달라요)", "박나래", 911, s1="나")
        self.assertEqual(len(selfeval.view(self.db, "e1")["students"]), 2)


class FakeCloud:
    config = {}

    def connected(self):
        return False

    def student_url(self, eval_id):
        return ""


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
            # 학생 기기가 만든 자리(학번·이름 지문만) — 맞음·이름 다름·명렬에 없음·다시 들어옴·다른 반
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
            self.assertEqual(labels["AAAAAAAAAAAAA4"], "1 김가온 (다시 들어옴)")
            self.assertEqual(labels["AAAAAAAAAAAAA2"], "10102 (이름이 명렬과 달라요)")
            self.assertEqual(labels["AAAAAAAAAAAAA3"], "10199 (명렬에 없음)")
            self.assertEqual(labels["AAAAAAAAAAAAA5"], "1 박나래 · 1-2 반")
            order = [s["label"] for s in evalseats.Seats(self.app.db, self.app.evalcloud).seat_map(first, refresh=False)["seats"]]
            self.assertEqual(order[0], "1 김가온")   # 명렬 번호 차례, 확인할 학생은 뒤로
            self.assertEqual(order[-1], "1 김가온 (다시 들어옴)")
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
            self.assertTrue(evalseats.Seats(self.app.db, self.app.evalcloud).refresh(eid, force=True))
            row = self.app.db.one("SELECT label, status FROM eval_seat WHERE eval_id = ? AND code = 'BBBBBBBBBBBBB1'", (eid,))
            self.assertEqual((row["label"], row["status"]), ("1 김가온", "submitted"))
            # 공통 QR 전에 미리 만든 인증코드 자리(옛 명렬 이름)는 받은 답 표에 안 나옴(2026-12-21 선생님 화면)
            self.app.db.execute("INSERT INTO eval_seat (eval_id, code, status, label, serial) VALUES (?, 'OLDCD1', 'new', '1 이하늘', 1)", (eid,))
            st, v = self.req("GET", f"/api/evalwb/{did}/selfview")
            self.assertEqual((st, [x["code"] for x in v["students"]]), (200, ["BBBBBBBBBBBBB1"]))
            self.assertEqual(len(selfeval.view(self.app.db, eid)["students"]), 2)   # 인증코드 평가는 그대로 다 보임
        finally:
            self.req("POST", "/api/evalcloud", {"action": "disconnect"})
            fake.close()


if __name__ == "__main__":
    unittest.main()
