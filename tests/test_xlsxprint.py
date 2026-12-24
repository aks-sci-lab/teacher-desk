"""엑셀 인쇄 설정 읽기 (desk/xlsxprint.py) 와 인쇄 단추·글쇠 연결 — 2026-12-22 선생님 "프린트 기능도 넣어줘"."""

import re
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

from desk import xlsxedit, xlsxformula, xlsxprint
from desk.xlsx import NS
from tests.fake_xlsx import school_form

WEB = Path(__file__).resolve().parent.parent / "web"
M = NS["m"]


def sheet(inner):
    return ET.fromstring(f'<worksheet xmlns="{M}">{inner}</worksheet>')


class PrintSettings(unittest.TestCase):
    def test_everything_from_file(self):
        root = sheet('<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetFormatPr defaultRowHeight="17" defaultColWidth="9"/>'
                     '<sheetData><row r="3" ht="33"/></sheetData><conditionalFormatting sqref="A1"/>'
                     '<printOptions horizontalCentered="1" gridLines="1"/><pageMargins left="0.5" right="0.5" top="1" bottom="1" header="0.3" footer="0.3"/>'
                     '<pageSetup paperSize="8" orientation="landscape" fitToHeight="0" pageOrder="overThenDown"/>'
                     '<headerFooter><oddFooter>&amp;C&amp;P</oddFooter></headerFooter>'
                     '<rowBreaks count="2"><brk id="20" man="1"/><brk id="40"/></rowBreaks><drawing/>')
        p = xlsxprint.read_print(root, {"area": "'3학년, 1반'!$A$1:$H$40,'3학년, 1반'!$J:$K", "titles": "표!$A:$B,표!$3:$4"}, 2000, 60)
        self.assertEqual(p["area"], [[0, 0, 39, 7], [0, 9, 1999, 10]])
        self.assertEqual((p["titleRows"], p["titleCols"]), ([2, 3], [0, 1]))
        self.assertEqual(p["setup"], {"paper": 8, "landscape": True, "scale": 100, "fitW": 1, "fitH": 0, "across": True})
        self.assertTrue(p["fit"] and p["grid"] and p["hc"] and not p["vc"])
        self.assertEqual((p["rowBreaks"], p["rowPt"], p["margins"]["left"], p["defH"], p["foot"]), ([20], {"2": 33.0}, 0.5, 17.0, "&C&P"))
        self.assertEqual(p["missing"], ["그림·차트", "조건부 서식"])

    def test_empty_and_unreadable(self):
        p = xlsxprint.read_print(sheet("<sheetData/>"), {"area": "OFFSET(표!$A$1,0,0,5,5)"}, 2000, 60)
        self.assertEqual((p["area"], p["rowBreaks"], p["fit"], p["margins"], p["missing"]), ([], [], False, None, []))
        self.assertNotIn("setup", p)
        self.assertEqual(xlsxprint.read_print(sheet(""), {"area": "표!#REF!"}, 2000, 60)["area"], [])
        self.assertEqual(xlsxprint.read_print(sheet("<pageSetup/>"), {}, 2000, 60)["setup"]["paper"], 9)   # 안 적힌 용지는 A4

    def test_names_only_print_ones(self):
        wb = ET.fromstring(f'<workbook xmlns="{M}"><definedNames><definedName name="_xlnm.Print_Area" localSheetId="1">표!$A$1</definedName>'
                           '<definedName name="명단">표!$A$1</definedName></definedNames></workbook>')
        self.assertEqual(xlsxprint.read_names(wb), {1: {"area": "표!$A$1"}})
        self.assertEqual(xlsxformula.defined_names(wb, 0), {"명단": "표!$A$1"})   # 수식 셈에 쓰는 이름은 그 밖의 것

    def test_editor_gets_it(self):
        for sh in xlsxedit.read_editable(school_form()):
            self.assertIn("area", sh["print"])
            self.assertFalse(sh["hidden"])


class PrintButtons(unittest.TestCase):
    def read(self, rel):
        return (WEB / rel).read_text(encoding="utf-8")

    def test_both_editors_have_button_and_key(self):
        for rel in ("js/views/hwpbar.js", "js/views/xlsxtools.js"):
            self.assertRegex(self.read(rel), r"\('print', '인쇄', 'Ctrl\+P'")
        for rel in ("js/views/hwpedit.js", "js/views/xlsxedit.js"):
            self.assertIn("printKeyAnywhere(this,", self.read(rel))

    def test_only_pages_go_to_paper(self):
        css = self.read("css/docprint.css")
        self.assertRegex(re.search(r"\.dp-page \{[^}]*\}", css).group(0), r"contain: strict")   # 없으면 긴 선이 다음 종이로 샘
        self.assertIn("getElementById('print-area')", self.read("js/views/docprint.js"))
        self.assertIn("css/docprint.css", self.read("index.html"))


if __name__ == "__main__":
    unittest.main()
