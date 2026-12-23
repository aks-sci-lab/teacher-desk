"""쪽지 쓰는 칸: 제목보다 받는 사람이 먼저 눈에 띄게 (선생님 2026-12-23 "받는 사람 보다 제목이 더 눈에 띄어").

고치기 전엔 받는 사람이 작은 흰 칩(13px)이고 제목은 줄 전체를 차지한 테두리 상자(15px)라 제목이 더 눈에 띄었다.
- 받는 사람·제목은 이름표가 왼쪽에 선 두 줄, 받는 사람이 먼저
- 받는 사람 칩은 옅은 파랑 알약에 본문 크기 굵은 이름, 제목 칸은 상자(테두리·바탕) 없는 줄
- 제목 칸은 이름표와 이어져 있고(이름표를 눌러도 커서가 감), 초점 테두리는 그대로
- 칩의 × 는 누르는 크기 24px 이상
화면 모듈은 시험에서 불러오지 못해(document 없음) 소스 글자로 지킨다. 눈으로 본 모습은 PR 캡처.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS = (ROOT / "web" / "js" / "views" / "msgcompose.js").read_text(encoding="utf-8")
CSS = (ROOT / "web" / "css" / "messenger.css").read_text(encoding="utf-8")


def rule(selector):
    """그 선택자 하나만 쓴 규칙의 선언을 {속성: 값} 으로."""
    m = re.search(r"(?m)^" + re.escape(selector) + r"\s*\{([^}]*)\}", CSS)
    if not m:
        raise AssertionError(f"messenger.css 에 '{selector}' 규칙이 없습니다")
    return {k.strip(): v.strip() for k, v in (d.split(":", 1) for d in m.group(1).split(";") if ":" in d)}


class Rows(unittest.TestCase):
    def test_recipient_row_comes_before_title_row(self):
        head = JS[JS.index("el('div.mc-head'"):JS.index("quick, text, files")]
        to = head.index("el('div.mc-row.mc-to', el('span.mc-label', '받는 사람'), el('div.mc-tobox', chips, sug))")
        title = head.index("el('label.mc-row', el('span.mc-label', '제목'), title)")
        self.assertLess(to, title)

    def test_title_input_is_tied_to_its_label(self):
        # label 안에 칸이 들어 있어 '제목' 을 눌러도 커서가 가고, 읽어 주는 프로그램도 칸 이름을 안다
        self.assertIn("el('label.mc-row', el('span.mc-label', '제목'), title)", JS)
        self.assertIn("placeholder: '비워 두면 내용 첫머리가 제목'", JS)   # 이름표가 '제목' 이라 칸 안 글에서는 뺌

    def test_reply_shows_the_fixed_title_in_the_same_row(self):
        self.assertIn("el('div.mc-row', el('span.mc-label', '제목'), el('span.mc-re', { title: `RE: ${reply.title}` }, `RE: ${reply.title}`))", JS)
        self.assertEqual(rule(".msgr .mc-re")["text-overflow"], "ellipsis")   # 긴 제목은 한 줄로 줄이고 올려 두면 다 보임


class Look(unittest.TestCase):
    def test_recipient_chip_is_a_soft_blue_pill_with_a_bold_name(self):
        chip = rule(".msgr .mc-chip")
        self.assertEqual(chip["background"], "var(--accent-soft)")
        self.assertEqual(chip["border-radius"], "var(--r-pill)")
        self.assertEqual(chip["font-size"], "var(--t-md)")
        self.assertGreaterEqual(int(chip["font-weight"]), 600)
        self.assertNotIn("border", chip)

    def test_title_is_a_quiet_line_without_a_box(self):
        title = rule(".msgr .mc-title")
        self.assertEqual(title["border"], "0")
        self.assertEqual(title["background"], "none")
        self.assertNotIn("font-weight", title)
        self.assertNotIn("font-size", title)   # 쓴 제목은 본문 크기 그대로(칩 이름과 같은 크기, 굵지 않게)
        # 예전처럼 제목과 내용 칸이 테두리 상자 하나를 같이 쓰지 않는다
        self.assertNotRegex(CSS, r"\.msgr \.mc-title,\s*\.msgr \.mc-body\s*\{[^}]*border: 1px")

    def test_title_keeps_a_visible_focus_outline(self):
        m = re.search(r"\.msgr \.mc-title:focus[^{]*\{([^}]*)\}", CSS)
        self.assertIsNotNone(m)
        self.assertIn("outline: 2px solid var(--accent)", m.group(1))

    def test_empty_recipient_hint_stands_out_until_someone_is_added(self):
        self.assertEqual(rule(".msgr .mc-add::placeholder")["color"], "var(--accent)")
        self.assertEqual(rule(".msgr .mc-chips:has(.mc-chip) .mc-add::placeholder")["color"], "var(--muted)")

    def test_remove_button_is_big_enough_to_press(self):
        x = rule(".msgr .mc-chip .mc-x")
        self.assertEqual(x["width"], "var(--hit-min)")
        self.assertEqual(x["height"], "var(--hit-min)")

    def test_no_undefined_colour_name(self):
        self.assertNotIn("var(--text)", CSS)   # tokens.css 에 없는 이름(글자색은 --ink)


if __name__ == "__main__":
    unittest.main()
