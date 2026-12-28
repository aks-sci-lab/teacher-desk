"""0.6.50 외부 AI 로 보내기 전 가리기(규칙 + 로컬 LLM 거치기)와 답 되돌리기."""

import json
import unittest
from unittest.mock import patch

from desk import ai, privacy
from tests.test_collect import Env

TEXT = "최별빛 학생 어머니 홍길순 님(010-1234-5678, mom@example.com)이 서울시 가나구 다라로 12 로 서류를 보냄. 주민번호 080101-4123456"


class PrivacyTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.env.db.replace_students([{"number": 7, "name": "최별빛"}, {"number": 3, "name": "강하늘"}])
        self.env.config.update({"ai_enabled": True, "ai_work_provider": "compat", "ai_compat_base": "https://openrouter.ai/api/v1",
                                "ai_compat_model": "openai/gpt-5-mini", "ai_compat_key": "k-123", "ai_local_guard": True})
        self.env.config.values["ai_model"] = "gemma"

    def tearDown(self):
        self.env.close()

    def test_rules_mask_students_phone_email_rrn_and_restore(self):
        self.env.config.update({"ai_local_guard": False})
        safe, m = privacy.protect(TEXT, self.env.config, self.env.db)
        for private in ("최별빛", "010-1234-5678", "mom@example.com", "080101-4123456"):
            self.assertNotIn(private, safe)
        self.assertIn("[학생2]", safe)          # 가나다순: 강하늘=1, 최별빛=2
        self.assertIn("[전화1]", safe)
        self.assertEqual(m.guard, "off")
        self.assertEqual(m.restore("[학생2] 어머니께 [전화1] 로 연락"), "최별빛 어머니께 010-1234-5678 로 연락")

    def test_local_guard_hides_what_rules_miss(self):
        seen = {}

        def fake_ask(base, model, prompt, **kw):
            seen["prompt"], seen["model"] = prompt, model
            return '답: {"people": ["홍길순", "[학생2]"], "other": ["서울시 가나구 다라로 12"]}'
        safe, m = privacy.protect(TEXT, self.env.config, self.env.db, ask=fake_ask)
        self.assertEqual(seen["model"], "gemma")                 # 로컬 LM Studio 로만 물음
        self.assertNotIn("최별빛", seen["prompt"])                 # 로컬에도 규칙 가림 뒤 글
        self.assertNotIn("홍길순", safe)
        self.assertNotIn("다라로", safe)
        self.assertIn("[이름1]", safe)
        self.assertEqual(m.guard, "ok")
        self.assertEqual(m.restore("[이름1] 님 주소 [개인정보1]"), "홍길순 님 주소 서울시 가나구 다라로 12")
        self.assertEqual(self.env.db.get_meta("privacy_guard")["state"], "ok")

    def test_guard_falls_back_to_rules_when_local_ai_missing(self):
        def down(*a, **kw):
            raise ai.AIError("LM Studio 에 연결할 수 없습니다.")
        safe, m = privacy.protect(TEXT, self.env.config, self.env.db, ask=down)
        self.assertEqual(m.guard, "fallback")
        self.assertNotIn("최별빛", safe)
        self.assertIn("홍길순", safe)                              # 규칙이 모르는 이름은 남음 (화면에 안내)
        meta = self.env.db.get_meta("privacy_guard")
        self.assertEqual(meta["state"], "fallback")
        self.assertIn("LM Studio", meta["reason"])

    def test_bad_local_answer_is_fallback_not_crash(self):
        safe, m = privacy.protect(TEXT, self.env.config, self.env.db, ask=lambda *a, **k: "모르겠어요")
        self.assertEqual(m.guard, "fallback")

    def test_local_answer_with_talk_and_other_braces_still_counts(self):
        """로컬 AI 가 JSON 앞뒤에 말·중괄호를 섞어 답해도 찾은 이름을 버리지 않음(전에는 규칙만 쓰고 이름이 그대로 나감)."""
        answer = '생각: {이름이 하나 보임}\n답: {"people": ["홍길순"], "other": []}\n참고 {끝}'
        safe, m = privacy.protect(TEXT, self.env.config, self.env.db, ask=lambda *a, **k: answer)
        self.assertEqual(m.guard, "ok")
        self.assertNotIn("홍길순", safe)
        self.assertEqual(privacy.parse_found('{"people": ["가", "나"], "other": ["다"]}'), (["가", "나"], ["다"]))
        self.assertEqual(privacy.parse_found("{}"), ([], []))                    # 찾은 것이 없다는 빈 답은 그대로 받음
        self.assertEqual(privacy.parse_found('{"note": 1} {"people": ["가"]}'), (["가"], []))
        for bad in ("", "모르겠어요", "{이름 없음}", '["홍길순"]', '{"people": "홍길순"}'):
            with self.assertRaises(ValueError):
                privacy.parse_found(bad)

    def test_guard_checks_chunk_borders(self):
        """조각 경계(3,000자)에 걸친 이름은 앞뒤 조각을 겹쳐 살펴서 찾음(예전엔 두 조각에 반씩 잘려 빠짐)."""
        text = "a " * 1499 + "홍길순 님이 서류를 보냄. " + "b " * 200          # '홍길순' 이 2998~3000 번째 글자
        self.assertEqual(text[2998:3001], "홍길순")

        def fake_ask(base, model, prompt, **kw):
            body = prompt.split("[글]\n", 1)[1]
            return json.dumps({"people": ["홍길순"] if "홍길순" in body else [], "other": []}, ensure_ascii=False)
        safe, m = privacy.protect(text, self.env.config, self.env.db, ask=fake_ask)
        self.assertNotIn("홍길순", safe)
        self.assertEqual(m.guard, "ok")

    def test_guard_find_is_hidden_everywhere_and_long_text_is_partial(self):
        """한 조각에서 찾은 글자는 글 전체에서 가리고, 24,000자 넘는 글은 앞부분만 살폈다고 남김."""
        text = "홍길순 님 민원. " + "a " * 13000 + "뒤쪽에도 홍길순 님, 그리고 남궁민수 님"
        self.assertGreater(len(text), privacy.GUARD_MAX)
        asked = []

        def fake_ask(base, model, prompt, **kw):
            body = prompt.split("[글]\n", 1)[1]
            asked.append(body)
            return json.dumps({"people": [n for n in ("홍길순", "남궁민수") if n in body], "other": []}, ensure_ascii=False)
        safe, m = privacy.protect(text, self.env.config, self.env.db, ask=fake_ask)
        self.assertNotIn("홍길순", safe)                           # 살피지 않은 뒷부분의 같은 이름도 가림
        self.assertIn("남궁민수", safe)                             # 뒷부분에만 있는 이름은 로컬 AI 가 못 봄 → 상태로 알림
        self.assertFalse(any("남궁민수" in body for body in asked))
        self.assertEqual(m.guard, "partial")
        meta = self.env.db.get_meta("privacy_guard")
        self.assertEqual(meta["state"], "partial")
        self.assertIn("24,000", meta["reason"])

    def test_api_work_ai_sends_masked_and_restores_answer(self):
        """업무자료 AI = OpenAI 호환 API: 외부로 가는 글에는 이름·번호가 없고, 답은 원래 이름으로 돌아옴."""
        def guard(base, model, prompt, **kw):
            return json.dumps({"people": ["홍길순"], "other": []}, ensure_ascii=False)
        model = ai.pick_model(self.env.config)
        self.assertEqual(model, "api:compat:openai/gpt-5-mini")
        self.assertEqual(ai.model_label(model), "OpenAI 호환 API · openai/gpt-5-mini")
        reply = {"choices": [{"message": {"content": "[학생2] 건은 [이름1] 님께 [전화1] 로 회신"}}]}
        with patch("desk.ai._ask_lm", side_effect=lambda base, m, prompt, *a, **k: guard(base, m, prompt)), \
                patch("desk.providers._request", return_value=reply) as request:
            text = ai.ask(self.env.config["ai_base"], model, TEXT, db=self.env.db)
        url, headers, payload = request.call_args.args
        self.assertEqual(url, "https://openrouter.ai/api/v1/chat/completions")
        sent = json.dumps(payload, ensure_ascii=False)
        for private in ("최별빛", "홍길순", "010-1234-5678", "080101-4123456", "mom@example.com"):
            self.assertNotIn(private, sent)
        self.assertEqual(text, "최별빛 건은 홍길순 님께 010-1234-5678 로 회신")

    def test_cli_work_ai_also_goes_through_guard(self):
        self.env.config.update({"ai_work_provider": "claude_cli"})
        model = ai.pick_model(self.env.config)
        with patch("desk.ai._ask_lm", return_value='{"people": ["홍길순"], "other": []}') as lm, \
                patch("desk.cliai.ask", return_value="[이름1] 확인") as cli:
            self.assertEqual(ai.ask(self.env.config["ai_base"], model, TEXT, db=self.env.db), "홍길순 확인")
        lm.assert_called_once()
        self.assertNotIn("홍길순", cli.call_args.args[2])

    def test_local_work_ai_restores_student_tokens(self):
        self.env.config.update({"ai_work_provider": "local"})
        with patch("desk.ai._ask_lm", return_value="[학생1] 결석") as lm:
            text = ai.ask(self.env.config["ai_base"], "gemma", ai.mask_names("강하늘 결석", ["강하늘", "최별빛"]),
                          db=self.env.db)
        self.assertNotIn("강하늘", lm.call_args.args[2])
        self.assertEqual(text, "강하늘 결석")

    def test_new_install_defaults_to_external_without_local_guard(self):
        """0.6.50 선생님 "기본은 로컬 ai 사용 안하게, 고급 사용자만": 새 설치는 CLI, 로컬 거치기 끔. 저장된 local 은 그대로."""
        from desk.config import Config
        fresh = Config(self.env.config.path.parent / "fresh.json")
        self.assertEqual(fresh["ai_work_provider"], "claude_cli")
        self.assertEqual(fresh["ai_provider"], "claude_cli")
        self.assertFalse(fresh["ai_local_guard"])
        old = self.env.config.path.parent / "old.json"
        old.write_text(json.dumps({"ai_work_provider": "local", "ai_provider": "local"}), encoding="utf-8")
        self.assertEqual(Config(old)["ai_work_provider"], "local")
        with patch("desk.ai._ask_lm") as lm, patch("desk.cliai.ask", return_value="ok") as cli:
            self.assertEqual(ai.ask("", ai.pick_model(fresh), "최별빛", db=self.env.db), "ok")
        lm.assert_not_called()                                    # 로컬 거치기 끔: LM Studio 를 부르지 않음
        self.assertNotIn("최별빛", cli.call_args.args[2])

    def test_compat_base_must_be_https(self):
        with self.assertRaises(ValueError):
            self.env.config.update({"ai_compat_base": "http://192.168.0.5:1234/v1"})
        self.env.config.update({"ai_compat_base": "https://openrouter.ai/api/v1/"})
        self.assertEqual(self.env.config["ai_compat_base"], "https://openrouter.ai/api/v1")


if __name__ == "__main__":
    unittest.main()
