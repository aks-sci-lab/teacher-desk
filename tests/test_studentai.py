"""학생 AI 모듈 데스크 쪽(desk/studentai.py) 시험: 가짜 Firebase 에 학생 질문을 넣고, 데스크 AI(가짜)가 고정 규칙으로 답을 다는지."""
import json
import unittest

from desk import evalcloud as ec
from desk import studentai
from tests.fake_firebase import API_ON, FakeFirebase
from tests.test_collect import Env

SHEET = {"v": 1, "title": "에너지 평가", "subject": "재생에너지", "ai": {"n": 3, "qMin": 2, "qMax": 100},
         "pages": [{"acts": [{"items": [
             {"id": "a1", "kind": "ai", "ask": "AI 에게 묻기", "goal": "장점과 한계 찾기"},
             {"id": "a2", "kind": "ai", "ask": "두 번째 칸", "goal": "다른 목표"},
             {"id": "a3", "kind": "ai", "off": True},
             {"id": "q1", "kind": "lines"}]}]}]}


class SettingsTests(unittest.TestCase):
    def test_settings_whole_eval_and_legacy(self):
        self.assertEqual(studentai.settings(SHEET), {"n": 3, "minAsk": 0, "qMin": 2, "qMax": 100, "guard": True})
        old = {"rules": {"noPaste": False, "noCopy": False}, "pages": [{"acts": [{"items": [{"kind": "ai", "limit": 8, "qMax": "50"}]}]}]}
        self.assertEqual(studentai.settings(old), {"n": 8, "minAsk": 0, "qMin": 0, "qMax": 50, "guard": False})
        self.assertEqual(studentai.settings({}), studentai.AI_DEFAULTS)

    def test_cloud_limits_only_on_blocks(self):
        _, ids, lim = ec.analyze_sheet(SHEET)
        self.assertEqual(lim, {"n": 3, "qMin": 2, "qMax": 100, "items": ["a1", "a2"]})   # 꺼 둔 a3 은 빠짐
        self.assertNotIn("a3", ids)
        _, _, none = ec.analyze_sheet({"v": 1, "pages": [{"acts": [{"items": [{"id": "q", "kind": "lines"}]}]}]})
        self.assertIsNone(none)

    def test_prompt_has_goal_history_and_fixed_rules(self):
        p = studentai.build_prompt(SHEET, SHEET["pages"][0]["acts"][0]["items"][0], [("앞 질문", "앞 답")], "이번 질문")
        for part in ("[평가] 에너지 평가", "[과제 목표] 장점과 한계 찾기", "학생: 앞 질문", "AI: 앞 답", "[학생 질문]\n이번 질문"):
            self.assertIn(part, p)
        self.assertIn("대신 써 주지 않는다", studentai.BASE_RULES)
        self.assertEqual(studentai.tidy_answer("```\n힌트\n```"), "힌트")
        self.assertEqual(len(studentai.tidy_answer("가" * 5000)), studentai.ANSWER_MAX)


class AnswererTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.fake = FakeFirebase()
        self.env.config.values.update({**self.fake.config_values(), **API_ON})
        self.cloud = ec.EvalCloud(self.env.db, self.env.config)
        self.prompts = []

        def fake_ai(prompt, system):
            self.prompts.append(prompt)
            if "고장" in prompt:
                raise RuntimeError("AI 꺼짐")
            return f"힌트 {len(self.prompts)}"
        self.ans = studentai.Answerer(self.env.db, self.env.config, self.cloud, ask=fake_ai)

    def tearDown(self):
        self.ans.stop()
        self.fake.close()
        self.env.close()

    def question(self, eid, code, n, item, text):
        self.fake.docs[f"evals/{eid}/qs/{code}~{n}"] = {k: ec.enc(v) for k, v in
                                                       {"n": n, "item": item, "text": text, "ms": 1000, "pa": 0, "big": 0, "st": "pending"}.items()}

    def run_all(self):
        for f in self.ans.run_once():
            f.result(timeout=10)

    def test_open_survey_without_ai_is_not_polled(self):
        """AI 블록 없는 설문은 7일 열어 두어도 4초마다 읽지 않음(2026-12-16 선생님 '7일까지') — 무료 읽기 한도 지키기."""
        self.cloud.sign_in("t@school.kr", "pw-123456", create=True)
        plain = {"v": 1, "title": "설문", "pages": [{"acts": [{"items": [{"id": "s1", "kind": "lines", "ask": "소감"}]}]}]}
        eid = self.cloud.publish("설문", plain, count=1)["eval_id"]
        self.cloud.set_status(eid, "open", 24 * 7)
        before = self.fake.queries
        self.assertEqual(self.ans.open_evals(), [])
        self.assertEqual(self.ans.run_once(), [])
        self.assertEqual(self.fake.queries, before)
        self.assertTrue(studentai.has_ai(json.dumps(SHEET)))

    def test_answers_pending_questions_of_open_evals_only(self):
        self.assertEqual(self.ans.run_once(), [])                    # 연결 전엔 아무것도 안 함
        self.cloud.sign_in("t@school.kr", "pw-123456", create=True)
        r = self.cloud.publish("평가", SHEET, count=2)
        eid, (a, b) = r["eval_id"], r["new_codes"]
        self.question(eid, a, 1, "a1", "태양광은 밤에 어떻게 해요?")
        self.run_all()
        self.assertEqual(self.prompts, [])                           # 준비 중(draft)인 평가는 살피지 않음
        self.cloud.set_status(eid, "open", 1)
        self.run_all()
        d = ec.dec_fields(self.fake.docs[f"evals/{eid}/qs/{a}~1"])
        self.assertEqual((d["st"], d["a"]), ("answered", "힌트 1"))
        self.assertIn("aAt", d)
        self.assertIn("[과제 목표] 장점과 한계 찾기", self.prompts[0])
        # 같은 학생의 다음 질문에는 앞 대화가 붙고, 이미 답한 질문은 다시 안 함
        self.question(eid, a, 2, "a1", "그럼 저장은요?")
        self.question(eid, b, 1, "a2", "고장 난 질문")
        before = self.fake.queries
        self.run_all()
        self.assertEqual(self.fake.queries - before, 1)                # 평가 하나 = 질의 한 번
        two = [p for p in self.prompts if "그럼 저장은요?" in p][0]
        self.assertIn("학생: 태양광은 밤에 어떻게 해요?", two)
        self.assertIn("AI: 힌트 1", two)
        bad = ec.dec_fields(self.fake.docs[f"evals/{eid}/qs/{b}~1"])
        self.assertEqual(bad["st"], "failed")                       # 두 번 해도 안 되면 '못 함'으로 알려 줌
        self.assertEqual(len([p for p in self.prompts if "고장" in p]), 2)
        rows = self.env.db.query("SELECT code, item, n, st FROM eval_question WHERE eval_id = ? ORDER BY code, n", (eid,))
        self.assertEqual(sorted((r["item"], r["n"], r["st"]) for r in rows), [("a1", 1, "answered"), ("a1", 2, "answered"), ("a2", 1, "failed")])
        n = len(self.prompts)
        self.run_all()
        self.assertEqual(len(self.prompts), n)                       # 대기 중인 것이 없으면 AI 를 부르지 않음
        st = self.ans.status()
        self.assertEqual((st["answered"], st["failed"], st["open"]), (2, 1, 1))
        self.assertIn("ai_on", st)                                   # 데스크 AI 꺼짐을 화면이 미리 알리도록 (12-16)
        # 닫으면 더 살피지 않음
        self.cloud.set_status(eid, "closed")
        self.question(eid, a, 3, "a1", "닫힌 뒤 질문")
        self.run_all()
        self.assertEqual(len(self.prompts), n)

    def test_pull_reads_new_question_ids(self):
        self.cloud.sign_in("t@school.kr", "pw-123456", create=True)
        r = self.cloud.publish("평가", SHEET, count=1)
        eid, a = r["eval_id"], r["new_codes"][0]
        self.question(eid, a, 1, "a2", "질문입니다")
        self.cloud.pull(eid)
        q = self.env.db.one("SELECT * FROM eval_question WHERE eval_id = ?", (eid,))
        self.assertEqual((q["code"], q["item"], q["n"], q["st"]), (a, "a2", 1, "pending"))
        meta = ec.dec_fields(self.fake.docs[f"evals/{eid}"])
        self.assertEqual(meta["ai"]["items"], ["a1", "a2"])
        self.assertEqual(json.loads(ec.dec_fields(self.fake.docs[f"evals/{eid}/pub/sheet"])["json"])["ai"]["n"], 3)


if __name__ == "__main__":
    unittest.main()
