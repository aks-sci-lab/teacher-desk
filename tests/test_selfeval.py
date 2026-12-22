"""한 평가를 여러 반에(반 칩)·학생 자기 평가서 모아 보기·AI 요약(desk/selfeval.py·desk/api/selfeval.py, 0.6.170) 시험 — 가짜 Firebase."""
import json
import unittest
from unittest.mock import patch

from desk import selfeval
from tests import test_server
from tests.fake_firebase import FakeFirebase

ITEMS = [{"id": "s1", "kind": "scale", "ask": "나를 돌아보기", "rows": ["이해", "참여"], "lv": ["아주 그렇다", "그렇다", "아니다", "전혀 아니다"]},
         {"id": "s2", "kind": "lines", "ask": "잘한 점"}]


class PromptTests(unittest.TestCase):
    def test_prompt_has_numbers_not_names(self):
        data = {"items": ITEMS, "students": [
            {"serial": 1, "label": "1 김가온", "code": "AAA", "answers": {"s1": [0, 1], "s2": "그래프를 그렸다"}},
            {"serial": 2, "label": "2 이하늘", "code": "BBB", "answers": {}}]}
        n, p = selfeval.summary_prompt("과학 자기 평가", "1학년 3반", data)
        self.assertEqual(n, 1)                       # 답이 없는 학생은 빼고 셈
        self.assertIn("[1번]", p)
        self.assertIn("이해: 아주 그렇다 / 참여: 그렇다", p)
        self.assertIn("그래프를 그렸다", p)
        self.assertNotIn("김가온", p)
        self.assertNotIn("이하늘", p)
        with self.assertRaises(selfeval.SelfEvalError):
            selfeval.summary_prompt("t", "", {"items": ITEMS, "students": [data["students"][1]]})

    def test_summarize_uses_desk_ai_and_needs_ai_on(self):
        data = {"items": ITEMS, "students": [{"serial": 1, "label": "1 김가온", "code": "A", "answers": {"s2": "잘함"}}]}
        with self.assertRaises(selfeval.SelfEvalError):
            selfeval.summarize(None, {"ai_enabled": False}, "t", "", data)
        cfg = {"ai_enabled": True, "ai_base": "http://x"}
        with patch.object(selfeval.ai, "work_provider", return_value="claude_cli"), \
                patch.object(selfeval.ai, "pick_model", return_value="m"), patch.object(selfeval.ai, "model_label", return_value="M"), \
                patch.object(selfeval.ai, "ask", return_value=" 요약 ") as ask:
            r = selfeval.summarize(None, cfg, "t", "3반", data)
        self.assertEqual((r["reply"], r["model"], r["students"]), ("요약", "M", 1))
        self.assertNotIn("김가온", ask.call_args.args[2])


class ClassNameTests(unittest.TestCase):
    def test_class_names_from_plan(self):
        from desk import evalplan
        self.assertEqual(evalplan.class_names("1", "1~3반"), ["1-1", "1-2", "1-3"])   # 브리핑과 같은 양식(12-16)
        self.assertEqual(evalplan.class_names("2학년", "4반, 6반"), ["2-4", "2-6"])
        self.assertEqual(evalplan.class_names("", "1, 2"), ["1반", "2반"])
        self.assertEqual(evalplan.class_names("1", ""), [])


class ApiTests(test_server.ServerTests):
    def test_classes_view_and_summary(self):
        st, d = self.req("POST", "/api/evalwb", {"mode": "self"})
        d["sheet"]["mode"] = "tablet"   # 인증코드 길은 태블릿 평가로 시험(설문은 공통 QR — tests/test_selfseat.py)
        self.req("PUT", f"/api/evalwb/{d['id']}", {"sheet": d["sheet"]})
        did = d["id"]
        fake = FakeFirebase()
        try:
            self.env.config.values.update(fake.config_values())
            self.req("POST", "/api/evalcloud", {"action": "create", "email": "a@b.kr", "password": "pw-123456"})
            self.assertEqual(self.req("POST", f"/api/evalwb/{did}/classes", {"action": "add", "name": "2반", "count": 2})[0], 400)  # 첫 반 전
            st, r = self.req("POST", f"/api/evalwb/{did}/publish", {"count": 2, "class_name": "1반"})
            first = r["eval_id"]
            st, d = self.req("GET", f"/api/evalwb/{did}")
            self.assertEqual([(c["name"], c["current"], c["seats"]) for c in d["classes"]], [("1반", True, 2)])
            st, r = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "add", "name": "2반", "count": 3})
            self.assertEqual(st, 200)
            self.assertEqual([(c["name"], c["current"], c["seats"]) for c in r["classes"]], [("1반", False, 2), ("2반", True, 3)])
            self.assertEqual(self.req("POST", f"/api/evalwb/{did}/classes", {"action": "add", "name": "2반", "count": 3})[0], 400)  # 같은 이름
            second = self.req("GET", f"/api/evalwb/{did}")[1]["eval_id"]
            # 여러 반 한 번에(2026-12-16): 이름이 겹치거나 이미 있으면 아무것도 안 더함
            for bad in (["3반", "3반"], ["3반", "2반"], [], ["x"] * 21):
                self.assertEqual(self.req("POST", f"/api/evalwb/{did}/classes", {"action": "add", "names": bad, "count": 2})[0], 400)
            st, r = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "add", "names": ["3반", "4반"], "count": 2})
            self.assertEqual(st, 200)
            self.assertEqual([(c["name"], c["seats"]) for c in r["classes"]], [("1반", 2), ("2반", 3), ("3반", 2), ("4반", 2)])
            self.assertEqual(len({c["eval_id"] for c in r["classes"]}), 4)
            self.assertTrue(r["classes"][-1]["current"])
            self.req("POST", f"/api/evalwb/{did}/classes", {"action": "pick", "eval_id": second})
            self.assertNotEqual(first, second)
            # 고친 문항 다시 올리기 = 두 반 모두
            d = self.req("GET", f"/api/evalwb/{did}")[1]
            sheet = d["sheet"]
            sheet["pages"][0]["acts"][0]["items"][0]["ask"] += " 새 문장"
            self.req("PUT", f"/api/evalwb/{did}", {"sheet": sheet})
            self.assertEqual(self.req("POST", f"/api/evalwb/{did}/publish", {"count": 0})[0], 200)
            for eid in (first, second):   # 3반·4반도 같이(아래 c 목록)
                self.assertIn("새 문장", json.dumps(fake.docs[f"evals/{eid}/pub/sheet"], ensure_ascii=False))
            # 반 바꾸기·이름 바꾸기
            self.assertEqual(self.req("POST", f"/api/evalwb/{did}/classes", {"action": "pick", "eval_id": "남의것"})[0], 400)
            st, r = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "pick", "eval_id": first})
            self.assertTrue(r["classes"][0]["current"])
            st, r = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "rename", "eval_id": first, "name": "1학년 1반"})
            self.assertEqual(r["classes"][0]["name"], "1-1")   # 한 양식으로 맞춤(12-16)
            # 모아 보기: 받아 온 답(가짜로 이 PC 에 넣음)
            code = self.app.db.one("SELECT code FROM eval_seat WHERE eval_id = ? ORDER BY rowid", (first,))["code"]
            self.app.db.execute("UPDATE eval_seat SET label = '1 김가온', serial = 1, status = 'submitted' WHERE eval_id = ? AND code = ?", (first, code))
            self.app.db.execute("INSERT INTO eval_answer (eval_id, code, item, t) VALUES (?,?,?,?)", (first, code, "s1", json.dumps([0, 1, 3, 2, 0])))
            self.app.db.execute("INSERT INTO eval_answer (eval_id, code, item, t) VALUES (?,?,?,?)", (first, code, "s2", json.dumps("그래프를 그렸다")))
            st, v = self.req("GET", f"/api/evalwb/{did}/selfview")
            self.assertEqual(st, 200)
            self.assertEqual([it["kind"] for it in v["items"]], ["lines"] * 5)   # 2026-12-09 학기 자기 평가서 다섯 칸
            # 표 머리는 긴 물음 대신 카드 제목(번호 뺀 것) — 12-16 시뮬레이션
            self.assertTrue(all(it["head"] and not it["head"][0].isdigit() for it in v["items"]))
            s = v["students"][0]
            self.assertEqual((s["label"], s["answers"]["s1"][0], s["answers"]["s2"]), ("1 김가온", 0, "그래프를 그렸다"))
            with patch("desk.selfeval.summarize", return_value={"reply": "요약", "model": "가짜", "students": 1}) as sm:
                st, r = self.req("POST", f"/api/evalwb/{did}/selfsum", {})
            self.assertEqual((st, r["reply"]), (200, "요약"))
            self.assertEqual(sm.call_args.args[3], "1-1")
            # 평가를 지우면 반 칩도
            self.assertEqual(self.req("DELETE", f"/api/evalwb/{did}")[0], 200)
            self.assertIsNone(self.app.db.one("SELECT 1 FROM eval_class WHERE draft_id = ?", (did,)))
        finally:
            self.req("POST", "/api/evalcloud", {"action": "disconnect"})
            fake.close()

    def test_one_name_form_desk_roster_and_tidy(self):
        """2026-12-16 선생님 "양식이 안맞는거 같아"·"명렬이 있는데 왜 명렬은 참고 안해?":
        반 이름은 '1-1' 한 양식, 데스크 명렬이 있는 반은 그 인원·이름으로, 겹친 반은 안 쓴 쪽을 저절로 지움."""
        roster = [{"id": "10101", "g": 1, "ban": 1, "no": 1, "name": "김가온"}, {"id": "10102", "g": 1, "ban": 1, "no": 2, "name": "이하늘"},
                  {"id": "10103", "g": 1, "ban": 1, "no": 3, "name": "박나래"}, {"id": "10201", "g": 1, "ban": 2, "no": 1, "name": "최바다"},
                  {"id": "10202", "name": "정새벽"}]   # 학번만 있는 줄도
        self.app.db.execute("INSERT INTO exam_kv (dbn, store, key, kind, value, updated_at) VALUES ('essay-grader','k','ROSTER','json',?,'2026-12-16')",
                            (json.dumps(roster, ensure_ascii=False),))
        st, d = self.req("POST", "/api/evalwb", {"mode": "self"})
        d["sheet"]["mode"] = "tablet"   # 인증코드 길은 태블릿 평가로 시험(설문은 공통 QR — tests/test_selfseat.py)
        self.req("PUT", f"/api/evalwb/{d['id']}", {"sheet": d["sheet"]})
        did = d["id"]
        fake = FakeFirebase()
        try:
            self.env.config.values.update(fake.config_values())
            self.req("POST", "/api/evalcloud", {"action": "create", "email": "a@b.kr", "password": "pw-123456"})
            first = self.req("POST", f"/api/evalwb/{did}/publish", {"count": 35, "class_name": "1학년 1반"})[1]["eval_id"]
            labels = [r["label"] for r in self.app.db.query("SELECT label FROM eval_seat WHERE eval_id = ? ORDER BY serial", (first,))]
            self.assertEqual(labels, ["1 김가온", "2 이하늘", "3 박나래"])   # 35 가 아니라 명렬 3명
            self.assertEqual(self.req("POST", f"/api/evalwb/{did}/classes", {"action": "add", "names": ["1-1"], "count": 35})[0], 400)
            st, r = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "add", "names": ["1학년 2반", "1학년 3반"], "count": 35})
            self.assertEqual(st, 200)
            self.assertEqual([(c["name"], c["seats"]) for c in r["classes"]], [("1-1", 3), ("1-2", 2), ("1-3", 35)])
            self.assertEqual(r["filled"], 1)
            ids = {c["name"]: c["eval_id"] for c in r["classes"]}
            self.assertEqual(self.req("POST", f"/api/evalwb/{did}/roster", {"desk": True})[0], 400)   # 지금 반 1-3 은 데스크 명렬에 없음
            self.req("POST", f"/api/evalwb/{did}/classes", {"action": "pick", "eval_id": first})
            st, m = self.req("POST", f"/api/evalwb/{did}/roster", {"desk": True})
            self.assertEqual((st, [x["label"] for x in m["seats"]][:3]), (200, ["1 김가온", "2 이하늘", "3 박나래"]))
            self.assertEqual(self.req("POST", f"/api/evalwb/{did}/classes", {"action": "rename", "eval_id": ids["1-3"], "name": "1학년 2반"})[0], 400)
            # 예전 판에서 생긴 겹친 반(다른 양식 이름): 안 쓴 쪽은 저절로 지우고, 둘 다 쓴 반은 남겨 알림
            sheet = {"v": 1, "title": "t", "pages": [{"acts": [{"items": [{"id": "s1", "kind": "lines", "ask": "a"}]}]}]}

            def legacy(name, used=False):
                eid = self.app.evalcloud.publish("t", sheet, count=1)["eval_id"]
                selfeval.add_class(self.app.db, did, eid, name)
                if used:
                    self.app.db.execute("UPDATE eval_seat SET status = 'submitted', uid = 'u' WHERE eval_id = ?", (eid,))
                return eid
            spare2 = legacy("1학년 2반")
            used3 = legacy("1학년 3반", used=True)
            legacy("1-1", used=True)
            self.app.db.execute("UPDATE eval_seat SET uid = 'u2' WHERE eval_id = ? AND serial = 1", (first,))
            st, r = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "tidy"})
            self.assertEqual(st, 200)
            self.assertEqual((r["dropped"], r["left"]), (2, ["1-1"]))
            names = sorted(c["name"] for c in r["classes"])
            self.assertEqual(names, ["1-1", "1-1", "1-2", "1-3"])
            got = {c["eval_id"] for c in r["classes"]}
            self.assertNotIn(spare2, got)
            self.assertNotIn(ids["1-3"], got)   # 안 쓴 원래 1-3 대신 답이 있는 반을 남김
            self.assertIn(used3, got)
            self.assertFalse(any(k.startswith(f"evals/{spare2}") for k in fake.docs))
            # 명렬 없이 35자리로 먼저 올린 반도 정리 때 데스크 명렬로 채우고 남는 코드는 지움('/35' → '/2')
            self.app.db.execute("INSERT INTO exam_kv (dbn, store, key, kind, value, updated_at) VALUES ('essay-grader','k','ROSTER','json',?,'2026-12-16') "
                                "ON CONFLICT(dbn, store, key) DO UPDATE SET value = excluded.value",
                                (json.dumps(roster + [{"id": "10401", "name": "김가온"}, {"id": "10402", "name": "이하늘"}], ensure_ascii=False),))
            late = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "add", "names": ["1-5"], "count": 35})[1]["classes"][-1]["eval_id"]
            selfeval.add_class(self.app.db, did, late, "1-4")   # 예전에 명렬 없이 만든 반이라고 치고 이름만 바꿈
            r = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "tidy"})[1]
            c4 = next(c for c in r["classes"] if c["eval_id"] == late)
            self.assertEqual((r["filled"], c4["seats"], c4["named"]), (1, 2, 2))
            self.assertEqual(sum(1 for k in fake.docs if k.startswith(f"evals/{late}/seats/") and k.count("/") == 3), 2)
        finally:
            self.req("POST", "/api/evalcloud", {"action": "disconnect"})
            fake.close()

    def test_remove_class(self):
        """반 지우기(2026-12-16 선생님 "반 삭제가 안되"): 클라우드 자료·이 PC 자리·답·반 칩이 모두 지워지고 남은 반으로 바뀜."""
        st, d = self.req("POST", "/api/evalwb", {"mode": "self"})
        d["sheet"]["mode"] = "tablet"   # 인증코드 길은 태블릿 평가로 시험(설문은 공통 QR — tests/test_selfseat.py)
        self.req("PUT", f"/api/evalwb/{d['id']}", {"sheet": d["sheet"]})
        did = d["id"]
        fake = FakeFirebase()
        try:
            self.env.config.values.update(fake.config_values())
            self.req("POST", "/api/evalcloud", {"action": "create", "email": "a@b.kr", "password": "pw-123456"})
            first = self.req("POST", f"/api/evalwb/{did}/publish", {"count": 2, "class_name": "1반"})[1]["eval_id"]
            r = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "add", "names": ["2반"], "count": 2})[1]
            second = r["classes"][-1]["eval_id"]
            code = self.app.db.one("SELECT code FROM eval_seat WHERE eval_id = ?", (second,))["code"]
            self.app.db.execute("UPDATE eval_seat SET label = '1 김가온', status = 'submitted' WHERE eval_id = ? AND code = ?", (second, code))
            self.app.db.execute("INSERT INTO eval_answer (eval_id, code, item, t) VALUES (?,?,?,?)", (second, code, "s2", json.dumps("가짜 답")))
            self.assertTrue(any(k.startswith(f"evals/{second}") for k in fake.docs))
            self.assertEqual(self.req("POST", f"/api/evalwb/{did}/classes", {"action": "remove", "eval_id": "남의것"})[0], 400)
            st, r = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "remove", "eval_id": second})   # 지금 보던 반
            self.assertEqual(st, 200)
            self.assertEqual([(c["name"], c["current"]) for c in r["classes"]], [("1반", True)])
            self.assertFalse(any(k.startswith(f"evals/{second}") for k in fake.docs))
            self.assertTrue(any(k.startswith(f"evals/{first}") for k in fake.docs))
            for table in ("eval_seat", "eval_answer"):
                self.assertIsNone(self.app.db.one(f"SELECT 1 FROM {table} WHERE eval_id = ?", (second,)))
            self.assertEqual(self.req("GET", f"/api/evalwb/{did}")[1]["eval_id"], first)
            # 마지막 반까지 지우면 아직 올리지 않은 평가로 돌아감(다시 올릴 수 있음)
            st, r = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "remove", "eval_id": first})
            self.assertEqual((st, r["classes"]), (200, []))
            d = self.req("GET", f"/api/evalwb/{did}")[1]
            self.assertEqual((d["eval_id"], d["cloud_eval"]), (None, None))
            self.assertEqual(self.req("POST", f"/api/evalwb/{did}/publish", {"count": 2, "class_name": "1반"})[0], 200)
        finally:
            self.req("POST", "/api/evalcloud", {"action": "disconnect"})
            fake.close()


if __name__ == "__main__":
    unittest.main()


class LabelTests(unittest.TestCase):
    """2026-12-22 선생님 "설문 이름이 이상하게 표시돼": 물음(ask)이 빈 칸은 안쪽 번호 대신 카드 제목, 없으면 'N번 문항'."""
    def test_empty_ask_uses_card_title_and_keeps_all_answers(self):
        import tempfile
        from pathlib import Path
        from desk import evalexport, studentai
        from desk.db import DB
        sheet = {"pages": [{"acts": [
            {"t": "1. 새로 알게 된 내용", "items": [{"id": "s1", "kind": "lines", "ask": "무엇을 알게 되었나요?"}]},
            {"t": "2. 두 번째 영역 배운 것", "items": [{"id": "bmxa1", "kind": "lines", "ask": ""}]},
            {"t": "", "items": [{"id": "bmxa2", "kind": "lines"}]},
            {"t": "", "items": [{"id": "bmxa3", "kind": "lines"}]}]}]}
        with tempfile.TemporaryDirectory() as d:
            db = DB(Path(d) / "desk.db")
            try:
                db.execute("INSERT INTO eval_cloud (eval_id, title, sheet, status, created_at) VALUES ('e1','t',?,'open','x')", (json.dumps(sheet),))
                db.execute("INSERT INTO eval_seat (eval_id, code, status, label, serial) VALUES ('e1','A','submitted','1 김가온',1)")
                for item, t in (("s1", "가"), ("bmxa1", "나"), ("bmxa2", "다"), ("bmxa3", "라")):
                    db.execute("INSERT INTO eval_answer (eval_id, code, item, t) VALUES ('e1','A',?,?)", (item, json.dumps(t)))
                v = selfeval.view(db, "e1")
                labels = [it["label"] for it in v["items"]]
                self.assertEqual(labels, ["무엇을 알게 되었나요?", "두 번째 영역 배운 것", "3번 문항", "4번 문항"])
                self.assertFalse(any("bmx" in x for x in labels))
                n, prompt = selfeval.summary_prompt("t", "", v)
                self.assertIn("- 두 번째 영역 배운 것: 나", prompt)
                self.assertNotIn("bmx", prompt)
                self.assertEqual(list(studentai.item_names(sheet).values()), ["무엇을 알게 되었나요?", "두 번째 영역 배운 것", "3번 문항", "4번 문항"])
                db.execute("INSERT INTO eval_draft (id, title, sheet, plan_name, updated_at) VALUES (9, 't', ?, '', 'x')", (json.dumps(sheet),))
                db.execute("INSERT INTO eval_class (draft_id, eval_id, name) VALUES (9, 'e1', '1-1')")
                out, asks = evalexport._self_answers(db, {"self_id": 9})
                self.assertEqual(len(asks), 4)                        # 빈 물음끼리 겹쳐 답이 덮이지 않음
                self.assertEqual(sorted(next(iter(out.values())).values()), ["가", "나", "다", "라"])
            finally:
                db.close()
