"""밖에서 쓴 세특 불러오기(desk/seteuk_import.py): 표·글 읽기, 이름이 맞는 학생만 고르기, 넣기·되돌리기. 가짜 이름만."""

import io
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

from desk import evalplan, seteuk, seteuk_import as imp
from desk.db import DB
from desk.seteuk_who import name_key
from tests.hwp_fixture import build_hwp

ROSTER = [(1, 1, "김가온"), (1, 2, "이하늘"), (1, 3, "박나래"), (2, 1, "정새벽"), (2, 2, "김가온"), (2, 3, "한여름")]
REFS = {(f"2-{b}", n): nm for b, n, nm in ROSTER}
NAMES = {name_key(n) for n in REFS.values()}
A = "전자기 유도 실험에서 코일의 감은 수를 바꾸어 가며 유도 전류를 측정하고 결과를 그래프로 정리함."
B = "진자의 주기를 세 번 측정해 평균을 내고 오차가 생기는 까닭을 공기 저항과 연결해 설명함."
C = "1. 탐구를 설계하는 과정에서 변인을 통제하는 방법을 스스로 찾아 모둠에 제안함."


def book(**sheets):
    """시트 이름=줄 목록 → 작은 .xlsx."""
    ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    f = io.BytesIO()
    with zipfile.ZipFile(f, "w") as z:
        z.writestr("xl/workbook.xml", f'<workbook xmlns="{ns}" xmlns:r="{rel}"><sheets>' + "".join(
            f'<sheet name="{n}" sheetId="{i}" r:id="r{i}"/>' for i, n in enumerate(sheets, 1)) + "</sheets></workbook>")
        z.writestr("xl/_rels/workbook.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + "".join(
            f'<Relationship Id="r{i}" Type="x" Target="worksheets/sheet{i}.xml"/>' for i in range(1, len(sheets) + 1)) + "</Relationships>")
        for i, rows in enumerate(sheets.values(), 1):
            cell = lambda r, c, v: (f'<c r="{chr(65 + c)}{r}"><v>{v}</v></c>' if isinstance(v, int) else   # noqa: E731
                                    f'<c r="{chr(65 + c)}{r}" t="inlineStr"><is><t>{v}</t></is></c>')
            z.writestr(f"xl/worksheets/sheet{i}.xml", f'<worksheet xmlns="{ns}"><sheetData>' + "".join(
                f'<row r="{r}">' + "".join(cell(r, c, v) for c, v in enumerate(row)) + "</row>" for r, row in enumerate(rows, 1)) + "</sheetData></worksheet>")
    return f.getvalue()


def pick(rows):
    return [(r["cls"], r["no"], r["name"], r["text"]) for r in rows]


class ReadTests(unittest.TestCase):
    def test_table_with_head(self):
        got = imp.read_table([["2학기 세특"], ["반", "번호", "이름", "글자 수", "세부능력 및 특기사항"],
                              ["1", "1", "김가온", "50", A], ["1", "2", "이하늘", "", ""], ["", "", "", "", ""], ["2", "3", "한여름", "48", B]], 2)
        self.assertEqual(pick(got), [("2-1", 1, "김가온", A), ("2-2", 3, "한여름", B)])

    def test_table_other_shapes(self):
        self.assertEqual(pick(imp.read_table([["학번", "성명", "내용"], ["20102", "이하늘", A]], 2)), [("2-1", 2, "이하늘", A)])
        self.assertEqual(pick(imp.read_table([["반/번호", "성명", "세특"], ["1/2", "이하늘", A]], 2)), [("2-1", 2, "이하늘", A)])
        self.assertEqual(pick(imp.read_table([["번호", "이름", "세특"], ["2", "이하늘", A]], 2, "2-1")), [("2-1", 2, "이하늘", A)])
        self.assertEqual(pick(imp.read_table([["2", "이하늘", A], ["3", "박나래", B]], 2)), [("", 2, "이하늘", A), ("", 3, "박나래", B)])
        self.assertEqual(imp.read_table([["이름", "번호"], ["김가온", "1"]], 2), [])

    def test_pasted_cells_keep_line_breaks_in_one_student(self):
        t = f'1\t1\t김가온\t"{A}\n{B}"\n1\t2\t이하늘\t{B}'
        self.assertEqual(pick(imp.read("", None, t, NAMES, 2)), [("2-1", 1, "김가온", f"{A} {B}"), ("2-1", 2, "이하늘", B)])

    def test_text_heads(self):
        for head in ("20101 김가온", "2학년 1반 1번 김가온", "1반 1번 김가온:", "**1/1 김가온**", "[2-1 1번 김가온]", "■ 1반 1번 (김가온)"):
            with self.subTest(head=head):
                got = imp.read_text(f"{head}\n{A}\n\n{B}\n(98자)\n", NAMES, 2)
                self.assertEqual([(r["cls"], r["no"], r["text"]) for r in got], [("2-1", 1, f"{A} {B}")])
        got = imp.read_text(f"2학년 1반\n1. 김가온\n{C}\n2번 이하늘: {B}\n박나래\n{A}\n9번 모르는이\n{A}", NAMES, 2)
        self.assertEqual(pick(got), [("2-1", 1, "김가온", C), ("2-1", 2, "이하늘", B), ("2-1", 0, "박나래", A), ("2-1", 9, "모르는이", A)])

    def test_numbers_inside_text_are_not_students(self):
        body = f"{C}\n2. 결과를 정리함.\n3번 반복해 측정함.\n김가온의 의견을 듣고 고침."
        got = imp.read_text(f"2번 이하늘\n{body}", NAMES, 2)
        self.assertEqual(len(got), 1)
        self.assertEqual(got[0]["text"], body.replace("\n", " "))

    def test_hwp_table_comes_as_lines(self):
        got = imp.read_text(f"번호\n이름\n세특\n1\n김가온\n{A}\n49\n2\n이하늘\n{B}\n", NAMES, 2)
        self.assertEqual([(r["no"], r["name"], r["text"]) for r in got], [(1, "김가온", A), (2, "이하늘", B)])

    def test_text_without_student(self):
        self.assertEqual(pick(imp.read_text(A, NAMES, 2)), [("", 0, "", A)])

    def test_files(self):
        with self.assertRaises(seteuk.SeteukError):
            imp.read("a.pdf", b"x", "", NAMES, 2)
        with self.assertRaises(seteuk.SeteukError):
            imp.read("a.docx", b"x", "", NAMES, 2)
        self.assertEqual(pick(imp.read("a.txt", f"20101 김가온\n{A}".encode(), "", NAMES, 2)), [("2-1", 1, "김가온", A)])
        self.assertEqual(pick(imp.read("a.csv", f"학번,이름,세특\n20101,김가온,{A}".encode("cp949"), "", NAMES, 2)), [("2-1", 1, "김가온", A)])


    def test_xlsx_every_sheet_and_hwp(self):
        head = ["번호", "이름", "세특"]
        got = imp.read("세특.xlsx", book(**{"1반": [head, [1, "김가온", A]], "2반": [head, [3, "한여름", B]]}), "", NAMES, 2)
        self.assertEqual(pick(got), [("2-1", 1, "김가온", A), ("2-2", 3, "한여름", B)])
        got = imp.read("세특.hwp", build_hwp(["1반 1번 김가온", A, "1반 2번 이하늘", B]), "", NAMES, 2)
        self.assertEqual(pick(got), [("2-1", 1, "김가온", A), ("2-1", 2, "이하늘", B)])
        with self.assertRaises(seteuk.SeteukError):
            imp.read("세특.hwp", build_hwp(["x"], distribution=True, preview="1반 1번 김가온"), "", NAMES, 2)


class MatchTests(unittest.TestCase):
    def one(self, cls, no, name, saved=None, refs=REFS):
        return imp.match([{"cls": cls, "no": no, "name": name, "text": A}], refs, saved or {}, 500)[0]

    def test_only_sure_students_are_picked(self):
        cases = [(("2-1", 1, "김가온"), True, "", ("2-1", 1)), (("", 2, "이하늘"), True, "", ("2-1", 2)), (("", 0, "박나래"), True, "", ("2-1", 3)),
                 (("", 1, "김가온"), True, "", ("2-1", 1)),
                 (("2-1", 3, "이하늘"), False, "number", ("2-1", 2)),    # 번호가 다름 → 짐작만
                 (("2-1", 1, "모르는이"), False, "name", None),
                 (("", 0, "김가온"), False, "twins", None),              # 이름이 같은 학생 둘
                 (("2-1", 1, ""), False, "noname", ("2-1", 1)), (("", 1, ""), False, "who", None)]
        for args, ok, why, to in cases:
            with self.subTest(args=args):
                x = self.one(*args)
                self.assertEqual((x["ok"], x["why"], x["to"] and (x["to"]["cls"], x["to"]["no"])), (ok, why, to))
        self.assertEqual(self.one("2-1", 1, "김가온", refs={})["why"], "noroster")

    def test_existing_and_same_text(self):
        x = self.one("2-1", 1, "김가온", {("2-1", 1): B})
        self.assertEqual((x["ok"], x["old"], x["same"]), (False, B, False))
        self.assertTrue(self.one("2-1", 1, "김가온", {("2-1", 1): A})["same"])

    def test_two_texts_for_one_student(self):
        r = {"cls": "2-1", "no": 1, "name": "김가온", "text": A}
        self.assertEqual([x["ok"] for x in imp.match([r, dict(r)], REFS, {}, 500)], [True])   # 똑같은 줄은 하나로
        got = imp.match([r, {**r, "text": B}], REFS, {}, 500)
        self.assertEqual([(x["ok"], x["why"]) for x in got], [(False, "dup")] * 2)


class SaveTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = DB(Path(self.tmp.name) / "desk.db")
        self.sub = evalplan.save_subject(self.db, None, {"name": "물리학 실험", "grade": "2학년", "classes": "1~2반"})["id"]
        p = mock.patch("desk.seteuk_who.evalroster.desk_rows", lambda db, c, y=None: [{"g": 2, "ban": b, "no": n, "name": nm} for b, n, nm in ROSTER])
        p.start()
        self.addCleanup(p.stop)

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def text(self, no):
        r = seteuk._row(self.db, self.sub, 2026, 2, "2-1", no)
        return r and r["text"]

    def test_preview_save_undo(self):
        seteuk.save_text(self.db, self.sub, 2026, 2, "2-1", 2, text="옛 글", memo="메모")
        d = imp.preview(self.db, {}, self.sub, 2026, 2, text=f"20101 김가온\n{A}\n20102 이하늘\n{B}")
        self.assertEqual([(x["ok"], x["old"]) for x in d["rows"]], [(True, ""), (False, "옛 글")])
        self.assertEqual(len(d["students"]), 6)
        r = imp.save(self.db, self.sub, 2026, 2, [{**x["to"], "text": x["text"], "old": x["old"]} for x in d["rows"]])
        self.assertEqual((r["saved"], r["skipped"], self.text(1), self.text(2)), (2, [], A, B))
        b = {(s["cls"], s["no"]): s for s in seteuk.board(self.db, self.sub, 2026, 2, {})["students"]}
        self.assertEqual((b[("2-1", 1)]["name"], b[("2-1", 1)]["edited"], b[("2-1", 2)]["memo"]), ("김가온", True, "메모"))
        seteuk.save_text(self.db, self.sub, 2026, 2, "2-1", 1, text="넣은 뒤 고침")
        self.assertEqual(imp.undo(self.db, self.sub, 2026, 2, r["undo"]), {"restored": 1, "kept": 1})
        self.assertEqual((self.text(1), self.text(2)), ("넣은 뒤 고침", "옛 글"))

    def test_undo_removes_rows_that_did_not_exist(self):
        r = imp.save(self.db, self.sub, 2026, 2, [{"cls": "2-1", "no": n, "text": A, "old": ""} for n in (1, 2)])
        seteuk.save_text(self.db, self.sub, 2026, 2, "2-1", 2, memo="그 뒤 적은 메모")
        self.assertEqual(imp.undo(self.db, self.sub, 2026, 2, r["undo"])["restored"], 2)
        self.assertIsNone(self.text(1))
        x = seteuk._row(self.db, self.sub, 2026, 2, "2-1", 2)
        self.assertEqual((x["text"], x["memo"]), ("", "그 뒤 적은 메모"))

    def test_changed_meanwhile_is_skipped(self):
        seteuk.save_text(self.db, self.sub, 2026, 2, "2-1", 1, text="방금 쓴 글")
        r = imp.save(self.db, self.sub, 2026, 2, [{"cls": "2-1", "no": 1, "text": A, "old": ""}])
        self.assertEqual((r["saved"], r["skipped"], self.text(1)), (0, [{"cls": "2-1", "no": 1}], "방금 쓴 글"))

    def test_bad_rows_save_nothing(self):
        ok = {"cls": "2-1", "no": 1, "text": A, "old": ""}
        for bad in ({**ok}, {**ok, "no": 2, "text": ""}, {**ok, "no": 2, "text": "가" * 3001}, {**ok, "no": "2"}):
            with self.assertRaises(seteuk.SeteukError):
                imp.save(self.db, self.sub, 2026, 2, [ok, bad])
            self.assertIsNone(self.text(1))


if __name__ == "__main__":
    unittest.main()
