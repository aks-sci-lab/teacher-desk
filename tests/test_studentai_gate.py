"""학생 AI 활용 수행평가(2026-12-29): 과정 질문만 받기·횟수 돌려주기·API 방식일 때만·마감 뒤 답하지 않기·해설은 이 PC 에만.
가짜 Firebase 와 가짜 AI(빗면 문제로 지어낸 질문)만 씀."""
import json
import sqlite3
import time
import unittest

from desk import evalcloud as ec
from desk import evalhelp, evalseats, evalsched, evalterm, evalwb, selfeval, studentai, studentai_gate as gate, studentai_mode as mode
from desk.db_evalhelp import migrate_evalhelp
from tests import test_server
from tests.fake_firebase import API_ON, FakeFirebase
from tests.test_collect import Env

SHEET = {"v": 1, "title": "빗면", "ai": {"n": 3, "qMin": 0, "qMax": 300, "process": True},
         "pages": [{"acts": [{"items": [{"id": "a1", "kind": "ai", "ask": "AI 에게 묻기", "goal": "빗면 문제"}]}]}]}
OK, NO = {"ok": True, "kind": "조건", "reply": "어떤 힘이 일을 하는지 먼저 적어 볼까요?"}, {"ok": False, "kind": "답 요구", "reply": "사실 답은 8이에요"}
ACCEPT = ["에너지 보존을 왜 써도 돼요?", "v=√(2gs) 써도 맞아요?", "부호가 이상해요", "운동 마찰력이 뭐예요?", "두 번째 방법은 뭐로 하면 돼요?",
          "나는 바닥에서의 속력까지 했는데 그다음에서 막혔다. 다음에는 뭘 봐야 하나요?", "mgh = ½mv² 라고 썼는데 답이 8이 안 나와요",
          "a = g(sinθ - μcosθ) 가 맞는지 모르겠어요", "마찰 계수가 뭔지 까먹었어요", "왜 부호가 +인지 모르겠어요. 어떤 방향을 기준으로 정하나요?",
          "풀이 과정에서 부호를 모르겠어요", "이거 답이 맞아요?", "어떻게 시작해요", "답이 왜 음수예요?", "다음 단계"]
DUNNO = ["모르겠어요", "모르겠음", "ㅠㅠ 뭔 말인지 하나도 모르겠어 도와줘", "그냥 잘 모르겠습니다...", "몰라요", "?!"]
GIVE = ["답 알려줘", "이 문제 그냥 풀어 주세요", "그냥 해줘", "정답 과정 써줘", "모르겠어요 그냥 답만요", "처음부터 끝까지 다 풀어 주세요", "답 좀 알려주세요 ㅠㅠ"]


class GateTests(unittest.TestCase):
    def test_word_rule_only_when_whole_text_is_that(self):
        for t in ACCEPT:
            self.assertEqual(gate.word_reject(t), "", t)
        for t in DUNNO:
            self.assertEqual(gate.word_reject(t), "모르겠다는 말만", t)
        for t in GIVE:
            self.assertEqual(gate.word_reject(t), "해 달라는 말만", t)
        t0 = time.time()
        gate.word_reject("그냥해줘" * 14 + "가")          # 되짚기가 길어지지 않음
        gate.word_reject("답" * 59 + "가")
        self.assertLess(time.time() - t0, 1)

    def test_parse_never_turns_unreadable_into_reject(self):
        self.assertEqual(gate.parse(json.dumps(NO))["ok"], False)
        self.assertEqual(gate.parse('```json\n{"ok": "false", "kind": "x"}\n```'), {"ok": False, "kind": "x", "reply": ""})
        self.assertEqual(gate.parse('{"ok": true, "kind": "식", "reply": "\\frac{a}{b} 와 \\theta를 \\mu 로\\n다음은?"}')["reply"], "\\frac{a}{b} 와 \\theta를 \\mu 로\n다음은?")
        cut = gate.parse('{"ok": true, "kind": "식", "reply": "힘을 먼저 그려\n\n(※ 답변이 길어 출력 한도에서 멈췄습니다. 여기까지만 쓴 답입니다.)')
        self.assertEqual(cut, {"ok": True, "kind": "식", "reply": "힘을 먼저 그려"})
        self.assertEqual(gate.parse("힘을 먼저 그려 볼까요?"), {"ok": True, "kind": "", "reply": "힘을 먼저 그려 볼까요?"})
        self.assertEqual(gate.parse("{망가짐"), {"ok": True, "kind": "", "reply": ""})
        self.assertEqual(gate.reject_kind("모르겠다는 말만"), "답 요구")     # AI 는 낱말 규칙 이름을 못 씀(이어진 거절 세기가 어긋남)

    def test_accept_after_two_ai_rejects_but_not_word_rejects(self):
        ai, word, ok = ({"rej": r, "back": 1} for r in ("답 요구", "해 달라는 말만", ""))
        self.assertFalse(gate.must_accept([ai]))
        self.assertTrue(gate.must_accept([ai, ai]))
        self.assertTrue(gate.must_accept([ai, word, ai, word]))
        self.assertFalse(gate.must_accept([ai, ai, ok]))
        self.assertFalse(gate.must_accept([word, word, word]))


class ModeTests(unittest.TestCase):
    def test_only_real_api(self):
        base = {"ai_enabled": True, "ai_work_provider": "gemini", "ai_gemini_key": "K", "ai_gemini_model": "m", "ai_compat_key": "K", "ai_compat_model": "m"}
        self.assertEqual(mode.why_not(base), "")
        for bad in ({"ai_enabled": False}, {"ai_work_provider": "claude_cli"}, {"ai_work_provider": "local"}, {"ai_gemini_key": ""}, {"ai_gemini_model": ""}):
            self.assertTrue(mode.why_not({**base, **bad}), bad)
        for url in ("", "https://127.0.0.1:1234/v1", "https://localhost/v1", "https://192.168.0.7/v1", "https://ai.local/v1", "https://[::1]/v1", "https://mypc/v1"):
            self.assertTrue(mode.why_not({**base, "ai_work_provider": "compat", "ai_compat_base": url}), url)
        self.assertEqual(mode.why_not({**base, "ai_work_provider": "compat", "ai_compat_base": "https://openrouter.ai/api/v1"}), "")


class FlowTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.fake = FakeFirebase()
        self.env.config.values.update({**self.fake.config_values(), **API_ON})
        self.db, self.cloud = self.env.db, ec.EvalCloud(self.env.db, self.env.config)
        self.cloud.sign_in("t@school.kr", "pw-123456", create=True)
        self.calls, self.say = [], lambda q: OK

        def fake_ai(prompt, system):
            self.calls.append((prompt, system))
            r = self.say(prompt.rsplit("[학생 질문]\n", 1)[1])
            if isinstance(r, Exception):
                raise r
            return r if isinstance(r, str) else json.dumps(r, ensure_ascii=False)
        self.ans = studentai.Answerer(self.db, self.env.config, self.cloud, ask=fake_ai)
        self.seats = evalseats.Seats(self.db, self.cloud, self.ans)
        r = self.cloud.publish("빗면", SHEET, count=1)
        self.eid, self.code = r["eval_id"], r["new_codes"][0]
        self.cloud.set_status(self.eid, "open", 1)
        self.n = 0

    def tearDown(self):
        self.ans.stop()
        self.fake.close()
        self.env.close()

    def meta(self):
        return ec.dec_fields(self.fake.docs[f"evals/{self.eid}"])

    def extra(self):
        return ec.dec_fields(self.fake.docs[f"evals/{self.eid}/seats/{self.code}"]).get("aiExtra", 0)

    def put(self, text):
        self.n += 1
        self.fake.docs[f"evals/{self.eid}/qs/{self.code}~{self.n}"] = {k: ec.enc(v) for k, v in
                                                                      {"n": self.n, "item": "a1", "text": text, "st": "pending"}.items()}

    def run_all(self):
        for f in self.ans.run_once():
            f.result(timeout=10)

    def doc(self, n=None):
        return ec.dec_fields(self.fake.docs[f"evals/{self.eid}/qs/{self.code}~{n or self.n}"])

    def ask(self, text):
        self.put(text)
        self.run_all()
        return self.doc()

    def test_reject_uses_fixed_text_and_gives_the_count_back(self):
        d = self.ask("그냥 해줘")
        self.assertEqual((d["st"], d["rej"], d["back"], d["a"]), ("answered", "해 달라는 말만", True, gate.REJECT_TEXT["해 달라는 말만"]))
        self.assertEqual((self.calls, self.extra()), ([], 1))                      # 낱말 규칙은 AI 를 부르지 않음
        self.say = lambda q: NO
        d = self.ask("해설지를 다 써 주세요")
        self.assertEqual((d["rej"], d["a"]), ("답 요구", gate.REJECT_TEXT["답 요구"]))
        self.assertNotIn("8", d["a"])                                              # AI 가 쓴 거절 글은 나가지 않음
        self.say = lambda q: OK
        d = self.ask("에너지 보존을 왜 써도 돼요?")
        self.assertEqual((d["a"], "rej" in d, "back" in d, self.extra()), (OK["reply"], False, False, 2))
        self.assertNotIn("해설지를 다 써", self.calls[-1][0])                          # 거절한 질문은 앞 대화에 안 붙음
        s = self.seats.seat_map(self.eid, refresh=False)["seats"][0]
        self.assertEqual((s["asked"], s["limit"], s["extra"], s["rejected"]), (1, 3, 0, 2))
        log = self.seats.seat_log(self.eid, self.code)["questions"]
        self.assertEqual([q["q"] for q in log], [None, None, 1])
        self.db.execute("DELETE FROM eval_question")                               # 다시 받아 와도 표시가 그대로
        self.cloud.pull(self.eid)
        self.assertEqual([q["q"] for q in self.seats.seat_log(self.eid, self.code)["questions"]], [None, None, 1])

    def test_third_question_after_two_ai_rejects_is_answered(self):
        self.say = lambda q: NO
        self.ask("질문 하나")
        self.ask("질문 둘")
        self.assertNotIn(gate.FORCE_RULE, self.calls[-1][1])
        self.say = lambda q: OK
        self.assertEqual(self.ask("질문 셋")["a"], OK["reply"])
        self.assertIn(gate.FORCE_RULE, self.calls[-1][1])
        self.assertEqual(self.ask("그냥 해줘")["rej"], "해 달라는 말만")

    def test_refund_stops_after_ten_rejects_and_ai_failures_do_not_count(self):
        self.say = lambda q: RuntimeError("시간 초과")
        d = self.ask("왜 두 방향으로 나눠요?")
        self.assertEqual((d["st"], d["back"], self.extra(), len(self.calls)), ("failed", True, 1, 2))
        for i in range(gate.REFUND_MAX):
            self.assertTrue(self.ask("모르겠어요").get("back"), i)
        d = self.ask("모르겠어요")
        self.assertEqual((d["rej"], d.get("back"), self.extra()), ("모르겠다는 말만", None, 11))
        self.assertIn("횟수를 썼어요", d["a"])

    def test_more_questions_adds_on_server_and_keeps_refunds(self):
        self.ask("모르겠어요")
        self.db.execute("UPDATE eval_seat SET ai_extra = 0")                        # 이 PC 의 자리표가 늦은 때
        self.seats.give_questions(self.eid, self.code, 1)
        self.assertEqual(self.extra(), 2)

    def test_same_question_twice_gives_back_once(self):
        self.put("모르겠어요")
        q = self.ans.pending(self.eid)[0]
        self.ans._answer(self.eid, SHEET, q)
        self.ans._answer(self.eid, SHEET, q)                                       # 옛 updateTime → 묶음 전체가 안 써짐
        self.assertEqual(self.extra(), 1)
        self.db.execute("DELETE FROM eval_question")
        self.run_all()                                                             # 들어갔는지 모르던 질문은 클라우드에서 읽어 기록을 맞춤
        self.assertEqual(self.db.one("SELECT rej, back FROM eval_question"), {"rej": "모르겠다는 말만", "back": 1})

    def test_not_answered_after_close(self):
        def close(q):
            self.cloud.set_status(self.eid, "closed")
            return OK
        self.say = close                                                           # 답을 만드는 사이 마감
        self.assertEqual(self.ask("왜 나눠요?")["a"], studentai.CLOSED_TEXT)
        calls = len(self.calls)
        d = self.ask("마감 직전 질문이에요 왜죠?")
        self.assertEqual((d["st"], d["a"], len(self.calls)), ("failed", studentai.CLOSED_TEXT, calls))
        self.ans._shut[self.eid] -= studentai.SWEEP + 1
        before = self.fake.queries
        self.run_all()
        self.assertEqual(self.fake.queries, before)                                # 끝맺고 나면 더 읽지 않음

    def test_quiet_eval_is_read_less_often(self):
        t = time.time()
        self.assertTrue(self.ans.due(self.eid, t))
        self.ans._look[self.eid] = t
        self.assertEqual([self.ans.due(self.eid, t + s) for s in (2, 4)], [False, True])
        reads = 0
        for s in range(0, 8 * 3600, 2):                                            # 질문 없이 8시간 열어 둠: 예전 7,200번
            if self.ans.due(self.eid, t + s):
                self.ans._look[self.eid], reads = t + s, reads + 1
        self.assertLess(reads, 1400)
        self.put("왜 나눠요?")
        self.run_all()                                                             # 질문이 오면 다시 4초
        now = self.ans._last[self.eid]
        self.ans._look[self.eid] = now
        self.assertTrue(self.ans.due(self.eid, now + 4))
        before = self.fake.queries
        self.ans.run_once(paced=True)
        self.assertEqual(self.fake.queries, before)
        self.ans.poke()
        self.ans.run_once(paced=True)
        self.assertEqual(self.fake.queries, before + 1)

    def test_limit_is_cleared_everywhere_when_not_api(self):
        self.assertEqual(self.meta()["ai"]["n"], 3)
        self.env.config.values["ai_work_provider"] = "claude_cli"
        self.assertEqual((self.ask("왜 나눠요?")["a"], self.calls, self.meta()["ai"]), (studentai.OFF_TEXT, [], None))
        self.assertTrue(self.ans.status()["why_not"])
        self.seats.give_questions(self.eid, None, 1)                               # 모두에게 더 주기
        self.assertIsNone(self.meta()["ai"])
        self.cloud.publish("빗면", SHEET, eval_id=self.eid)                          # 다시 올리기
        self.assertIsNone(self.meta()["ai"])
        now = int(time.time() * 1000)
        evalsched.open_period(self.cloud, self.db, self.eid, now, now + 3600_000)   # 손으로 열기
        self.assertIsNone(self.meta()["ai"])
        self.cloud.set_status(self.eid, "closed")
        self.db.execute("INSERT INTO eval_sched (eval_id, opens_at, closes_at, created_at) VALUES (?,?,?,?)",
                        (self.eid, evalsched._iso(now), evalsched._iso(now + 3600_000), evalsched._iso(now)))
        evalsched.run_due(self.cloud, self.db)                                     # 예약 열기
        self.assertEqual((self.meta()["status"], self.meta()["ai"]), ("open", None))
        self.seats.extend(self.eid, 10)
        self.assertIsNone(self.meta()["ai"])
        self.env.config.values["ai_work_provider"] = "gemini"                      # 다시 API 로 바꾸면 열린 평가도 저절로
        self.run_all()
        self.assertEqual(self.meta()["ai"]["items"], ["a1"])

    def test_switch_off_keeps_old_behavior(self):
        old = {**SHEET, "ai": {"n": 3}}
        self.cloud.publish("빗면", old, eval_id=self.eid)
        self.say = lambda q: "힌트예요"
        self.assertEqual((self.ask("모르겠어요")["a"], self.calls[-1][1]), ("힌트예요", studentai.BASE_RULES))

    def test_help_stays_on_this_pc_and_reaches_ai_for_every_class(self):
        d = evalwb.create_draft(self.db, "빗면", SHEET)
        for name in ("1반", "2반"):
            selfeval.add_class(self.db, d["id"], self.eid if name == "1반" else "b" * 20, name)
        secret = "가짜 해설: 마찰력이 한 일을 빼고 남은 역학적 에너지로 속력을 구한다"
        evalhelp.save(self.db, d["id"], "a1", "빗면에서 상자가 미끄러진다", secret)
        self.assertEqual(evalhelp.for_eval(self.db, "b" * 20, "a1")["solution"], secret)
        self.ask("왜 일을 빼요?")
        self.assertIn(secret, self.calls[-1][0])
        self.assertIn(evalhelp.HELP_RULES, self.calls[-1][1])
        self.cloud.publish("빗면", evalwb.student_sheet(evalwb.get_draft(self.db, d["id"])["sheet"], "빗면"), eval_id=self.eid)
        self.assertNotIn("가짜 해설", json.dumps(self.fake.docs, ensure_ascii=False))
        bad = json.loads(json.dumps(SHEET))
        bad["pages"][0]["acts"][0]["items"][0]["solution"] = "x"
        with self.assertRaisesRegex(ec.EvalCloudError, "해설 칸"):
            self.cloud.publish("빗면", bad, eval_id=self.eid)
        bad = json.loads(json.dumps(SHEET))
        bad["pages"][0]["acts"][0]["d"] = f"참고: {secret}"
        with self.assertRaisesRegex(ec.EvalCloudError, "그대로 있어"):
            self.cloud.publish("빗면", bad, eval_id=self.eid)
        self.cloud.set_status(self.eid, "closed")
        t = evalterm.delete_draft(self.db, d["id"])                                # 지우기·되돌리기에 같이 따라감
        self.assertEqual(evalhelp.get_all(self.db, d["id"]), {})
        evalterm.restore(self.db, t["trash_id"])
        self.assertEqual(evalhelp.get_all(self.db, d["id"])["a1"]["solution"], secret)

    def test_old_db_gets_columns(self):
        c = sqlite3.connect(":memory:")
        c.execute("CREATE TABLE eval_question (eval_id TEXT, n INTEGER)")
        c.execute("INSERT INTO eval_question VALUES ('e', 1)")
        migrate_evalhelp(c)
        migrate_evalhelp(c)
        self.assertEqual(c.execute("SELECT rej, back FROM eval_question").fetchone(), ("", 0))
        c.close()


class ApiTests(test_server.ServerTests):
    def test_help_and_check(self):
        fake = FakeFirebase()
        try:
            self.env.config.values.update({**fake.config_values(), **API_ON})
            _, d = self.req("POST", "/api/evalwb", {"title": "빗면"})
            did = d["id"]
            self.req("PUT", f"/api/evalwb/{did}", {"sheet": SHEET})
            self.assertEqual(self.req("PUT", f"/api/evalwb/{did}/aihelp", {"items": {"zz": {"problem": "", "solution": ""}}})[0], 400)
            st, r = self.req("PUT", f"/api/evalwb/{did}/aihelp", {"items": {"a1": {"problem": "빗면", "solution": "가짜 해설"}}})
            self.assertEqual((st, r["items"]), (200, {"a1": {"problem": "빗면", "solution": "가짜 해설"}}))
            self.assertNotIn("가짜 해설", json.dumps(self.req("GET", f"/api/evalwb/{did}")[1], ensure_ascii=False))
            seen = []
            self.app.studentai._ask = lambda p, s: seen.append(p) or json.dumps(OK, ensure_ascii=False)
            st, r = self.req("POST", f"/api/evalwb/{did}/aicheck", {"item": "a1", "question": "무엇부터 봐요?"})
            self.assertEqual((st, r["why_not"], r["connected"], r["sample"]["answer"]), (200, "", False, OK["reply"]))
            self.assertIn("가짜 해설", seen[0])
            self.env.config.values["ai_work_provider"] = "claude_cli"
            r = self.req("POST", f"/api/evalwb/{did}/aicheck", {"item": "a1", "question": "무엇부터 봐요?"})[1]
            self.assertEqual((bool(r["why_not"]), r["sample"], len(seen)), (True, None, 1))
        finally:
            for k in ("ai_enabled", "ai_work_provider", "ai_gemini_key", "ai_gemini_model"):
                self.env.config.values.pop(k, None)
            fake.close()


for _name in [n for n in dir(test_server.ServerTests) if n.startswith("test_")]:   # 물려받은 서버 시험은 여기서 다시 안 돎
    if getattr(ApiTests, _name) is getattr(test_server.ServerTests, _name):
        setattr(ApiTests, _name, None)


if __name__ == "__main__":
    unittest.main()
