"""엑셀 편집기 X3 시험: 열 너비·숨김, 줄 높이·숨김, 틀 고정, 병합을 원본 서식 그대로 저장."""

import io
import unittest
import zipfile

from desk import xlsx, xlsxedit, xlsxlayout, xlsxpatch
from tests.fake_xlsx import school_form
from tests.xlsx_order import check_xlsx

S1 = "xl/worksheets/sheet1.xml"
S2 = "xl/worksheets/sheet2.xml"


def _part(data, name):
    return zipfile.ZipFile(io.BytesIO(data)).read(name).decode("utf-8")


class LayoutPatchTest(unittest.TestCase):
    def _save(self, lays, data=None, diffs=()):
        out = xlsxpatch.patch(data or school_form(), list(diffs), lays)
        self.assertEqual(check_xlsx(out), [])
        return out

    def test_read_freeze(self):
        self.assertEqual(xlsxedit.read_editable(school_form())[0]["freeze"], [2, 0])
        self.assertEqual(xlsxedit.read_editable(school_form())[1]["freeze"], [0, 0])

    def test_col_width_and_hide_split_group_keep_style(self):
        for p in ("", "x:"):
            out = self._save([{"part": S1, "cols": {"4": {"w": 15}, "2": {"hidden": False}, "8": {"hidden": True}}}], school_form(p))
            sh = xlsxedit.read_editable(out)[0]
            self.assertNotIn(2, sh["hiddenCols"])
            self.assertIn(8, sh["hiddenCols"])
            self.assertEqual(sh["cols"]["4"], 15.0)
            # D~F 한 묶음(style=3)이 D / E / F 로 나뉘어도 열 서식은 그대로
            self.assertEqual({k: sh["colXf"][k] for k in ("3", "4", "5")}, {"3": 3, "4": 3, "5": 3})
            xml = _part(out, S1)
            self.assertIn(f'<{p}col min="5" max="5" width="15" style="3" customWidth="1"/>', xml)

    def test_row_height_hide_and_new_row(self):
        out = self._save([{"part": S1, "rows": {"0": {"ht": None}, "5": {"hidden": False}, "2": {"ht": 30}, "19": {"hidden": True}}}])
        sh = xlsxedit.read_editable(out)[0]
        self.assertNotIn("0", sh["rowHt"])
        self.assertEqual(sh["rowHt"]["2"], 40)            # 30pt = 40px
        self.assertEqual(sh["hiddenRows"], [19])
        xml = _part(out, S1)
        self.assertIn('<row r="20" hidden="1"/></sheetData>', xml)
        self.assertEqual(sh["rows"][2][1], "김가온")       # 값은 그대로

    def test_freeze_set_and_clear(self):
        for p in ("", "x:"):
            out = self._save([{"part": S1, "freeze": [1, 2]}, {"part": S2, "freeze": [3, 0]}], school_form(p))
            shs = xlsxedit.read_editable(out)
            self.assertEqual((shs[0]["freeze"], shs[1]["freeze"]), ([1, 2], [3, 0]))
            self.assertEqual(_part(out, S1).count("<" + p + "selection"), 1)
            out = self._save([{"part": S1, "freeze": [0, 0]}], out)
            self.assertEqual(xlsxedit.read_editable(out)[0]["freeze"], [0, 0])
            self.assertNotIn("selection", _part(out, S1))

    def test_merge_add_remove_and_overlap(self):
        out = self._save([{"part": S1, "merges": {"remove": [[0, 0]], "add": [[0, 0, 0, 2], [6, 1, 7, 2]]}}])
        self.assertEqual(sorted(xlsxedit.read_editable(out)[0]["merges"]), [[0, 0, 0, 2], [6, 1, 7, 2]])
        with self.assertRaises(xlsx.XlsxError):
            xlsxpatch.patch(school_form(), [], [{"part": S1, "merges": {"add": [[0, 2, 1, 3]]}}])
        out = self._save([{"part": S1, "merges": {"remove": [[0, 0]]}}])
        self.assertNotIn("mergeCells", _part(out, S1))
        # 병합이 없던 시트에 새로 넣으면 스키마 자리(pageMargins 앞)에
        out = self._save([{"part": S2, "merges": {"remove": [[1, 0], [2, 2]], "add": [[0, 0, 0, 1]]}}])
        self.assertEqual(xlsxedit.read_editable(out)[1]["merges"], [[0, 0, 0, 1]])

    def test_layout_with_values_and_fmt_twice_same(self):
        lays = [{"part": S1, "cols": {"1": {"w": 20}}, "rows": {"3": {"ht": 25}}, "freeze": [3, 1]}]
        diffs = [{"part": S1, "r": 2, "c": 3, "v": "95"}]
        once = self._save(lays, diffs=diffs)
        twice = self._save(lays, data=once, diffs=diffs)
        self.assertEqual(_part(once, S1), _part(twice, S1))
        z0, z1 = zipfile.ZipFile(io.BytesIO(school_form())), zipfile.ZipFile(io.BytesIO(once))
        for n in z0.namelist():
            if n not in (S1, "xl/workbook.xml", "[Content_Types].xml", "xl/_rels/workbook.xml.rels", "xl/calcChain.xml"):
                self.assertEqual(z0.read(n), z1.read(n), n)

    def test_blank_sheet_without_views_or_cols(self):
        data = xlsxedit.write_blank([{"name": "시트", "rows": [["가", "나"]]}])
        out = self._save([{"part": S1, "cols": {"1": {"hidden": True}}, "freeze": [1, 0], "rows": {"0": {"ht": 20}}}], data)
        sh = xlsxedit.read_editable(out)[0]
        self.assertEqual((sh["hiddenCols"], sh["freeze"], sh["rowHt"]), ([1], [1, 0], {"0": 27}))

    def test_bad_layout_rejected(self):
        for lay in ({"part": S1, "freeze": ["a", 1]}, {"part": S1, "cols": {"x": {}}}, {"part": "xl/none.xml"},
                    {"part": S1, "merges": {"add": [[0, 0, 0]]}}, {"part": S1, "rows": {"1": {"ht": "높이"}}}):
            with self.assertRaises(xlsx.XlsxError, msg=str(lay)):
                xlsxpatch.patch(school_form(), [], [lay])

    def test_insert_order(self):
        xml = '<worksheet><sheetData/><pageMargins/></worksheet>'
        self.assertEqual(xlsxlayout._insert(xml, "", "mergeCells", "<mergeCells/>"),
                         '<worksheet><sheetData/><mergeCells/><pageMargins/></worksheet>')


if __name__ == "__main__":
    unittest.main()


class SortFormatMoveTest(unittest.TestCase):
    """X4 정렬: 다른 칸의 바탕 서식 번호(xf)를 옮겨 와 저장."""

    def test_fmt_xf_moves_base_style(self):
        data = school_form()
        out = xlsxpatch.patch(data, [
            {"part": S1, "r": 2, "c": 1, "v": "이하늘", "fmt": {"xf": 5}},
            {"part": S1, "r": 3, "c": 1, "v": "김가온", "fmt": {"xf": 5, "b": True}},
        ])
        self.assertEqual(check_xlsx(out), [])
        xf = xlsxedit.read_editable(out)[0]["xf"]
        self.assertEqual(xf["2,1"], 5)
        self.assertNotIn(xf["3,1"], (3, 5))          # 5 바탕에 굵게를 더한 새 번호
        for bad in ({"xf": 999}, {"xf": "가"}):
            with self.assertRaises(xlsx.XlsxError):
                xlsxpatch.patch(data, [{"part": S1, "r": 2, "c": 1, "fmt": bad}])
