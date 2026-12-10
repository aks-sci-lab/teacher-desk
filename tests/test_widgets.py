"""브리핑 위젯 바둑판(12-09 선생님 "갤럭시 위젯처럼, 표시 정보 고르기·크기 조절") 지킴이.

브라우저 없이 글만 읽어 확인한다: 처음 배치가 6칸 × 4줄을 꼭 채우는지, 위젯마다 이름·표시할 정보가 있는지,
CSS 가 연결됐는지, 둥근 카드 한쪽 색 띠(선생님이 싫어함, UI-RULES)가 위젯에 없는지.
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"


def read(p):
    return (WEB / p).read_text(encoding="utf-8")


class WidgetBoardTest(unittest.TestCase):
    def setUp(self):
        self.eng = read("js/views/today-widgets.js")
        self.today = read("js/views/today.js")
        self.css = read("css/widgets.css")

    def test_default_board_fills_one_screen(self):
        for name in ("DEFAULT_BOARD", "HOMEROOM_BOARD"):   # 담임이면 '우리 반' 도 (12-10)
            m = re.search(name + r" = \[(.*?)\];", self.eng, re.S)
            self.assertTrue(m, name)
            cells = [(i, int(w), int(h)) for i, w, h in re.findall(r"id: '(\w+)', w: (\d), h: (\d)", m.group(1))]
            self.assertEqual(sum(w * h for _, w, h in cells), 6 * 4, "처음 배치는 6칸 × 4줄을 빈틈없이")
            # 1순위(지금 해야 할 것)가 맨 앞 줄에
            self.assertIn("must", [i for i, _, _ in cells[:3]])
        self.assertIn("class", re.search(r"HOMEROOM_BOARD = \[(.*?)\];", self.eng, re.S).group(1))

    def test_every_default_widget_defined_with_options(self):
        ids = re.findall(r"id: '(\w+)', w:", self.eng)
        defined = re.findall(r"defineWidget\('(\w+)'", self.today)
        for i in ids:
            self.assertIn(i, defined, f"처음 배치의 {i} 위젯이 정의되지 않음")
        for block in re.split(r"defineWidget\(", self.today)[1:]:
            head = block[:600]
            self.assertIn("title:", head)
            self.assertIn("opts:", head, "위젯마다 표시할 정보 고르기")

    def test_saved_on_pc_layout(self):
        self.assertIn("setLayout({ brief:", self.eng)
        self.assertIn("getLayout().brief", self.eng)

    def test_css_linked_and_no_side_band(self):
        html = read("index.html")
        self.assertIn('href="css/widgets.css"', html)
        self.assertNotRegex(self.css, r"border-left\s*:\s*[2-9]px solid", "위젯에 한쪽 색 띠 금지")
        self.assertNotRegex(self.css, r"inset\s+[2-9]px\s+0\s+0", "위젯에 안쪽 한쪽 띠 금지")
        self.assertNotRegex(self.css, r"box-shadow:[^;]*-?[2-9]px 0 0 0", "놓을 자리 표시도 한쪽 띠 말고 테두리")

    def test_menu_pieces(self):
        for word in ("표시할 정보", "이 위젯 빼기", "처음 배치로 되돌리기", "wg-resize", "Escape"):
            self.assertIn(word, self.eng)


if __name__ == "__main__":
    unittest.main()
