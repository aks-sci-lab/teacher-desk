"""0.6.179 선생님 "여전히 느려 쿨메신저 창도 앞으로 표시되고": 이 앱이 연 쿨메신저 쓰기 창을 화면 밖에서 채우기.
진짜 창 대신 winui 함수를 가짜로 바꿔 옮기는 차례만 시험 (화면 밖에서 본문이 들어가는지는 학교 PC 확인)."""

import contextlib
import unittest
from types import SimpleNamespace
from unittest import mock

from desk import coolcompose, coolwin, winui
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
        self.assertEqual(self.moves[0], ("옮김", 4, -9000, -9000))
        self.assertEqual(self.moves[1], ("입력 돌려줌", 77, 4))
        self.assertEqual(order[-1][2], 2)   # 마지막 쉼(그리기 기다림)은 옮긴 뒤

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


if __name__ == "__main__":
    unittest.main()
