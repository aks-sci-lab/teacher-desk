"""2026-12-28 댓글로 고치기 (desk/docfix.py, /api/ai/docfix) — 가짜 이름·가짜 AI."""
import json
import unittest
from unittest.mock import patch

from desk import docfix
from desk.docput import DocPutError

ITEMS = [{"text": "활동은 매주 한다.\n  준비물은 각자 가져온다.", "where": "본문 문단", "around": ""},
         {"text": "3일", "where": "표 칸 · 줄: 1차 · 열: 날짜의 일부", "around": "12월 3일 수요일"}]
CFG = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1"}


def fake(answer):
    return (patch.object(docfix.ai, "work_provider", return_value="claude_cli"), patch.object(docfix.ai, "pick_model", return_value="m"),
            patch.object(docfix.ai, "model_label", return_value="Claude"), patch.object(docfix.ai, "ask", return_value=answer))


class DocFixTests(unittest.TestCase):
    def run_fix(self, answer, before=()):
        a, b, c, d = fake(answer)
        with a, b, c, d as ask:
            return docfix.fix(None, CFG, "계획.hwpx", "짧게", ITEMS, before), ask

    def test_only_commented_parts(self):
        ans = json.dumps({"items": [{"id": 1, "text": "**매주 한다.**\n준비물은 각자 가져온다."}, {"id": 2, "text": "3일"}, {"id": 9, "text": "없는 곳"}], "note": "요일 확인"})
        r, ask = self.run_fix(ans, [{"say": "존댓말로", "texts": ["활동합니다.", "3일"]}])
        # 안 바뀐 줄은 앞 빈칸까지 옛 줄 그대로, 안 바뀐 곳·없는 번호는 뺌
        self.assertEqual(r, {"items": [{"i": 0, "text": "매주 한다.\n  준비물은 각자 가져온다."}], "note": "요일 확인", "model": "Claude"})
        prompt = ask.call_args.args[2]
        for t in ("짧게", "표 칸 · 줄: 1차", "12월 3일 수요일", "존댓말로", "활동합니다."):
            self.assertIn(t, prompt)

    def test_xlsx(self):
        a, b, c, d = fake('{"items": [{"id": 1, "text": " =SUM(B3:C3)**2 "}], "note": ""}')
        with a, b, c, d as ask:
            r = docfix.fix(None, CFG, "성적.xlsx", "합계", [{"text": "", "where": "D3 칸", "around": ""}], (), "xlsx", "2줄 머리글 A=이름")
        self.assertEqual(r["items"], [{"i": 0, "text": "=SUM(B3:C3)**2"}])
        self.assertIn("2줄 머리글 A=이름", ask.call_args.args[2])
        self.assertIn("수식을 값으로 바꾸지 않는다", ask.call_args.args[2])

    def test_errors(self):
        with self.assertRaises(DocPutError):
            self.run_fix("고칠 수 없어요")
        with self.assertRaises(DocPutError):
            docfix.fix(None, {**CFG, "ai_enabled": False}, "a", "b", ITEMS)

    def test_tidy(self):
        self.assertEqual(docfix.tidy("- 가\n- 새 글", "- 가\n- 나"), "- 가\n- 새 글")
        self.assertEqual(docfix.tidy("", "지울 글"), "")
        self.assertEqual(docfix.tidy("새 글", "\n옛 글\n"), "\n새 글\n")


if __name__ == "__main__":
    unittest.main()
