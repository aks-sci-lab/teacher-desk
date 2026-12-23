"""안 보이는 제어 글자 거르기 (desk/cleantext.py, 2026-12-24 점검: 붙여 넣은 뒤 저장한 문서가 한컴에서 안 열림). 가짜 글만."""
import io
import re
import struct
import unittest
from unittest import mock
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from desk import cleantext, docput, docs, docwrite, xlsxedit, xlsxpatch
from tests.test_hwpedit_api import HwpEditBase

DESK = Path(__file__).resolve().parent.parent / "desk"
DIRTY = "김가온\x0b이하늘\x01\x1f\ufffe 끝\t탭"


def words(*codes):
    return struct.pack(f"<{len(codes)}H", *codes)


class CleanTests(unittest.TestCase):
    def test_clean(self):
        self.assertEqual(cleantext.clean(DIRTY), "김가온\n이하늘 끝\t탭")
        self.assertEqual(cleantext.clean("가\u2028나\ud800다😀"), "가\n나다😀")

    def test_table_row_not_split(self):
        text = "| 이름 | 내용 |\n|---|---|\n| 가 | 나\x0b다 |\n앞\x0b뒤"
        rows = [v for k, v in docwrite.parse_blocks(text) if k == "table"]
        self.assertEqual(rows, [[["이름", "내용"], ["가", "나 다"]]])
        self.assertEqual([v for k, v in docwrite.parse_blocks(text) if k == "p"], ["앞", "뒤"])

    def test_made_files_are_valid_xml(self):
        for data in (docwrite.hwpx_bytes(f"# {DIRTY}\n\n| {DIRTY} | 나 |\n|---|---|\n| 다 | {DIRTY} |", title=DIRTY),
                     docwrite.docx_bytes(DIRTY)):
            z = zipfile.ZipFile(io.BytesIO(data))
            for n in z.namelist():
                if n.endswith((".xml", ".hpf")):
                    ET.fromstring(z.read(n))
        self.assertIn("이하늘", ET.fromstring(f"<r>{xlsxedit._cell_xml_blank('A1', DIRTY)}</r>").find(".//t").text)
        self.assertEqual(docput.strip_md("가\x0b나"), "가\n나")

    def test_xlsx_editor_save_opens(self):
        """엑셀 편집기 저장(새 문서·원본에 고친 칸만)도 올바른 XML 로 (점검 1-2)."""
        every = "X" + "".join(map(chr, [*range(32), 0x7f, 0x85, 0x2028, 0xfffe, 0xffff])) + "끝"
        blank = xlsxedit.write_blank([{"name": "가\x0b\x01나", "rows": [[every, "1"], ["가", "=1+1"]]}])
        saved = xlsxpatch.patch(blank, [{"part": "xl/worksheets/sheet1.xml", "r": 1, "c": 0, "v": every},
                                        {"part": "xl/worksheets/sheet1.xml", "r": 1, "c": 1, "v": f'="{every}"', "cv": every}])
        for data in (blank, saved):
            z = zipfile.ZipFile(io.BytesIO(data))
            for n in z.namelist():
                ET.fromstring(z.read(n))
        rows = xlsxedit.read_editable(saved)[0]["rows"]
        for r in (0, 1):
            self.assertTrue(rows[r][0].startswith("X") and rows[r][0].endswith("끝"))

    def test_xml_writers_use_our_escape(self):
        """XML 을 쓰는 곳이 거르지 않는 escape 를 다시 쓰지 않게."""
        bad = [p.name for p in DESK.rglob("*.py") if p.name != "cleantext.py"
               and re.search(r"saxutils import [^\n]*(?<!un)\bescape\b", p.read_text(encoding="utf-8"))]
        self.assertEqual(bad, [])

    def test_para_text_groups(self):
        table = words(11, 0x6C62, 0x7462, 0, 0, 0, 0, 11)
        self.assertTrue(cleantext._para_ok(table + "가나".encode("utf-16-le") + words(13)))
        self.assertTrue(cleantext._para_ok(words(9, 0, 0, 0, 0, 0, 0, 9, 13)))
        self.assertFalse(cleantext._para_ok("앞\x0b뒤에 오는 글입니다".encode("utf-16-le") + words(13)))
        self.assertFalse(cleantext._para_ok("앞\x0b뒤".encode("utf-16-le")))
        self.assertEqual(cleantext.hwp_broken(b"not hwp"), 0)
        self.assertEqual(docs.HWPTAG_PARA_TEXT, 67)


class SaveWarnTests(HwpEditBase):
    def test_broken_count_comes_back(self):
        with mock.patch("desk.cleantext.hwp_broken", return_value=2):
            from desk.api import hwpedit
            self.assertEqual(hwpedit._broken(b"x", ".hwp"), {"broken": 2})
            self.assertEqual(hwpedit._broken(b"x", ".hwpx"), {})


if __name__ == "__main__":
    unittest.main()
