"""2026-12-08 프롬프트 캐시 진단 (desk/aicache.py, providers.api_chat, sidechat 칸 순서)."""
import unittest
from unittest.mock import patch

from desk import aicache, providers, sidechat
from desk.providers import APIError
from tests.test_collect import Env

DOC = "규칙 안내\n\n[지금 화면: 문서]\n" + ("긴 학교 계획서 본문 내용입니다. " * 40)


def anth(mid, read=0, write=0, inp=50, diag=None):
    return {"id": mid, "stop_reason": "end_turn", "content": [{"type": "text", "text": "답"}],
            "usage": {"input_tokens": inp, "cache_read_input_tokens": read, "cache_creation_input_tokens": write},
            "diagnostics": diag}


class CacheDiagTests(unittest.TestCase):
    def setUp(self):
        aicache.reset()
        self.env = Env()
        for p in ("anthropic", "openai", "gemini"):
            self.env.config.values[f"ai_{p}_key"] = "test-key"

    def tearDown(self):
        aicache.reset()
        self.env.close()

    def chat(self, provider, prompt, model="claude-sonnet-5-5", system="시스템 안내"):
        return providers.api_chat(self.env.config, provider, model, system, prompt, db=self.env.db)

    def test_anthropic_sends_diagnostics_chain_and_records_reason(self):
        miss = {"cache_miss_reason": {"type": "messages_changed", "cache_missed_input_tokens": 900}}
        replies = [anth("msg_1", write=1500), anth("msg_2", read=1500), anth("msg_3", write=1400, diag=miss)]
        with patch("desk.providers._request", side_effect=replies) as req, patch("desk.aicache.applog.event") as ev:
            self.chat("anthropic", DOC + "\n\n질문: 하나")
            self.chat("anthropic", DOC + "\n\n질문: 둘")
            self.chat("anthropic", DOC.replace("계획서", "보고서") + "\n\n질문: 셋")
        sent = [c.args[2]["diagnostics"] for c in req.call_args_list]
        self.assertEqual(sent, [{"previous_message_id": None}, {"previous_message_id": "msg_1"},
                                {"previous_message_id": "msg_2"}])
        last = ev.call_args_list[-1].kwargs
        self.assertEqual(last["miss"], "messages_changed")
        self.assertEqual(last["changed"], "지금 화면")   # 어느 칸이 바뀌었는지 (칸 이름만)
        logged = " ".join(str(c) for c in ev.call_args_list)
        self.assertNotIn("계획서", logged)
        s = aicache.summary(self.env.db)
        self.assertEqual(s["calls"], 3)
        self.assertEqual(s["hit_pct"], round(1500 * 100 / (1550 + 1550 + 1450)))
        self.assertEqual(s["reason"], "앞부분 자료가 바뀜 (지금 화면)")

    def test_short_prompt_marked_too_short(self):
        with patch("desk.providers._request", return_value=anth("msg_1")):
            self.chat("anthropic", "짧은 질문")
        self.assertEqual(aicache.summary(self.env.db)["reason"], aicache.REASONS["too_short"])

    def test_refused_diagnostics_field_retries_once_without_it(self):
        err = APIError("외부 AI 요청 실패 (400).", status=400, kind="other")
        with patch("desk.providers._request", side_effect=[err, anth("msg_1"), anth("msg_2")]) as req:
            self.assertEqual(self.chat("anthropic", "질문"), "답")
            self.chat("anthropic", "질문 둘")
        self.assertIn("diagnostics", req.call_args_list[0].args[2])
        self.assertNotIn("diagnostics", req.call_args_list[1].args[2])
        self.assertNotIn("diagnostics", req.call_args_list[2].args[2])   # 이번 실행 동안 끔

    def test_fatal_error_is_not_retried(self):
        err = APIError("크레딧 부족", status=400, kind="credit")
        with patch("desk.providers._request", side_effect=[err]) as req, self.assertRaises(APIError):
            self.chat("anthropic", "질문")
        self.assertEqual(req.call_count, 1)

    def test_openai_comparison_response_id_and_diagnostics(self):
        def resp(rid, cached, diag=None):
            return {"id": rid, "status": "completed", "output": [{"type": "message", "content": [
                {"type": "output_text", "text": "답"}]}], "usage": {"input_tokens": 2000,
                "input_tokens_details": {"cached_tokens": cached}}, "prompt_cache_diagnostics": diag}
        replies = [resp("resp_1", 0), resp("resp_2", 0, {"type": "cache_miss", "reason": "input_changed"})]
        with patch("desk.providers._request", side_effect=replies) as req:
            self.chat("openai", DOC + "\n\n질문: 하나", model="gpt-5.6")
            self.chat("openai", DOC + "\n\n질문: 둘", model="gpt-5.6")
        self.assertNotIn("prompt_cache_options", req.call_args_list[0].args[2])
        self.assertEqual(req.call_args_list[1].args[2]["prompt_cache_options"], {"comparison_response_id": "resp_1"})
        self.assertEqual(aicache.summary(self.env.db)["reason"], "앞부분 자료가 바뀜")

    def test_gemini_reads_cached_tokens(self):
        reply = {"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": "답"}]}}],
                 "usageMetadata": {"promptTokenCount": 3000, "cachedContentTokenCount": 2400}}
        with patch("desk.providers._request", return_value=reply) as req:
            self.chat("gemini", DOC + "\n\n질문: 하나", model="gemini-2.5-flash")
        self.assertNotIn("diagnostics", req.call_args.args[2])
        self.assertEqual(aicache.summary(self.env.db)["hit_pct"], 80)

    def test_sections_and_first_change(self):
        a = aicache.sections("규칙\n\n[지금 화면: 출결]\n가\n\n[첨부 파일 — 이것]\n나")
        self.assertEqual([x[0] for x in a], ["규칙", "지금 화면", "첨부 파일"])
        b = aicache.sections("규칙\n\n[지금 화면: 출결]\n가\n\n[첨부 파일 — 이것]\n다")
        self.assertEqual(aicache.first_change(a, b), "첨부 파일")
        self.assertEqual(aicache.first_change(a, a), "")

    def test_question_dependent_blocks_go_after_cache_prefix(self):
        prompt = sidechat.build_prompt("질문", screen="화면 글 " * 80, view="출결", memory="- 기억 하나",
                                       cross="다른 메뉴 대화", listed="목록")
        prefix, tail = providers._split_cache_prefix(prompt)
        self.assertIn("[지금 화면: 출결]", prefix)
        for block in ("[기억 — ", "[다른 메뉴에서 나눈 대화 중", "[지금 화면·바로 앞 답에 있던 파일 목록", "질문: 질문"):
            self.assertNotIn(block, prefix)
            self.assertIn(block, tail)

    def test_summary_empty_without_requests(self):
        self.assertEqual(aicache.summary(self.env.db), {"calls": 0})


if __name__ == "__main__":
    unittest.main()
