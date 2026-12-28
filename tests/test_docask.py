"""AI 채팅의 '○○ 문서 써 줘' 알아듣기(desk/docask.py)와 그 부탁·대화를 AI 에게 넘기기 (선생님 2026-12-28).

문서 부탁은 말풍선에 시안을 늘어놓지 않고 문서 창에 바로 씀. 짧은 글(인사말·답장)과 묻는 말은 지금처럼 채팅 답.
"""
import unittest
from datetime import date
from unittest.mock import patch

from desk import chatact, docask, docdraft
from tests.test_chatact import FakeDB
from tests.test_docdraft import ApiBase, Base

T = date(2026, 12, 1)
MEMO = {"id": 5, "source": "coolmessenger", "title": "과학실 점검 안내", "body": "점검 결과를 금요일까지 보내 주세요", "status": "new"}


def plan(text, item=None, **ctx):
    return chatact.plan(FakeDB(), {"grade": "2"}, text, T, item=item, ctx=ctx) or {}


class PhraseTests(unittest.TestCase):
    def test_document_asks_write_at_once(self):
        for text, task in (("현장체험학습 가정통신문 써줘", "현장체험학습 가정통신문"), ("과학의 날 행사 운영 계획서 작성해", "과학의 날 행사 운영 계획서"),
                           ("2학기 과학실 운영 결과 보고서 작성 부탁해", "2학기 과학실 운영 결과 보고서"),
                           ("학부모 상담 주간 안내문 하나 만들어줄래?", "학부모 상담 주간 안내문"), ("과학 탐구 활동지 만들어줘", "과학 탐구 활동지"),
                           ("학부모 상담 일정 안내문 써 줘", "학부모 상담 일정 안내문"), ("협의회 회의록을 작성하고 싶어", "협의회 회의록")):
            with self.subTest(text=text):
                p = plan(text)
                self.assertEqual((p.get("kind"), p.get("task"), p.get("go"), p.get("where")), ("doc", task, True, "new"))
                self.assertEqual(p["request"], text)

    def test_small_writing_and_questions_stay_in_chat(self):
        for text in ("가정통신문에 넣을 인사말 한 줄 써 줘", "가정통신문 제목 다섯 개 추천해 줘", "계획서 문구 하나 써 줘", "답장 초안 써 줘", "학부모께 보낼 문자 써 줘",
                     "생기부 세특 문장 써 줘", "보고서 쓰는 법 알려줘", "보고서 어떻게 써?", "시간표 문서 창에 띄워 줘"):
            with self.subTest(text=text):
                self.assertNotEqual(plan(text).get("kind"), "doc")
        for text in ("이 문서 요약해 줘", "다음 문서를 요약해 줘"):
            self.assertNotEqual(plan(text, doc="text", doc_name="보고서.hwpx").get("kind"), "doc", text)

    def test_other_jobs_keep_their_card(self):
        self.assertEqual(plan("할 일에 회의록 작성 추가해 줘")["kind"], "todo")
        self.assertEqual(plan("내일 3시 보고서 작성 일정 넣어 줘")["kind"], "event")
        self.assertEqual(plan('김철수 선생님께 "보고서 작성해 주세요" 쪽지 보내 줘')["kind"], "cool")
        self.assertEqual(plan("7번 병결 결석계 써 줘 12/1")["kind"], "absence")

    def test_what_to_write_from(self):
        for text, ctx, item, want in (("방금 답을 문서로 만들어 줘", {"talk": True}, None, "chat"), ("이 쪽지 내용으로 회신 보고서 써 줘", {}, MEMO, "item"),
                                      ("이 내용으로 안내문 써 줘", {"talk": True}, MEMO, "item"), ("이 파일 보고 결과 보고서 써 줘", {"attached": True}, None, "file"),
                                      ("이 화면 내용으로 보고서 써 줘", {}, None, "screen"), ("이 문서 보고 안내문 써 줘", {"doc": "text", "doc_name": "계획.hwpx"}, None, "open")):
            with self.subTest(text=text):
                p = plan(text, item=item, **ctx)
                self.assertEqual((p.get("from"), p.get("where"), p.get("go")), (want, "new", True))
        src = plan("이 쪽지 내용으로 회신 보고서 써 줘", item=MEMO)["src"]
        self.assertEqual((src["kind"], src["id"], src["body"]), ("쪽지", 5, MEMO["body"]))

    def test_pointed_memo_not_open_asks_instead_of_empty_document(self):
        p = plan("이 공문 보고 계획서 작성해 줘")
        self.assertFalse(p["go"])
        self.assertIn("그 창을 열어 둔 채", p["warn"][0])
        src = plan("이 공문 보고 계획서 작성해 줘", item={**MEMO, "source": "edufine"})["src"]
        self.assertEqual((src["kind"], src["id"]), ("공문", 5))

    def test_open_document_is_edited_only_when_said(self):
        """열린 문서를 말없이 덮어쓰지 않음: '이 문서 …고쳐 줘'만 열린 문서, 나머지는 새 문서."""
        here = {"doc": "text", "doc_name": "현장체험학습 안내.hwpx"}
        for text in ("이 문서 결론을 더 짧게 고쳐 줘", "이 문서에 결론 써 줘", "이 양식에 맞춰 보고서 써 줘", "여기에 결론 써 줘"):
            self.assertEqual(plan(text, **here).get("where"), "open", text)
        self.assertEqual(plan("학급 운영 계획서 만들어 줘", **here)["where"], "new")
        same = plan("과학의 날 안내문 써 줘", doc="text", doc_name="현장체험학습 안내문.hwpx")
        self.assertEqual((same["where"], same["go"]), ("new", False))   # 같은 종류가 열려 있으면 어느 쪽인지 카드로
        self.assertTrue(plan("과학의 날 안내문 새로 써 줘", doc="text", doc_name="현장체험학습 안내문.hwpx")["go"])

    def test_bare_name_asks_what_about(self):
        p = plan("보고서 작성 부탁해")
        self.assertFalse(p["go"])
        self.assertIn("무엇에 대한 문서", p["warn"][0])
        self.assertTrue(plan("보고서 작성 부탁해", talk=True)["go"])

    def test_matching_folder_files_are_picked_by_teacher(self):
        with patch.object(docask, "_wants_files", return_value=True), \
                patch.object(chatact, "doc_card", return_value={"kind": "doc", "task": "x", "files": [{"path": "a.hwpx", "name": "a.hwpx"}], "left": 0, "warn": []}):
            p = plan("과학의 날 운영 계획서 써 줘")
            self.assertEqual((p["go"], len(p["files"])), (False, 1))
            self.assertTrue(plan("위 내용으로 계획서 써 줘", talk=True)["go"])   # 볼 것을 가리켜 말하면 안 물음

    def test_attached_file_with_other_words_goes_to_ai(self):
        self.assertEqual(plan("내일 3시 협의회 일정 넣어 줘", attached=True), {})


class PromptTests(Base):
    def test_request_and_talk_reach_the_ai(self):
        write = lambda **k: docdraft.write(self.db, self.env.config, self.out, "체험학습 안내문", files=[], request="체험학습 안내문 써 줘. 날짜는 5월 3일", talk="선생님: 준비물?\nAI: 도시락", **k)
        _, asked = self.run_ai("# 안내\n- 도시락", lambda: write(talk_must=True))
        for part in ("날짜는 5월 3일", "AI: 도시락", "선생님이 이 내용으로 문서를 쓰라고 했다"):
            self.assertIn(part, asked)
        _, asked = self.run_ai("# 안내\n- 도시락", lambda: write())
        self.assertIn("관계없으면 쓰지 않는다", asked)


class ApiTests(ApiBase):
    def test_plan_takes_screen_state(self):
        ask = lambda text, ctx: self.req("POST", "/api/ai/chat/plan", {"question": text, "ctx": ctx})
        st, r = ask("이 문서 결론을 더 짧게 고쳐 줘", {"doc": "text", "doc_name": "보고서.hwpx"})
        self.assertEqual((st, r["plan"]["kind"], r["plan"]["where"]), (200, "doc", "open"))
        self.assertEqual(ask("이 파일 요약해 줘", {"attached": True}), (200, {"match": False}))
        self.assertEqual(ask("체험학습 안내문 써 줘", "이상한 값")[0], 200)


if __name__ == "__main__":
    unittest.main()
