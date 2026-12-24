"""AI 채팅창 메뉴별 대화·다른 메뉴 대화 골라 붙이기·보내는 양 조절 (0.6.142). 이름은 가짜(김가온·이하늘)."""
import sqlite3
import threading
import unittest
from datetime import date, datetime
from unittest.mock import patch

from desk import chatctx, sidechat

NOW = datetime(2026, 12, 4, 15, 0)


class MemDB:
    """sidechat 의 chat_log 만 쓰는 작은 가짜 DB."""
    def __init__(self):
        self.c = sqlite3.connect(":memory:")
        self.lock = threading.RLock()
        self.c.row_factory = sqlite3.Row
        self.c.execute("CREATE TABLE undo_log (token TEXT PRIMARY KEY, kind TEXT, data TEXT, created_at TEXT)")   # 대화 되돌리기

    def execute(self, sql, args=()):
        self.c.execute(sql, args)

    def query(self, sql, args=()):
        return [dict(r) for r in self.c.execute(sql, args).fetchall()]

    def one(self, sql, args=()):
        r = self.c.execute(sql, args).fetchone()
        return dict(r) if r else None

    def students(self):
        return [{"name": "김가온"}, {"name": "이하늘"}]


def seed(db):
    sidechat.ensure_log(db)
    rows = [
        ("c1", "messenger", "고은비 선생님 쪽지 무슨 내용이야?", "다음 주 수요일 교육과정 협의회 자료를 금요일까지 내 달라는 쪽지입니다.", "2026-12-04 10:00:00"),
        ("c2", "exam", "수행평가 채점 기준 정리해 줘", "채점 기준은 내용 40, 구성 30, 표현 30 입니다.", "2026-12-04 11:00:00"),
        ("c3", "today", "오늘 할 일 알려 줘", "3교시 뒤 학년 회의, 결석계 2건 확인.", "2026-12-04 12:00:00"),
        ("c4", "", "엑셀 VLOOKUP 쓰는 법", "VLOOKUP(찾을값, 범위, 열번호, FALSE) 입니다.", "2026-12-04 12:30:00"),
        ("c5", "messenger", "작년 체육대회 쪽지", "작년 체육대회 안내 쪽지입니다.", "2026-11-20 09:00:00"),   # 오래됨
    ]
    for conv, menu, q, a, at in rows:
        sidechat.save_turn(db, conv, q, a, screen=True, menu=menu, now=datetime.fromisoformat(at))


class SaveAndListTests(unittest.TestCase):
    def test_menu_column_and_lists(self):
        db = MemDB()
        with patch("desk.sidechat.datetime") as dt:
            dt.now.return_value = NOW
            dt.side_effect = lambda *a, **k: datetime(*a, **k)
            seed(db)
            msgs = sidechat.conversations(db, doc_key="", menu="messenger")
            general = sidechat.conversations(db, doc_key="", menu="")
        self.assertEqual({c["conv"] for c in msgs}, {"c1", "c5"})
        self.assertEqual([c["conv"] for c in general], ["c4"])
        self.assertEqual(msgs[0]["menu"], "messenger")

    def test_old_rows_become_general(self):
        db = MemDB()
        db.execute("CREATE TABLE chat_log (id INTEGER PRIMARY KEY AUTOINCREMENT, conv TEXT NOT NULL, at TEXT NOT NULL, "
                   "q TEXT NOT NULL DEFAULT '', a TEXT NOT NULL DEFAULT '', screen INTEGER NOT NULL DEFAULT 0, "
                   "note TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'ai')")
        db.execute("INSERT INTO chat_log(conv, at, q, a) VALUES('old1', ?, '예전 질문', '예전 답')", (NOW.strftime("%Y-%m-%d %H:%M:%S"),))
        sidechat.ensure_log(db)   # 옛 DB 옮기기: doc_key·doc_title·menu 칸이 생김
        self.assertEqual([c["conv"] for c in sidechat.conversations(db, doc_key="", menu="")], ["old1"])

    def test_clear_only_that_menu(self):
        db = MemDB()
        seed(db)
        sidechat.clear_log(db, doc_key="", menu="exam")
        left = {r["menu"] for r in db.query("SELECT DISTINCT menu FROM chat_log")}
        self.assertNotIn("exam", left)
        self.assertIn("messenger", left)

    def test_bad_menu_is_general(self):
        db = MemDB()
        sidechat.save_turn(db, "c9", "q", "a", menu="../x")
        self.assertEqual(db.one("SELECT menu FROM chat_log")["menu"], "")


class CrossTests(unittest.TestCase):
    def setUp(self):
        self.db = MemDB()
        seed(self.db)

    def cross(self, q, menu="today", conv="cur"):
        return chatctx.cross_context(self.db, q, menu, conv, 1200, now=NOW)

    def test_named_menu_pulls_that_menu(self):
        text, used = self.cross("아까 메신저에서 본 쪽지 협의회 자료 언제까지야?")
        self.assertIn("협의회 자료", text)
        self.assertIn("(메신저 · ", text)
        self.assertNotIn("채점 기준", text)
        self.assertNotIn("체육대회", text)   # 7일 넘은 대화는 안 가져옴
        self.assertEqual(used, [{"menu": "messenger", "label": "메신저", "n": 1}])

    def test_recall_needs_overlap(self):
        text, used = self.cross("아까 말한 채점 기준 다시 알려 줘")
        self.assertIn("채점 기준", text)
        self.assertEqual([u["menu"] for u in used], ["exam"])

    def test_unrelated_question_gets_nothing(self):
        text, used = self.cross("내일 날씨 어때?")
        self.assertEqual((text, used), ("", []))

    def test_no_signal_needs_strong_overlap(self):
        # "아까"도 메뉴 이름도 없고 낱말 한두 개만 겹치면 안 붙임
        self.assertEqual(self.cross("기준이 뭐야?")[1], [])
        # 낱말이 많이 겹치면 붙임
        self.assertEqual([u["menu"] for u in self.cross("수행평가 채점 기준 내용 구성 표현 비율")[1]], ["exam"])

    def test_same_menu_and_current_conv_skipped(self):
        text, _ = self.cross("아까 채점 기준 알려 줘", menu="exam")
        self.assertEqual(text, "")   # 지금 메뉴 대화는 '앞 대화' 로 가므로 여기서 또 붙이지 않음
        text, _ = self.cross("평가 메뉴 채점 기준", menu="today", conv="c2")
        self.assertEqual(text, "")   # 지금 대화는 빼기

    def test_general_by_name(self):
        text, used = self.cross("일반 대화에서 물어본 VLOOKUP", menu="exam")
        self.assertIn("VLOOKUP", text)
        self.assertEqual(used[0]["label"], "전체 대화")

    def test_budget(self):
        for i in range(10):
            sidechat.save_turn(self.db, f"m{i}", "협의회 쪽지 " + "가" * 300, "협의회 " + "나" * 600, menu="messenger", now=NOW)
        text, _ = chatctx.cross_context(self.db, "메신저 협의회 쪽지", "today", "cur", 600, now=NOW)
        self.assertLessEqual(len(text), 700)


class HistoryBudgetTests(unittest.TestCase):
    def test_recent_full_older_short_and_dropped(self):
        hist = [{"q": f"질문{i} " + "가" * 300, "a": f"답{i}. " + "나" * 900} for i in range(10)]
        out = chatctx.compact_history(hist, 10, 1200, 2400)
        self.assertLessEqual(len(out), 2600)
        self.assertIn("질문9", out)
        self.assertIn("질문8", out)
        self.assertIn("길어서 뺌", out)   # 넘치는 오래된 대화는 빼고 적어 둠
        self.assertNotIn("질문0", out)
        self.assertLess(out.index("질문8"), out.index("질문9"))   # 순서는 그대로

    def test_budgets_shrink_when_screen_heavy(self):
        lim = sidechat.limits({"ai_work_provider": "local"})
        self.assertEqual(chatctx.budgets(lim, 100, 0), (lim["history_chars"], lim["cross_chars"]))
        self.assertEqual(chatctx.budgets(lim, 9000, 0), (lim["history_chars"] // 2, lim["cross_chars"] // 2))
        cli = sidechat.limits({"ai_work_provider": "claude_cli"})
        self.assertGreater(cli["history_chars"], lim["history_chars"])


class AskTests(unittest.TestCase):
    config = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1234/v1", "ai_model": "gemma",
              "ai_work_provider": "local", "folderdoc_folder": ""}

    def test_ask_adds_cross_and_masks(self):
        db = MemDB()
        seed(db)
        sidechat.save_turn(db, "c6", "김가온 결석계 쪽지 확인", "김가온 학생 결석계 쪽지를 받았습니다.", menu="messenger", now=NOW)
        info = {}
        with patch("desk.ai.ask", return_value="네") as m, patch("desk.chatctx.datetime") as dt:
            dt.now.return_value = NOW
            sidechat.ask(db, self.config, "메신저에서 본 결석계 쪽지 누구 거야?", today=date(2026, 12, 4),
                         menu="today", conv="cur", info=info)
        prompt = m.call_args[0][2]
        self.assertIn("[다른 메뉴에서 나눈 대화", prompt)
        self.assertNotIn("김가온", prompt)   # 다른 메뉴 대화도 같이 가림
        self.assertEqual(info["cross"][0]["menu"], "messenger")

    def test_without_menu_no_cross(self):
        db = MemDB()
        seed(db)
        with patch("desk.ai.ask", return_value="네") as m:
            sidechat.ask(db, self.config, "메신저 협의회 쪽지", today=date(2026, 12, 4))
        self.assertNotIn("다른 메뉴", m.call_args[0][2])


if __name__ == "__main__":
    unittest.main()
