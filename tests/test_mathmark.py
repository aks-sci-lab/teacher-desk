"""AI 글 속 수식 (desk/mathmark.py, 2026-12-29) — 가짜 답."""
import io
import json
import unittest
import zipfile
from unittest.mock import patch

from desk import docdraft, docfix, docput, docwrite, mathmark


class MathMarkTests(unittest.TestCase):
    def test_mark(self):
        self.assertEqual(mathmark.mark(r"힘은 $F=ma$ 이고 \(x^2\)"), "힘은 ⟪F=ma⟫ 이고 ⟪x^2⟫")
        self.assertEqual(mathmark.mark("$$\n|F|=1\n$$"), r"⟪\vert F\vert =1⟫")
        for t in ("책값은 $5 이고 펜은 $7 이다", "$5~$7", "비용 $ 3 $", "", "가격($) 과 단위($)"):
            self.assertEqual(mathmark.mark(t), t)
        self.assertEqual(mathmark.strip(r"운동 $F=ma$ 정리"), "운동 F=ma 정리")

    def test_json_backslash(self):
        """\\ 를 하나만 쓴 답도, 제대로 두 개 쓴 답도 같은 글이 됨. 줄바꿈 \\n 은 줄바꿈."""
        want = "첫째 $\\nu\\neq\\frac{a}{\\theta}$ 끝\n둘째 $\\begin{aligned}a&=1\\\\ b&=2\\end{aligned}$"
        good = json.dumps({"items": [{"id": 1, "text": want}]}, ensure_ascii=False)
        bad = ('{"items": [{"id": 1, "text": "첫째 $\\nu\\neq\\frac{a}{\\theta}$ 끝\\n'
               '둘째 $\\begin{aligned}a&=1\\\\ b&=2\\end{aligned}$"}]}')
        for raw in (good, bad):
            self.assertEqual(docput.parse_answer(raw, {1})[0], [{"id": 1, "text": want}])
        out, _, _ = docfix.parse(bad, [{"text": "옛 글"}])
        self.assertEqual(out[0]["text"], want)
        plain = '{"items": [{"id": 1, "text": "가격 $5\\n나 \\"따옴표\\" $7"}]}'
        self.assertEqual(mathmark.fix_json(plain), plain)

    def test_table_not_split(self):
        """서버가 쓴 파일: 표 칸의 |F| 가 칸을 가르지 않고 표시로 남음 (문서를 열 때 화면이 수식으로 바꿈)."""
        data = docwrite.hwpx_bytes(mathmark.mark("# 제목\n| 이름 | 식 |\n|---|---|\n| 크기 | $|F|$ |"))
        xml = zipfile.ZipFile(io.BytesIO(data)).read("Contents/section0.xml").decode()
        self.assertIn('colCnt="2"', xml)
        self.assertIn(r"⟪\vert F\vert ⟫", xml)

    def test_prompts(self):
        self.assertIn(mathmark.RULE, docdraft.SHAPE)
        self.assertIn(mathmark.RULE_JSON, docput.SYSTEM)
        for kind, want in (("", True), ("xlsx", False)):
            with patch.object(docfix.ai, "work_provider", return_value="claude_cli"), patch.object(docfix.ai, "pick_model", return_value="m"), \
                    patch.object(docfix.ai, "model_label", return_value="C"), patch.object(docfix.ai, "ask", return_value='{"items": []}') as ask:
                docfix.fix(None, {"ai_enabled": True, "ai_base": "x"}, "가.hwpx", "짧게", [{"text": "가", "where": "", "around": ""}], kind=kind)
            self.assertEqual("⟦" in ask.call_args.kwargs["system"], want)


if __name__ == "__main__":
    unittest.main()
