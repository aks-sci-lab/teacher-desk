import io
import json
import time
import unittest
import urllib.error
from unittest.mock import Mock, patch

from desk import ai, providers
from desk.collect import add_text_item
from desk.config import Config
from desk.telegram import Bot
from tests.fake_telegram import FakeTelegram
from tests.test_collect import Env
from tests import test_server
from tests.test_telegram_more import CHAT, msg, press


RESPONSES = {
    "openai": {"status": "completed", "output": [
        {"type": "reasoning", "summary": []},
        {"type": "message", "content": [{"type": "output_text", "text": "공개 답변"}]}]},
    "anthropic": {"stop_reason": "end_turn", "content": [{"type": "text", "text": "공개 답변"}]},
    "gemini": {"candidates": [{"finishReason": "STOP", "content": {"parts": [
        {"text": "숨길 생각", "thought": True}, {"text": "공개 답변"}]}}]},
    "compat": {"choices": [{"message": {"content": "공개 답변"}}]},
}


class ProviderTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.env.db.replace_students([{"number": 7, "name": "최별빛"}])
        self.env.config.update({f"ai_{p}_{field}": "test-key" if field == "key" else "test-model"
                                for p in providers.EXTERNAL for field in ("key", "model")})
        self.env.config.update({"ai_compat_base": "https://openrouter.ai/api/v1"})

    def tearDown(self):
        self.env.close()

    def ask(self, provider="openai", question="달이 빛나는 원리를 설명해 줘", confirmed=True):
        return providers.ask(self.env.db, self.env.config, question, provider=provider, confirmed=confirmed)

    def test_external_payloads_have_only_explicit_question_not_private_records(self):
        add_text_item(self.env.db, "cool", "내부 공문 내용은 전송하지 않습니다", title="비공개 학교 자료")
        for provider in providers.EXTERNAL:
            with self.subTest(provider=provider), patch("desk.providers._request", return_value=RESPONSES[provider]) as request:
                self.assertEqual(self.ask(provider), "공개 답변")
                url, headers, payload = request.call_args.args
                self.assertTrue(url.startswith("https://"))
                self.assertNotIn("test-key", url)
                if provider in ("openai", "compat"):
                    self.assertEqual(headers["Authorization"], "Bearer " + "test-key")
                else:
                    self.assertIn("test-key", headers.values())
                encoded = json.dumps(payload, ensure_ascii=False)
                for private in ("최별빛", "비공개 학교 자료", "내부 공문"):
                    self.assertNotIn(private, encoded)
                self.assertIn("달이 빛나는 원리", encoded)
                self.assertIn("test-model", url if provider == "gemini" else payload["model"])
                if provider == "openai":
                    self.assertFalse(payload["store"])

    def test_memory_note_is_masked_on_the_external_path(self):
        """🧠 기억 글은 공개 자료 검사를 거치지 않으므로, 외부로 갈 때 업무자료와 같은 규칙으로 가리고 답에서 되돌림(2026-12-14)."""
        self.env.db.conn.execute("INSERT INTO eval_seat (eval_id, code, label) VALUES ('e1', 'c1', '10315 김가온')")
        self.env.db.conn.commit()
        memory = "- 최별빛 학생 보호자 연락처는 010-1234-5678 임\n- 김가온(10315)은 화요일마다 상담함"
        question = "달이 빛나는 원리를 설명해 줘"
        reply = {"choices": [{"message": {"content": "[학생1]·[이름1] 건은 [전화1] 로 연락"}}]}
        with patch("desk.providers._request", return_value=reply) as request:
            text = providers.ask(self.env.db, self.env.config, question, provider="compat", confirmed=True, memory=memory)
        sent = json.dumps(request.call_args.args[2], ensure_ascii=False)
        for private in ("최별빛", "010-1234-5678", "김가온", "10315"):
            self.assertNotIn(private, sent, private)
        self.assertIn("달이 빛나는 원리", sent)
        self.assertEqual(text, "최별빛·김가온 건은 010-1234-5678 로 연락")
        self.env.config.update({"ai_claude_cli_model": "sonnet"})
        with patch("desk.cliai.ask", return_value="[이름1] 확인") as cli:
            text = providers.ask(self.env.db, self.env.config, question, provider="claude_cli", confirmed=True, memory=memory)
        prompt = cli.call_args.args[2]
        self.assertNotIn("김가온", prompt)
        self.assertIn("질문:\n" + question, prompt)
        self.assertEqual(text, "김가온 확인")

    def test_consent_privacy_and_validation_fail_before_network(self):
        add_text_item(self.env.db, "edufine", "부서별 보고서 제출 대상 목록입니다", title="비공개 회의 계획 안내")
        with patch("desk.providers._request") as request:
            for question in ("최별빛의 성적", "연락처 test@example.org", "010-1234-5678",
                             "주민번호 061029-3000000", "비공개 회의 계획 안내를 설명",
                             "부서별 보고서 제출 대상 목록입니다"):
                with self.subTest(question=question), self.assertRaises(ai.AIError):
                    self.ask(question=question)
            for consent in (False, None, "true", 1):
                with self.assertRaises(ai.AIError):
                    self.ask(confirmed=consent)
            for question in ("", "가" * 4001, None):
                with self.assertRaises(ai.AIError):
                    self.ask(question=question)
            for provider in ("bad", "browser"):
                with self.assertRaises(ai.AIError):
                    self.ask(provider)
            request.assert_not_called()

    def test_local_reuses_existing_ai_without_external_consent(self):
        self.env.config.update({"ai_model": "local-model", "ai_provider": "gemini"})
        with patch("desk.providers.ai.ask", return_value="로컬 답") as ask, patch("desk.providers._request") as request:
            self.assertEqual(self.ask("local", "최별빛의 질문", confirmed=False), "로컬 답")
            self.assertEqual(ask.call_args.args[:3],
                             (self.env.config["ai_base"], "local-model", "최별빛의 질문"))
            self.assertEqual(ask.call_args.kwargs["timeout"], 300)   # 0.6.7: 90초는 학교 PC 의 Gemma 4 에 너무 짧았음
            request.assert_not_called()

    def test_missing_keys_invalid_models_and_incomplete_responses(self):
        for provider in providers.EXTERNAL:
            self.env.config.values[f"ai_{provider}_key"] = ""
            with self.assertRaises(ai.AIError):
                self.ask(provider)
            self.env.config.values[f"ai_{provider}_key"] = "test-key"
            for response in ({}, [], {"candidates": []}, {"output": [], "status": "incomplete"},
                             {"content": [{"type": "text", "text": "거절"}], "stop_reason": "refusal"},
                             {"content": [], "stop_reason": "max_tokens"}):
                with patch("desk.providers._request", return_value=response):
                    with self.assertRaises(ai.AIError):
                        self.ask(provider)
        self.env.config.values["ai_gemini_model"] = "../bad?key=oops"
        with patch("desk.providers._request") as request:
            with self.assertRaises(ai.AIError):
                self.ask("gemini")
            request.assert_not_called()

    def test_external_api_raises_token_floor_and_shows_stop_reason(self):
        self.env.config.values["ai_anthropic_key"] = "test-key"
        self.env.config.values["ai_gemini_key"] = "test-key"
        with patch("desk.providers._request", return_value=RESPONSES["anthropic"]) as req:
            providers.api_chat(self.env.config, "anthropic", "claude-sonnet", "sys", "질문", max_tokens=350)
            self.assertGreaterEqual(req.call_args.args[2]["max_tokens"], 4096)
        with patch("desk.providers._request",
                   return_value={"content": [{"type": "text", "text": "긴 답변 본문"}], "stop_reason": "max_tokens"}):
            got = providers.api_chat(self.env.config, "anthropic", "claude-sonnet", "sys", "질문", max_tokens=1200)
            self.assertIn("긴 답변 본문", got)
            self.assertIn("출력 한도에서 멈췄습니다", got)
        with patch("desk.providers._request", return_value=RESPONSES["gemini"]) as req:
            providers.api_chat(self.env.config, "gemini", "gemini-2.5-flash", "sys", "질문", max_tokens=500)
            self.assertGreaterEqual(req.call_args.args[2]["generationConfig"]["maxOutputTokens"], 4096)
        with patch("desk.providers._request", return_value={"candidates": [{"finishReason": "MAX_TOKENS", "content": {"parts": []}}]}):
            with self.assertRaisesRegex(ai.AIError, "MAX_TOKENS"):
                providers.api_chat(self.env.config, "gemini", "gemini-2.5-flash", "sys", "질문", max_tokens=500)

    def test_prompt_caching_payloads_for_anthropic_openai_and_gemini(self):
        self.env.config.values["ai_anthropic_key"] = "test-key"
        self.env.config.values["ai_openai_key"] = "test-key"
        self.env.config.values["ai_gemini_key"] = "test-key"
        doc_ctx = "규칙 안내\n\n[지금 화면: 문서]\n" + ("긴 학교 계획서 본문 내용입니다. " * 40)
        turn1 = f"{doc_ctx}\n\n질문: 첫 번째 질문"
        turn2 = f"{doc_ctx}\n\n[앞 대화]\n교사: 첫 번째 질문\n비서: 답\n\n질문: 두 번째 질문"

        anth_resp = {**RESPONSES["anthropic"], "usage": {"cache_read_input_tokens": 1200, "cache_creation_input_tokens": 0}}
        with patch("desk.providers._request", return_value=anth_resp) as req, patch("desk.providers.applog.event") as ev:
            providers.api_chat(self.env.config, "anthropic", "claude-sonnet", "시스템 안내", turn2)
            payload = req.call_args.args[2]
            self.assertEqual(payload["system"][0]["cache_control"], {"type": "ephemeral"})
            blocks = payload["messages"][0]["content"]
            self.assertEqual(len(blocks), 2)
            self.assertEqual(blocks[0]["cache_control"], {"type": "ephemeral"})
            self.assertIn("[지금 화면: 문서]", blocks[0]["text"])
            self.assertIn("두 번째 질문", blocks[1]["text"])
            self.assertNotIn("두 번째 질문", blocks[0]["text"])
            self.assertTrue(any(c.args[:2] == ("ai", "프롬프트 캐시") and c.kwargs.get("cache_read") == 1200 for c in ev.call_args_list))

        with patch("desk.providers._request", return_value=RESPONSES["openai"]) as req:
            providers.api_chat(self.env.config, "openai", "gpt-5-mini", "시스템 안내", turn1)
            k1 = req.call_args.args[2]["prompt_cache_key"]
            providers.api_chat(self.env.config, "openai", "gpt-5-mini", "시스템 안내", turn2)
            k2 = req.call_args.args[2]["prompt_cache_key"]
            self.assertEqual(k1, k2)   # 같은 문서·규칙이면 같은 캐시 키
            self.assertTrue(k1.startswith("td-"))
            self.assertNotIn("계획서", k1)

        with patch("desk.providers._request", return_value=RESPONSES["gemini"]) as req:
            providers.api_chat(self.env.config, "gemini", "gemini-2.5-flash", "시스템 안내", turn2)
            parts = req.call_args.args[2]["contents"][0]["parts"]
            self.assertEqual(len(parts), 2)
            self.assertIn("[지금 화면: 문서]", parts[0]["text"])
            self.assertIn("두 번째 질문", parts[1]["text"])

    def test_transport_no_proxy_no_redirect_timeout_and_sanitized_errors(self):
        opener = Mock()
        opener.open.return_value = io.BytesIO(b'{"ok": true}')
        with patch("desk.providers.urllib.request.build_opener", return_value=opener) as build:
            self.assertEqual(providers._request("https://api.openai.com/v1/responses", {"Authorization": "Bearer fake"},
                                                {"input": "public"}), {"ok": True})
            self.assertEqual(build.call_args.args[0].proxies, {})
            self.assertIsInstance(build.call_args.args[1], providers.NoRedirect)
            self.assertEqual(opener.open.call_args.kwargs["timeout"], 90)
            req = opener.open.call_args.args[0]
            self.assertEqual(json.loads(req.data), {"input": "public"})
        with self.assertRaises(ai.AIError):
            providers.NoRedirect().redirect_request(None, None, 302, "", {}, "https://example.org")
        for body in (b"not-json", b"x" * (providers.MAX_RESPONSE + 1)):
            opener.open.return_value = io.BytesIO(body)
            with patch("desk.providers.urllib.request.build_opener", return_value=opener):
                with self.assertRaises(ai.AIError):
                    providers._request("https://api.openai.com/v1/responses", {}, {})
        for error in (urllib.error.HTTPError("https://test", 401, "PRIVATE test-key", {}, io.BytesIO(b"PRIVATE")),
                      urllib.error.URLError("PRIVATE test-key")):
            opener.open.side_effect = error
            with patch("desk.providers.urllib.request.build_opener", return_value=opener):
                with self.assertRaises(ai.AIError) as caught:
                    providers._request("https://api.openai.com/v1/responses", {}, {})
                self.assertNotIn("PRIVATE", str(caught.exception))
                self.assertNotIn("test-key", str(caught.exception))

    def test_config_persistence_secret_masking_deletion_and_atomic_validation(self):
        config = self.env.config
        config.update({"ai_provider": "gemini"})
        self.assertEqual(config["ai_work_provider"], "gemini")
        config.update({"ai_work_provider": "anthropic"})
        self.assertEqual(config["ai_provider"], "anthropic")
        config.update({"ai_provider": "browser"})
        self.assertEqual(config["ai_work_provider"], "anthropic")
        config.update({"ai_provider": "gemini"})
        restored = Config(config.path)
        self.assertEqual(restored["ai_provider"], "gemini")
        self.assertEqual(restored["ai_work_provider"], "gemini")
        self.assertNotIn("test-key", json.dumps(restored.public()))
        for provider in providers.EXTERNAL:
            self.assertTrue(restored.public()[f"ai_{provider}_key_set"])
        for changes in ({"ai_provider": "bad"}, {"ai_openai_model": "bad/model?"},
                        {"ai_openai_key": "newline\nkey"}, {"ai_gemini_key": "한글"},
                        {"ai_anthropic_model": True}, {"ai_openai_key": "a" * 513}):
            before = config.public()
            with self.assertRaises(ValueError):
                config.update({**changes, "school_name": "저장하지 않을 값"})
            self.assertEqual(config.public(), before)
        config.update({"ai_gemini_key": ""})
        self.assertFalse(Config(config.path).public()["ai_gemini_key_set"])


class ModelListTests(unittest.TestCase):
    """0.6.4 모델 목록 불러오기: API 키로 목록만 읽고(GET, 질문 없음) 글 대화용 모델만 남김."""
    LISTS = {
        "openai": {"data": [{"id": "gpt-4.1"}, {"id": "gpt-4o-mini"}, {"id": "o3"}, {"id": "dall-e-3"},
                            {"id": "gpt-4o-audio-preview"}, {"id": "text-embedding-3-small"}, {"id": "whisper-1"},
                            {"id": "gpt-4o-realtime-preview"}, {"id": "bad/name"}]},
        "anthropic": {"data": [{"id": "claude-sonnet-4-5"}, {"id": "claude-haiku-4-5"}]},
        "gemini": {"models": [
            {"name": "models/gemini-2.5-flash", "supportedGenerationMethods": ["generateContent", "countTokens"]},
            {"name": "models/gemini-2.5-pro", "supportedGenerationMethods": ["generateContent"]},
            {"name": "models/text-embedding-004", "supportedGenerationMethods": ["embedContent"]},
            {"name": "models/gemini-embedding-001", "supportedGenerationMethods": ["generateContent"]}]},
        "compat": {"data": [{"id": "google/gemini-2.5-flash"}, {"id": "openai/gpt-5-mini"}, {"id": "bad name"}]},
    }

    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def test_lists_only_chat_models_with_get_and_no_question(self):
        self.env.config.update({f"ai_{p}_key": "saved-key" for p in providers.EXTERNAL})
        self.env.config.update({"ai_compat_base": "https://openrouter.ai/api/v1"})
        expected = {"openai": ["o3", "gpt-4o-mini", "gpt-4.1"], "anthropic": ["claude-sonnet-4-5", "claude-haiku-4-5"],
                    "gemini": ["gemini-2.5-flash", "gemini-2.5-pro"], "compat": ["openai/gpt-5-mini", "google/gemini-2.5-flash"]}
        for provider in providers.EXTERNAL:
            with self.subTest(provider=provider), patch("desk.providers._request", return_value=self.LISTS[provider]) as request:
                self.assertEqual(providers.list_models(self.env.config, provider), expected[provider])
                url, headers, payload = request.call_args.args
                self.assertIsNone(payload)          # GET: 보내는 내용 없음
                self.assertTrue(url.startswith("https://"))
                self.assertNotIn("saved-key", url)
                self.assertIn("saved-key", " ".join(headers.values()))

    def test_typed_key_wins_and_errors_before_network(self):
        with patch("desk.providers._request", return_value=self.LISTS["anthropic"]) as request:
            for provider, key in (("openai", ""), ("local", "k"), ("browser", "k"), ("anthropic", "한글키")):
                with self.subTest(provider=provider), self.assertRaises(ai.AIError):
                    providers.list_models(self.env.config, provider, key)
            request.assert_not_called()
            self.env.config.update({"ai_anthropic_key": "saved-key"})
            providers.list_models(self.env.config, "anthropic", "typed-key")
            self.assertEqual(request.call_args.args[1]["x-api-key"], "typed-key")
        with patch("desk.providers._request", return_value={"data": []}), self.assertRaises(ai.AIError):
            providers.list_models(self.env.config, "anthropic")
        with patch("desk.providers._request", return_value={"oops": 1}), self.assertRaises(ai.AIError):
            providers.list_models(self.env.config, "anthropic")


class ProviderApiTests(unittest.TestCase):
    setUpClass = classmethod(test_server.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(test_server.ServerTests.tearDownClass.__func__)
    req = test_server.ServerTests.req

    def test_api_authentication_validation_and_no_private_context(self):
        body = {"provider": "openai", "question": "공개 질문", "confirmed": True}
        with patch("desk.server.providers.ask", return_value="답변") as ask:
            self.assertEqual(self.req("POST", "/api/ai/question", body, token=False)[0], 401)
            ask.assert_not_called()
            self.assertEqual(self.req("POST", "/api/ai/question", body),
                             (200, {"text": "답변", "provider": "openai", "refs": []}))
            self.assertEqual(ask.call_args.args[2], "공개 질문")
            self.assertTrue(ask.call_args.kwargs["confirmed"])
            # 채팅창 일반 질문은 🧠 기억을 함께 보내고(12-05 선생님), 보낸 그대로를 화면에 돌려줌 (12-24)
            from desk import chatmem
            chatmem.add(self.env.db, "학년 협의회는 매달 둘째 주 화요일")
            r = self.req("POST", "/api/ai/question", {**body, "menu": "general"})[1]
            self.assertEqual([(x["kind"], x["label"]) for x in r["refs"]], [("memory", "기억 1")])
            self.assertEqual(r["refs"][0]["text"], ask.call_args.kwargs["memory"])
            self.assertIn("둘째 주 화요일", r["refs"][0]["text"])
        for body in ({}, {"provider": "local", "question": ["bad"]},
                     {"provider": "local", "question": "x" * 4001},
                     {"provider": "browser", "question": "hello"},
                     {"provider": "openai", "question": "hello"}):
            self.assertEqual(self.req("POST", "/api/ai/question", body)[0], 400)
        self.env.config.update({"ai_openai_key": "SECRET-KEY", "ai_provider": "openai"})
        self.assertNotIn("SECRET-KEY", json.dumps(self.req("GET", "/api/state")[1]))

    def test_models_api_local_and_external(self):
        from tests.test_ai_register import FakeLMStudio
        fake = FakeLMStudio()
        try:
            self.env.config.update({"ai_base": fake.base, "ai_model": "qwen3-8b"})
            self.assertEqual(self.req("POST", "/api/ai/models", {"provider": "local"}),
                             (200, {"models": ["qwen3-8b"], "current": "qwen3-8b"}))
            self.assertEqual(self.req("POST", "/api/ai/models", {"provider": "local", "base": "https://api.openai.com/v1"})[0], 400)
        finally:
            fake.close()
        self.assertEqual(self.req("POST", "/api/ai/models", {"provider": "gemini"}, token=False)[0], 401)
        with patch("desk.server.providers.list_models", return_value=["gemini-2.5-flash"]) as lm:
            self.assertEqual(self.req("POST", "/api/ai/models", {"provider": "gemini", "key": "typed"})[1]["models"],
                             ["gemini-2.5-flash"])
            self.assertEqual(lm.call_args.args[1:], ("gemini", "typed"))
        self.assertEqual(self.req("POST", "/api/ai/models", {"provider": "browser"})[0], 400)


class TelegramProviderTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.fake = FakeTelegram()
        self.env.config.values.update(telegram_token="TEST:TOKEN", telegram_api_base=self.fake.base,
                                      ai_provider="openai")
        self.bot = Bot(self.env.db, self.env.config, self.env.collector)
        self.bot.sync = True
        self.env.db.set_meta("telegram_chat_id", CHAT)

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def button(self):
        return self.fake.sent[-1]["reply_markup"]["inline_keyboard"][0][0]["callback_data"]

    def test_external_requires_explicit_one_time_confirmation(self):
        with patch("desk.providers.ask", return_value="일반 답변") as ask:
            self.bot.handle_update(msg("/ask 달은 왜 빛나?"))
            button = self.button()
            self.assertIn("API 요금", self.fake.sent[-1]["text"])
            ask.assert_not_called()
            self.assertIsNone(self.bot.handle_update(press(button, chat=6)))
            self.bot.handle_update(press(button))
            self.assertEqual(ask.call_args.args[2], "달은 왜 빛나?")
            self.assertEqual(ask.call_args.kwargs, {"provider": "openai", "confirmed": True})
            self.bot.handle_update(press(button))
            self.assertEqual(ask.call_count, 1)

    def test_cancel_expiry_provider_change_and_browser_never_send(self):
        with patch("desk.providers.ask") as ask:
            self.bot.handle_update(msg("/ask 공개 질문"))
            button = self.button()
            self.bot.handle_update(msg("/cancel"))
            self.bot.handle_update(press(button))
            self.bot.handle_update(msg("/ask 공개 질문"))
            button = self.button()
            next(iter(self.bot.choice_requests.values()))["expires"] = time.monotonic() - 1
            self.bot.handle_update(press(button))
            self.bot.handle_update(msg("/ask 공개 질문"))
            button = self.button()
            self.env.config.values["ai_provider"] = "gemini"
            self.bot.handle_update(press(button))
            self.env.config.values["ai_provider"] = "browser"
            self.assertIn("앱의 'AI 질문'", self.bot.handle_update(msg("/ask hello")))
            ask.assert_not_called()

    def test_existing_work_search_is_still_local(self):
        with patch.object(self.bot, "ask") as work_ask, patch("desk.providers.ask") as generic:
            self.bot.handle_update(msg("내일 회의는 언제야?"))
            button = self.fake.sent[-1]["reply_markup"]["inline_keyboard"][-1][0]["callback_data"]
            self.bot.handle_update(press(button))
            work_ask.assert_called_once()
            generic.assert_not_called()
        with patch("desk.telegram.ai.models") as models:
            status = self.bot.answer("status")
            self.assertIn("업무자료 요약·검색 (로컬)", status)
            self.assertIn("일반 질문: OpenAI", status)
            models.assert_not_called()
