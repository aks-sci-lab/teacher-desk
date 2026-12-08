"""12-08 받은 자료 원본을 표·문단 모양으로 읽기 (desk/docshape.py, GET /api/items/<id>/shape).

가짜 문서(tests/fixtures/docshape/)는 rhwp 엔진으로 만든 가짜 회의록·합친 칸 표 (실제 학교 자료 없음).
minutes: '회의록' 문단 + 3×2 표(참석자 | 이름, 안건 | 두 줄, 회/의/내/용 한 글자 네 문단 | 번호·글머리) + '끝.'
merged : 3×3 표의 첫 줄 세 칸 합침 + 마지막 칸 안에 빈 표.
"""
import io
import shutil
import types
import unittest
import zipfile
from pathlib import Path

from desk import docs, docshape
from tests.test_collect import Env

FIX = Path(__file__).resolve().parent / "fixtures" / "docshape"


def table(blocks):
    return next(b for b in blocks if b["t"] == "tbl")


class ShapeTests(unittest.TestCase):
    def check_minutes(self, blocks):
        self.assertEqual(blocks[0], {"t": "p", "x": "2026학년도 교육과정 협의회 회의록"})
        rows = table(blocks)["rows"]
        self.assertEqual([r[0]["x"] for r in rows], ["참석자", "안건", "회의내용"])   # 세로 글자를 한 낱말로
        self.assertEqual(rows[1][1]["x"], "순회교사 신청\n편제표 수정")
        self.assertTrue(rows[2][1]["x"].startswith("1. 순회교사 신청\n- 19 초과"))
        self.assertEqual(blocks[-1], {"t": "p", "x": "끝."})

    def test_hwp_minutes(self):
        self.check_minutes(docshape.read_shape(FIX / "minutes.hwp"))

    def test_hwpx_minutes(self):
        self.check_minutes(docshape.read_shape(FIX / "minutes.hwpx"))

    def test_merged_cells(self):
        for name in ("merged.hwp", "merged.hwpx"):
            rows = table(docshape.read_shape(FIX / name))["rows"]
            self.assertEqual(rows[0], [{"x": "제목 칸(세 칸 합침)", "c": 3, "r": 1}], name)
            self.assertEqual([c["x"] for c in rows[1]], ["칸1", "칸2", "칸3"], name)
            self.assertEqual(len(rows), 3, name)

    def test_join_cell(self):
        self.assertEqual(docshape.join_cell(["회", "의", "내", "용"]), "회의내용")
        self.assertEqual(docshape.join_cell(["회의", "내용"]), "회의\n내용")
        self.assertEqual(docshape.join_cell(["가"]), "가")

    def test_odt_table_with_span(self):
        ns = ('xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" '
              'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" '
              'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"')
        xml = (f'<office:document-content {ns}><office:body><office:text>'
               '<text:p>제목 안내</text:p><table:table>'
               '<table:table-row><table:table-cell table:number-columns-spanned="2"><text:p>머리</text:p></table:table-cell>'
               '<table:covered-table-cell/></table:table-row>'
               '<table:table-row><table:table-cell><text:p>기</text:p><text:p>한</text:p></table:table-cell>'
               '<table:table-cell><text:p>12월 15일</text:p></table:table-cell></table:table-row>'
               '</table:table></office:text></office:body></office:document-content>')
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("content.xml", xml)
        rows = table(docshape.odt_blocks(buf.getvalue()))["rows"]
        self.assertEqual(rows[0], [{"x": "머리", "c": 2, "r": 1}])
        self.assertEqual([c["x"] for c in rows[1]], ["기한", "12월 15일"])

    def test_other_types_and_broken(self):
        tmp = Env()
        try:
            txt = Path(tmp.tmp.name) / "a.txt"
            txt.write_text("글", encoding="utf-8")
            self.assertIsNone(docshape.read_shape(txt))
            bad = Path(tmp.tmp.name) / "b.hwpx"
            bad.write_bytes(b"PK\x03\x04 broken")
            with self.assertRaises(docs.DocError):
                docshape.read_shape(bad)
        finally:
            tmp.close()


class ShapeApiTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def test_item_shape(self):
        from desk.api import docshape as api
        e = self.env
        dst = e.edu / "회의록.hwp"
        shutil.copy(FIX / "minutes.hwp", dst)
        e.collector.run("manual")
        it = e.db.one("SELECT id FROM items WHERE file_path = ?", (str(dst),))
        self.assertIsNotNone(it)
        app = types.SimpleNamespace(db=e.db, config=e.config)
        got = api.item_shape(app, {}, {}, str(it["id"]))
        self.assertEqual(got["name"], "회의록.hwp")
        self.assertEqual(table(got["blocks"])["rows"][2][0]["x"], "회의내용")
        # 글만 있는 항목(파일 없음)은 null → 화면이 글자를 다듬어 보여 줌
        e.db.execute("UPDATE items SET file_path = NULL WHERE id = ?", (it["id"],))
        self.assertEqual(api.item_shape(app, {}, {}, str(it["id"])), {"blocks": None})


if __name__ == "__main__":
    unittest.main()
