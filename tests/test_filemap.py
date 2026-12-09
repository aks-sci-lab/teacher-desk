"""파일 지도·DESIGN 차례(tools/filemap.py, 뼈대 줄기 S1a) 시험.

- 모든 desk·tools 파이썬 파일과 web/js 파일은 맨 위에 설명이 있어야 함(지도를 손으로 쓰지 않고 거기서 뽑음).
- DESIGN 차례는 몇 번 다시 만들어도 같고, 항목을 빠짐없이 한 번씩 담음.
"""
import importlib.util
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("td_filemap", ROOT / "tools" / "filemap.py")
fm = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(fm)

DESIGN = """# 설계 결정

소개 문단.
둘째 줄.

- 옛 항목 줄

## 텔레그램 알림 묶기 (0.6.1, 선생님 2026-12-01)
- 내용
## 평가 채점 화면 (0.6.2)
- 내용
## 아무 영역도 아닌 것
- 내용
"""


class FileMapTests(unittest.TestCase):
    def test_every_file_has_top_description(self):
        self.assertEqual(fm.missing(ROOT), [],
                         "맨 위 설명(파이썬 docstring·JS 첫 주석)이 없는 파일 — 한 줄이면 됨, 파일 지도가 여기서 뽑힘")

    def test_map_lists_server_with_description(self):
        rows = fm.file_map(ROOT, ["desk/server.py"])
        self.assertEqual(len(rows), 1)
        self.assertTrue(rows[0].startswith("desk/server.py — ") and "(설명 없음)" not in rows[0])

    def test_js_comment_styles(self):
        with tempfile.TemporaryDirectory() as d:
            a, b = Path(d) / "a.js", Path(d) / "b.js"
            a.write_text("// 한 줄 설명\nexport {}\n", encoding="utf-8")
            b.write_text("/**\n * 여러 줄\n */\n", encoding="utf-8")
            self.assertEqual(fm.describe(a), "한 줄 설명")
            self.assertEqual(fm.describe(b), "여러 줄")


class DesignTocTests(unittest.TestCase):
    def test_insert_then_same(self):
        once = fm.design_toc(DESIGN)
        self.assertEqual(fm.design_toc(once), once, "다시 만들어도 같아야 함(판마다 쓸데없는 차이 없음)")
        self.assertTrue(once.startswith("# 설계 결정\n\n소개 문단.\n둘째 줄.\n\n" + fm.TOC_BEGIN))
        self.assertIn(fm.TOC_END + "\n\n- 옛 항목 줄", once)
        self.assertIn("- **텔레그램**: 텔레그램 알림 묶기\n", once)
        self.assertIn("- **평가·채점**: 평가 채점 화면\n", once)
        self.assertIn("- **그 밖**: 아무 영역도 아닌 것\n", once)

    def test_new_item_updates_block(self):
        once = fm.design_toc(DESIGN)
        more = fm.design_toc(once + "## 쿨메신저 쪽지 창 (0.6.3)\n- 내용\n")
        self.assertIn("항목 차례**(영역별, 4개", more)
        self.assertIn("**쿨메신저·쪽지·공문**: 쿨메신저 쪽지 창", more)
        self.assertEqual(more.count(fm.TOC_BEGIN), 1)

    def test_real_design_has_toc_block(self):
        # 차례가 지금 항목과 꼭 같은지는 보지 않음: PR 이 새 항목을 더할 때마다 차례를 고치게 하면 맨 위가 새 겹침이 됨.
        # 판을 올릴 때 tools/bump.py 가 맞춤. 여기서는 표시 두 개가 한 번씩 남아 있는지만.
        text = (ROOT / "docs" / "DESIGN.md").read_text(encoding="utf-8")
        self.assertEqual(text.count(fm.TOC_BEGIN), 1, "DESIGN 맨 위 차례 시작 표시")
        self.assertEqual(text.count(fm.TOC_END), 1, "DESIGN 맨 위 차례 끝 표시")
        self.assertLess(text.index(fm.TOC_BEGIN), text.index("\n## "), "차례는 첫 항목보다 위")


if __name__ == "__main__":
    unittest.main()
