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
            self.assertEqual((grades["rows"][2][5], grades["rows"][3][5]), ("=SUM(D3:E3)", "=SUM(D4:E4)"))   # 공유 수식 풀어 보여 줌
            self.assertEqual(grades["locked"], [])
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

    def _styles(self, data):
        return zipfile.ZipFile(io.BytesIO(data)).read("xl/styles.xml").decode("utf-8")

    def test_unshare_on_school_form(self):
        """X5: 접두어(x:) 양식에서도 공유 수식 칸을 고치면 묶음을 풀고, 순서 검사기를 통과."""
        for prefix in ("", "x:"):
            out = xlsxpatch.patch(school_form(prefix), [{"part": "xl/worksheets/sheet1.xml", "r": 3, "c": 5, "v": "=D4*2", "cv": "156"}])
            self.assertEqual(check_xlsx(out), [], prefix)
            xml = zipfile.ZipFile(io.BytesIO(out)).read("xl/worksheets/sheet1.xml").decode("utf-8")
            self.assertNotIn('t="shared"', xml, prefix)
            self.assertIn(f"<{prefix}f>SUM(D3:E3)</{prefix}f>", xml, prefix)
            rows = xlsxedit.read_editable(out)[0]["rows"]
            self.assertEqual((rows[2][5], rows[3][5]), ("=SUM(D3:E3)", "=D4*2"), prefix)
            self.assertNotIn("xl/styles.xml", self._changed(prefix, out))   # 수식만 고치면 서식 파일은 그대로

    def _changed(self, prefix, out):
        a, b = zipfile.ZipFile(io.BytesIO(school_form(prefix))), zipfile.ZipFile(io.BytesIO(out))
        return [n for n in a.namelist() if n in b.namelist() and a.read(n) != b.read(n)]

    def test_format_patch_x2(self):
        """X2: 서식 바꾸기 — 바탕 번호 + 바꿀 것, 같은 모양은 번호를 다시 씀, 순서·count 맞음, 두 번 저장해도 안 늘어남."""
        for prefix in ("", "x:"):
            orig = school_form(prefix)
            n_xf = self._styles(orig).count("<xf ") if not prefix else None
            fmt_bold_fill = {"b": True, "fill": "#DCE6F7"}
            diffs = [
                {"part": S1, "r": 2, "c": 1, "fmt": fmt_bold_fill},                       # B3 (s=3) 굵게+채우기
                {"part": S1, "r": 3, "c": 1, "fmt": fmt_bold_fill},                       # B4 같은 모양 → 같은 번호
                {"part": S1, "r": 2, "c": 3, "fmt": {"nf": 'yyyy"년" m"월"'}, "v": "2026-03-02"},   # 새 사용자 형식 + 날짜 값
                {"part": S1, "r": 6, "c": 4, "v": "77"},                                  # 없던 칸: 열 E 서식(s=3) 따름
                {"part": S1, "r": 4, "c": 1, "fmt": {"font": "바탕", "size": 12, "color": "#C00000", "i": True}},
                {"part": S1, "r": 2, "c": 0, "fmt": {"bd": {"l": "", "b": "medium"}, "h": "right", "wrap": True}},
            ]
            out = xlsxpatch.patch(orig, diffs)
            self.assertEqual(check_xlsx(out), [], prefix)
            self.assertEqual(xlsxpatch.patch(orig, diffs), out, "같은 저장 두 번 = 같은 파일")
            z = zipfile.ZipFile(io.BytesIO(out))
            for n in ("xl/sharedStrings.xml", "xl/drawings/drawing1.xml", "xl/charts/chart1.xml", S2):
                self.assertEqual(zipfile.ZipFile(io.BytesIO(orig)).read(n), z.read(n), n)
            sh = xlsxedit.read_editable(out)[0]
            xfs = xlsxedit.read_xfs_bytes(out)
            b3, b4 = sh["xf"]["2,1"], sh["xf"]["3,1"]
            self.assertEqual(b3, b4)
            self.assertTrue(xfs[b3]["b"])
            self.assertEqual(xfs[b3]["fill"], "#DCE6F7")
            self.assertEqual(xfs[b3]["bd"]["l"], "thin")                     # 바탕(테두리) 유지
            self.assertEqual(xfs[sh["xf"]["2,3"]]["nf"], 'yyyy"년" m"월"')
            self.assertEqual(sh["rows"][2][3], "2026-03-02")                  # 날짜 형식이 된 칸엔 날짜로 저장
            self.assertEqual(sh["xf"]["6,4"], 3)                              # 열 서식 바탕
            f5 = xfs[sh["xf"]["4,1"]]
            self.assertEqual((f5["font"], f5["size"], f5["color"], f5.get("i")), ("바탕", 12.0, "#C00000", True))
            a3 = xfs[sh["xf"]["2,0"]]
            self.assertEqual((a3["bd"].get("l"), a3["bd"]["b"], a3["h"], a3.get("wrap")), (None, "medium", "right", True))
            st = self._styles(out)
            self.assertIn('formatCode="yyyy&quot;년&quot; m&quot;월&quot;"', st)
            self.assertIn('numFmtId="177"', st)                               # 176 다음 빈 번호
            self.assertIn('xmlns:x14ac', st)                                  # 머리 선언 그대로
            # 글꼴 이름을 바꾼 글꼴엔 scheme 없음
            new_font = [f for f in st.split("<font>") if "바탕" in f][0]
            self.assertNotIn("scheme", new_font.split("</font>")[0])
            # 저장한 파일에 같은 서식을 또 보내도 서식 표가 늘지 않음 (X0a 기준 다시 잡기와 같이)
            again = xlsxpatch.patch(out, diffs)
            self.assertEqual(self._styles(again).count("<xf "), self._styles(out).count("<xf "))
            if n_xf is not None:
                self.assertEqual(self._styles(out).count("<xf "), n_xf + 4)   # 굵게·형식·글꼴·테두리 4개만 늘어남

    def test_format_patch_without_numfmts_section(self):
        blank = xlsxedit.write_blank([{"name": "Sheet1", "rows": [["1", "2"]]}])
        out = xlsxpatch.patch(blank, [{"part": "xl/worksheets/sheet1.xml", "r": 0, "c": 0, "fmt": {"nf": "0.0%"}}])
        self.assertEqual(check_xlsx(out), [])
        st = self._styles(out)
        self.assertLess(st.index("<numFmts"), st.index("<fonts"))
        self.assertEqual(xlsxedit.read_xfs_bytes(out)[xlsxedit.read_editable(out)[0]["xf"]["0,0"]]["nf"], "0.0%")


if __name__ == "__main__":
    unittest.main()
