"""창을 앞으로 가져오지 않고 보내는 글자 신호 (0.6.110). 윈도우가 아니어도 도는 부분만."""
import unittest

from desk import winui


class KeyMessageTests(unittest.TestCase):
    def test_korean_and_newline(self):
        msgs = winui.key_messages("가A\n나")
        self.assertEqual([m for m, _, _ in msgs],
                         [winui.WM_CHAR, winui.WM_CHAR, winui.WM_KEYDOWN, winui.WM_KEYUP, winui.WM_CHAR])
        self.assertEqual(msgs[0][1], ord("가"))
        self.assertEqual(msgs[2][1], winui.VK_RETURN)
        self.assertEqual(msgs[-1][1], ord("나"))

    def test_crlf_and_cr_are_one_enter(self):
        for text in ("a\r\nb", "a\rb", "a\nb"):
            kinds = [m for m, _, _ in winui.key_messages(text)]
            self.assertEqual(kinds.count(winui.WM_KEYDOWN), 1, text)
            self.assertNotIn(ord("\r"), [w for m, w, _ in winui.key_messages(text) if m == winui.WM_CHAR])

    def test_tab_becomes_spaces(self):
        msgs = winui.key_messages("\t")
        self.assertEqual([w for _, w, _ in msgs], [ord(" ")] * 4)

    def test_emoji_is_two_halves(self):
        msgs = winui.key_messages("😀")
        self.assertEqual([w for _, w, _ in msgs], [0xD83D, 0xDE00])

    def test_empty(self):
        self.assertEqual(winui.key_messages(""), [])
        self.assertEqual(winui.key_messages(None), [])

    def test_lparam_packs_client_point(self):
        self.assertEqual(winui._lparam(5, 3), (3 << 16) | 5)


if __name__ == "__main__":
    unittest.main()
