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
        self.assertEqual(r, {"items": [{"id": 5, "text": "과학실험 솔루션"}], "ops": [], "note": "", "model": "Claude", "refs": [], "left": 0, "cut": False})
        prompt = ask.call_args.args[2]
        self.assertIn("#5 (줄: 물리(이하늘)", prompt)
        self.assertIn("과학실험 솔루션", prompt)
        with self.assertRaises(DocPutError):
            docput.plan(None, {**cfg, "ai_enabled": False}, "a", "", "답", CELLS, [5])


class LongFormTests(unittest.TestCase):
    """12-24 점검 4번: 바꿀 곳이 60곳을 넘으면 뒤가 말없이 빠졌음 → 200곳까지, 넘거나 잘리면 이어서 물음."""

    def ask(self, ans, ids, **kw):
        cfg = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1"}
        with patch.object(docput.ai, "work_provider", return_value="claude_cli"), \
                patch.object(docput.ai, "pick_model", return_value="cli:claude_cli:m"), \
                patch.object(docput.ai, "model_label", return_value="Claude"), \
                patch.object(docput.ai, "ask", return_value=ans) as ask:
            r = docput.plan(None, cfg, "평가계획.hwp", "", "", "#1 = 가", ids, mode="fill", files=[], **kw)
        return r, ask.call_args.args[2]

    def test_eighty_places_at_once(self):
        ids = list(range(1, 82))
        r, prompt = self.ask(json.dumps({"items": [{"id": i, "kind": "sample", "text": f"글 {i}"} for i in ids]}), ids)
        self.assertEqual((len(r["items"]), r["cut"], "more" in r), (81, False, False))
        self.assertIn("기본점수·미제출", prompt)
        self.assertNotIn("[이어서]", prompt)

    def test_cut_answer_can_go_on(self):
        ids = list(range(1, 10))
        r, _ = self.ask('{"items": [{"id": 1, "text": "가"}, {"id": 2, "text": "나"}, {"id": 3, "te', ids)
        self.assertEqual(([x["id"] for x in r["items"]], r["more"], r["cut"]), ([1, 2], True, True))
        r, prompt = self.ask('{"items": [{"id": 2, "text": "또"}, {"id": 3, "text": "다"}]}', ids, after=2)
        self.assertEqual([x["id"] for x in r["items"]], [3])   # 이미 고른 번호는 다시 안 받음
        self.assertIn("[이어서] #2 까지는 이미 골랐다", prompt)


class TablePlanTests(unittest.TestCase):
    """2026-12-15 선생님 "양식과 첨부 내용의 표가 일치하지 않아도 분석해서", "AI가 표 양식도 수정할 수 있게해"."""

    def test_parse_ops(self):
        text = json.dumps({"items": [{"id": 5, "text": "가"}], "ops": [
            {"table": "T1", "op": "add_rows", "after": "3", "count": 2},
            {"table": "T1", "op": "write", "row": 4, "col": 2, "text": "**새 줄**"},
            {"table": "T2", "op": "fill", "row": 1, "col": 1, "color": "#E7E6E6"},
            {"table": "T1", "op": "fill", "row": 1, "col": 1, "color": "red"},          # 색 모양 틀림 → 뺌
            {"table": "T9", "op": "add_rows"},                                          # 없는 표 → 뺌
            {"table": "T1", "op": "rm -rf"},                                            # 모르는 고치기 → 뺌
            {"table": "T1", "op": "border", "row": 1, "col": 1, "line": "double", "thick": "huge", "sides": "bottom"},
            {"table": "T1", "op": "width", "col": 2, "mm": "40.25"}], "note": ""})
        items, ops, note = docput.parse_plan(text, {5}, ["T1", "T2"])
        self.assertEqual(items, [{"id": 5, "text": "가"}])
        self.assertEqual(ops, [
            {"table": "T1", "op": "add_rows", "after": 3, "count": 2},
            {"table": "T1", "op": "write", "row": 4, "col": 2, "text": "새 줄"},
            {"table": "T2", "op": "fill", "row": 1, "col": 1, "color": "#e7e6e6"},
            {"table": "T1", "op": "border", "row": 1, "col": 1, "line": "double", "sides": "bottom"},
            {"table": "T1", "op": "width", "col": 2, "mm": 40.2}])

    def test_prompt_matches_by_meaning(self):
        cells = "[표 T1] 2줄 × 2칸\n  1줄: #1 성명 | #2 교과\n  2줄: #3 (빈칸) | #4 (빈칸)"
        p = docput.build_prompt("양식.hwp", "", "| 과목 | 이름 |\n|---|---|\n| 화학 | 김가온 |", cells)
        self.assertIn("머리글의 '뜻'으로 짝짓는다", p)
        self.assertIn("add_rows", p)
        self.assertIn("[표 T1] 2줄 × 2칸", p)
        self.assertIn("ops", docput.build_fill_prompt("양식.hwp", "", "", cells))

    def test_fill_with_request_even_without_blanks(self):
        cfg = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1"}
        cells = "[표 T1] 1줄 × 1칸\n  1줄: #1 이름"
        with patch.object(docput.ai, "work_provider", return_value="claude_cli"), \
                patch.object(docput.ai, "pick_model", return_value="m"), patch.object(docput.ai, "model_label", return_value="M"), \
                patch.object(docput, "_materials", return_value=([], "")), \
                patch.object(docput.ai, "ask", return_value='{"items": [], "ops": [{"table": "T1", "op": "add_rows", "count": 3}]}'):
            r = docput.plan(None, cfg, "a", "줄 3개 더", "", cells, [1], mode="fill", tables=["T1"])
        self.assertEqual(r["ops"], [{"table": "T1", "op": "add_rows", "count": 3}])


class ApiTests(test_server.ServerTests):
    def test_api(self):
        with patch("desk.docput.plan", return_value={"items": [{"id": 5, "text": "가"}], "note": "", "model": "가짜"}) as plan:
            st, r = self.req("POST", "/api/ai/docput", {"answer": "답", "question": "질문", "doc": "a.hwp", "cells": CELLS, "ids": [1, 5, 6, "x"]})
        self.assertEqual((st, r["items"][0]["id"]), (200, 5))
        self.assertEqual(plan.call_args.args[-1], [1, 5, 6])
        with patch("desk.docput.plan", return_value={"items": [], "ops": [], "note": "", "model": "가짜"}) as plan:
            self.req("POST", "/api/ai/docput", {"answer": "답", "cells": CELLS, "ids": [5], "tables": ["T1", "T2", "x", 3, "T12345"]})
        self.assertEqual(plan.call_args.kwargs["tables"], ["T1", "T2"])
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
            self.assertIn("'바꿀 곳'에 넣을 글", prompt)
            self.assertIn("2027 연수 계획(가짜)", prompt)

    def test_example_marks_and_removal(self):
        """12-22 고3: 빈칸뿐 아니라 예시 글·자리 표시·지울 글. 빈 글은 '지움'일 때만."""
        text = json.dumps({"items": [{"id": 1, "kind": "sample", "text": "과학탐구반"}, {"id": 2, "kind": "remove", "text": ""},
                                     {"id": 3, "kind": "blank", "text": ""}, {"id": 4, "kind": "이상한 것", "text": "가"}], "note": ""})
        items, _ = docput.parse_answer(text, {1, 2, 3, 4})
        self.assertEqual(items, [{"id": 1, "text": "과학탐구반", "kind": "sample"}, {"id": 2, "text": "", "kind": "remove"}, {"id": 4, "text": "가"}])
        p = docput.build_fill_prompt("양식.hwp", "", "", "#1 = ○○고등학교 (예시)")
        for word in ("sample", "mark", "remove", "○○"):
            self.assertIn(word, p)

    def test_cut_answer_keeps_whole_items(self):
        """12-22 고5: 답이 길어 끝이 잘려도 온전한 칸은 살리고, 잘렸다고 알림."""
        raw = '```json\n{"items": [{"id": 1, "text": "가"}, {"id": 2, "text": "나"}, {"id": 3, "text": "다가 끊'
        items, ops, _ = docput.parse_plan(raw, {1, 2, 3})
        self.assertEqual([i["id"] for i in items], [1, 2])
        self.assertEqual(ops, [])
        with patch.object(docput.ai, "work_provider", return_value="claude_cli"), patch.object(docput.ai, "pick_model", return_value="m"), \
                patch.object(docput.ai, "model_label", return_value="M"), patch.object(docput, "_materials", return_value=([], "")), \
                patch.object(docput.ai, "ask", return_value=raw) as ask:
            r = docput.plan(None, {"ai_enabled": True, "ai_base": "x"}, "a", "", "", CELLS, [1, 2, 3], mode="fill",
                            part={"n": [2, 3], "title": "세부 계획"}, sofar="목적: 탐구")
        self.assertTrue(r["cut"])
        prompt = ask.call_args.args[2]
        self.assertIn("이번은 2번째 「세부 계획」", prompt)
        self.assertIn("목적: 탐구", prompt)

    def test_fill_gets_my_info_related_files_and_label_only_cells(self):
        """12-10 점검 담임 정할 것 바: 빈칸 채우기에 내 정보(오늘·학교·이름·담임 반)와 업무 폴더 관련 자료를 같이 줌.
        '학년 반:'처럼 이름 뒤 값이 빈 칸도 빈칸으로 봄."""
        from datetime import date
        from pathlib import Path
        from desk import docmaterials, folderdoc
        from tests.test_collect import Env
        from tests.test_folderdoc import FAKE, make_folder
        env = Env()
        self.addCleanup(env.close)
        env.db.replace_students(FAKE)
        root = Path(env.tmp.name) / "work"
        root.mkdir()
        make_folder(root)
        folderdoc.index_folder(env.db, root)
        env.config.values.update(ai_enabled=True, folderdoc_folder=str(root), school_name="가짜고", teacher_name="정한결", grade="2", class_no="3")
        me = docput.my_info(env.config, date(2026, 12, 10))
        self.assertIn("2026-12-10(목) · 2026학년도", me)
        self.assertIn("담임: 2학년 3반", me)
        self.assertIn("학교: 가짜고", me)
        self.assertIn("2026학년도", docput.my_info(env.config, date(2027, 2, 1)))   # 3월 전은 지난 학년도
        self.assertIn("담임 아님", docput.my_info({"grade": "", "class_no": ""}))
        mats = docmaterials.text(env.db, env.config, docmaterials.pick(env.db, env.config, "과학과 협의회 회의록"), "과학과 협의회 회의록")
        self.assertIn("협의회", mats)
        self.assertNotIn("가짜하나", mats)                                    # 학생 이름은 가림
        cells = "#1 (이름: 학년 반) = 학년 반: (빈칸: 이름 뒤 값 없음)"
        with patch.object(docput.ai, "work_provider", return_value="claude_cli"), \
                patch.object(docput.ai, "pick_model", return_value="m"), \
                patch.object(docput.ai, "model_label", return_value="M"), \
                patch.object(docput.ai, "ask", return_value='{"items": [], "note": ""}') as ask:
            docput.plan(env.db, env.config, "과학과 협의회 회의록.hwp", "", "", cells, [1], mode="fill")
            prompt = ask.call_args.args[2]
        self.assertIn("담임: 2학년 3반", prompt)
        self.assertIn("[관련 자료]", prompt)
        self.assertIn("이름 뒤 값이 빈 칸도 빈칸", prompt)
