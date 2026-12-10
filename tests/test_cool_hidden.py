"""0.6.179 선생님 "여전히 느려 쿨메신저 창도 앞으로 표시되고": 이 앱이 연 쿨메신저 쓰기 창을 화면 밖에서 채우기.
진짜 창 대신 winui 함수를 가짜로 바꿔 옮기는 차례만 시험 (화면 밖에서 본문이 들어가는지는 학교 PC 확인)."""

import contextlib
import unittest
from types import SimpleNamespace
from unittest import mock

from desk import coolcompose, coolsend, coolwin, winui
from tests.test_coolcompose import GAON, FakeComposeUI


class HiddenComposeTests(unittest.TestCase):
    def setUp(self):
        self.moves = []
        self.ui = coolwin.WinUI(profile=SimpleNamespace(body_class="Chrome_RenderWidgetHostHWND", ids={"send": 3249, "tree": 3013}))
        coolwin.HIDE_COMPOSE["on"] = True
        self.addCleanup(coolwin.HIDE_COMPOSE.__setitem__, "on", True)
        st = contextlib.ExitStack()
        self.addCleanup(st.close)
        p = lambda name, fn: st.enter_context(mock.patch.object(winui, name, fn, create=True))   # noqa: E731
        p("rect", lambda h: (100, 50, 900, 650))
        p("off_screen_spot", lambda h: (-9000, -9000))
        p("move_to", lambda h, x, y: self.moves.append(("옮김", h, x, y)) or True)
        p("move_behind", lambda h, x, y: self.moves.append(("뒤로", h, x, y)) or True)
        p("show_on_top", lambda h: self.moves.append(("위로", h)))
        p("give_focus_back", lambda h, away: self.moves.append(("입력 돌려줌", h, away)) or True)
        p("top_windows", lambda exe, visible_only=True: [4])
        p("foreground", lambda: 77)
        p("IS_WINDOWS", True)
        p("pin_top", lambda h: self.moves.append(("맨 위로", h)) or True)
        p("unpin_top", lambda h: self.moves.append(("되돌림", h)) or True)

    def test_cover_pins_teachers_window_only(self):
        """선생님 "그 번쩍임도 싫어": 쓰던 창을 잠깐 맨 위로 올려 새 쿨메신저 창을 가리고, 끝나면(멈춰도) 되돌림."""
        with self.assertRaises(coolwin.SendError):
            with self.ui.cover() as pinned:
                self.assertEqual(pinned, 77)
                raise coolwin.SendError("멈춤")
        self.assertEqual(self.moves, [("맨 위로", 77), ("되돌림", 77)])
        self.moves.clear()
        with self.ui.cover(4) as pinned:      # 쓰던 창이 쿨메신저 창이면 건드리지 않음
            self.assertIsNone(pinned)
        coolwin.HIDE_COMPOSE["on"] = False    # 숨기기를 끈 동안에도
        with self.ui.cover() as pinned:
            self.assertIsNone(pinned)
        self.assertEqual(self.moves, [])

    def test_hide_then_restore_behind(self):
        self.assertTrue(self.ui.hide_compose(4, before_focus=77))
        self.assertEqual(self.moves, [("옮김", 4, -9000, -9000), ("입력 돌려줌", 77, 4)])
        self.assertTrue(self.ui.compose_hidden(4))
        self.assertTrue(self.ui.restore_compose(4, behind=True))
        self.assertEqual(self.moves[-1], ("뒤로", 4, 100, 50))   # 쿨메신저가 화면 밖 자리를 기억하지 않게, 다른 창 뒤로
        self.assertFalse(self.ui.restore_compose(4))           # 한 번만

    def test_second_hide_keeps_first_home(self):
        """열리자마자 숨긴 창을 fill 이 다시 숨겨도 제자리 기록(화면 안 자리)을 덮지 않음."""
        self.ui.hide_compose(4)
        with mock.patch.object(winui, "rect", lambda h: (-9000, -9000, -8200, -8400)):
            self.assertTrue(self.ui.hide_compose(4))
        self.ui.restore_compose(4, behind=True)
        self.assertEqual(self.moves[-1], ("뒤로", 4, 100, 50))

    def test_open_compose_hides_before_waiting(self):
        """선생님 "여전히 맨 앞으로 나왔다가 발송": 새 쓰기 창을 찾자마자(그리기 기다림 전에) 화면 밖으로."""
        order = []
        seen = iter([[], [], [4]])
        self.ui.compose_windows = lambda: next(seen, [4])
        self.ui.focus_before = 77
        with contextlib.ExitStack() as st:
            p = lambda name, fn: st.enter_context(mock.patch.object(winui, name, fn))   # noqa: E731
            p("item", lambda w, cid: 5)
            p("tree_item_point", lambda t, h: (1, 1))
            p("tree_hit_point", lambda t, pt, h: True)
            p("post_click", lambda *a, **k: True)
            st.enter_context(mock.patch.object(coolwin, "time", SimpleNamespace(
                monotonic=lambda: 0, sleep=lambda s: order.append(("쉼", s, len(self.moves))))))
            self.assertEqual(self.ui.open_compose(1, 9, "(김가온)"), 4)
        self.assertEqual(self.moves, [("맨 위로", 77), ("옮김", 4, -9000, -9000), ("입력 돌려줌", 77, 4), ("되돌림", 77)])
        self.assertEqual(order[-1][2], 4)   # 마지막 쉼(그리기 기다림)은 옮기고 되돌린 뒤

    def test_restore_for_teacher_shows_on_top(self):
        self.ui.hide_compose(4)
        self.ui.restore_compose(4)
        self.assertEqual(self.moves[-2:], [("옮김", 4, 100, 50), ("위로", 4)])

    def test_switched_off_does_not_move(self):
        coolwin.HIDE_COMPOSE["on"] = False
        self.assertFalse(self.ui.hide_compose(4))
        self.assertEqual(self.moves, [])

    def test_press_send_restores_behind_first(self):
        self.ui.hide_compose(4)
        pressed = []
        self.ui._press = lambda w, cid: pressed.append((w, list(self.moves))) or True
        self.ui._wait_gone = lambda w, s: True
        self.assertTrue(self.ui.press_send(4))
        self.assertEqual(pressed[0][1][-1], ("뒤로", 4, 100, 50))

    def test_body_focus_fails_off_screen_then_back_in_place(self):
        """화면 밖에서 본문 자리를 못 잡으면 제자리(뒤)로 옮겨 다시 하고, 앱을 다시 켤 때까지 숨기지 않음."""
        self.ui.hide_compose(4)
        focus, typed = [], []
        reads = iter(["", "내일 회의"])
        with contextlib.ExitStack() as st:
            p = lambda name, fn: st.enter_context(mock.patch.object(coolwin.winui, name, fn))   # noqa: E731
            p("web_focus", lambda h, wait=0: focus.append(wait) or len(focus) > 1)
            p("web_text", lambda h, wait=0: next(reads, "내일 회의"))
            p("post_text", lambda h, t: typed.append(t) or True)
            st.enter_context(mock.patch.object(coolwin, "time", SimpleNamespace(monotonic=lambda: 0, sleep=lambda s: None)))
            self.assertEqual(self.ui._type_body(4, 11, "내일 회의"), "ok")
        self.assertEqual(focus, [3.0, 6.0])
        self.assertIn(("뒤로", 4, 100, 50), self.moves)
        self.assertFalse(coolwin.HIDE_COMPOSE["on"])
        self.assertEqual(typed, ["내일 회의"])
        self.assertEqual([t.rsplit(" ", 1)[0] for t in self.ui.body_steps], ["화면 밖 자리 못 잡음", "자리", "신호", "확인"])


class FillHidesTests(unittest.TestCase):
    def test_fill_hides_and_logs_seconds_only(self):
        calls, logs = [], []
        ui = FakeComposeUI()
        ui.foreground = lambda: 77
        ui.hide_compose = lambda c, f=None: calls.append(("숨김", c, f)) or True
        ui.restore_compose = lambda c, behind=False: calls.append(("제자리", c)) or True
        paste = ui.paste_body
        ui.paste_body = lambda c, b: setattr(ui, "body_steps", ["자리 1.0", "신호 1.2", "확인 1.4"]) or paste(c, b)
        got = coolcompose.fill(coolcompose.Draft(people=[GAON], title="회의", body="내용"), ui=ui, send=True,
                               log=lambda t, level="info": logs.append(t))
        self.assertTrue(got["sent"])
        self.assertEqual(calls[0][2], 77)   # 쓰던 창에 입력 자리를 돌려줌
        self.assertIn("걸린 초", logs[-1])
        self.assertIn("(자리 1.0·신호 1.2·확인 1.4)", logs[-1])
        for word in ("김가온", "회의", "내용"):
            self.assertNotIn(word, logs[-1])

    def test_not_sending_shows_window_in_place(self):
        calls = []
        ui = FakeComposeUI()
        ui.hide_compose = lambda c, f=None: True
        ui.restore_compose = lambda c, behind=False: calls.append((c, behind)) or True
        got = coolcompose.fill(coolcompose.Draft(people=[GAON], title="t", body="b"), ui=ui, send=False)
        self.assertEqual(calls, [(got["window"], False)])   # 선생님이 보고 [보내기]를 누를 창


class RetryTests(unittest.TestCase):
    """선생님 12-09 "그때 움직이면 전송 실패해": 채우다 멈추면 창을 닫고 한 번만 처음부터 다시, [보내기] 뒤에는 다시 안 함."""

    def setUp(self):
        self.logs = []

    def log(self, text, level="info"):
        self.logs.append(text)

    def send(self, ui, **kw):
        return coolcompose.fill(coolcompose.Draft(people=[GAON], title="회의", body="내용", **kw), ui=ui, send=True,
                                full=True, log=self.log)

    def test_body_fails_once_then_sent(self):
        ui = FakeComposeUI()
        waits, tries = [], []
        ui.wait_quiet = lambda: waits.append(1)
        paste = ui.paste_body

        def flaky(compose, body):
            tries.append(compose)
            if len(tries) == 1:
                raise coolsend.SendError("쪽지 창의 본문 칸을 찾지 못해 보내지 않았습니다.", left_open=True)
            return paste(compose, body)
        ui.paste_body = flaky
        got = self.send(ui)
        self.assertTrue(got["sent"])
        self.assertEqual(len(tries), 2)
        self.assertNotEqual(tries[0], tries[1])       # 새 창에서 다시
        self.assertNotIn(tries[0], ui.open)            # 멈춘 창은 닫음 (앞으로 띄우지 않음)
        self.assertEqual(waits, [1])                   # 손이 멈출 때까지 한 번 기다림
        self.assertEqual(len(ui.sent), 1)              # 한 통만
        self.assertIn("한 번 더", self.logs[0])
        for word in ("김가온", "회의", "내용"):
            self.assertNotIn(word, self.logs[0])

    def test_fails_twice_leaves_window_for_teacher(self):
        ui = FakeComposeUI()
        ui.fail.add("body")
        shown = []
        ui.restore_compose = lambda c, behind=False: shown.append((c, behind)) or True
        with self.assertRaises(coolsend.SendError) as e:
            self.send(ui)
        self.assertTrue(e.exception.left_open)
        self.assertEqual(len([c for c in ui.calls if isinstance(c, tuple) and c[0] == "open"]), 2)
        self.assertEqual(len(ui.open), 1)              # 두 번째 창만 남겨 선생님께 보여 줌
        self.assertEqual(shown[-1], (ui.open[0], False))
        self.assertEqual(ui.sent, [])

    def test_never_again_after_send_pressed(self):
        ui = FakeComposeUI()
        ui.fail.add("send")
        with self.assertRaises(coolsend.SendError):
            self.send(ui)
        self.assertEqual(len([c for c in ui.calls if isinstance(c, tuple) and c[0] == "open"]), 1)

    def test_no_retry_when_accessibility_off_or_new_version(self):
        for make in (lambda: coolsend.A11yOff("꺼짐", left_open=True), lambda: coolsend.Mismatch("다름", left_open=True)):
            ui = FakeComposeUI()

            def stop(compose, body, make=make):
                raise make()
            ui.paste_body = stop
            with self.assertRaises(coolsend.SendError):
                self.send(ui)
            self.assertEqual(len([c for c in ui.calls if isinstance(c, tuple) and c[0] == "open"]), 1)


class BodyBoxAndDialogTests(unittest.TestCase):
    def test_body_box_waits_until_drawn(self):
        """학교 PC 12-09 14:36 '본문 칸을 찾지 못해': 창이 막 열려 본문 칸이 아직 없으면 조금 기다렸다 다시 찾음."""
        ui = coolwin.WinUI(profile=SimpleNamespace(body_class="Chrome_RenderWidgetHostHWND", ids={}))
        looks = iter([[], [], [31]])
        clock = iter(range(100))
        with contextlib.ExitStack() as st:
            p = lambda name, fn: st.enter_context(mock.patch.object(winui, name, fn))   # noqa: E731
            p("children", lambda w: next(looks, [31]))
            p("class_name", lambda h: "Chrome_RenderWidgetHostHWND")
            p("is_visible", lambda h: True)
            st.enter_context(mock.patch.object(coolwin, "time", SimpleNamespace(
                monotonic=lambda: next(clock) * 0.1, sleep=lambda s: None)))
            self.assertEqual(ui.body_box(4, wait=4.0), 31)
            looks = iter([])
            p("children", lambda w: [])
            self.assertIsNone(ui.body_box(4, wait=0.5))

    def test_file_dialog_goes_off_screen_and_comes_back_behind(self):
        """파일 고르는 창도 뜨자마자 화면 밖으로, 입력 자리는 쓰던 창에, [열기] 전에는 제자리(다른 창 뒤)로."""
        ui = coolcompose.ComposeUI(profile=SimpleNamespace(extra={"attach": 7}, ids={"send": 3249}))
        ui.focus_before = 77
        ui.foreground = lambda: 77
        ui._press_extra = lambda w, name, left_open=False: True
        ui._file_box = lambda dlg: 61
        ui._wait_gone = lambda w, s: True
        tops = iter([[4], [4], [4, 60]])
        moves = []
        coolwin.HIDE_COMPOSE["on"] = True
        with contextlib.ExitStack() as st:
            p = lambda name, fn: st.enter_context(mock.patch.object(winui, name, fn, create=True))   # noqa: E731
            p("top_windows", lambda exe, visible_only=True: next(tops, [4]))
            p("class_name", lambda h: "#32770")
            p("rect", lambda h: (300, 200, 900, 600))
            p("off_screen_spot", lambda h: (-9000, -9000))
            p("move_to", lambda h, x, y: moves.append(("옮김", h, x, y)) or True)
            p("move_behind", lambda h, x, y: moves.append(("뒤로", h, x, y)) or True)
            p("give_focus_back", lambda h, away: moves.append(("입력 돌려줌", h, away)) or True)
            p("set_text", lambda h, v: moves.append(("경로",)) or True)
            p("item", lambda w, cid: cid)
            p("post_button", lambda w, b: moves.append(("누름", b)) or True)
            p("pin_top", lambda h: moves.append(("맨 위로", h)) or True)
            p("unpin_top", lambda h: moves.append(("되돌림", h)) or True)
            st.enter_context(mock.patch.object(coolcompose, "time", SimpleNamespace(
                monotonic=iter(x * 0.01 for x in range(10000)).__next__, sleep=lambda s: None)))
            self.assertTrue(ui.attach_file(4, "C:/보낼 파일/계획서.hwp"))
        self.assertEqual(moves[:7], [("맨 위로", 77), ("옮김", 60, -9000, -9000), ("입력 돌려줌", 77, 60), ("되돌림", 77),
                                     ("경로",), ("뒤로", 60, 300, 200), ("누름", coolcompose.IDOK)])


if __name__ == "__main__":
    unittest.main()


class FocusGuardTests(unittest.TestCase):
    """12-10 원격 시험: 쪽지 채우는 동안 쿨메신저 쓰기·'열기' 창이 입력 자리를 가져감 → 지킴이가 곧바로 쓰던 창에 돌려줌."""

    def setUp(self):
        self.ui = coolwin.WinUI(profile=SimpleNamespace(body_class="Chrome_RenderWidgetHostHWND", ids={}))
        coolwin.HIDE_COMPOSE["on"] = True
        self.addCleanup(coolwin.HIDE_COMPOSE.__setitem__, "on", True)
        self.fg = [77]
        self.back = []
        st = contextlib.ExitStack()
        self.addCleanup(st.close)
        p = lambda name, fn: st.enter_context(mock.patch.object(winui, name, fn, create=True))   # noqa: E731
        p("IS_WINDOWS", True)
        p("top_windows", lambda exe, visible_only=True: [4, 5])   # 쿨메신저 창 4(쓰기)·5(열기)
        p("foreground", lambda: self.fg[0])
        p("give_focus_back", lambda h, away: self.back.append((h, away)) or self.fg.__setitem__(0, h) or True)
        st.enter_context(mock.patch.object(coolwin, "FOCUS_GUARD_POLL", 0.005))

    def wait_for(self, n):
        import time
        end = time.monotonic() + 2
        while len(self.back) < n and time.monotonic() < end:
            time.sleep(0.01)

    def test_gives_focus_back_from_cool_windows(self):
        stop = self.ui.guard_focus(77)
        try:
            self.fg[0] = 4
            self.wait_for(1)
            self.fg[0] = 5
            self.wait_for(2)
        finally:
            stop()
        self.assertEqual(self.back, [(77, 4), (77, 5)])
        self.assertEqual(self.ui.focus_returns, 2)

    def test_leaves_other_programs_alone(self):
        stop = self.ui.guard_focus(77)
        self.fg[0] = 900   # 선생님이 다른 프로그램으로 옮김 → 건드리지 않음
        import time
        time.sleep(0.05)
        stop()
        self.assertEqual(self.back, [])

    def test_no_guard_when_teacher_was_in_cool_or_hiding_off(self):
        self.assertIsNone(self.ui.guard_focus(4)())   # 쓰던 창이 쿨메신저 창
        coolwin.HIDE_COMPOSE["on"] = False
        self.assertIsNone(self.ui.guard_focus(77)())
        self.fg[0] = 4
        import time
        time.sleep(0.05)
        self.assertEqual(self.back, [])
