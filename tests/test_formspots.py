"""워드 양식 채우기: 번호 표가 둘이어도 칸마다 따로 (2026-12-24 2차 점검 B6). 가짜 양식만."""

import io
import unittest
import zipfile

from desk import formfill

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'


def p(text):
    return f"<w:p><w:r><w:t>{text}</w:t></w:r></w:p>" if text else "<w:p/>"


def table(rows):
    return "<w:tbl>" + "".join("<w:tr>" + "".join(
        c if c.startswith("<w:tc>") else f"<w:tc><w:tcPr/>{p(c)}</w:tc>" for c in r) + "</w:tr>" for r in rows) + "</w:tbl>"


def docx(body):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("word/document.xml", f'<?xml version="1.0" encoding="UTF-8"?><w:document {W}><w:body>{body}</w:body></w:document>')
    return formfill.Form("서식.docx", out.getvalue())


MEET = (table([["항목", "내용"], ["일시", ""]]) + table([["안건", "협의 내용", "결정 사항"], ["1.", "", ""], ["2.", "", ""]])
        + table([["할 일", "담당", "기한"], ["1.", "", ""]]) + p("작성자:"))


class SpotTests(unittest.TestCase):
    def fill(self, form, values):
        ids = {x["label"]: x["id"] for x in form.fields()}
        done = form.fill({ids[k]: v for k, v in values.items()})
        return done, form.text()

    def test_each_cell_is_its_own_spot(self):
        labels = [x["label"] for x in docx(MEET).fields()]
        self.assertEqual(labels, ["일시", "1. · 안건", "1. · 협의 내용", "1. · 결정 사항", "2. · 안건", "2. · 협의 내용", "2. · 결정 사항",
                                  "1. · 할 일", "1. · 담당", "1. · 기한", "작성자"])

    def test_one_value_goes_to_one_cell(self):
        done, text = self.fill(docx(MEET), {"1. · 협의 내용": "예산 집행 현황", "1. · 할 일": "1. 견적서 제출", "1. · 기한": "12. 30.(수)", "작성자": "정나래"})
        self.assertEqual(len(done), 4)
        self.assertEqual(text.count("예산 집행 현황"), 1)
        for line in ("1.\t예산 집행 현황\t", "1. 견적서 제출\t\t12. 30.(수)", "작성자: 정나래"):
            self.assertIn(line, text)
        self.assertNotIn("1. 1.", text)

    def test_same_name_twice_still_filled_together(self):
        form = docx(table([["성명", "", "소속", ""]]) + table([["성명", ""]]))
        self.assertEqual([x["label"] for x in form.fields()], ["성명", "소속"])
        self.assertEqual(self.fill(form, {"성명": "김가온"})[1].count("김가온"), 2)

    def test_same_heads_twice_are_kept_apart(self):
        t = table([["안건", "내용", "비고"], ["1.", "", ""]])
        form = docx(t + t)
        self.assertIn("1. · 내용 (2번째)", [x["label"] for x in form.fields()])
        self.assertEqual(self.fill(form, {"1. · 내용 (2번째)": "둘째 표"})[1].count("둘째 표"), 1)

    def test_hidden_merged_cell_is_not_a_spot(self):
        form = docx(table([["구분", "내용", "비고"], ["가온", "", f"<w:tc><w:tcPr><w:vMerge/></w:tcPr>{p('')}</w:tc>"]]))
        self.assertEqual([x["label"] for x in form.fields()], ["가온 · 내용"])
