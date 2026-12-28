"""AI 답이 길이 한도에서 끊기면 앱이 스스로 이어 받기 (desk/aicont.py, 2026-12-28). 모두 가짜 답 — 밖으로 접속하지 않음."""

import json
import threading
import time
import unittest
from unittest.mock import patch

from desk import ai, aicont, docmeta, privacy, providers

CFG = {**{f"ai_{p}_key": "k-test" for p in providers.EXTERNAL}, **{f"ai_{p}_model": "m" for p in providers.EXTERNAL},
       "ai_compat_base": "https://example.invalid/v1", "teacher_name": "", "ai_local_guard": False}


def reply(provider, text, cut=False):
    """회사마다 다른 답 모양."""
    if provider == "anthropic":
        return {"content": [{"type": "text", "text": text}] if text else [], "stop_reason": "max_tokens" if cut else "end_turn"}
    if provider == "openai":
        return {"status": "incomplete" if cut else "completed", "incomplete_details": {"reason": "max_output_tokens"} if cut else None,
                "output": [{"type": "message", "content": [{"type": "output_text", "text": text}]}] if text else []}
    if provider == "gemini":
        return {"candidates": [{"finishReason": "MAX_TOKENS" if cut else "STOP", "content": {"parts": [{"text": text}]} if text else {}}]}
    return {"choices": [{"message": {"content": text}, "finish_reason": "length" if cut else "stop"}]}


class JoinTests(unittest.TestCase):
    def test_join_shapes(self):
        for name, a, b, want in (
            ("낱말 중간", "- 가온 교", "육 계획", "- 가온 교육 계획"),
            ("띄어쓰기 그대로", "첫째는 ", "준비입니다", "첫째는 준비입니다"),
            ("새 목록 줄", "- 하나", "\n- 둘", "- 하나\n- 둘"),
            ("끊긴 줄을 다시 씀", "1. 준비\n2. 실험 도구의", "2. 실험 도구의 점검\n3. 정리", "1. 준비\n2. 실험 도구의 점검\n3. 정리"),
            ("앞 글 끝을 되풀이", "준비물을 챙기고 모둠별로 자리를 정합니다.", "모둠별로 자리를 정합니다. 그다음 실험합니다.",
             "준비물을 챙기고 모둠별로 자리를 정합니다. 그다음 실험합니다."),
            ("군말", "표를 만들고", "이어서 쓰겠습니다.\n\n 정리합니다", "표를 만들고 정리합니다"),
            ("표 줄 사이 빈 줄", "| 가 | 나 |\n|---|---|\n| 1 | 2 |\n", "\n| 3 | 4 |", "| 가 | 나 |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |"),
            ("같은 빈칸은 되풀이가 아님", '["", "", "", "", ""', ', "", "", "", ""]', '["", "", "", "", "", "", "", "", ""]'),
            ("JSON 에 새 울타리", '{"a": [1, ', "```json\n2]}", '{"a": [1, 2]}'),
        ):
            with self.subTest(name):
                self.assertEqual(aicont.join(a, b), want)

    def test_whole_answer_split_anywhere_comes_back_same(self):
        text = "## 계획\n1. **준비**: 도구 점검\n   - 비커, 저울\n\n| 차시 | 활동 |\n|---|---|\n| 1 | 실험 |\n| 2 | 발표 |\n\n끝으로 정리합니다."
        for i in range(1, len(text)):
            self.assertEqual(aicont.join(text[:i], text[i:]), text, text[:i][-12:])


class ApiTests(unittest.TestCase):
    def call(self, provider, replies, **kw):
        with patch("desk.providers._request", side_effect=replies) as req:
            out = providers.api_chat(CFG, provider, kw.pop("model", "m-cont"), "규칙", "질문", kw.pop("max_tokens", 1200), kw.pop("timeout", 300), **kw)
        return out, [c.args[2] for c in req.call_args_list]

    def test_cut_answer_is_continued_for_every_company(self):
        for p in ("anthropic", "openai", "gemini", "compat"):
            with self.subTest(p):
                out, sent = self.call(p, [reply(p, "- 하나\n- 둘의 앞", True), reply(p, "부분\n- 셋", True), reply(p, "\n- 넷")])
                self.assertEqual(out, "- 하나\n- 둘의 앞부분\n- 셋\n- 넷")
                self.assertEqual(len(sent), 3)
                turns = sent[2].get("messages") or sent[2].get("input") or sent[2]["contents"]
                self.assertIn("- 하나\\n- 둘의 앞부분\\n- 셋", json.dumps(turns[-2], ensure_ascii=False))   # 지금까지 쓴 글 전체
                self.assertIn(turns[-2]["role"], ("assistant", "model"))
                self.assertEqual(turns[-1]["role"], "user")   # 답 앞부분 미리 채우기(prefill)는 안 받음

    def test_limit_leaves_room_for_thinking(self):
        for p, key in (("anthropic", "max_tokens"), ("openai", "max_output_tokens")):
            _, sent = self.call(p, [reply(p, "답")])
            self.assertEqual(sent[0][key], 16000)
            self.assertNotIn("stream", sent[0])

    def test_stops_after_rounds_and_says_so(self):
        n = iter(range(99))
        with patch("desk.providers._request", side_effect=lambda *a, **k: reply("anthropic", f"{next(n)}번째 새 글 ", True)) as req:
            out = providers.api_chat(CFG, "anthropic", "m-cont", "", "질문", 1200, 300)
        self.assertEqual(req.call_count, 1 + aicont.ROUNDS)
        self.assertTrue(out.endswith(docmeta.CUT_NOTE))
        with self.assertRaises(ai.AIError):
            ai.whole(out)

    def test_error_while_continuing_keeps_what_was_written(self):
        out, _ = self.call("anthropic", [reply("anthropic", "앞부분", True), ai.AIError("연결 끊김", kind="net")])
        self.assertEqual(out, f"앞부분\n\n{docmeta.CUT_NOTE}")

    def test_empty_second_answer_means_finished(self):
        self.assertEqual(self.call("anthropic", [reply("anthropic", "다 쓴 글.", True), reply("anthropic", "")])[0], "다 쓴 글.")

    def test_only_thinking_is_an_error_not_an_empty_answer(self):
        with self.assertRaises(ai.AIError) as c:
            self.call("anthropic", [reply("anthropic", "", True)])
        self.assertEqual(c.exception.kind, "cut")

    def test_old_model_refusing_big_limit_gets_old_limit(self):
        providers._SMALL.clear()
        self.addCleanup(providers._SMALL.clear)
        bad = providers.APIError("max_tokens: 16000 > 4096", status=400)
        out, sent = self.call("openai", [bad, reply("openai", "답")], model="old")
        self.assertEqual((out, sent[0]["max_output_tokens"], sent[-1]["max_output_tokens"]), ("답", 16000, 4096))
        self.assertEqual(self.call("openai", [reply("openai", "답")], model="old")[1][0]["max_output_tokens"], 4096)   # 다음부터는 바로

    def test_long_jobs_handle_cut_themselves(self):
        with patch("desk.providers._request", return_value=reply("anthropic", '{"slides": [', True)) as req:
            providers.api_chat(CFG, "anthropic", "m-cont", "", "질문", 64000, 300)
        self.assertEqual(req.call_count, 1)

    def test_stop_drops_the_wait_and_keeps_written_part(self):
        halt = threading.Event()

        def slow(*a, **k):
            if slow.n:
                halt.set()
                time.sleep(3)
            slow.n += 1
            return reply("anthropic", "앞부분", True)
        slow.n = 0
        t = time.monotonic()
        with patch("desk.providers._request", side_effect=slow):
            out = providers.api_chat(CFG, "anthropic", "m-cont", "", "질문", 1200, 300, halt=halt)
            self.assertLess(time.monotonic() - t, 2)
            self.assertEqual(docmeta.strip_note(out), ("앞부분", True))
            with self.assertRaises(ai.AIError) as c:   # 아직 쓴 글이 없으면 멈췄다고만
                providers.api_chat(CFG, "anthropic", "m-cont", "", "질문", 1200, 300, halt=halt)
        self.assertEqual(c.exception.kind, "halted")

    def test_more_button_goes_on_from_the_shown_answer(self):
        out, sent = self.call("anthropic", [reply("anthropic", " 뒷부분")], sofar="앞부분")
        self.assertEqual(out, "앞부분 뒷부분")
        self.assertEqual(sent[0]["messages"][1], {"role": "assistant", "content": "앞부분"})

    def test_names_in_the_shown_answer_are_hidden_too(self):
        db = type("Db", (), {"students": lambda s: [{"name": "김가온"}]})()
        with patch("desk.privacy.privacynames.known", return_value=[]):
            safe, more, masker = privacy.protect_pair("김가온 상담 계획", "김가온 학생은", CFG, db)
        self.assertNotIn("김가온", safe + more)
        self.assertEqual(masker.restore(more), "김가온 학생은")


class LocalTests(unittest.TestCase):
    def ask(self, *answers, **kw):
        out = [{"choices": [{"message": {"content": t}, "finish_reason": f}]} for t, f in answers]
        with patch("desk.ai._call", side_effect=out) as call:
            return ai.ask("http://127.0.0.1:1/v1", "gemma", "질문", max_tokens=500, **kw), call

    def test_local_cut_answer_is_continued(self):
        text, call = self.ask(("요약 앞", "length"), ("부분입니다.", "stop"))
        self.assertEqual((text, call.call_count), ("요약 앞부분입니다.", 2))

    def test_local_answer_still_cut_is_not_silent(self):
        text, _ = self.ask(("가나", "length"), ("다라", "length"), ("마바", "length"))
        self.assertEqual(docmeta.strip_note(text), ("가나다라마바", True))


if __name__ == "__main__":
    unittest.main()
