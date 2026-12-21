"""엑셀 편집기 X6 시험: 기존 파일에 줄·열 넣기/지우기 — 수식·병합·서식 범위·이름·차트·그림 자리를 엑셀처럼 함께 밈."""

import io
import json
import re
import unittest
import zipfile
from pathlib import Path

from desk import xlsxpatch
from desk.xlsx import XlsxError
from desk.xlsxrefshift import shift_formula, shift_sqref
from desk.xlsxshift import apply_ops
from tests.fake_xlsx import school_form
from tests.xlsx_order import check_xlsx

S1 = "xl/worksheets/sheet1.xml"
CASES = json.loads((Path(__file__).parent / "xlsx_shift_cases.json").read_text(encoding="utf-8"))


def _files(data):
    z = zipfile.ZipFile(io.BytesIO(data))
    return {n: z.read(n) for n in z.namelist()}


def _part(data, name):
    return _files(data)[name].decode("utf-8")


def _rezip(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for n, b in files.items():
            z.writestr(n, b)
    return buf.getvalue()


def _edit(data, name, fn):
    files = _files(data)
    files[name] = fn(files[name].decode("utf-8")).encode("utf-8")
    return _rezip(files)


def _unprotected(prefix=""):
    return _edit(school_form(prefix), S1, lambda x: re.sub(r"<(?:x:)?sheetProtection\b[^>]*/>", "", x))


class RefCasesTest(unittest.TestCase):
    def test_shared_cases(self):
        for c in CASES:
            with self.subTest(f=c["f"]):
                self.assertEqual(shift_formula(c["f"], c.get("sheet", "시트"), c["home"], c["axis"], c["at"], c["n"]), c["want"])

    def test_sqref(self):
        self.assertEqual(shift_sqref("D3:E4 B9", "row", 2, 1), "D4:E5 B10")
        self.assertEqual(shift_sqref("B3", "row", 2, -1), "")


class InsertRowTest(unittest.TestCase):
    def _run(self, data, op, prefix=""):
        out = apply_ops(data, [op])
        self.assertEqual(check_xlsx(out), [])
        return out

    def test_insert_row_moves_everything(self):
        for p in ("", "x:"):
            with self.subTest(prefix=p):
                # 시트 보호가 걸렸지만 insertRows="0"(줄 넣기 허용) → 됨
                out = self._run(school_form(p), {"part": S1, "axis": "row", "at": 2, "n": 1})
                s = _part(out, S1)
                self.assertIn(f"<{p}f>SUM(D4:E4)</{p}f>", s)   # 공유 수식은 풀려서 한 줄씩
                self.assertIn(f"<{p}f>SUM(D5:E5)</{p}f>", s)
                self.assertNotIn('t="shared"', s)
                self.assertIn('ref="A1:F1"', s)                 # 위쪽 병합은 그대로
                self.assertIn('sqref="D4:E5"', s)               # 조건부 서식
                self.assertIn('sqref="B4:B5"', s)               # 목록(유효성)
                self.assertIn('ref="A1:F9"', s)                 # dimension
                self.assertRegex(s, rf'<{p}row r="7"[^>]*hidden="1"')   # 숨긴 줄 6 → 7
                self.assertRegex(s, rf'<{p}row r="9"[^>]*customFormat="1"')
                self.assertRegex(s, rf'<{p}row r="3"><{p}c r="A3" s="2"/>')   # 새 줄은 위 줄 서식
                self.assertIn('activeCell="B4"', s)
                self.assertIn('topLeftCell="A3"', s)            # 틀 아래 첫 줄이 보이는 그대로 (넣은 줄이 보임)
                wb = _part(out, "xl/workbook.xml")
                self.assertIn("성적!$A$1:$F$9", wb)
                self.assertIn("성적!$1:$2", wb)
                self.assertIn("성적!$D$4:$D$5", _part(out, "xl/charts/chart1.xml"))
                dr = _part(out, "xl/drawings/drawing1.xml")
                self.assertIn("<xdr:row>7</xdr:row>", dr)
                self.assertIn("<xdr:row>9</xdr:row>", dr)
                self.assertEqual(_part(out, "xl/styles.xml"), _part(school_form(p), "xl/styles.xml"))

    def test_insert_inside_frozen_rows_moves_pane(self):
        s = _part(self._run(school_form(), {"part": S1, "axis": "row", "at": 1, "n": 2}), S1)
        self.assertIn('ySplit="4"', s)
        self.assertIn('topLeftCell="A5"', s)

    def test_delete_row(self):
        out = self._run(_unprotected(), {"part": S1, "axis": "row", "at": 3, "n": -1})
        s = _part(out, S1)
        self.assertIn("<f>SUM(D3:E3)</f>", s)
        self.assertNotIn('r="F5"', s)
        self.assertIn('sqref="D3:E3"', s)
        self.assertIn('sqref="B3"', s)
        self.assertIn("성적!$D$3:$D$3", _part(out, "xl/charts/chart1.xml"))
        self.assertRegex(s, r'<row r="5"[^>]*hidden="1"')

    def test_delete_row_with_formula_target_gives_ref_error(self):
        out = self._run(_unprotected(), {"part": S1, "axis": "row", "at": 2, "n": -2})
        s = _part(out, S1)
        self.assertNotIn("SUM(D", s)   # 수식 줄이 통째로 사라짐
        self.assertNotIn("D3:E4", s)
        self.assertIn("#REF!", _part(out, "xl/charts/chart1.xml"))

    def test_insert_col(self):
        out = self._run(_unprotected(), {"part": S1, "axis": "col", "at": 1, "n": 1})
        s = _part(out, S1)
        self.assertIn("<f>SUM(E3:F3)</f>", s)
        self.assertIn('r="G3"', s)
        self.assertIn('ref="A1:G1"', s)
        self.assertIn('sqref="E3:F4"', s)
        self.assertIn("성적!$A$1:$G$8", _part(out, "xl/workbook.xml"))
        self.assertIn("성적!$E$3:$E$4", _part(out, "xl/charts/chart1.xml"))
        self.assertIn('<col min="4" max="4" width="9" hidden="1" customWidth="1"/>', s)   # 숨긴 열 C → D
        self.assertIn("<xdr:col>5</xdr:col>", _part(out, "xl/drawings/drawing1.xml"))

    def test_delete_col(self):
        out = self._run(_unprotected(), {"part": S1, "axis": "col", "at": 2, "n": -1})
        s = _part(out, S1)
        self.assertIn("<f>SUM(C3:D3)</f>", s)
        self.assertIn('ref="A1:E1"', s)
        self.assertNotIn("1001", s)   # 지운 열 C 의 값

    def test_other_sheet_formula_follows(self):
        data = _edit(_unprotected(), "xl/worksheets/sheet2.xml",
                     lambda x: x.replace('<c r="C3"><v>3</v></c>', '<c r="C3"><f>성적!F4*2</f><v>340</v></c>'))
        out = self._run(data, {"part": S1, "axis": "row", "at": 0, "n": 1})
        self.assertIn("<f>성적!F5*2</f>", _part(out, "xl/worksheets/sheet2.xml"))

    def test_with_diffs_after(self):
        """ops 먼저, diffs 는 민 뒤 자리 기준."""
        out = xlsxpatch.patch(school_form(), [{"part": S1, "r": 2, "c": 1, "v": "박새봄"}], None,
                              [{"part": S1, "axis": "row", "at": 2, "n": 1}])
        self.assertEqual(check_xlsx(out), [])
        self.assertNotIn("calcChain", "".join(_files(out)))
        s = _part(out, S1)
        self.assertRegex(s, r'<c r="B3"[^>]*t="inlineStr"')


class BlockTest(unittest.TestCase):
    def _blocked(self, data, op, word):
        with self.assertRaises(XlsxError) as e:
            apply_ops(data, [op])
        self.assertIn(word, str(e.exception))

    def test_protection_blocks_delete_and_cols(self):
        self._blocked(school_form(), {"part": S1, "axis": "row", "at": 3, "n": -1}, "보호")
        self._blocked(school_form(), {"part": S1, "axis": "col", "at": 1, "n": 1}, "보호")

    def test_table_blocks(self):
        data = _edit(_unprotected(), S1, lambda x: x.replace("</worksheet>", '<tableParts count="1"><tablePart r:id="rId9"/></tableParts></worksheet>'))
        self._blocked(data, {"part": S1, "axis": "row", "at": 0, "n": 1}, "표")

    def test_3d_ref_blocks(self):
        data = _edit(_unprotected(), "xl/worksheets/sheet2.xml",
                     lambda x: x.replace('<c r="C3"><v>3</v></c>', '<c r="C3"><f>SUM(성적:편제!A1)</f></c>'))
        self._blocked(data, {"part": S1, "axis": "row", "at": 0, "n": 1}, "여러 시트")

    def test_array_formula_blocks(self):
        data = _edit(_unprotected(), S1, lambda x: x.replace('<c r="A8" s="3"/>', '<c r="A8" s="3"><f t="array" ref="A8">SUM(D3:D4*E3:E4)</f></c>'))
        self._blocked(data, {"part": S1, "axis": "row", "at": 0, "n": 1}, "배열")

    def test_bad_input(self):
        for op in ({"part": S1, "axis": "row", "at": 0, "n": 0}, {"part": S1, "axis": "z", "at": 0, "n": 1},
                   {"part": "xl/worksheets/none.xml", "axis": "row", "at": 0, "n": 1}, {"part": S1, "axis": "row", "at": "a", "n": 1}):
            with self.assertRaises(XlsxError):
                apply_ops(school_form(), [op])


class ShiftApiTest(unittest.TestCase):
    """X6b: 화면이 줄·열 넣기 전에 묻는 /api/xlsxedit/shiftcheck 와 저장 ops."""

    def setUp(self):
        from desk import folderdoc
        from tests.test_classroom_api import ApiBase
        self._base = ApiBase("run")
        self._base.setUp()
        self.app = self._base.app
        self.work = Path(self._base.env.tmp.name) / "work"
        self.work.mkdir(exist_ok=True)
        self._base.env.config.values["folderdoc_folder"] = str(self.work)
        (self.work / "성적.xlsx").write_bytes(school_form())
        folderdoc.index_folder(self._base.env.db, self.work)

    def tearDown(self):
        self._base.tearDown()

    def test_check_then_save(self):
        from desk import server
        body = {"source": "folder", "path": "성적.xlsx", "name": "성적.xlsx"}
        ins = {"part": S1, "axis": "row", "at": 2, "n": 1}
        self.assertEqual(server.route(self.app, "POST", "/api/xlsxedit/shiftcheck", {}, {**body, "ops": [ins]}), {"ok": True})
        with self.assertRaises(server.ApiError) as e:   # 시트 보호가 줄 지우기를 막음
            server.route(self.app, "POST", "/api/xlsxedit/shiftcheck", {}, {**body, "ops": [{**ins, "n": -1}]})
        self.assertEqual(e.exception.status, 400)
        self.assertIn("보호", str(e.exception))
        server.route(self.app, "POST", "/api/xlsxedit/save", {}, {**body, "diffs": [], "ops": [ins]})
        self.assertIn("<f>SUM(D4:E4)</f>", _part((self.work / "성적.xlsx").read_bytes(), S1))


if __name__ == "__main__":
    unittest.main()
