"""0.6.99 외부 AI 오류 까닭 쉬운 말 안내 + 대량 AI 색인 안전장치 시험 (가짜 HTTP 응답만, 진짜 유료 API 는 부르지 않음)."""

import io
import json
import time
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

from desk import ai, folderdoc, providers
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env

ANTHROPIC_CREDIT = {"type": "error", "error": {"type": "invalid_request_error", "message":
                    "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits."}}
CASES = [
    # (이름, 상태, 본문, 화면 문구에 들어갈 말, fatal)
    ("anthropic 잔액", 400, ANTHROPIC_CREDIT, "API 크레딧(잔액)이 부족합니다", True),
    ("openai 한도(잔액)", 429, {"error": {"message": "You exceeded your current quota, please check your plan and billing details.",
                                         "type": "insufficient_quota", "code": "insufficient_quota"}}, "API 크레딧(잔액)이 부족합니다", True),
    ("compat 결제 필요", 402, {"error": {"message": "Insufficient credits", "code": 402}}, "API 크레딧(잔액)이 부족합니다", True),
    ("gemini 선불 소진", 429, {"error": {"code": 429, "message": "Your prepayment credits are depleted.",
                                        "status": "RESOURCE_EXHAUSTED"}}, "API 크레딧(잔액)이 부족합니다", True),
    ("openai 키", 401, {"error": {"message": "Incorrect API key provided: sk-fake********9999", "type": "invalid_request_error",
                                 "code": "invalid_api_key"}}, "API 키가 맞지 않거나", True),
    ("anthropic 키", 401, {"type": "error", "error": {"type": "authentication_error", "message": "invalid x-api-key"}},
     "API 키가 맞지 않거나", True),
    ("gemini 키", 400, {"error": {"code": 400, "message": "API key not valid. Please pass a valid API key.",
                                 "status": "INVALID_ARGUMENT", "details": [{"reason": "API_KEY_INVALID"}]}}, "API 키가 맞지 않거나", True),
    ("anthropic 모델", 404, {"type": "error", "error": {"type": "not_found_error", "message": "model: claude-fake-9"}},
     "설정한 모델 이름을 찾을 수 없습니다", True),
    ("openai 모델", 404, {"error": {"message": "The model `gpt-fake` does not exist or you do not have access to it.",
                                   "code": "model_not_found"}}, "설정한 모델 이름을 찾을 수 없습니다", True),
    ("gemini 모델", 404, {"error": {"code": 404, "message": "models/gemini-fake is not found for API version v1beta",
                                   "status": "NOT_FOUND"}}, "설정한 모델 이름을 찾을 수 없습니다", True),
    ("권한", 403, {"error": {"code": 403, "message": "Permission denied", "status": "PERMISSION_DENIED"}}, "권한이 없습니다", True),
    ("anthropic 길이", 400, {"type": "error", "error": {"type": "invalid_request_error",
                                                      "message": "prompt is too long: 210000 tokens > 200000 maximum"}},
     "보낸 글이 너무 길어", False),
    ("openai 길이", 400, {"error": {"message": "This model's maximum context length is 128000 tokens.",
                                   "code": "context_length_exceeded"}}, "보낸 글이 너무 길어", False),
    ("anthropic 잦음", 429, {"type": "error", "error": {"type": "rate_limit_error", "message": "rate limit exceeded"}},
     "잠시", False),
    ("gemini 분당 한도", 429, {"error": {"code": 429, "message": "You exceeded your current quota, please check your plan and billing details.",
                                        "status": "RESOURCE_EXHAUSTED"}}, "잠시(1~2분) 기다렸다가", False),
    # 0.6.99 검토: OpenAI 무료 등급 분당 한도도 끝에 '.../account/billing' 주소를 적어 옴 → 잔액 부족 아님, 멈추지 않음
    ("openai 분당 한도", 429, {"error": {"message": "Rate limit reached for gpt-fake on requests per min (RPM): Limit 3, Used 3. "
                                        "You can increase your rate limit by adding a payment method to your account at "
                                        "https://platform.openai.com/account/billing.", "type": "requests",
                                        "code": "rate_limit_exceeded"}}, "잠시(1~2분) 기다렸다가", False),
]


def fake_http(status, body):
    raw = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode("utf-8")
    return urllib.error.HTTPError("https://api.example.invalid/v1", status, "error", {}, io.BytesIO(raw))


class ErrorMessageTests(unittest.TestCase):
    def call(self, err):
        opener = mock.Mock()
        opener.open.side_effect = err
        with mock.patch("desk.providers.urllib.request.build_opener", return_value=opener):
            with self.assertRaises(providers.APIError) as caught:
                providers._request("https://api.example.invalid/v1", {}, {"x": 1})
        return caught.exception

    def test_each_provider_error_body_becomes_easy_korean(self):
        for name, status, body, words, fatal in CASES:
            with self.subTest(name):
                e = self.call(fake_http(status, body))
                self.assertIsInstance(e, ai.AIError)            # 예전처럼 ai.AIError 로 잡힘
                self.assertIn(f"({status})", str(e))
                self.assertIn(words, str(e))
                self.assertEqual(e.fatal, fatal)
                self.assertNotIn("sk-fake", str(e))

    def test_unknown_error_keeps_generic_text_plus_short_safe_reason(self):
        e = self.call(fake_http(400, {"error": {"type": "invalid_request_error",
                                                "message": "temperature: must be between 0 and 1"}}))
        self.assertIn("서비스 상태와 모델 설정을 확인하세요", str(e))
        self.assertIn("서비스 안내: temperature: must be between 0 and 1", str(e))
        self.assertFalse(e.fatal)
        # 서비스가 보낸 글을 되돌려 준 것(한글)·키처럼 보이는 글·긴 글은 화면·기록에 남기지 않음
        echoed = {"error": {"message": 'Invalid value for input: "가짜 학생 상담 내용 비밀 문장" key sk-fakeabcdefghijklmnop '
                                       + "x" * 300}}
        e = self.call(fake_http(400, echoed))
        self.assertNotIn("가짜", str(e))
        self.assertNotIn("sk-fake", str(e))
        self.assertLess(len(str(e)), 250)
        # 영문 이름(따옴표 안 띄어쓴 값)·이메일도 남기지 않음. 짧은 모델 이름은 남김
        e = self.call(fake_http(400, {"error": {"message": "bad input 'Fake Student' from fake.teacher@example.invalid "
                                                           "for model 'gpt-fake'"}}))
        self.assertNotIn("Fake Student", str(e))
        self.assertNotIn("@", str(e))
        self.assertIn("gpt-fake", str(e))
        # 본문이 JSON 이 아니면 예전 안내만
        e = self.call(fake_http(400, b"<html>PRIVATE</html>"))
        self.assertNotIn("PRIVATE", str(e))
        self.assertTrue(str(e).endswith("서비스 상태와 모델 설정을 확인하세요."))


def make_files(root, n):
    root.mkdir(parents=True, exist_ok=True)
    for i in range(n):
        (root / f"가짜 문서 {i:02d}.txt").write_text(f"가짜 업무 문서 {i} 번째 내용입니다. 협의회 회의록", encoding="utf-8")


class BatchSafetyTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.folder = Path(self.env.tmp.name) / "work"
        make_files(self.folder, 5)
        self.out = Path(self.env.tmp.name) / "out"
        self.env.config.values.update({"folderdoc_folder": str(self.folder), "ai_enabled": True,
                                       "ai_work_provider": "anthropic", "ai_anthropic_model": "claude-fake",
                                       "ai_anthropic_key": "fake-key"})
        self.job = folderdoc.Job(self.env.db, self.env.config, self.out)

    def tearDown(self):
        self.env.close()

    def run_job(self, fn, **kw):
        with mock.patch.object(ai, "summarize_item", fn):
            self.job.start_index(with_ai=True, **kw)
            self.job.thread.join(120)   # 윈도우 CI 가 붐빌 때 10초를 넘겨 다음 시작이 '진행 중' 오류가 났음
        return self.job.status()

    def test_stops_after_two_same_fatal_errors(self):
        calls = []

        def fail(*a, **k):
            calls.append(1)
            raise providers.http_error(400, json.dumps(ANTHROPIC_CREDIT).encode())
        st = self.run_job(fail)
        self.assertEqual(len(calls), folderdoc.FATAL_STOP)   # 5개 중 2번만 보내고 멈춤
        self.assertEqual(st["failed"], "index")
        self.assertIn("API 크레딧(잔액)이 부족합니다", st["error"])
        self.assertIn("2번 잇달아", st["error"])
        logs = self.env.db.query("SELECT message FROM logs WHERE message LIKE 'AI 요약을 멈췄습니다%'")
        self.assertEqual(len(logs), 1)                       # 같은 오류를 한 번만 기록

    def test_fatal_errors_not_in_a_row_do_not_stop(self):
        seq = iter(["credit", "ok", "credit", "ok", "ok"])

        def mixed(*a, **k):
            if next(seq) == "credit":
                raise providers.http_error(400, json.dumps(ANTHROPIC_CREDIT).encode())
            return "한 줄 요약: 가짜"
        st = self.run_job(mixed)
        self.assertIsNone(st["error"])
        self.assertEqual(st["result"]["summarized"], 3)

    def test_cli_fatal_error_also_stops(self):
        """CLI 도 '모델 이름' 같은 다시 해도 안 되는 오류는 같은 규칙으로 멈춤 (비용 확인은 API 만)."""
        self.env.config.values["ai_work_provider"] = "claude_cli"
        calls = []

        def fail(*a, **k):
            calls.append(1)
            raise ai.AIError("Claude Code CLI 가 답하지 못했습니다 (종료 코드 1). 모델 이름을 확인하세요.", kind="model", fatal=True)
        st = self.run_job(fail)
        self.assertEqual(len(calls), 2)
        self.assertIn("멈췄습니다", st["error"])

    def test_stop_button_stops_ai_loop(self):
        calls = []

        def slow(*a, **k):
            calls.append(1)
            self.job.stop()        # 첫 파일을 요약하는 동안 [멈추기]
            return "한 줄 요약: 가짜"
        st = self.run_job(slow)
        self.assertEqual(len(calls), 1)
        self.assertIsNone(st["error"])
        self.assertTrue(st["result"]["stopped"])

    def test_stop_while_summary_raises_is_not_an_error(self):
        calls = []

        def stopped(*a, stop=None, **k):
            calls.append(1)
            self.job.stop()
            raise ai.AIError("업무 데스크를 끄는 중이라 요약을 멈췄습니다")
        st = self.run_job(stopped)
        self.assertEqual(len(calls), 1)
        self.assertIsNone(st["error"])
        self.assertTrue(st["result"]["stopped"])


class PaidConfirmTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.folder = Path(self.env.tmp.name) / "work"
        self.out = Path(self.env.tmp.name) / "out"
        self.env.config.values.update({"folderdoc_folder": str(self.folder), "ai_enabled": True,
                                       "ai_openai_model": "gpt-fake", "ai_openai_key": "fake-key",
                                       "ai_claude_cli_model": "sonnet", "ai_model": "fake-local-model"})
        self.job = folderdoc.Job(self.env.db, self.env.config, self.out)

    def tearDown(self):
        self.env.close()

    def start(self, provider, **kw):
        self.env.config.values["ai_work_provider"] = provider
        with mock.patch.object(ai, "summarize_item", lambda *a, **k: "한 줄 요약: 가짜"), \
                mock.patch.object(ai, "check_local"):
            self.job.start_index(with_ai=True, **kw)
            self.job.thread.join(120)   # 윈도우 CI 가 붐빌 때 10초를 넘겨 다음 시작이 '진행 중' 오류가 났음
        return self.job.status()

    def test_confirm_only_for_paid_api_above_30(self):
        make_files(self.folder, 31)
        for provider in ("openai", "anthropic", "gemini", "compat"):
            with self.subTest(provider), self.assertRaises(folderdoc.NeedConfirm) as caught:
                self.env.config.values[f"ai_{provider}_model"] = "fake-model"
                self.env.config.values["ai_work_provider"] = provider
                self.job.start_index(with_ai=True)
            self.assertEqual(caught.exception.count, 31)
            self.assertIn("AI 로 31개 파일을 요약합니다. 유료 API 크레딧이 쓰입니다. 계속할까요?", str(caught.exception))
        self.assertIsNone(self.job.busy())                    # 묻기만 하고 시작하지 않음
        for provider in ("claude_cli", "local"):              # CLI·이 PC 의 LM Studio 는 묻지 않음
            with self.subTest(provider):
                st = self.start(provider)
                self.assertIsNone(st["error"])
        self.env.db.execute("UPDATE folder_files SET summary = NULL")
        st = self.start("openai", confirm=True)               # [계속]을 누르면 시작
        self.assertEqual(st["result"]["summarized"], 31)
        self.assertEqual(folderdoc.pending_summaries(self.env.db, self.folder), 0)   # 다 요약하면 다시 묻지 않음
        self.job.start_index(with_ai=False)                   # AI 없이 읽기만은 묻지 않음
        self.job.thread.join(120)   # 윈도우 CI 가 붐빌 때 10초를 넘겨 다음 시작이 '진행 중' 오류가 났음

    def test_thirty_files_do_not_ask(self):
        make_files(self.folder, 30)
        st = self.start("openai")
        self.assertEqual(st["result"]["summarized"], 30)


class ConfirmApiTests(ApiBase):
    def test_index_api_returns_need_confirm_then_starts_with_confirm(self):
        folder = Path(self.env.tmp.name) / "work"
        make_files(folder, 35)
        self.env.config.values.update({"folderdoc_folder": str(folder), "ai_enabled": True, "ai_work_provider": "gemini",
                                       "ai_gemini_model": "gemini-fake", "ai_gemini_key": "fake-key"})
        code, r = self.req("POST", "/api/folderdoc/index", {"ai": True})
        self.assertEqual(code, 200)
        self.assertEqual((r["need_confirm"], r["count"]), (True, 35))
        self.assertFalse(self.app.folderdoc.busy())
        # 윈도우 CI 는 느려서 10초 안에 35개를 못 끝낼 수 있음 → 가짜 요약을 건 채로 끝날 때까지(최대 2분) 기다림.
        # 덜 끝난 채 가짜를 풀면 남은 파일이 진짜 외부 API 를 부르고, 시험 정리(DB 닫기)와 겹쳐 시험 전체가 멈춤
        with mock.patch.object(ai, "summarize_item", lambda *a, **k: "한 줄 요약: 가짜"):
            code, r = self.req("POST", "/api/folderdoc/index", {"ai": True, "confirm": True})
            self.assertEqual((code, r), (200, {"ok": True}))
            deadline = time.monotonic() + 120
            while self.app.folderdoc.busy() and time.monotonic() < deadline:
                time.sleep(0.05)
            if self.app.folderdoc.busy():
                self.req("POST", "/api/folderdoc/stop", {})
                while self.app.folderdoc.busy() and time.monotonic() < deadline + 30:
                    time.sleep(0.05)
                self.fail("가짜 요약 35개가 2분 안에 끝나지 않음")
        self.assertEqual(self.app.folderdoc.status()["result"]["summarized"], 35)
        code, r = self.req("POST", "/api/folderdoc/stop", {})
        self.assertEqual(code, 200)


if __name__ == "__main__":
    unittest.main()
