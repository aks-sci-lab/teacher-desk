"""한글·엑셀 편집기 한 틀 지킴이 (12-21 선생님 "화면이 이원화되어있어").

엑셀 편집기가 한글 편집기와 같은 칸 나눔(.hwp-wrap — 막대 자리·접기·미리보기·오른쪽 새로 시작 칸)을 쓰는지,
파일 묶음이 같은 차례인지, 엑셀만의 칸 나눔 규칙이 다시 생기지 않았는지 본다(화면은 Playwright 로 따로 확인).
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


class EditorsOneFrameTests(unittest.TestCase):
    def test_xlsx_uses_shared_wrap_and_shelf(self):
        js = read("web/js/views/xlsxedit.js")
        self.assertIn("div.hwp-wrap.xlsx-wrap.${barPlace()}", js)
        self.assertIn("mountShelf(this)", js)
        self.assertIn("setPlace(this, v, quiet)", js)
        self.assertIn("this.shelf?.dispose()", js)

    def test_place_logic_lives_once(self):
        bar = read("web/js/edkit/bar.js")
        for name in ("export const BAR_KEY", "export const barPlace", "export const placeLine", "export function setPlace"):
            self.assertIn(name, bar)
        for rel in ("web/js/views/hwpbar.js", "web/js/views/hwpedit.js", "web/js/views/xlsxtools.js", "web/js/views/xlsxedit.js"):
            self.assertNotIn("localStorage.setItem(BAR_KEY", read(rel), rel)

    def test_file_group_same_order(self):
        hwp = read("web/js/views/hwpbar.js")
        xlsx = read("web/js/views/xlsxtools.js")
        for src in (hwp, xlsx):
            grp = src[src.index("group('파일'"):]
            grp = grp[:grp.index("placeLine(ed)")]
            order = [m for m in re.findall(r"'(받기|불러오기|판 기록)'", grp)]
            self.assertEqual(order[:3], ["받기", "불러오기", "판 기록"])

    def test_no_xlsx_only_grid(self):
        css = read("web/css/xlsxedit.css")
        for block in re.findall(r"\.xlsx-wrap[^{]*\{[^}]*\}", css):
            self.assertNotIn("grid-template-columns", block, block)


if __name__ == "__main__":
    unittest.main()
