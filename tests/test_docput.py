"""0.6.171 AI 답을 한글 문서 칸에 바로 넣기 (desk/docput.py, /api/ai/docput) — 가짜 이름·가짜 AI."""
import json
import unittest
from unittest.mock import patch

from desk import docput
from desk.docput import DocPutError
from tests import test_server

CELLS = "#1 (열: 교과) = 교과\n#5 (줄: 물리(이하늘) · 열: 연수주제) = (빈칸)\n#6 (줄: 물리(이하늘) · 열: 주요 연수내용) = (빈칸)"


class ParseTests(unittest.TestCase):
    def test_strip_md(self):
        self.assertEqual(docput.strip_md("**연수주제**\n- 첫째\n## 제목\n`코드`"), "연수주제\n• 첫째\n제목\n코드")
        self.assertEqual(docput.strip_md("∘ 실습 2*3\n∘ 둘째"), "∘ 실습 2*3\n∘ 둘째")

    def test_parse_answer(self):
        text = '알겠습니다.\n```json\n{"items": [{"id": 5, "text": "**AI 활용 실험**"}, {"id": "#6", "text": "∘ 첫째\\n∘ 둘째"},' \
               ' {"id": 99, "text": "없는 칸"}, {"id": 5, "text": "겹침"}, {"id": 1, "text": "  "}], "note": "시간 확인"}\n```'
        items, note = docput.parse_answer(text, {1, 5, 6})
        self.assertEqual(items, [{"id": 5, "text": "AI 활용 실험"}, {"id": 6, "text": "∘ 첫째\n∘ 둘째"}])
        self.assertEqual(note, "시간 확인")
        self.assertEqual(docput.parse_answer('[{"id": 5, "text": "가"}]', {5})[0], [])   # 목록만 오면 첫 칸만 읽혀 items 없음
        with self.assertRaises(DocPutError):
            docput.parse_answer("넣을 곳이 없어요", {5})

    def test_plan_uses_desk_ai(self):
        cfg = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1"}
        ans = json.dumps({"items": [{"id": 5, "text": "과학실험 솔루션"}], "note": ""})
        with patch.object(docput.ai, "work_provider", return_value="claude_cli"), \
                patch.object(docput.ai, "pick_model", return_value="cli:claude_cli:m"), \
                patch.object(docput.ai, "model_label", return_value="Claude"), \
                patch.object(docput.ai, "ask", return_value=ans) as ask:
            r = docput.plan(None, cfg, "연수 계획.hwp", "물리 칸에 넣어 줘", "**연수주제**\n과학실험 솔루션", CELLS, [1, 5, 6])
        self.assertEqual(r, {"items": [{"id": 5, "text": "과학실험 솔루션"}], "note": "", "model": "Claude"})
        prompt = ask.call_args.args[2]
        self.assertIn("#5 (줄: 물리(이하늘)", prompt)
        self.assertIn("과학실험 솔루션", prompt)
        with self.assertRaises(DocPutError):
            docput.plan(None, {**cfg, "ai_enabled": False}, "a", "", "답", CELLS, [5])


class ApiTests(test_server.ServerTests):
    def test_api(self):
        with patch("desk.docput.plan", return_value={"items": [{"id": 5, "text": "가"}], "note": "", "model": "가짜"}) as plan:
            st, r = self.req("POST", "/api/ai/docput", {"answer": "답", "question": "질문", "doc": "a.hwp", "cells": CELLS, "ids": [1, 5, 6, "x"]})
        self.assertEqual((st, r["items"][0]["id"]), (200, 5))
        self.assertEqual(plan.call_args.args[-1], [1, 5, 6])
        self.assertEqual(self.req("POST", "/api/ai/docput", {"answer": "답", "cells": CELLS, "ids": []})[0], 400)
        self.assertEqual(self.req("POST", "/api/ai/docput", {"answer": "", "cells": CELLS, "ids": [5]})[0], 400)
        with patch("desk.docput.plan", side_effect=DocPutError("AI 가 꺼져 있어요")):
            st, r = self.req("POST", "/api/ai/docput", {"answer": "답", "cells": CELLS, "ids": [5]})
        self.assertEqual(st, 400)

    def test_fill_api_needs_no_answer(self):
        with patch("desk.docput.plan", return_value={"items": [], "note": "", "model": "가짜"}) as plan:
            st, _ = self.req("POST", "/api/ai/docput", {"mode": "fill", "cells": CELLS, "ids": [5], "doc_text": "본문"})
        self.assertEqual(st, 200)
        self.assertEqual((plan.call_args.kwargs["mode"], plan.call_args.kwargs["doc_text"]), ("fill", "본문"))
        self.assertEqual(self.req("POST", "/api/ai/docput", {"cells": CELLS, "ids": [5]})[0], 400)   # 보통 넣기는 답이 꼭 있어야


class FillTests(unittest.TestCase):
    """선생님 12-08: 문서가 있어도 전체 내용을 파악한 다음 빈칸을 적절히 채우기 (mode=fill)."""
    def test_fill_prompt_and_guard(self):
        cfg = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1"}
        ans = json.dumps({"items": [{"id": 5, "text": "(확인 필요)"}], "note": "날짜 확인"})
        with patch.object(docput.ai, "work_provider", return_value="claude_cli"), \
                patch.object(docput.ai, "pick_model", return_value="m"), \
                patch.object(docput.ai, "model_label", return_value="M"), \
                patch.object(docput.ai, "ask", return_value=ans) as ask:
            r = docput.plan(None, cfg, "계획.hwp", "", "", CELLS, [1, 5, 6], mode="fill", doc_text="2027 연수 계획(가짜)")
            self.assertEqual(r["items"], [{"id": 5, "text": "(확인 필요)"}])
            prompt = ask.call_args.args[2]
            self.assertIn("처음부터 끝까지 읽고", prompt)
            self.assertIn("2027 연수 계획(가짜)", prompt)
            with self.assertRaises(DocPutError):   # 빈칸이 없으면 AI 에 보내지 않음
                docput.plan(None, cfg, "a", "", "", "#1 = 가득", [1], mode="fill")
            self.assertEqual(ask.call_count, 1)

