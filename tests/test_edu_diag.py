import unittest

from tools import edu_diag as d


class EduDiagTests(unittest.TestCase):
    def test_buttons_keep_label_others_only_shape(self):
        self.assertEqual(d.label(43, "PC 저장"), "PC 저장")
        self.assertEqual(d.label(44, "첨부파일"), "첨부파일")
        self.assertEqual(d.label(30, "가짜 공문 제목 김가온"), "가가 가가 가가 가가가")
        self.assertEqual(d.label(41, "붙임1 가짜.hwp"), "가가0 가가.aaa")

    def test_link_and_picture_ui_words_shown(self):
        self.assertEqual(d.label(30, "PC저장"), "PC저장")
        self.assertEqual(d.label(40, "비배포(ODT)"), "비배포(ODT)")
        self.assertEqual(d.label(30, "김가온"), "가가가")
        self.assertNotIn("이하늘", d.label(30, "이하늘 첨부.hwp"))

    def test_long_button_name_is_shape(self):
        self.assertNotIn("김가온", d.label(43, "김가온 학생 가짜 공문 제목이 아주 길어요"))

    def test_node_info(self):
        info = d.node_info(15, "제목", "https://x.go.kr/bms/a.do?docId=123#t", 0, "")
        self.assertEqual(info["주소"], "https://x.go.kr/bms/a.do")
        info = d.node_info(44, "본문", "", 0x10, "누르기")
        self.assertTrue(info["체크됨"])
        self.assertEqual(info["기본 동작"], "누르기")
        info = d.node_info(42, "", "G:\\내 드라이브\\이하늘", 0, "")
        self.assertNotIn("이하늘", str(info))

    def test_summary_lists_buttons(self):
        data = {"창": [{"종류": "Afx", "크기": [800, 700], "보임": True, "자식 창": [],
                       "접근성": [{"접근성": {"역할": "창", "아래": [{"역할": "단추", "이름": "PC 저장"},
                                                                {"역할": "라디오", "이름": "비배포", "체크됨": True},
                                                                {"역할": "링크", "이름": "PC저장"},
                                                                {"역할": "링크", "이름": "가가 가가"}]}}]}]}
        s = d.summary(data)
        self.assertIn("단추:PC 저장", s)
        self.assertIn("라디오:비배포✓", s)
        self.assertIn("링크:PC저장", s)
        self.assertNotIn("가가 가가", s)


if __name__ == "__main__":
    unittest.main()
