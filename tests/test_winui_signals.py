"""창을 앞으로 가져오지 않고 보내는 글자 신호 (0.6.110). 윈도우가 아니어도 도는 부분만."""
import contextlib
import unittest
from unittest import mock

from desk import winui, winweb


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


class WebFocusRetryTests(unittest.TestCase):
    """본문 커서 넣기(0.6.115, 학교 PC 두 번째 점검에서 '글 넣을 자리를 잡지 못함'): 거절되면 기다리는 동안 다시, 까닭을 남김."""

    def run_focus(self, hrs, doc=True, wait=1.0, root_children=1):
        calls = iter(hrs)

        class Doc:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def take_focus_hr(self):
                return next(calls)

            def child_count(self):
                return root_children

        with contextlib.ExitStack() as st:
            st.enter_context(mock.patch.object(winweb, "need_windows", lambda: None))
            st.enter_context(mock.patch.object(winweb, "_ComThread", contextlib.nullcontext))
            st.enter_context(mock.patch.object(winweb, "_acc_window", lambda h: Doc()))
            st.enter_context(mock.patch.object(winweb, "_find_editor", lambda root: Doc() if doc else None))
            st.enter_context(mock.patch.object(winweb.time, "sleep", lambda s: None))
            return winui.web_focus(1, wait=wait)

    def test_retries_until_accepted(self):
        self.assertTrue(self.run_focus([-2147467259, -2147467259, 0]))

    def test_reason_when_refused(self):
        self.assertFalse(self.run_focus([-2147467259] * 100000, wait=0.05))
        self.assertIn("거절", winweb.WEB_ERROR)

    def test_reason_when_no_document(self):
        self.assertFalse(self.run_focus([], doc=False, wait=0.05))
        self.assertEqual(winweb.WEB_ERROR, "본문 문서를 찾지 못함")

    def test_empty_document_means_accessibility_off(self):
        """학교 PC 점검 7~9번: 쿨메신저를 접근성 옵션 없이 켜면 크롬이 빈 문서(자식 0)만 줌 → 따로 알아봄 (0.6.125)."""
        self.assertFalse(self.run_focus([], doc=False, wait=0.05, root_children=0))
        self.assertEqual(winweb.WEB_ERROR, winweb.EMPTY_ERROR)

    def test_real_accessible_has_what_web_focus_uses(self):
        """리눅스 시험은 가짜 문서를 쓰므로, 진짜 _Acc 에 web_focus·paste 가 부르는 이름이 다 있는지만 확인 (0.6.125 정리 때 빠뜨릴 뻔함)."""
        for name in ("take_focus_hr", "take_focus", "child_count", "children", "role", "close"):
            self.assertTrue(callable(getattr(winweb._Acc, name, None)), name)


if __name__ == "__main__":
    unittest.main()
