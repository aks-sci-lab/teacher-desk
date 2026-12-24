"""AI 가 계속 실패하면 화면에 한 줄로 알리기 (desk/aihealth.py, 2026-12-24). 가짜 오류 글만, 진짜 AI 는 부르지 않음."""

import json
import unittest
from datetime import datetime, timezone
from unittest import mock

from desk import ai, aihealth, cliai, providers

NOW = datetime(2026, 12, 24, 11, 0)
CFG = {"ai_enabled": True, "ai_work_provider": "anthropic", "ai_anthropic_key": "k", "ai_anthropic_model": "claude-fake"}


def http(status, message, kind="invalid_request_error"):
    return providers.http_error(status, json.dumps({"error": {"type": kind, "message": message}}).encode())


class ResetTests(unittest.TestCase):
    def test_reset_times(self):
        utc = datetime(2027, 1, 1, tzinfo=timezone.utc).astimezone().replace(tzinfo=None)
        for text, want in [
            ("You will regain access on 2027-01-01 at 00:00 UTC.", utc),
            ("Claude AI usage limit reached|1798765200", datetime.fromtimestamp(1798765200)),
            ("You've hit your limit · resets 3pm (Asia/Seoul)", datetime(2026, 12, 24, 15, 0)),
            ("5-hour limit reached ∙ resets 9:30am", datetime(2026, 12, 25, 9, 30)),
            ("You've hit your weekly limit · resets Dec 28 at 9am", datetime(2026, 12, 28, 9, 0)),
            ("resets Jan 2 at 12am", datetime(2027, 1, 2, 0, 0)),
            ("You've hit your usage limit. Try again at Dec 28th, 2026 5:32 PM.", datetime(2026, 12, 28, 17, 32)),
            ("Your quota will reset after 12h3m20s.", datetime(2026, 12, 24, 23, 3, 20)),
            ("try again in 3 days 4 hours 5 minutes", datetime(2026, 12, 27, 15, 5)),
            ("usage limit reached", None), ("resets Feb 30 at 9am", None), ("", None),
        ]:
            with self.subTest(text):
                self.assertEqual(aihealth.reset_at(text, NOW), want)

    def test_cli_kinds(self):
        for text, kind in [("You've hit your limit · resets 3pm", "limit"), ("Your quota will reset after 2s.", "busy"),
                           ("Not logged in · Please run /login", "login"), ("Invalid API key · Fix external API key", "login"),
                           ("Credit balance is too low", "credit"), ("boom", "other"), ("로그인 상태를 확인하세요.", "other")]:
            with self.subTest(text):
                self.assertEqual(aihealth.cli_kind(text, NOW)[0], kind)


class AlertTests(unittest.TestCase):
    def setUp(self):
        aihealth.clear()
        self.addCleanup(aihealth.clear)

    def test_wrong_key_and_used_up_limit_say_different_things(self):
        aihealth.failed("anthropic", http(401, "invalid x-api-key", "authentication_error"), NOW)
        a = aihealth.alert(CFG, NOW)
        self.assertIn("API 키가 맞지 않아요", a["text"])
        aihealth.failed("anthropic", http(400, "You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC."), NOW)
        b = aihealth.alert(CFG, NOW)
        self.assertIn("사용 한도를 다 썼어요 · 1/1(금)", b["text"])
        self.assertNotEqual(a["id"], b["id"])
        self.assertIsNone(aihealth.alert(CFG, datetime(2027, 1, 2)))   # 풀릴 때가 지나면 저절로 사라짐

    def test_same_reason_keeps_same_id(self):
        ids = set()
        for h in range(5):
            aihealth.failed("anthropic", http(401, "invalid x-api-key"), NOW.replace(hour=11 + h))
            ids.add(aihealth.alert(CFG, NOW)["id"])
        self.assertEqual(len(ids), 1)

    def test_passing_trouble_only_after_three_in_a_row(self):
        net = ai.AIError("연결하지 못했습니다", kind="net")
        for _ in range(2):
            aihealth.failed("anthropic", net, NOW)
        self.assertIsNone(aihealth.alert(CFG, NOW))
        aihealth.ok("anthropic")
        for _ in range(3):
            aihealth.failed("anthropic", net, NOW)
        self.assertIn("이어서 3번", aihealth.alert(CFG, NOW)["text"])
        for _ in range(4):   # 답이 잘림·글이 긴 것은 세지 않음
            aihealth.failed("gemini", ai.AIError("완성된 글 답변을 반환하지 않았습니다"), NOW)
            aihealth.failed("gemini", http(413, "too long"), NOW)
        self.assertNotIn("gemini", aihealth._BAD)
        self.assertIsNone(aihealth.alert({**CFG, "ai_enabled": False}, NOW))

    def test_real_call_paths_report(self):
        with mock.patch("desk.providers._request", side_effect=http(401, "invalid x-api-key")):
            with self.assertRaises(ai.AIError):
                providers.api_chat(CFG, "anthropic", "claude-fake", "", "안녕")
        self.assertIsNotNone(aihealth.alert(CFG))
        good = {"content": [{"type": "text", "text": "네"}], "stop_reason": "end_turn"}
        with mock.patch("desk.providers._request", return_value=good):
            providers.api_chat(CFG, "anthropic", "claude-fake", "", "안녕")
        self.assertIsNone(aihealth.alert(CFG))   # 답이 오면 사라짐
        r = mock.Mock(returncode=1, stdout="You've hit your limit · resets 3pm (Asia/Seoul)", stderr="")
        with mock.patch("desk.cliai.need", return_value="claude"), mock.patch("desk.cliai._run", return_value=r):
            with self.assertRaises(ai.AIError) as e:
                cliai.ask("claude_cli", "", "안녕", "")
        self.assertIn("15:00 에 풀립니다", str(e.exception))
        self.assertIn("Claude Code CLI: 사용 한도를 다 썼어요", aihealth.alert(CFG)["text"])


if __name__ == "__main__":
    unittest.main()
