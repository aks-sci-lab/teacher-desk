"""엑셀(.xlsx) 편집기 시험: 서식 보존 패치·잠금 칸·날짜·접두어·API 경로 보안·내 PC 열기(RAW_PATHS)."""

import io
import json
import tempfile
import unittest
import urllib.request
import zipfile
from pathlib import Path
from types import SimpleNamespace

from desk import config, db, folderdoc, server, xlsx, xlsxedit, xlsxpatch


def _make_formatted_xlsx(with_calc_pr=True):
    """styles·cols·merge·mc:Ignorable·x14ac·calcChain·공유수식·날짜·<x:c> 접두어·drawing 이 든 xlsx 생성."""
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/calcChain.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml"/>'
        '</Types>'
    )
    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        '</Relationships>'
    )
    calc_pr = '<calcPr calcId="191029"/>' if with_calc_pr else ''
    workbook = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<sheets>'
        '<sheet name="출결" sheetId="1" r:id="rId1"/>'
        '<sheet name="접두어시트" sheetId="2" r:id="rId2"/>'
        '</sheets>'
        f'{calc_pr}'
        '<extLst><ext uri="{00000000-0000-0000-0000-000000000000}"/></extLst>'
        '</workbook>'
    )
    wb_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>'
        '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>'
        '<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/calcChain" Target="calcChain.xml"/>'
        '</Relationships>'
    )
    # xf 0: 기본, xf 1: 굵게+노란배경+가운데맞춤, xf 2: 날짜(numFmtId 14), xf 3: 사용자 지정 날짜(164)+오른쪽맞춤
    styles = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts>'
        '<fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/></font><font><b/><sz val="11"/><name val="맑은 고딕"/></font></fonts>'
        '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/></patternFill></fill></fills>'
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        '<cellXfs count="4">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0"><alignment horizontal="center"/></xf>'
        '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0"><alignment horizontal="right"/></xf>'
        '</cellXfs>'
        '</styleSheet>'
    )
    shared_strings = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="3" uniqueCount="3">'
        '<si><t>이름</t></si>'
        '<si><t>김가온</t></si>'
        '<si><t>이하늘</t></si>'
        '</sst>'
    )
    # 46363 = 2026-12-07
    sheet1 = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
        'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" '
        'mc:Ignorable="x14ac" '
        'xmlns:x14ac="http://schemas.microsoft.com/office/spreadsheetml/2009/9/ac">'
        '<cols><col min="1" max="1" width="18.5" customWidth="1"/><col min="2" max="3" width="12.0"/></cols>'
        '<sheetData>'
        '<row r="1" spans="1:4"><c r="A1" s="1" t="s"><v>0</v></c><c r="C1" s="2"><v>46363</v></c></row>'
        '<row r="2" spans="1:4"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>90</v></c>'
        '<c r="D2"><f t="shared" ref="D2:D3" si="0">B2+10</f><v>100</v></c></row>'
        '<row r="3" spans="1:4"><c r="A3" t="s"><v>2</v></c><c r="B3"><v>80</v></c>'
        '<c r="D3"><f t="shared" si="0"/><v>90</v></c></row>'
        '<row r="4" spans="1:4"><c r="B4"><f>VLOOKUP(A2,A2:B3,2,0)</f><v>90</v></c></row>'
        '</sheetData>'
        '<mergeCells count="1"><mergeCell ref="A1:B1"/></mergeCells>'
        '<pageSetup orientation="landscape" paperSize="9"/>'
        '</worksheet>'
    )
    sheet2 = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<x:sheetData>'
        '<x:row r="1" spans="1:2"><x:c r="A1" s="1" t="inlineStr"><x:is><x:t>메모</x:t></x:is></x:c></x:row>'
        '</x:sheetData>'
        '</x:worksheet>'
    )
    calc_chain = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<calcChain xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><c r="D2" i="1"/></calcChain>'
    )
    drawing = b'<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"/>'

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", content_types.encode("utf-8"))
        z.writestr("_rels/.rels", root_rels.encode("utf-8"))
        z.writestr("xl/workbook.xml", workbook.encode("utf-8"))
        z.writestr("xl/_rels/workbook.xml.rels", wb_rels.encode("utf-8"))
        z.writestr("xl/styles.xml", styles.encode("utf-8"))
        z.writestr("xl/sharedStrings.xml", shared_strings.encode("utf-8"))
        z.writestr("xl/worksheets/sheet1.xml", sheet1.encode("utf-8"))
        z.writestr("xl/worksheets/sheet2.xml", sheet2.encode("utf-8"))
        z.writestr("xl/calcChain.xml", calc_chain.encode("utf-8"))
        z.writestr("xl/drawings/drawing1.xml", drawing)
    return buf.getvalue()


class XlsxEditAndPatchTests(unittest.TestCase):
    def test_read_editable_formats_and_locked(self):
        raw = _make_formatted_xlsx()
        sheets = xlsxedit.read_editable(raw)
        self.assertEqual(len(sheets), 2)
        s1 = sheets[0]
        self.assertEqual(s1["part"], "xl/worksheets/sheet1.xml")
        self.assertEqual(s1["cols"]["0"], 18.5)
        self.assertEqual(s1["fills"]["0,0"], "#FFF2CC")
        self.assertEqual(s1["styles"]["0,0"], {"b": True, "a": "center"})
        self.assertEqual(s1["rows"][0][2], "2026-12-07")
        self.assertIn("0,2", s1["dateCells"])
        # X5: 공유 수식은 잠그지 않고 칸마다 수식을 보여 줌 (따라가는 칸은 마스터를 옮겨서)
        self.assertEqual(s1["rows"][1][3], "=B2+10")
        self.assertEqual(s1["rows"][2][3], "=B3+10")
        self.assertNotIn("1,3", s1["locked"])
        self.assertNotIn("2,3", s1["locked"])
        self.assertEqual(s1["cached"]["3,1"], "90")   # B4 VLOOKUP 캐시 값
        self.assertEqual(s1["merges"], [[0, 0, 0, 1]])

    def test_shared_reader_parts_agree(self):
        """xlsx.read 와 편집기가 같이 쓰는 open_book·fill_list: 두 읽기가 같은 값·배경색을 냄."""
        data = _make_formatted_xlsx()
        plain = xlsx.read(data)
        edit = xlsxedit.read_editable(data)
        self.assertEqual([s["name"] for s in plain], ["출결", "접두어시트"])
        self.assertEqual(plain[0]["fills"][(0, 0)], edit[0]["fills"]["0,0"])
        self.assertEqual(plain[1]["rows"][0][0], "메모")
        styles = xlsx.ET.fromstring(
            '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fills>'
            '<fill><patternFill patternType="none"/></fill>'
            '<fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/></patternFill></fill>'
            '<fill><patternFill patternType="solid"><fgColor theme="4" tint="0.5"/></patternFill></fill>'
            '<fill><patternFill patternType="solid"><bgColor indexed="22"/></patternFill></fill>'
            '<fill><patternFill patternType="solid"><fgColor indexed="64"/></patternFill></fill>'
            '</fills></styleSheet>')
        self.assertEqual(xlsx.fill_list(styles), [None, None, "#A2B8E2", "#C9C9C9", None])

    def test_patch_preserves_zip_bytes_styles_order_and_recalc(self):
        orig = _make_formatted_xlsx(with_calc_pr=True)
        patched = xlsxpatch.patch(orig, [
            {"part": "xl/worksheets/sheet1.xml", "r": 0, "c": 0, "v": "학생 이름"},   # A1 (s="1" 유지)
            {"part": "xl/worksheets/sheet1.xml", "r": 0, "c": 1, "v": "새칸"},        # B1 (A1과 C1 사이에 끼워 넣기)
            {"part": "xl/worksheets/sheet1.xml", "r": 0, "c": 2, "v": "2026-12-25"},  # C1 날짜 → 일련번호
            {"part": "xl/worksheets/sheet1.xml", "r": 5, "c": 0, "v": "010-1234-5678"},  # 새 줄 6
            {"part": "xl/worksheets/sheet2.xml", "r": 0, "c": 0, "v": "고친 메모"},   # <x:c> 접두어 시트
        ])
        with zipfile.ZipFile(io.BytesIO(orig)) as z1, zipfile.ZipFile(io.BytesIO(patched)) as z2:
            # 고치지 않은 항목은 바이트가 100% 같아야 함
            for keep in ("xl/styles.xml", "xl/sharedStrings.xml", "xl/drawings/drawing1.xml", "_rels/.rels"):
                self.assertEqual(z1.read(keep), z2.read(keep), keep)
            # calcChain 제거 확인
            self.assertNotIn("xl/calcChain.xml", z2.namelist())
            self.assertNotIn("calcChain.xml", z2.read("[Content_Types].xml").decode("utf-8"))
            self.assertNotIn("calcChain.xml", z2.read("xl/_rels/workbook.xml.rels").decode("utf-8"))
            # fullCalcOnLoad="1" 확인
            wb_xml = z2.read("xl/workbook.xml").decode("utf-8")
            self.assertIn('fullCalcOnLoad="1"', wb_xml)

            s1_xml = z2.read("xl/worksheets/sheet1.xml").decode("utf-8")
            self.assertIn('mc:Ignorable="x14ac"', s1_xml)
            self.assertIn('<pageSetup orientation="landscape" paperSize="9"/>', s1_xml)
            self.assertIn('<c r="A1" s="1" t="inlineStr">', s1_xml)
            # A1 → B1 → C1 순서 확인
            self.assertLess(s1_xml.index('r="A1"'), s1_xml.index('r="B1"'))
            self.assertLess(s1_xml.index('r="B1"'), s1_xml.index('r="C1"'))
            # 고친 1행은 spans 빠지고, 안 고친 2행은 spans 유지
            self.assertIn('<row r="1"><c r="A1"', s1_xml)
            self.assertIn('<row r="2" spans="1:4">', s1_xml)
            # 날짜 2026-12-25 → 일련번호 46381
            self.assertIn(f'<c r="C1" s="2"><v>{xlsxedit.serial_from_date("2026-12-25")}</v></c>', s1_xml)
            # <x:c> 접두어 유지
            s2_xml = z2.read("xl/worksheets/sheet2.xml").decode("utf-8")
            self.assertIn('<x:c r="A1" s="1" t="inlineStr"><x:is><x:t xml:space="preserve">고친 메모</x:t></x:is></x:c>', s2_xml)

        # 다시 읽었을 때 값·날짜·앞자리 0 확인
        re_sheets = xlsxedit.read_editable(patched)
        self.assertEqual(re_sheets[0]["rows"][0][0], "학생 이름")
        self.assertEqual(re_sheets[0]["rows"][0][1], "새칸")
        self.assertEqual(re_sheets[0]["rows"][0][2], "2026-12-25")
        self.assertEqual(re_sheets[0]["rows"][5][0], "010-1234-5678")
        self.assertEqual(re_sheets[1]["rows"][0][0], "고친 메모")

    def test_patch_inserts_calc_pr_in_schema_order_when_missing(self):
        orig = _make_formatted_xlsx(with_calc_pr=False)
        patched = xlsxpatch.patch(orig, [{"part": "xl/worksheets/sheet1.xml", "r": 1, "c": 1, "v": "95"}])
        with zipfile.ZipFile(io.BytesIO(patched)) as z:
            wb_xml = z.read("xl/workbook.xml").decode("utf-8")
            self.assertIn('<calcPr fullCalcOnLoad="1"/>', wb_xml)
            self.assertLess(wb_xml.index("<calcPr"), wb_xml.index("<extLst"))
        # 저장한 뒤 다시 열면 '저장된 수식 값이 옛 값일 수 있음' (12-24 점검 D2: 표시 없이 옛 값이 보였음)
        self.assertFalse(xlsxedit.read_editable(orig)[0]["recalc"])
        self.assertTrue(xlsxedit.read_editable(patched)[0]["recalc"])

    def test_patch_unshares_shared_formula_group(self):
        """X5: 공유 수식 칸을 고치면 그 묶음을 낱개 수식으로 풀어 써서 다른 칸이 깨지지 않음."""
        orig = _make_formatted_xlsx()
        out = xlsxpatch.patch(orig, [{"part": "xl/worksheets/sheet1.xml", "r": 1, "c": 3, "v": "999"}])
        xml = zipfile.ZipFile(io.BytesIO(out)).read("xl/worksheets/sheet1.xml").decode()
        self.assertNotIn('t="shared"', xml)
        self.assertIn('<c r="D3"><f>B3+10</f><v>90</v></c>', xml)   # 따라가는 칸: 수식 풀어 쓰고 값은 그대로
        self.assertIn('<c r="D2"><v>999</v></c>', xml)
        rows = xlsxedit.read_editable(out)[0]["rows"]
        self.assertEqual((rows[1][3], rows[2][3]), ("999", "=B3+10"))
        # 따라가는 칸만 고쳐도 마스터·나머지는 낱개 수식으로
        out2 = xlsxpatch.patch(orig, [{"part": "xl/worksheets/sheet1.xml", "r": 2, "c": 3, "v": "=B3*2", "cv": "160"}])
        xml2 = zipfile.ZipFile(io.BytesIO(out2)).read("xl/worksheets/sheet1.xml").decode()
        self.assertIn('<c r="D2"><f>B2+10</f><v>100</v></c>', xml2)
        self.assertIn('<c r="D3"><f>B3*2</f><v>160</v></c>', xml2)   # 화면이 계산한 값도 저장

    def test_patch_saves_cached_value_only(self):
        """X5 검토 7: 고친 칸에 기대는 수식은 수식은 그대로, 계산값(<v>)만 새로."""
        orig = _make_formatted_xlsx()
        out = xlsxpatch.patch(orig, [{"part": "xl/worksheets/sheet1.xml", "r": 2, "c": 3, "cv": "77"},
                                     {"part": "xl/worksheets/sheet1.xml", "r": 9, "c": 9, "cv": "1"},
                                     {"part": "xl/worksheets/sheet1.xml", "r": 1, "c": 3, "cv": "글"}])
        xml = zipfile.ZipFile(io.BytesIO(out)).read("xl/worksheets/sheet1.xml").decode()
        self.assertIn('<c r="D3"><f t="shared" si="0"/><v>77</v></c>', xml)      # 값만 고치면 묶음은 그대로
        self.assertIn('<c r="D2" t="str"><f t="shared" ref="D2:D3" si="0">B2+10</f><v>글</v></c>', xml)
        self.assertNotIn('r="J10"', xml)                                          # 없는 칸은 안 만듦

    def test_blank_bool_error_results_of_formulas(self):
        """12-22 선생님 "수식 계산이 안되": 결과가 빈칸인 IF 수식의 저장 값("")을 빠뜨려 칸에 수식 글이 보였음."""
        from tests.xlsx_fixture import build_xlsx
        src = zipfile.ZipFile(io.BytesIO(build_xlsx([("반", [[1]], [])])))
        cells = ('<c r="A1"><v>1</v></c><c r="B1" t="str"><f>IF(A1=1,"",A1)</f><v></v></c><c r="C1" t="str"><f>IF(A1=1,"")</f></c>'
                 '<c r="D1"><f>A1+1</f><v></v></c><c r="E1" t="b"><f>A1=1</f><v>1</v></c><c r="F1" t="b"><v>0</v></c>'
                 '<c r="G1"><f>1/A1</f><v>1</v></c>')
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            for n in src.namelist():
                x = src.read(n)
                if n == "xl/worksheets/sheet1.xml":
                    x = x.decode().replace('<c r="A1"><v>1</v></c>', cells).encode()
                z.writestr(n, x)
        sh = xlsxedit.read_editable(buf.getvalue())[0]
        self.assertEqual(sh["cached"], {"0,1": "", "0,2": "", "0,4": "TRUE", "0,6": "1"})   # D1 은 아직 셈 안 한 칸
        self.assertEqual(sh["rows"][0][5], "FALSE")
        part = sh["part"]
        out = xlsxpatch.patch(buf.getvalue(), [{"part": part, "r": 0, "c": 6, "cv": "#DIV/0!"}, {"part": part, "r": 0, "c": 4, "cv": "FALSE"},
                                               {"part": part, "r": 0, "c": 3, "cv": ""}])
        xml = zipfile.ZipFile(io.BytesIO(out)).read(part).decode()
        self.assertIn('<c r="G1" t="e"><f>1/A1</f><v>#DIV/0!</v></c>', xml)
        self.assertIn('<c r="E1" t="b"><f>A1=1</f><v>0</v></c>', xml)
        self.assertIn('<c r="D1" t="str"><f>A1+1</f><v></v></c>', xml)
        self.assertIn('<c r="B1" t="str"><f>IF(A1=1,"",A1)</f><v></v></c>', xml)   # 안 고친 수식은 그대로

    def test_read_editable_marks_number_like_text(self):
        # 12-21 선생님 "셀에 표시되는것과 수식창에 표시되는게 달라": 글자로 적힌 '03'·날짜 모양 글은 texts 로 알려 화면이 그대로 보임
        from tests.xlsx_fixture import build_xlsx
        raw = build_xlsx([("반", [["번호", "03", 3, "2026-03-02", "김가온", " 7 "]], [])])
        sh = xlsxedit.read_editable(raw)[0]
        self.assertEqual(sh["rows"][0][1:4], ["03", "3", "2026-03-02"])
        self.assertEqual(sh["texts"], {"0,1": "03", "0,3": "2026-03-02", "0,5": " 7 "})   # 숫자 칸(3)·보통 글은 빠짐

    def test_shift_formula_rules(self):
        from desk.xlsxformula import shift_formula
        self.assertEqual(shift_formula('SUM(A1:B2)+$C$3+C$4+$D5+"A1"+LOG10(2)+Sheet2!A1', 2, 1),
                         'SUM(B3:C4)+$C$3+D$4+$D7+"A1"+LOG10(2)+Sheet2!B3')
        self.assertEqual(shift_formula("A1-1", -1, 0), "#REF!-1")

    def test_write_blank_roundtrip(self):
        raw = xlsxedit.write_blank([{
            "name": "명단",
            "rows": [["이름", "전화", "점수", "합계"], ["김가온", "010-1234-5678", "95", "=C2+5"], ["이하늘", "<특수&문자>", "88", "=SUM(C2:C3)"]],
            "merges": [[0, 0, 0, 1]],
            "styles": {"0,0": {"b": True, "a": "center"}, "1,2": {"a": "right"}},
            "fills": {"0,0": "#FFF2CC"},
            "cols": {"0": 18.0},
        }])
        sheets = xlsxedit.read_editable(raw)
        self.assertEqual(sheets[0]["name"], "명단")
        self.assertEqual(sheets[0]["rows"][1], ["김가온", "010-1234-5678", "95", "=C2+5"])
        self.assertEqual(sheets[0]["rows"][2][1], "<특수&문자>")
        self.assertEqual(sheets[0]["merges"], [[0, 0, 0, 1]])
        self.assertEqual(sheets[0]["styles"]["0,0"], {"b": True, "a": "center"})
        self.assertEqual(sheets[0]["styles"]["1,2"], {"a": "right"})
        self.assertEqual(sheets[0]["fills"]["0,0"], "#FFF2CC")
        self.assertEqual(sheets[0]["cols"]["0"], 18.0)

    def test_datetime_keeps_time(self):
        """날짜와 시각이 같이 든 칸: 시각을 버리면 정렬·붙여넣기 뒤 저장할 때 00:00 이 됨 (12-24)."""
        for serial, text in ((46083.354166666664, "2026-03-02 08:30"), (46083.5001736111, "2026-03-02 12:00:15"), (46083.99999999, "2026-03-02 23:59:59.999"), (46083, "2026-03-02")):
            self.assertEqual(xlsxedit.date_from_serial(serial), text)
            self.assertAlmostEqual(xlsxedit.serial_from_date(text), serial, places=7)
        self.assertEqual(xlsxedit.date_from_serial(46083.9999999999), "2026-03-03")
        self.assertIsNone(xlsxedit.serial_from_date("2026-03-02 24:00"))
        rows = [["김가온", "2026-03-02 08:30", "0.3541666667"], ["이하늘", "2026-03-03", "1.5"]]
        fmts = [{"part": "xl/worksheets/sheet1.xml", "r": r, "c": c, "fmt": {"nf": nf}} for r in (0, 1) for c, nf in ((1, "yyyy-mm-dd h:mm"), (2, "h:mm"))]
        data = xlsxpatch.patch(xlsxedit.write_blank([{"name": "일정", "rows": rows}]), [{**f, "v": rows[f["r"]][f["c"]]} for f in fmts])
        self.assertEqual(xlsxedit.read_editable(data)[0]["rows"], rows)
        self.assertIn(b"46083.3541666667", zipfile.ZipFile(io.BytesIO(data)).read("xl/worksheets/sheet1.xml"))

    def test_new_book_dates_are_real_dates(self):
        """새 엑셀에 친 날짜가 글자로 저장돼 엑셀이 셈하지 못했음. 수식 칸엔 셈한 값도 (12-24)."""
        from desk.api.xlsxedit import _blank_with_fmts
        part = "xl/worksheets/sheet1.xml"
        data = _blank_with_fmts([{"name": "일정", "rows": [["2026-12-24", "2026-12-24 08:30"], ["2026-12-24", "=A1+7"]]}],
                                [{"part": part, "r": 0, "c": c, "fmt": {"nf": nf}} for c, nf in enumerate(("yyyy-mm-dd", "yyyy-mm-dd h:mm"))],
                                None, [{"part": part, "r": 1, "c": 1, "cv": "46387"}])
        xml = zipfile.ZipFile(io.BytesIO(data)).read(part).decode()
        self.assertRegex(xml, r'<c r="A1" s="\d+"><v>46380</v></c>')
        self.assertRegex(xml, r'<c r="B1" s="\d+"><v>46380\.3541666667</v></c>')
        self.assertIn("<f>A1+7</f><v>46387</v>", xml)
        self.assertRegex(xml, r'<c r="A2"[^>]*inlineStr')   # 날짜 서식이 아닌 칸은 친 글 그대로

    def test_write_blank_unique_sheet_names(self):
        """같은 시트 이름이 둘이면 엑셀이 '복구' 를 물음 → 뒤엣것에 번호를 붙임."""
        long = "가" * 31
        raw = xlsxedit.write_blank([{"name": n, "rows": [[str(i)]]} for i, n in enumerate(["Sheet2", "sheet2", "Sheet2 (2)", long, long])])
        self.assertEqual([s["name"] for s in xlsxedit.read_editable(raw)],
                         ["Sheet2", "sheet2 (2)", "Sheet2 (2) (2)", long, "가" * 27 + " (2)"])


class XlsxApiTests(unittest.TestCase):
    def setUp(self):
        from tests.test_classroom_api import ApiBase
        self._base = ApiBase("run")
        self._base.setUp()
        self.env = self._base.env
        self.app = self._base.app
        self.port = self._base.port
        self.work = Path(self.env.tmp.name) / "work"
        self.work.mkdir(exist_ok=True)
        self.env.config.values["folderdoc_folder"] = str(self.work)
        self.sample = self.work / "출결표.xlsx"
        self.sample.write_bytes(_make_formatted_xlsx())
        folderdoc.index_folder(self.env.db, self.work)

    def tearDown(self):
        self._base.tearDown()

    def test_path_traversal_rejected(self):
        with self.assertRaises(server.ApiError) as ctx:
            server.route(self.app, "GET", "/api/xlsxedit/file", {"path": "../secret.xlsx"}, {})
        self.assertEqual(ctx.exception.status, 400)

    def test_save_never_overwrites_original_or_handmade_gochim(self):
        handmade = self.work / "출결표_고침.xlsx"
        handmade.write_bytes(b"HANDMADE-KEEP-ME")

        r1 = server.route(self.app, "POST", "/api/xlsxedit/save", {}, {
            "source": "folder", "path": "출결표.xlsx", "name": "출결표.xlsx",
            "target_path": "출결표_고침.xlsx",
            "diffs": [{"part": "xl/worksheets/sheet1.xml", "r": 1, "c": 1, "v": "99"}],
        })
        self.assertEqual(r1["saved_as"], "출결표_고침2.xlsx")
        self.assertEqual(handmade.read_bytes(), b"HANDMADE-KEEP-ME")
        self.assertEqual(xlsxedit.read_editable(self.sample.read_bytes())[0]["rows"][1][1], "90")

        r2 = server.route(self.app, "POST", "/api/xlsxedit/save", {}, {
            "source": "folder", "path": "출결표.xlsx", "name": "출결표.xlsx",
            "target_path": r1["target_path"],
            "diffs": [{"part": "xl/worksheets/sheet1.xml", "r": 1, "c": 1, "v": "100"}],
        })
        self.assertEqual(r2["saved_as"], "출결표_고침2.xlsx")
        saved_p = self.work / "출결표_고침2.xlsx"
        self.assertEqual(xlsxedit.read_editable(saved_p.read_bytes())[0]["rows"][1][1], "100")

    def test_save_in_place_keeps_versions_and_restore(self):
        """12-10 점검 부장 어-7·정할 것 라: 업무 폴더 엑셀은 그 파일에 바로 저장, 옛 판은 판 기록에서 되돌림."""
        diff = lambda v: [{"part": "xl/worksheets/sheet1.xml", "r": 1, "c": 1, "v": v}]
        cell = lambda: xlsxedit.read_editable(self.sample.read_bytes())[0]["rows"][1][1]
        r1 = server.route(self.app, "POST", "/api/xlsxedit/save", {}, {"source": "folder", "path": "출결표.xlsx", "name": "출결표.xlsx", "diffs": diff("99")})
        self.assertEqual((r1["saved_as"], r1["path"], r1["in_place"]), ("출결표.xlsx", "출결표.xlsx", True))
        self.assertEqual(cell(), "99")
        self.assertFalse(list(self.work.glob("*_고침*")))                     # 사본이 쌓이지 않음
        server.route(self.app, "POST", "/api/xlsxedit/save", {}, {"source": "folder", "path": "출결표.xlsx", "name": "출결표.xlsx",
                                                                 "target_path": r1["target_path"], "diffs": diff("100")})
        self.assertEqual(cell(), "100")
        vs = server.route(self.app, "GET", "/api/xlsxedit/versions", {"path": "출결표.xlsx"}, {})["versions"]
        self.assertEqual(len(vs), 2)                                          # 처음 것(90)·99
        server.route(self.app, "POST", "/api/xlsxedit/restore", {}, {"path": "출결표.xlsx", "id": vs[-1]["id"]})
        self.assertEqual(cell(), "90")
        self.assertEqual(len(server.route(self.app, "GET", "/api/xlsxedit/versions", {"path": "출결표.xlsx"}, {})["versions"]), 3)
        with self.assertRaises(server.ApiError):
            server.route(self.app, "POST", "/api/xlsxedit/restore", {}, {"path": "출결표.xlsx", "id": "../x"})

    def test_save_rebases_on_saved_file_and_refuses_changed_file(self):
        """12-11 검토 X0a: 저장한 파일이 다음 저장의 바탕(지문 sha). x→y 저장 → x 로 되돌려 저장하면 파일도 x."""
        diff = lambda v: [{"part": "xl/worksheets/sheet1.xml", "r": 1, "c": 1, "v": v}]
        cell = lambda p=self.sample: xlsxedit.read_editable(p.read_bytes())[0]["rows"][1][1]
        opened = server.route(self.app, "GET", "/api/xlsxedit/file", {"path": "출결표.xlsx"}, {})
        body = {"source": "folder", "path": "출결표.xlsx", "name": "출결표.xlsx"}
        r1 = server.route(self.app, "POST", "/api/xlsxedit/save", {}, {**body, "base_sha": opened["sha"], "diffs": diff("99")})
        self.assertEqual(cell(), "99")
        # 화면 기준이 99 가 되었으니 되돌린 값(90)이 차이로 감
        r2 = server.route(self.app, "POST", "/api/xlsxedit/save", {}, {**body, "base_sha": r1["sha"], "diffs": diff("90")})
        self.assertEqual(cell(), "90")
        self.assertNotEqual(r1["sha"], r2["sha"])
        # 그 사이 디스크 파일이 바뀌면(옛 지문) 덮지 않음
        with self.assertRaises(server.ApiError) as ctx:
            server.route(self.app, "POST", "/api/xlsxedit/save", {}, {**body, "base_sha": r1["sha"], "diffs": diff("55")})
        self.assertEqual(ctx.exception.status, 409)
        self.assertEqual(cell(), "90")
        # [사본으로 저장]은 원본을 두고 _고침 사본에
        r3 = server.route(self.app, "POST", "/api/xlsxedit/save", {}, {**body, "base_sha": r1["sha"], "as_copy": True, "diffs": diff("55")})
        self.assertEqual(r3["saved_as"], "출결표_고침.xlsx")
        self.assertEqual(cell(), "90")
        self.assertEqual(cell(self.work / "출결표_고침.xlsx"), "55")

    def test_form_folder_excel_still_saves_copy(self):
        (self.work / "서식").mkdir()
        form = self.work / "서식" / "예산 서식.xlsx"
        form.write_bytes(_make_formatted_xlsx())
        folderdoc.index_folder(self.env.db, self.work)
        r = server.route(self.app, "POST", "/api/xlsxedit/save", {}, {"source": "folder", "path": "서식/예산 서식.xlsx", "name": "예산 서식.xlsx",
                                                                     "diffs": [{"part": "xl/worksheets/sheet1.xml", "r": 1, "c": 1, "v": "5"}]})
        self.assertEqual(r["saved_as"], "예산 서식_고침.xlsx")
        self.assertEqual(xlsxedit.read_editable(form.read_bytes())[0]["rows"][1][1], "90")   # 서식은 그대로

    def test_local_open_raw_http_and_save_to_outputs(self):
        import http.client
        raw = _make_formatted_xlsx()
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        conn.request("POST", "/api/xlsxedit/open", body=raw, headers={
            "Host": f"127.0.0.1:{self.port}",
            "Content-Type": "application/octet-stream",
            "X-Desk-Token": self.app.token,
            "X-Desk-Meta": "%7B%22name%22%3A%22%EC%84%B1%EC%A0%81%ED%91%9C.xlsx%22%7D",
        })
        resp = conn.getresponse()
        body = resp.read().decode("utf-8")
        conn.close()
        self.assertEqual(resp.status, 200, body)
        opened = json.loads(body)
        self.assertEqual(opened["name"], "성적표.xlsx")
        self.assertTrue(opened["tmp_id"])

        saved = server.route(self.app, "POST", "/api/xlsxedit/save", {}, {
            "source": "local", "tmp_id": opened["tmp_id"], "name": opened["name"],
            "diffs": [{"part": "xl/worksheets/sheet1.xml", "r": 1, "c": 1, "v": "97"}],
        })
        self.assertEqual(saved["where"], "output")
        out_dir = self.env.config.data_dir / "documents"
        names = [o["name"] for o in folderdoc.list_outputs(out_dir)]
        self.assertIn(saved["saved_as"], names)
        p = folderdoc.output_path(out_dir, saved["saved_as"])
        self.assertEqual(xlsxedit.read_editable(p.read_bytes())[0]["rows"][1][1], "97")


if __name__ == "__main__":
    unittest.main()
