"""AI 초안 한글 문서의 기본 틀 (선생님 12-10 "학교 양식이 따로 없더라도 보기 좋게"):
교육청 계획 모양(위아래 선 상자 제목, Ⅰ. 큰 제목, □ ○ - · 단계, ※), 옅은 회색 표 머리줄. 결재란은 넣지 않음(선생님 12-10 "결재칸은 없어도되")."""
import io
import unittest
import zipfile

from desk import docs, docwrite

PLAN = ("# 2학기 과학과 협의회 운영 계획\n## 개요\n| 항목 | 내용 |\n|---|---|\n| 일시 | 2026. 10. 15. |\n"
        "## 운영 내용\n### 협의회\n- 수행평가 기준 확정\n  - 실험 보고서 채점 기준\n    - 2학기 적용\n※ 회의록은 따로\n## 예산\n- (확인 필요)")


class DocLayoutTests(unittest.TestCase):
    def test_plan_gets_numbers_and_levels_without_approval_box(self):
        data = docwrite.hwpx_bytes(PLAN, title="2학기 과학과 협의회 운영 계획")
        text = docs.hwpx_text(data)
        for word in ("Ⅰ. 개요", "Ⅱ. 운영 내용", "Ⅲ. 예산", "□ 협의회", "○ 수행평가 기준 확정", "- 실험 보고서 채점 기준", "· 2학기 적용", "※ 회의록은 따로"):
            self.assertIn(word, text)
        self.assertNotIn("교감", text)                                                 # 결재란 없음
        self.assertTrue(text.lstrip().startswith("2학기 과학과 협의회 운영 계획"))
        sec = zipfile.ZipFile(io.BytesIO(data)).read("Contents/section0.xml").decode("utf-8")
        self.assertIn('borderFillIDRef="4"', sec)                                      # 제목은 위아래 선 상자
        head = zipfile.ZipFile(io.BytesIO(data)).read("Contents/header.xml").decode("utf-8")
        self.assertIn(docwrite.HEAD_FILL, head)                                        # 표 머리줄 옅은 회색

    def test_keep_own_numbers(self):
        own = docs.hwpx_text(docwrite.hwpx_bytes("# 제목\n## 1. 목적\n- 가\n## 2. 방법\n- 나", title="안내"))
        self.assertIn("1. 목적", own)
        self.assertNotIn("1. 1. 목적", own)                                            # AI 가 붙인 번호는 그대로

    def test_column_widths_follow_content(self):
        w = docwrite._col_widths([["번호", "내용"], ["1", "교원 전문성 신장을 위한 교내 자율연수 운영"]], 1000)
        self.assertEqual(sum(w), 1000)
        self.assertLess(w[0], w[1])

    def test_words_not_broken_in_narrow_column(self):
        rows = [["단계", "할 일"], ["사전 준비", "실험실 안전 점검과 준비물 확인을 하고 모둠마다 역할을 나누어 맡는다"]]
        self.assertGreaterEqual(docwrite._col_widths(rows, docwrite.BODY_WIDTH)[0], 3300)
        narrow = [["사전준비단계", "내용", "비고"], ["1", "가" * 30, "나" * 30]]
        self.assertGreaterEqual(docwrite._col_widths(narrow, docwrite.BODY_WIDTH)[0], 7300)   # 여섯 자 낱말이 한 줄에

    def test_long_table_may_cross_pages_and_column_aligns_together(self):
        sec = lambda md: zipfile.ZipFile(io.BytesIO(docwrite.hwpx_bytes(md, title="t"))).read("Contents/section0.xml").decode("utf-8")   # noqa: E731
        head = "제목\n\n| 월 | 할 일 |\n|---|---|\n"
        short = sec(head + "| 3 | 준비 |\n| 4 | 실험실 안전 점검과 준비 |")
        self.assertIn('treatAsChar="1"', short)
        self.assertEqual(short.count('paraPrIDRef="6"'), 2)                              # '준비'도 같은 열과 함께 왼쪽
        self.assertIn('treatAsChar="0"', sec(head + "| 3 | 실험실 안전 점검과 준비물 확인 |\n" * 40))   # 한컴에서 아래가 안 잘리게


if __name__ == "__main__":
    unittest.main()
