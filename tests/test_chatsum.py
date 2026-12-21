"""AI 채팅창 앞 대화 요약으로 접기·전체 대화 메뉴별 소식·참고 칩 (0.6.154). 이름은 가짜(김가온·이하늘)."""
import unittest
from datetime import date, datetime
from unittest.mock import patch

from desk import chatctx, chatsum, sidechat
from tests import test_server as _ts
from tests.test_chatctx import MemDB

NOW = datetime(2026, 12, 5, 10, 0)
CONFIG = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1234/v1", "ai_model": "gemma",
          "ai_work_provider": "local", "folderdoc_folder": "", "ai_chat_save": True}


def seed_conv(db, conv="e1", menu="exam", n=8, start=8):
    sidechat.ensure_log(db)
    hist = []
    for i in range(n):
        q = f"{i + 1}번째 질문: 김가온 수행평가 채점 기준 {i + 1}"
        a = f"{i + 1}번째 답입니다. 내용 40, 구성 30, 표현 30 으로 정했습니다. " + "설명 " * 60
        sidechat.save_turn(db, conv, q, a, screen=True, menu=menu, now=datetime(2026, 12, 5, start, i))
        hist.append({"q": q, "a": a})
    return hist


def sync_start(fn):
    fn()


class FixedNow(datetime):
    """'최근 7일' 소식이 시험 돌리는 날에 따라 빠지지 않게 지금을 NOW 로 묶음."""
    @classmethod
    def now(cls, tz=None):
        return NOW


class FoldTests(unittest.TestCase):
    def setUp(self):
        chatsum._FAILED.clear()
        chatsum._RUNNING.clear()
        self.db = MemDB()

    def test_kept_turns_and_overflow(self):
        lim = sidechat.limits(CONFIG)
        short = [{"q": "짧은 질문", "a": "짧은 답"}] * 3
        self.assertEqual(chatctx.kept_turns(short, lim["turns"], lim["turn_chars"], 2400), (3, 3))
        self.assertFalse(chatsum.overflowing(short, lim, 2400))
        hist = seed_conv(self.db)
        kept, total = chatctx.kept_turns(hist, lim["turns"], lim["turn_chars"], 2400)
        self.assertEqual(total, 8)
        self.assertLess(kept, 8)
        self.assertTrue(chatsum.overflowing(hist, lim, 2400))

    def test_fold_masks_names_keeps_recent_and_folds_again(self):
        hist = seed_conv(self.db)
        with patch("desk.ai.ask", return_value="요약:\n1. 채점 기준은 내용 40·구성 30·표현 30\n2. [학생1] 재응시 12/9(수)") as m:
            row = chatsum.fold(self.db, CONFIG, "e1", names=["김가온", "이하늘"], now=NOW)
        prompt = m.call_args[0][2]
        self.assertNotIn("김가온", prompt)                     # 보내는 글은 이름을 가림
        self.assertIn("[대화]", prompt)
        self.assertNotIn("7번째 질문", prompt)                 # 최근 두 번은 접지 않음
        self.assertEqual(row["folded"], 6)
        self.assertEqual(row["menu"], "exam")
        self.assertEqual(row["text"], "- 채점 기준은 내용 40·구성 30·표현 30\n- 김가온 재응시 12/9(수)")   # 이 PC 에는 이름 되돌림
        s, rest = chatsum.history_after(self.db, "e1", hist)
        self.assertEqual([t["q"][:6] for t in rest], ["7번째 질문", "8번째 질문"])
        # 대화가 이어져 다시 넘치면 이전 요약 + 새 대화로 다시 접음
        for i in range(5):
            sidechat.save_turn(self.db, "e1", f"추가 질문 {i}", "추가 답 " * 80, screen=True, menu="exam")
        with patch("desk.ai.ask", return_value="- 채점 기준 확정\n- 재응시 12/9") as m:
            row = chatsum.fold(self.db, CONFIG, "e1", names=["김가온", "이하늘"])
        self.assertIn("[이전 요약]", m.call_args[0][2])
        self.assertEqual(row["folded"], 11)
        self.assertIsNone(chatsum.fold(self.db, CONFIG, "e1"))   # 접을 것이 없으면 AI 를 안 부름

    def test_clean_and_tidy(self):
        self.assertEqual(chatsum.clean("```\n정리:\n* 하나\n• 둘\n[끝]\n"), "- 하나\n- 둘")
        seed_conv(self.db, n=4)
        with patch("desk.ai.ask", return_value="- 접은 요약"):
            chatsum.fold(self.db, CONFIG, "e1")
        sidechat.clear_log(self.db, conv="e1")
        self.assertIsNone(chatsum.get(self.db, "e1"))


class AskWithSummaryTests(unittest.TestCase):
    def setUp(self):
        chatsum._FAILED.clear()
        chatsum._RUNNING.clear()
        self.db = MemDB()

    def ask(self, question, history=(), menu="exam", conv="e1", config=CONFIG, answer="답입니다."):
        info = {}
        reply = lambda *a, **k: "- 재응시는 12/9(수)" if k.get("system") == chatsum.SUM_SYSTEM else answer   # noqa: E731
        with patch("desk.ai.ask", side_effect=reply) as m, patch("desk.chatsum._start", sync_start), \
                patch("desk.chatsum.datetime", FixedNow), patch("desk.chatctx.datetime", FixedNow):
            text, _, _ = sidechat.ask(self.db, config, question, screen="평가 화면", history=list(history), menu=menu,
                                      conv=conv, info=info, today=date(2026, 12, 5))
        return text, info, m

    def test_overflow_folds_after_answer_then_prompt_uses_summary(self):
        hist = seed_conv(self.db)
        text, info, m = self.ask("다음 단계는?", hist, answer="답입니다.")
        self.assertEqual(text, "답입니다.")
        self.assertEqual(m.call_count, 2)                      # 답 + 넘쳐서 요약 한 번
        self.assertEqual(m.call_args_list[1][1]["system"], chatsum.SUM_SYSTEM)
        self.assertTrue(info["folding"])
        self.assertEqual(chatsum.get(self.db, "e1")["folded"], 6)
        # 다음 질문: 요약 + 요약 뒤 대화 두 번만
        _, info, m = self.ask("재응시 날짜는?", hist)
        prompt = m.call_args_list[0][0][2]
        self.assertIn("[앞 대화 요약 — 이 대화의 앞 대화 6번을 줄인 것]", prompt)
        self.assertIn("7번째 질문", prompt)
        self.assertNotIn("1번째 질문", prompt)
        self.assertEqual(m.call_count, 1)                      # 이제 넘치지 않아 다시 부르지 않음
        self.assertEqual(info["summary"]["folded"], 6)
        self.assertIn({"kind": "summary", "label": "앞 대화 요약", "text": "- 재응시는 12/9(수)"}, info["refs"])

    def test_no_fold_when_chat_save_off_or_failed(self):
        hist = seed_conv(self.db)
        _, info, m = self.ask("다음?", hist, config={**CONFIG, "ai_chat_save": False})
        self.assertEqual(m.call_count, 1)
        self.assertNotIn("folding", info)
        self.assertIsNone(chatsum.get(self.db, "e1"))
        with patch("desk.chatsum._start", sync_start), patch("desk.ai.ask", side_effect=RuntimeError("느림")):
            self.assertTrue(chatsum.fold_later(self.db, CONFIG, "e1"))
        self.assertFalse(chatsum.fold_later(self.db, CONFIG, "e1"))   # 조금 전에 실패 → 한동안 안 부름
        self.assertIsNone(chatsum.get(self.db, "e1"))

    def test_general_gets_menu_news_and_cross_uses_summary_first(self):
        seed_conv(self.db, "e1", "exam", n=4, start=8)
        sidechat.save_turn(self.db, "t1", "목요일 빈 시간 알려 줘", "목요일 5교시가 비어 있어요. 협의회는 6교시.", screen=True,
                           menu="timetable", now=datetime(2026, 12, 5, 9, 30))
        with patch("desk.ai.ask", return_value="- 채점 기준은 내용 40·구성 30·표현 30"):
            chatsum.fold(self.db, CONFIG, "e1")
        items = chatsum.news(self.db, now=NOW)
        self.assertEqual([i["menu"] for i in items], ["timetable", "exam"])   # 새것부터
        self.assertEqual(items[1]["line"], "채점 기준은 내용 40·구성 30·표현 30")   # 요약이 있으면 요약 첫 줄
        self.assertEqual(items[0]["line"], "목요일 5교시가 비어 있어요.")       # 없으면 마지막 답 첫 문장
        _, info, m = self.ask("이번 주 남은 일 모아 줘", menu="", conv="g1")
        prompt = m.call_args[0][2]
        self.assertIn("[메뉴별 소식 — 최근 7일", prompt)
        self.assertIn("(시간표 대화 · ", prompt)
        self.assertIn("메뉴별 소식 2", [r["label"] for r in info["refs"]])
        # 다른 메뉴를 가리키면 그 메뉴 요약 먼저
        _, info, m = self.ask("평가에서 정한 채점 기준 다시 알려 줘", menu="today", conv="d1")
        self.assertIn("(평가 대화 요약)\n- 채점 기준은 내용 40", m.call_args[0][2])
        self.assertTrue(info["cross"][0].get("summary"))
        cross_ref = [r for r in info["refs"] if r["kind"] == "cross"][0]
        self.assertTrue(cross_ref["label"].startswith("평가 대화"))

    def test_general_label_is_whole_chat(self):
        self.assertEqual(chatctx.label_of(""), "전체 대화")
        self.assertEqual(chatctx.named_menus("전체 대화에서 물어본 것", "exam"), [""])


class SummaryApiTests(unittest.TestCase):
    setUpClass = classmethod(_ts.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(_ts.ServerTests.tearDownClass.__func__)
    req = _ts.ServerTests.req

    def test_news_and_summary_api(self):
        db = self.app.db
        sidechat.ensure_log(db)
        for i in range(4):
            sidechat.save_turn(db, "conv_e1", f"질문 {i}", f"답 {i}", screen=True, menu="exam")
        with patch("desk.ai.ask", return_value="- 접은 요약"):
            chatsum.fold(db, {**CONFIG, "ai_work_provider": "local"}, "conv_e1")
        st, r = self.req("GET", "/api/ai/chat/news")
        self.assertEqual(st, 200)
        self.assertEqual(r["items"][0]["label"], "평가")
        st, r = self.req("GET", "/api/ai/chat/log?menu=exam")
        self.assertEqual((r["conv"], r["summary"]["folded"]), ("conv_e1", 2))
        st, r = self.req("GET", "/api/ai/chat/summary?conv=conv_e1")
        self.assertEqual(r["summary"]["text"], "- 접은 요약")
        self.assertEqual(self.req("GET", "/api/ai/chat/summary?conv=../x")[0], 400)
        st, r = self.req("DELETE", "/api/ai/chat/summary?conv=conv_e1")
        self.assertEqual(st, 200)
        self.assertIsNone(self.req("GET", "/api/ai/chat/summary?conv=conv_e1")[1]["summary"])


if __name__ == "__main__":
    unittest.main()
