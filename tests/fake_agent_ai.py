"""에이전트 시험용 가짜 AI: 바깥 CLI 자리(cliai.ask)에 끼워, 가린 뒤 실제로 나가는 글을 적어 두고 정한 답을 차례로 돌려줌."""
import json
from unittest.mock import patch

ON = {"dev_mode": True, "agent_use": True, "ai_enabled": True, "ai_work_provider": "claude_cli"}


class FakeAI:
    """with FakeAI(답1, 답2 …) as fake: … fake.sent[n] = (규칙 글, 질문 글). 답은 dict(JSON 으로)·글·예외·함수(질문 글)."""

    def __init__(self, *replies):
        self.replies, self.sent, self.timeouts, self.waits = list(replies), [], [], []

    def ask(self, provider, model, question, system, timeout=0, images=(), wait=None, halt=None):
        self.sent.append((system, question))
        self.timeouts.append(timeout)
        self.waits.append(wait)
        r = self.replies.pop(0)
        r = r(question) if callable(r) else r
        if isinstance(r, Exception):
            raise r
        return json.dumps(r, ensure_ascii=False) if isinstance(r, dict) else r

    def __enter__(self):
        self._patch = patch("desk.cliai.ask", self.ask)
        self._patch.start()
        return self

    def __exit__(self, *a):
        self._patch.stop()
