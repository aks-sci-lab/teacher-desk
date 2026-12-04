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


class PasteBodyWakeTests(unittest.TestCase):
    """본문 넣기 (0.6.134, 학교 PC 2026-12-04: 모니터가 꺼진 동안 본문 0자 → 30초 넘게 안 만졌으면 먼저 모니터를 깨우고,
    하나도 안 들어갔으면 깨운 뒤 한 번만 다시. 일부만 들어갔으면 다시 넣지 않음)."""

    def run_paste(self, reads, idle=0.0, body="내일 회의"):
        from types import SimpleNamespace
        from desk import coolwin
        log = []
        if callable(reads):   # 지금까지 한 일(log)에 따라 읽히는 본문
            read = lambda h, wait=0: reads(log)   # noqa: E731
        else:
            it = iter(reads)
            read = lambda h, wait=0: next(it, None)   # noqa: E731
        t = [0.0]
        fake_time = SimpleNamespace(monotonic=lambda: t[0], sleep=lambda s: t.__setitem__(0, t[0] + s))
        ui = coolwin.WinUI(profile=SimpleNamespace(body_class="Chrome_RenderWidgetHostHWND", ids={}))
        with contextlib.ExitStack() as st:
            p = lambda name, fn: st.enter_context(mock.patch.object(coolwin.winui, name, fn))   # noqa: E731
            p("children", lambda h: [11])
            p("class_name", lambda h: "Chrome_RenderWidgetHostHWND")
            p("is_visible", lambda h: True)
            p("idle_seconds", lambda: idle)
            p("wake_screen", lambda: log.append("wake"))
            p("web_focus", lambda h, wait=0: log.append("focus") or True)
            p("web_text", read)
            p("post_text", lambda h, text: log.append("type") or True)
            p("show_on_top", lambda h: None)
            st.enter_context(mock.patch.object(coolwin, "time", fake_time))
            try:
                return ui.paste_body(1, body), log
            except coolwin.SendError as e:
                return e, log

    def test_in_at_once_while_teacher_is_here(self):
        got, log = self.run_paste(["", "내일 회의"])
        self.assertIs(got, True)
        self.assertEqual(log, ["focus", "type"])   # 쓰는 중이면 모니터를 건드리지 않음

    def test_wakes_first_when_pc_was_left(self):
        got, log = self.run_paste(["", "내일 회의"], idle=90)
        self.assertIs(got, True)
        self.assertEqual(log, ["wake", "focus", "type"])

    def test_nothing_in_then_wake_and_once_more(self):
        got, log = self.run_paste(lambda log: "내일 회의" if log.count("type") == 2 else "")
        self.assertIs(got, True)
        self.assertEqual(log, ["focus", "type", "wake", "focus", "type"])

    def test_stops_after_one_more_try(self):
        got, log = self.run_paste([""] * 200)
        self.assertIn("모니터를 깨워 한 번 더", str(got))
        self.assertTrue(got.left_open)
        self.assertEqual(log.count("type"), 2)

    def test_part_in_is_not_typed_again(self):
        got, log = self.run_paste([""] + ["내일"] * 100)
        self.assertIn("다 들어가지 않아", str(got))
        self.assertEqual(log.count("type"), 1)   # 글이 겹치지 않게

    def test_reply_window_keeps_quoted_text(self):
        """[회신] 창은 원래 글이 미리 들어 있음 → 그 글은 그대로 두고 새 글이 들어갔는지만 봄."""
        quoted = "이하늘님이 보낸글 >> 자료 보냅니다"
        got, log = self.run_paste([quoted, "내일 회의" + quoted])
        self.assertIs(got, True)
        got, log = self.run_paste([quoted] * 200)
        self.assertEqual(log.count("type"), 2)


class ChipSplitTests(unittest.TestCase):
    """학교 PC(2026-12-04 저녁) 쓰기 창: 받는 사람 칩과 첨부한 파일 줄이 같은 모양(지우기 단추 8010)·같은 부모라
    받는 사람이 2명으로 세어져 [보내기] 전에 멈춤 → 본문 칸 위는 받는 사람, 아래는 첨부. 자리는 그날 읽은 값 그대로."""

    def run_ui(self, chips, body=True, lists=False):
        from types import SimpleNamespace
        from desk import coolcompose
        rects = {1: (443, 235, 1093, 635)}
        texts = {}
        kids = []
        if body:
            rects[50] = (444, 415, 1092, 540)
            kids.append(50)
        for k, (text, top) in enumerate(chips):
            h = 100 + k
            rects[h], texts[h] = (450, top, 660, top + 20), text
            kids.append(h)
        ui = coolcompose.ComposeUI(profile=SimpleNamespace(body_class="Chrome_RenderWidgetHostHWND",
                                                           ids={"chip_delete": 8010}))
        st = contextlib.ExitStack()
        p = lambda name, fn: st.enter_context(mock.patch.object(winui, name, fn))   # noqa: E731
        p("children", lambda h: list(kids))
        p("class_name", lambda h: "Chrome_RenderWidgetHostHWND" if h == 50 else ("SysListView32" if lists and h == 100 else "Afx:x"))
        p("is_visible", lambda h: True)
        p("item_direct", lambda h, cid: 9 if h in texts and cid == 8010 else None)
        p("text", lambda h: texts.get(h, ""))
        p("rect", lambda h: rects[h])
        p("list_rows", lambda h, columns=1, limit=100: [["목록에서 읽은.hwp"]])
        return ui, st

    def test_recipient_above_body_file_below(self):
        ui, st = self.run_ui([("(김가온)", 316), ("업무데스크_첨부시험.txt (1 KB)", 547)])
        with st:
            self.assertEqual(ui.recipients(1), ["(김가온)"])
            self.assertEqual(ui.attached_names(1), ["업무데스크_첨부시험.txt"])

    def test_two_people_two_files(self):
        ui, st = self.run_ui([("(김가온)", 316), ("(이하늘)", 316), ("회의록.hwp (24 KB)", 547), ("사진 1.jpg (1.2 MB)", 547)])
        with st:
            self.assertEqual(ui.recipients(1), ["(김가온)", "(이하늘)"])
            self.assertEqual(ui.attached_names(1), ["회의록.hwp", "사진 1.jpg"])

    def test_without_body_box_drops_file_like_chips(self):
        ui, st = self.run_ui([("(김가온)", 316), ("업무데스크_첨부시험.txt (1 KB)", 547)], body=False)
        with st:
            self.assertEqual(ui.recipients(1), ["(김가온)"])
            self.assertIsNone(ui.attached_names(1))   # 첨부는 못 읽음 → 예전처럼 알림만

    def test_list_view_still_wins(self):
        ui, st = self.run_ui([("(김가온)", 316)], lists=True)
        with st:
            self.assertEqual(ui.attached_names(1), ["목록에서 읽은.hwp"])

    def test_cut_long_name_counts(self):
        from desk import coolcompose
        self.assertTrue(coolcompose._has_file(["2026학년도 2학기 수행평가…"], "2026학년도 2학기 수행평가 계획서.hwp"))
        self.assertFalse(coolcompose._has_file(["2026학년도 1학기…"], "2026학년도 2학기 수행평가 계획서.hwp"))
        self.assertFalse(coolcompose._has_file(["a…"], "abc.hwp"))
