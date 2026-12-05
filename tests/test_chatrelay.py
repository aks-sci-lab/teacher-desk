"""AI 채팅창 넘겨주기 (0.6.156): 끌어 놓기·이어 가기·다른 메뉴 이야기 저절로 알림·받은 메뉴 프롬프트. 이름은 가짜(김가온·이하늘)."""
import unittest
from datetime import date, datetime, timedelta
from unittest.mock import patch

from desk import chatrelay, chatsum, sidechat
from tests import test_server as _ts
from tests.test_chatctx import MemDB

NOW = datetime(2026, 12, 5, 10, 0)
CONFIG = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1234/v1", "ai_model": "gemma",
          "ai_work_provider": "local", "folderdoc_folder": "", "ai_chat_save": True}


class RelayStoreTests(unittest.TestCase):
    def setUp(self):
        self.db = MemDB()

    def test_add_dedupe_expire_delete(self):
        a = chatrelay.add(self.db, "timetable", "today", "drag", "목요일 빈 시간?", "5교시가 비어 있어요.", now=NOW)
        self.assertEqual((a["from_label"], a["to_label"], a["verb"]), ("브리핑", "시간표", "보냄"))
        again = chatrelay.add(self.db, "timetable", "today", "drag", "목요일 빈 시간?", "5교시가 비어 있어요.", now=NOW)
        self.assertEqual(again["id"], a["id"])                                  # 같은 글은 하루 안에 한 번
        with self.assertRaises(chatrelay.RelayError):
            chatrelay.add(self.db, "today", "today", "drag", "q", "a")         # 같은 메뉴로는 안 됨
        with self.assertRaises(chatrelay.RelayError):
            chatrelay.add(self.db, "exam", "today", "drag", " ", "")
        chatrelay.add(self.db, "timetable", "exam", "auto", "시간표 보고 재응시 잡아 줘", "목요일 5교시", "c1", now=NOW - timedelta(days=4))
        self.assertEqual([x["id"] for x in chatrelay.items(self.db, "timetable", now=NOW)], [a["id"]])   # 저절로 온 것은 3일
        self.assertEqual(len(chatrelay.items(self.db, "timetable", now=NOW + timedelta(days=8))), 0)     # 7일
        chatrelay.delete(self.db, a["id"])
        self.assertEqual(chatrelay.items(self.db, "timetable", now=NOW), [])

    def test_context_drag_first_and_budget(self):
        chatrelay.add(self.db, "timetable", "exam", "auto", "시간표에서 재응시 자리", "목요일 5교시", "c1", now=NOW)
        chatrelay.add(self.db, "timetable", "today", "drag", "협의회 날짜", "12/9(수) 6교시", now=NOW + timedelta(minutes=5))
        text, n = chatrelay.context(self.db, "timetable", 800, now=NOW + timedelta(minutes=10))
        self.assertEqual(n, 2)
        self.assertLess(text.index("(브리핑 대화에서 보냄"), text.index("(평가 대화에서 나온 이야기"))
        self.assertEqual(chatrelay.context(self.db, "timetable", 100), ("", 0))
        self.assertEqual(chatrelay.context(self.db, "", 800), ("", 0))

    def test_notify_one_line_per_conv_and_focus(self):
        got = chatrelay.notify(self.db, "시간표 보고 재응시 시간 잡아 줘", "목요일 5교시가 좋아요.", "exam", "c1", now=NOW)
        self.assertEqual(got, [{"menu": "timetable", "label": "시간표"}])
        chatrelay.notify(self.db, "시간표에서 금요일은?", "금요일은 비는 시간이 없어요.", "exam", "c1", now=NOW + timedelta(minutes=3))
        rows = chatrelay.items(self.db, "timetable", now=NOW + timedelta(minutes=5))
        self.assertEqual(len(rows), 1)                                          # 같은 대화에서 저절로 온 것은 한 줄로
        self.assertEqual(rows[0]["q"], "시간표에서 금요일은?")
        self.assertEqual(chatrelay.notify(self.db, "채점 기준 알려 줘", "내용 40", "exam", "c1"), [])
        self.assertEqual(chatrelay.notify(self.db, "시간표 알려 줘", "답", "", "g1"), [])   # 전체 대화는 알리지 않음
        self.assertEqual(chatrelay.focus_menu("수행평가 재응시 날짜 정리해 줘"), {"menu": "exam", "label": "평가"})
        self.assertIsNone(chatrelay.focus_menu("이번 주 남은 일 모아 줘"))
        self.assertIsNone(chatrelay.focus_menu("수행평가 재응시를 시간표 빈 시간에"))   # 두 메뉴면 고르지 않음


class RelayInChatTests(unittest.TestCase):
    def setUp(self):
        chatsum._FAILED.clear()
        self.db = MemDB()

    def ask(self, question, menu, conv="c9", config=CONFIG):
        info = {}
        with patch("desk.ai.ask", return_value="답입니다.") as m:
            sidechat.ask(self.db, config, question, screen="화면", menu=menu, conv=conv, info=info, today=date(2026, 12, 5))
        return info, m.call_args[0][2]

    def test_received_relay_in_prompt_and_refs(self):
        chatrelay.add(self.db, "timetable", "today", "drag", "김가온 상담 시간 잡아 줘", "목요일 5교시가 비어 있어요.")
        info, prompt = self.ask("그럼 그때로 잡자", "timetable")
        self.assertIn("[다른 메뉴 대화에서 이 메뉴로 넘겨받은 것", prompt)
        self.assertIn("(브리핑 대화에서 보냄", prompt)
        self.assertNotIn("김가온", prompt)                                      # 넘겨받은 글도 이름을 가려 보냄
        self.assertIn("넘겨받은 것 1", [r["label"] for r in info["refs"]])

    def test_notify_and_focus_from_chat(self):
        info, _ = self.ask("시간표 보고 재응시 시간 잡아 줘", "exam", "c1")
        self.assertEqual(info["notified"], [{"menu": "timetable", "label": "시간표"}])
        self.assertEqual(len(chatrelay.items(self.db, "timetable")), 1)
        info, _ = self.ask("수행평가 재응시 날짜 정리해 줘", "", "g1")
        self.assertEqual(info["focus"], {"menu": "exam", "label": "평가"})
        self.assertEqual(info["notified"], [])
        info, _ = self.ask("시간표 보고 다시", "exam", "c2", config={**CONFIG, "ai_chat_save": False})
        self.assertNotIn("notified", info)                                     # 대화 저장을 끄면 알리지 않음


class RelayApiTests(unittest.TestCase):
    setUpClass = classmethod(_ts.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(_ts.ServerTests.tearDownClass.__func__)
    req = _ts.ServerTests.req

    def test_relay_api(self):
        st, r = self.req("POST", "/api/ai/chat/relay", {"to": "timetable", "from": "today", "kind": "drag", "q": "협의회 날짜", "a": "12/9(수)"})
        self.assertEqual(st, 200)
        rid = r["item"]["id"]
        st, r = self.req("POST", "/api/ai/chat/relay", {"to": "exam", "from": "", "kind": "continue", "q": "재응시", "a": "12/10(목)"})
        self.assertEqual((st, r["item"]["from_label"]), (200, "전체 대화"))
        st, r = self.req("GET", "/api/ai/chat/relay?menu=timetable")
        self.assertEqual([x["id"] for x in r["items"]], [rid])
        self.assertEqual(self.req("POST", "/api/ai/chat/relay", {"to": "today", "from": "today", "a": "x"})[0], 400)
        self.assertEqual(self.req("POST", "/api/ai/chat/relay", {"to": "../x", "a": "x"})[0], 400)
        self.assertEqual(self.req("GET", "/api/ai/chat/relay?menu=")[0], 400)
        self.assertEqual(self.req("DELETE", f"/api/ai/chat/relay?id={rid}")[0], 200)
        self.assertEqual(self.req("GET", "/api/ai/chat/relay?menu=timetable")[1]["items"], [])
        self.assertEqual(self.req("DELETE", "/api/ai/chat/relay?id=x")[0], 400)


if __name__ == "__main__":
    unittest.main()
