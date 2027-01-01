"""2026-12-08 프롬프트 캐시 진단 (desk/aicache.py, providers.api_chat, sidechat 칸 순서)."""
import unittest
from unittest.mock import patch

from desk import aicache, providers, sidechat, studentai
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
        self.assertEqual(req.call_args_list[0].args[2]["prompt_cache_options"], {"mode": "explicit"})
        self.assertEqual(req.call_args_list[1].args[2]["prompt_cache_options"], {"mode": "explicit", "comparison_response_id": "resp_1"})
        self.assertEqual(aicache.summary(self.env.db)["reason"], "앞부분 자료가 바뀜")

    def test_openai_marks_fixed_part_from_gpt_5_6(self):
        """GPT-5.6 부터는 글 전체가 같아야 저절로 캐시됨 → 안내문·고정 앞부분 끝에 자리를 표시하고, 바뀌는 글에는 두지 않음."""
        ok = {"id": "r", "status": "completed", "output": [{"type": "message", "content": [{"type": "output_text", "text": "답"}]}],
              "usage": {"input_tokens": 2000, "input_tokens_details": {"cached_tokens": 0, "cache_write_tokens": 1500}}}
        with patch("desk.providers._request", return_value=ok) as req:
            self.chat("openai", DOC + "\n\n질문: 하나", model="gpt-5.6")
            self.chat("openai", DOC + "\n\n질문: 하나", model="gpt-5.5")
        new, old = (c.args[2] for c in req.call_args_list)
        dev, user = new["input"]
        self.assertEqual((dev["role"], dev["content"][0]["text"]), ("developer", "시스템 안내"))
        self.assertEqual(["prompt_cache_breakpoint" in p for p in dev["content"] + user["content"]], [True, True, False])
        self.assertIn("질문: 하나", user["content"][1]["text"])
        self.assertNotIn("instructions", new)
        self.assertEqual((old["instructions"], old["input"]), ("시스템 안내", DOC + "\n\n질문: 하나"))
        self.assertNotIn("prompt_cache_options", old)
        self.assertEqual(aicache.usage("openai", ok), (2000, 0, 1500))
        for m, want in (("gpt-5.6-mini", True), ("gpt-6", True), ("gpt-5", False), ("gpt-5-mini", False), ("gpt-5.5-pro", False), ("gpt-4.1", False), ("o3", False)):
            self.assertEqual(aicache.openai_marks(m), want, m)

    def test_openai_marks_refused_goes_back_to_old_shape(self):
        err = APIError("외부 AI 요청 실패 (400).", status=400, kind="other")
        ok = {"id": "r", "status": "completed", "output": [{"type": "message", "content": [{"type": "output_text", "text": "답"}]}]}
        with patch("desk.providers._request", side_effect=[err, ok, ok]) as req:
            self.assertEqual(self.chat("openai", "질문", model="gpt-5.6"), "답")
            self.chat("openai", "질문 둘", model="gpt-5.6")
        for c in req.call_args_list[1:]:
            self.assertEqual(c.args[2]["instructions"], "시스템 안내")   # 이번 실행 동안 예전 모양

    def test_student_words_never_enter_cached_part(self):
        """학생 AI: 평가·과제까지가 앞부분, 앞 대화와 이번 질문은 늘 뒤."""
        sheet = {"title": "역학적 에너지", "subject": "고급물리학"}
        item = {"ask": "막힌 곳을 물어보세요", "goal": "진자의 속력을 구하는 과정을 설명한다. " * 20}
        first = studentai.build_prompt(sheet, item, [], "가온 질문")
        later = studentai.build_prompt(sheet, item, [("하늘 앞 질문", "앞 답")], "가온 질문")
        a, b = providers._split_cache_prefix(first), providers._split_cache_prefix(later)
        self.assertTrue(a[0])
        self.assertEqual(a[0], b[0])   # 학생이 달라도 앞부분이 같음
        for word in ("가온", "하늘"):
            self.assertNotIn(word, b[0])
        self.assertTrue(a[1].startswith("[학생 질문]") and b[1].startswith("[앞 대화]"))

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
