"""AI 초안 한글 문서의 기본 틀 (선생님 12-10 "학교 양식이 따로 없더라도 보기 좋게"):
결재 받는 문서면 위 오른쪽 결재란, 번호 붙은 소제목, 들여 쓴 아래 항목, 옅은 회색 표 머리줄. 기안문(에듀파인 본문)엔 결재란 없음."""
import io
import unittest
import zipfile

from desk import docs, docwrite

PLAN = ("# 2학기 과학과 협의회 운영 계획\n## 개요\n| 항목 | 내용 |\n|---|---|\n| 일시 | 2026. 10. 15. |\n"
        "## 운영 내용\n- 수행평가 기준 확정\n  - 실험 보고서 채점 기준\n## 예산\n- (확인 필요)")


def section(data):
    return zipfile.ZipFile(io.BytesIO(data)).read("Contents/section0.xml").decode("utf-8")


class DocLayoutTests(unittest.TestCase):
    def test_plan_gets_approval_box_numbers_and_levels(self):
        data = docwrite.hwpx_bytes(PLAN, title="2학기 과학과 협의회 운영 계획", approval=True)
        text = docs.hwpx_text(data)
        for word in ("담당", "부장", "교감", "교장", "1. 개요", "2. 운영 내용", "3. 예산", "○ 수행평가 기준 확정", "- 실험 보고서 채점 기준"):
            self.assertIn(word, text)
        self.assertLess(text.index("교장"), text.index("2학기 과학과 협의회 운영 계획"))   # 결재란이 제목 위
        sec = section(data)
        self.assertIn('horzAlign="RIGHT"', sec)                                        # 결재란은 오른쪽
        head = zipfile.ZipFile(io.BytesIO(data)).read("Contents/header.xml").decode("utf-8")
        self.assertIn(docwrite.HEAD_FILL, head)                                        # 표 머리줄 옅은 회색

    def test_no_approval_for_notice_or_gian_and_keep_own_numbers(self):
        self.assertNotIn("교감", docs.hwpx_text(docwrite.hwpx_bytes(PLAN, title="가정 통신문", approval=True)))
        self.assertNotIn("교감", docs.hwpx_text(docwrite.hwpx_bytes(PLAN, title="운영 계획", approval=False)))
        own = docs.hwpx_text(docwrite.hwpx_bytes("# 제목\n## 1. 목적\n- 가\n## 2. 방법\n- 나", title="안내"))
        self.assertIn("1. 목적", own)
        self.assertNotIn("1. 1. 목적", own)                                            # AI 가 붙인 번호는 그대로

    def test_column_widths_follow_content(self):
        w = docwrite._col_widths([["번호", "내용"], ["1", "교원 전문성 신장을 위한 교내 자율연수 운영"]], 1000)
        self.assertEqual(sum(w), 1000)
        self.assertLess(w[0], w[1])


if __name__ == "__main__":
    unittest.main()
