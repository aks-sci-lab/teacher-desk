"""가짜 학교 양식으로 엑셀 편집기 저장 모양 지키기 (12-11 검토 X0b).

X2~X6 이 서식·병합·줄 넣기를 더할 때마다 여기 시험에 같은 검사(순서 검사기·안 고친 항목 바이트·두 번 저장 같은 파일)를 붙인다.
"""

import io
import unittest
import zipfile

from desk import xlsxedit, xlsxpatch
from tests.fake_xlsx import school_form
from tests.xlsx_order import check_xlsx

S1 = "xl/worksheets/sheet1.xml"
S2 = "xl/worksheets/sheet2.xml"
CHANGED_OK = {S1, S2, "xl/workbook.xml", "[Content_Types].xml", "xl/_rels/workbook.xml.rels"}


class SchoolFormTest(unittest.TestCase):
    def test_fake_forms_are_valid_and_readable(self):
        for prefix in ("", "x:"):
            data = school_form(prefix)
            self.assertEqual(check_xlsx(data), [], prefix)
            sh = xlsxedit.read_editable(data)
            grades, plan = sh[0], sh[1]
            self.assertEqual(grades["rows"][2][1], "김가온")
            self.assertIn("2,5", grades["locked"])                       # 공유 수식 첫 칸
            self.assertEqual(grades["merges"], [[0, 0, 0, 5]])
            self.assertEqual(plan["rows"][1][0], "음악 감상과 비평,\n미술 감상과 비평")
            self.assertEqual(plan["rows"][1][1], "굵은 보통 글")          # 칸 안 일부 서식은 글만

    def test_checker_catches_wrong_order(self):
        data = school_form()
        z = zipfile.ZipFile(io.BytesIO(data))
        bad = io.BytesIO()
        with zipfile.ZipFile(bad, "w") as out:
            for n in z.namelist():
                raw = z.read(n)
                if n == S1:   # mergeCells 를 sheetData 앞으로 옮겨 일부러 틀리게
                    t = raw.decode("utf-8")
                    m = t[t.index("<mergeCells"):t.index("</mergeCells>") + len("</mergeCells>")]
                    t = t.replace(m, "").replace("<sheetData>", m + "<sheetData>")
                    raw = t.encode("utf-8")
                out.writestr(n, raw)
        self.assertTrue(any("mergeCells" in e or "sheetData" in e for e in check_xlsx(bad.getvalue())))

    def test_value_patch_keeps_shape_and_other_parts(self):
        for prefix in ("", "x:"):
            orig = school_form(prefix)
            diffs = [
                {"part": S1, "r": 2, "c": 3, "v": "95"},                       # 있는 칸
                {"part": S1, "r": 6, "c": 1, "v": "새 줄"},                     # 없던 줄 7
                {"part": S1, "r": 4, "c": 0, "v": "2026-03-02"},               # yyyy"년" 날짜 칸
                {"part": S2, "r": 1, "c": 0, "v": "음악 감상과 비평,\n미술 감상과 비평(고침)"},
            ]
            out1 = xlsxpatch.patch(orig, diffs)
            out2 = xlsxpatch.patch(orig, diffs)
            self.assertEqual(out1, out2, "같은 저장을 두 번 해도 같은 파일")
            self.assertEqual(check_xlsx(out1), [], prefix)
            z1, z2 = zipfile.ZipFile(io.BytesIO(orig)), zipfile.ZipFile(io.BytesIO(out1))
            for n in z1.namelist():
                if n in CHANGED_OK or n == "xl/calcChain.xml":
                    continue
                self.assertEqual(z1.read(n), z2.read(n), f"{prefix} {n} 는 바이트 그대로")
            sh = xlsxedit.read_editable(out1)
            self.assertEqual(sh[0]["rows"][2][3], "95")
            self.assertEqual(sh[0]["rows"][4][0], "2026-03-02")
            self.assertEqual(sh[1]["rows"][1][0], "음악 감상과 비평,\n미술 감상과 비평(고침)")
            s1 = z2.read(S1).decode("utf-8")
            self.assertIn('state="frozen"', s1)          # 틀 고정·숨김·보호·유효성 그대로
            self.assertIn('hidden="1"', s1)
            self.assertIn("sheetProtection", s1)
            self.assertIn("dataValidation", s1)

    def test_blank_sheet_name_with_quote_keeps_file_valid(self):
        """검토 5: 새 엑셀 시트 이름의 큰따옴표가 workbook.xml 을 깨던 것."""
        data = xlsxedit.write_blank([{"name": '1"학기', "rows": [["김가온"]]}])
        self.assertEqual(check_xlsx(data), [])
        self.assertEqual(xlsxedit.read_editable(data)[0]["name"], '1"학기')


if __name__ == "__main__":
    unittest.main()
