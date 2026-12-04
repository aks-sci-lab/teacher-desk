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

    def run_focus(self, hrs, doc=True, wait=1.0, ia2=0, doc_after_ia2=False):
        calls = iter(hrs)
        self.asked = 0
        test = self

        class Doc:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def take_focus_hr(self):
                return next(calls)

            def close(self):
                pass

            def ask_ia2(self):
                test.asked += 1
                if isinstance(ia2, Exception):
                    raise ia2
                return ia2

        def find(root):
            return Doc() if doc or (doc_after_ia2 and self.asked) else None

        with contextlib.ExitStack() as st:
            st.enter_context(mock.patch.object(winweb, "need_windows", lambda: None))
            st.enter_context(mock.patch.object(winweb, "_ComThread", contextlib.nullcontext))
            st.enter_context(mock.patch.object(winweb, "_acc_window", lambda h: Doc()))
            st.enter_context(mock.patch.object(winweb, "_find_editor", find))
            st.enter_context(mock.patch.object(winweb, "_host_windows", lambda h: [11, 12]))
            st.enter_context(mock.patch.object(winweb, "class_name", lambda h: f"창{h}"))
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

    def test_asks_chrome_for_ia2_once_when_document_empty(self):
        """학교 PC 7차 점검: 크롬이 빈 문서(자식 0)만 줌 → IAccessible2 를 한 번만 찾아 본문 나무를 켜게 함."""
        self.assertFalse(self.run_focus([], doc=False, wait=0.05))
        self.assertEqual(self.asked, 1)
        self.assertEqual(winweb.WEB_IA2, "됨")
        # 8차 점검 뒤: 본문 칸 위의 쿨메신저 창들에도 '접근성 묻기' 신호 (CEF 는 앱이 켜야 함)
        self.assertEqual(winweb.WEB_WAKE, "창11 > 창12")

    def test_body_found_after_ia2(self):
        self.assertTrue(self.run_focus([0], doc=False, doc_after_ia2=True))
        self.assertEqual(self.asked, 1)

    def test_no_ia2_when_body_found(self):
        self.assertTrue(self.run_focus([0]))
        self.assertEqual(self.asked, 0)
        self.assertEqual(winweb.WEB_IA2, "안 함")
        self.assertEqual(winweb.WEB_WAKE, "")

    def test_ia2_failure_is_recorded_and_harmless(self):
        self.assertFalse(self.run_focus([], doc=False, wait=0.05, ia2=OSError("깨짐")))
        self.assertEqual(winweb.WEB_IA2, "오류 OSError")
        self.assertFalse(self.run_focus([], doc=False, wait=0.05, ia2=None))
        self.assertEqual(winweb.WEB_IA2, "제공자 없음")
        self.assertFalse(self.run_focus([], doc=False, wait=0.05, ia2=-2147467262))
        self.assertEqual(winweb.WEB_IA2, "hr=0x80004002")


class HostWindowsTests(unittest.TestCase):
    """접근성 묻기를 보낼 창: 본문 칸의 부모를 따라 쪽지 창까지 + 쪽지 창의 주인 (돌고 돌지 않게)."""

    def chain(self, parents, owners):
        user32 = mock.Mock()
        user32.GetParent.side_effect = lambda h: parents.get(h)
        with mock.patch.object(winui, "user32", user32, create=True), \
                mock.patch.object(winweb, "owner", lambda h: owners.get(h)):
            return winweb._host_windows(1)

    def test_parents_then_owner(self):
        self.assertEqual(self.chain({1: 2, 2: 3}, {3: 9}), [2, 3, 9])

    def test_no_loop(self):
        self.assertEqual(self.chain({1: 2, 2: 3, 3: 2}, {}), [2, 3])

    def test_no_parent(self):
        self.assertEqual(self.chain({}, {}), [])


if __name__ == "__main__":
    unittest.main()
