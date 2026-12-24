"""AI 채팅창 '기억' (0.6.147): 모든 메뉴가 같이 쓰는 기억 — 더하기·겹침·가득 참·고르기·AI 답에서 저절로 저장·"기억해 줘".
이름은 가짜(김가온·이하늘, 교사는 정다온)."""
import unittest
from datetime import date, datetime
from unittest.mock import patch

from desk import chatmem, sidechat
from tests import test_server as _ts
from tests.test_chatctx import MemDB

NOW = datetime(2026, 12, 5, 10, 0)


class MemoryStoreTests(unittest.TestCase):
    def setUp(self):
        self.db = MemDB()

    def test_add_merge_update_delete_restore(self):
        a, merged = chatmem.add(self.db, "- 협의회 자료는 교육과정부 공유 폴더에 올림", "today", "me", now=NOW)
        self.assertFalse(merged)
        self.assertEqual(a["text"], "협의회 자료는 교육과정부 공유 폴더에 올림")
        self.assertEqual(a["label"], "브리핑")
        # 똑같은 줄(끝 마침표만 다름)은 새로 만들지 않음
        b, merged = chatmem.add(self.db, "협의회 자료는 교육과정부 공유 폴더에 올림.", "messenger", "ai", now=NOW)
        self.assertTrue(merged)
        self.assertEqual(b["id"], a["id"])
        self.assertEqual(chatmem.count(self.db), 1)
        chatmem.add(self.db, "정다온 선생님께 쪽지는 교육과정부 소속으로 보냄", "messenger", "ai", now=NOW)
        self.assertEqual(chatmem.count(self.db), 2)
        up = chatmem.update(self.db, a["id"], "협의회 자료는 학년 공유 폴더에 올림")
        self.assertEqual((up["text"], up["source"]), ("협의회 자료는 학년 공유 폴더에 올림", "me"))
        gone = chatmem.delete(self.db, a["id"])
        self.assertEqual(gone["text"], "협의회 자료는 학년 공유 폴더에 올림")
        self.assertIsNone(chatmem.delete(self.db, a["id"]))
        back = chatmem.restore(self.db, gone)
        self.assertEqual(back["text"], gone["text"])
        self.assertEqual(chatmem.count(self.db), 2)
        with self.assertRaises(chatmem.MemoError):
            chatmem.add(self.db, " ")
        with self.assertRaises(chatmem.MemoError):
            chatmem.update(self.db, 9999, "없는 기억")

    def test_different_facts_stay_apart(self):
        """12-24 기능 검증: 한두 낱말만 다른 사실이 앞 기억을 덮어 사라지던 것."""
        for t in ("1학년 2반 담임은 정다온 선생님", "1학년 3반 담임은 정다온 선생님", "수행평가 채점 기준은 내용 40 구성 30", "수행평가 채점 기준은 내용 30 구성 40"):
            self.assertFalse(chatmem.add(self.db, t, now=NOW)[1], t)
        self.assertEqual(chatmem.count(self.db), 4)
        # 이미 있는 기억을 AI 가 또 적으면 알리지 않음 → [되돌리기] 로 전부터 있던 것이 지워지지 않음
        saved = chatmem.save_auto(self.db, ["1학년 2반 담임은 정다온 선생님.", "종례는 4시 20분"], now=NOW)
        self.assertEqual([x["text"] for x in saved], ["종례는 4시 20분"])

    def test_leading_numbers_kept(self):
        for t in ("3번 학생은 앞자리에 앉힘", "12. 5. 협의회는 도서실", "-3도 아래면 난방을 켬", "2026학년도 부장은 정다온"):
            self.assertEqual(chatmem.clean(t), t)
            self.assertEqual(chatmem.clean("- " + t), t)
        facts = chatmem.split_answer("답\n[기억할 것]\n1. 3번 학생은 앞자리에 앉힘\n2) 종례는 4시 20분\n[/기억할 것]")[1]
        self.assertEqual(facts, ["3번 학생은 앞자리에 앉힘", "종례는 4시 20분"])
        self.assertEqual(chatmem.split_answer("답\n[기억할 것]\n12. 5. 협의회는 도서실")[1], ["12. 5. 협의회는 도서실"])

    def test_dates_tell_newer_fact_and_survive_undo(self):
        old, _ = chatmem.add(self.db, "학년 협의회는 둘째 주 화요일", now=datetime(2025, 11, 3, 9, 0))
        chatmem.add(self.db, "학년 협의회는 셋째 주 화요일", now=NOW)
        chatmem.restore(self.db, chatmem.delete(self.db, old["id"]), now=NOW)
        text, _ = chatmem.pick(self.db, "학년 협의회 언제야?", budget=1000, now=NOW)
        self.assertIn("- 학년 협의회는 둘째 주 화요일 (2025/11/3 적음)", text)
        self.assertIn("- 학년 협의회는 셋째 주 화요일 (12/5 적음)", text)

    def test_full_drops_old_ai_first_then_refuses(self):
        with patch.object(chatmem, "MAX_ITEMS", 3):
            chatmem.add(self.db, "선생님이 직접 남긴 첫째 기억 사과", source="me", now=NOW)
            chatmem.add(self.db, "AI 가 남긴 오래된 기억 바나나", source="ai", now=datetime(2026, 12, 1))
            chatmem.add(self.db, "AI 가 남긴 새 기억 포도", source="ai", now=NOW)
            chatmem.add(self.db, "선생님이 직접 남긴 넷째 기억 수박", source="me", now=NOW)
            texts = [x["text"] for x in chatmem.items(self.db)]
            self.assertNotIn("AI 가 남긴 오래된 기억 바나나", texts)
            self.assertEqual(len(texts), 3)
            chatmem.add(self.db, "선생님이 직접 남긴 다섯째 기억 참외", source="me", now=NOW)   # 포도가 빠짐
            with self.assertRaises(chatmem.MemoError):
                chatmem.add(self.db, "선생님이 직접 남긴 여섯째 기억 자두", source="me", now=NOW)

    def test_pick_relevant_first_within_budget(self):
        chatmem.add(self.db, "수행평가 채점 기준은 내용 40 구성 30 표현 30", "exam", now=NOW)
        chatmem.add(self.db, "협의회 자료는 교육과정부 공유 폴더에 올림", "today", now=NOW)
        chatmem.add(self.db, "정다온 선생님께 쪽지는 교육과정부 소속으로 보냄", "messenger", now=NOW)
        text, ids = chatmem.pick(self.db, "협의회 자료 어디에 올리지?", "today", budget=1000, now=NOW)
        lines = text.splitlines()
        self.assertTrue(lines[0].startswith("- 협의회 자료는"))   # 관계있는 것이 맨 위
        self.assertEqual(len(lines), 3)                          # 자리가 남으면 나머지도
        self.assertEqual(len(ids), 1)                            # 관계있다고 센 것은 하나
        used = self.db.one("SELECT used_at, uses FROM chat_memo WHERE id = ?", (ids[0],))
        self.assertEqual((used["used_at"], used["uses"]), ("2026-12-05 10:00:00", 1))
        small, _ = chatmem.pick(self.db, "협의회 자료 어디에 올리지?", "today", budget=40)
        self.assertEqual(small.count("\n"), 0)                   # 예산이 작으면 한 줄만
        self.assertEqual(chatmem.pick(MemDB(), "아무 질문", "today"), ("", []))

    def test_split_answer_and_auto_save(self):
        ans = "네, 그렇게 할게요.\n\n[기억할 것]\n- 협의회 자료는 교육과정부 공유 폴더에 올림\n- 김가온은 금요일마다 조퇴함\n- 셋째 줄\n[/기억할 것]"
        shown, facts = chatmem.split_answer(ans)
        self.assertEqual(shown, "네, 그렇게 할게요.")
        self.assertEqual(len(facts), chatmem.AUTO_MAX)
        saved = chatmem.save_auto(self.db, facts, "today", "c1", names=["김가온", "이하늘"])
        self.assertEqual([x["text"] for x in saved], ["협의회 자료는 교육과정부 공유 폴더에 올림"])   # 학생 이름 든 줄은 안 남김
        self.assertEqual(saved[0]["source"], "ai")
        self.assertEqual(chatmem.split_answer("그냥 답"), ("그냥 답", []))
        self.assertEqual(chatmem.split_answer("답\n[기억할 것]\n- 없음")[1], [])
        self.assertEqual(chatmem.split_answer("답\n[기억할 것]\n- 문서 끝 날짜는 '2026. 12. 5.' 모양")[0], "답")   # 닫는 표시가 없어도

    def test_intent(self):
        cases = {
            "기억해 줘: 협의회 자료는 교육과정부 공유 폴더에 올림": ("remember", "협의회 자료는 교육과정부 공유 폴더에 올림"),
            "협의회 자료는 교육과정부 공유 폴더에 올린다고 기억해 줘": ("remember", "협의회 자료는 교육과정부 공유 폴더에 올린다"),
            "정다온 선생님은 교육과정부라고 기억해 둬": ("remember", "정다온 선생님은 교육과정부"),
            "학년 협의회는 매달 둘째 주 화요일이라는 거 기억해 줘": ("remember", "학년 협의회는 매달 둘째 주 화요일"),
            "협의회 폴더 이야기 잊어 줘": ("forget", "협의회 폴더 이야기"),
            "교육과정부 공유 폴더 기억에서 지워 줘": ("forget", "교육과정부 공유 폴더"),
        }
        for q, want in cases.items():
            self.assertEqual(chatmem.intent(q), want, q)
        for q in ["이거 기억해 줘", "아까 말한 거 기억해 줘", "내가 뭐라고 했는지 기억해?", "이 일정 지워 줘",
                  "내일 3시 학년 협의회 일정 넣어 줘", ""]:
            self.assertIsNone(chatmem.intent(q), q)

    def test_find_for_forget(self):
        chatmem.add(self.db, "협의회 자료는 교육과정부 공유 폴더에 올림")
        chatmem.add(self.db, "문서 끝 날짜는 '2026. 12. 5.' 모양")
        self.assertEqual(chatmem.find(self.db, "협의회 자료 폴더")["text"], "협의회 자료는 교육과정부 공유 폴더에 올림")
        self.assertIsNone(chatmem.find(self.db, "체육대회 반티"))


class MemoryInChatTests(unittest.TestCase):
    config = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1234/v1", "ai_model": "gemma",
              "ai_work_provider": "local", "folderdoc_folder": "", "ai_chat_save": True}

    def test_prompt_memory_masked_and_auto_saved(self):
        db = MemDB()
        chatmem.add(db, "이하늘 학생 결석계는 담임이 먼저 확인함", "attendance")   # 선생님이 직접 남긴 것(이름 있음)
        answer = "이하늘 결석계를 먼저 확인하세요.\n[기억할 것]\n- 결석계는 사흘 안에 냄\n[/기억할 것]"
        info = {}
        with patch("desk.ai.ask", return_value=answer) as m:
            text, _, _ = sidechat.ask(db, self.config, "결석계 언제까지 내?", screen="출결 화면", menu="attendance", conv="c9",
                                      info=info, today=date(2026, 12, 5))
        prompt, system = m.call_args[0][2], m.call_args[1]["system"]
        self.assertIn("[기억 — 선생님이 전에 정하거나 알려 준 것", prompt)
        self.assertIn("결석계는 담임이 먼저 확인함", prompt)
        self.assertNotIn("이하늘", prompt)                      # 기억 속 학생 이름도 가려서 보냄
        self.assertIn("[기억할 것]", system)
        self.assertEqual(text, "이하늘 결석계를 먼저 확인하세요.")   # 기억 칸은 답에서 뺌
        self.assertEqual(info["memory"], 1)
        self.assertEqual([x["text"] for x in info["remembered"]], ["결석계는 사흘 안에 냄"])
        self.assertEqual(chatmem.count(db), 2)

    def test_chat_save_off_means_no_auto_memory(self):
        db = MemDB()
        info = {}
        with patch("desk.ai.ask", return_value="답\n[기억할 것]\n- 결석계는 사흘 안에 냄") as m:
            text, _, _ = sidechat.ask(db, {**self.config, "ai_chat_save": False}, "질문", menu="", info=info)
        self.assertNotIn("[기억할 것]", m.call_args[1]["system"])
        self.assertEqual(text, "답")
        self.assertNotIn("remembered", info)
        self.assertEqual(chatmem.count(db), 0)


class MemoryApiTests(unittest.TestCase):
    setUpClass = classmethod(_ts.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(_ts.ServerTests.tearDownClass.__func__)
    req = _ts.ServerTests.req

    def test_memory_api_and_said(self):
        st, r = self.req("POST", "/api/ai/chat/plan", {"question": "기억해 줘: 학년 협의회는 매달 둘째 주 화요일", "menu": "calendar"})
        self.assertEqual(st, 200)
        self.assertEqual(r["memory"]["action"], "remember")
        self.assertEqual(r["memory"]["item"]["menu"], "calendar")
        st, r = self.req("GET", "/api/ai/memory")
        self.assertEqual([x["text"] for x in r["items"]], ["학년 협의회는 매달 둘째 주 화요일"])
        mid = r["items"][0]["id"]
        st, r = self.req("POST", "/api/ai/memory", {"action": "add", "text": "문서 끝 날짜는 '2026. 12. 5.' 모양", "menu": "documents"})
        self.assertEqual((st, len(r["items"])), (200, 2))
        st, r = self.req("POST", "/api/ai/memory", {"action": "update", "id": mid, "text": "학년 협의회는 매달 셋째 주 화요일"})
        self.assertEqual(r["item"]["text"], "학년 협의회는 매달 셋째 주 화요일")
        st, r = self.req("POST", "/api/ai/chat/plan", {"question": "학년 협의회 화요일 잊어 줘"})
        self.assertEqual(r["memory"]["action"], "forget")
        gone = r["memory"]["item"]
        st, r = self.req("POST", "/api/ai/memory", {"action": "restore", "item": gone})
        self.assertEqual(len(r["items"]), 2)
        st, r = self.req("POST", "/api/ai/memory", {"action": "delete", "id": r["items"][0]["id"]})
        self.assertEqual(len(r["items"]), 1)
        self.assertEqual(self.req("POST", "/api/ai/memory", {"action": "add", "text": " "})[0], 400)
        self.assertEqual(self.req("POST", "/api/ai/memory", {"action": "drop"})[0], 400)
        st, r = self.req("POST", "/api/ai/chat/plan", {"question": "체육대회 반티 잊어 줘"})
        self.assertIn("찾지 못했어요", r["answer"])


if __name__ == "__main__":
    unittest.main()
