"""오른쪽 AI 채팅창 (0.6.33): 화면 글은 업무자료 AI 로만, 학생 이름은 보내기 전·답 모두 가림."""
import unittest
from datetime import date
from unittest.mock import patch

from desk import ai, sidechat
from tests import test_server as _ts


class FakeDB:
    def students(self):
        return [{"name": "김민준"}, {"name": "이서연"}]


class SideChatTests(unittest.TestCase):
    config = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1234/v1", "ai_model": "gemma",
              "ai_work_provider": "local"}

    def test_prompt_has_screen_history_and_masks(self):
        with patch("desk.ai.ask", return_value="김민준 학생 상담 12/3(목)") as m:
            text, model, _ = sidechat.ask(FakeDB(), self.config, "할 일은?", screen="김민준 보호자 상담 요청", view="수신함",
                                       history=[{"q": "앞 질문", "a": "이서연 답"}], today=date(2026, 11, 30))
        prompt = m.call_args[0][2]
        self.assertIn("[지금 화면: 수신함]", prompt)
        self.assertIn("앞 질문", prompt)
        self.assertNotIn("김민준", prompt)
        self.assertNotIn("이서연", prompt)
        self.assertIn("2026-11-30(월)", prompt)
        self.assertEqual(text, "김민준 학생 상담 12/3(목)")   # 0.6.46 답은 이 PC 안에서 이름 그대로
        self.assertEqual(model, "gemma")

    def test_limits(self):
        prompt = sidechat.build_prompt("질문", screen="가" * 10000, history=[{"q": str(i), "a": ""} for i in range(9)])
        self.assertLess(len(prompt), sidechat.MAX_SCREEN + 1000)
        self.assertNotIn("교사: 2", prompt)   # LM Studio 는 최근 6번만 (0.6.38 3 → 6)
        self.assertIn("교사: 3", prompt)

    def test_off_and_remote_blocked(self):
        with self.assertRaises(ai.AIError):
            sidechat.ask(FakeDB(), {**self.config, "ai_enabled": False}, "질문")
        with self.assertRaises(ai.AIError):
            sidechat.ask(FakeDB(), {**self.config, "ai_base": "http://10.0.0.5:1234/v1"}, "질문")
        with self.assertRaises(ai.AIError):
            sidechat.ask(FakeDB(), self.config, "  ")

    def test_cli_work_provider(self):
        cfg = {**self.config, "ai_work_provider": "claude_cli", "ai_claude_cli_model": "sonnet"}
        with patch("desk.ai.ask", return_value="답") as m:
            _, model, _ = sidechat.ask(FakeDB(), cfg, "질문", screen="화면")
        self.assertEqual(m.call_args[0][1], "cli:claude_cli:sonnet")
        self.assertEqual(model, "Claude Code CLI · sonnet")


class SideChatApiTests(unittest.TestCase):
    setUpClass = classmethod(_ts.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(_ts.ServerTests.tearDownClass.__func__)
    req = _ts.ServerTests.req

    def test_api(self):
        self.assertEqual(self.req("POST", "/api/ai/chat", {"question": ""})[0], 400)
        self.env.config.values["ai_enabled"] = False
        status, r = self.req("POST", "/api/ai/chat", {"question": "요약", "screen": "화면"})
        self.assertEqual(status, 400)
        self.assertIn("꺼져", r["error"])
        with patch("desk.sidechat.ask", return_value=("요약 답", "gemma", [])) as m:
            status, r = self.req("POST", "/api/ai/chat", {"question": "요약", "screen": "화면 글", "view": "브리핑",
                                                         "history": [{"q": "a", "a": "b"}]})
        self.assertEqual(status, 200)
        self.assertEqual(r, {"text": "요약 답", "model": "gemma", "sources": []})
        self.assertEqual(m.call_args[0][3:], ("화면 글", "브리핑", [{"q": "a", "a": "b"}]))
        self.assertEqual(self.req("POST", "/api/ai/chat", {"question": "x", "screen": "가" * 60000})[0], 400)


if __name__ == "__main__":
    unittest.main()
