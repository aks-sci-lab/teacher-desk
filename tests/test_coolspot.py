"""선생님 2026-12-22 "화면을 다른곳으로 보내도 다른 모니터에 출력되", "2번 모니터에서 잠깐 번쩍여",
"첨부파일을 보낼때는 보내는 시간이 좀 지연되는거 같아".

1. 닫기 직전의 쿨메신저 창(쓰기 창·파일 고르는 창·메시지관리함)을 선생님이 쓰던 창 뒤 가려지는 자리로 (desk/coolspot.py)
2. 파일을 여러 개 붙일 때 파일마다 꼬박 1초씩 기다리지 않음 (coolcompose.ComposeUI.attach_file)

진짜 창 대신 winui 함수를 가짜로 바꿔 옮기는 자리·기다린 시간만 시험 (실제 모니터 두 대에서 안 보이는지는 학교 PC 확인)."""

import contextlib
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from desk import coolcompose, coolfetch, coolspot, coolwin, winui
from tests.test_coolcompose import GAON, FakeComposeUI

BROWSER, DIALOG, COMPOSE, FILE_DLG, MANAGER = 77, 78, 4, 60, 9   # 선생님 창(1번 모니터에 최대화)·그 위 작은 창, 쿨메신저 창들
RECTS = {
    BROWSER: (-8, -8, 1928, 1048),           # 1번 모니터(1920x1080)에 최대화한 창
    DIALOG: (700, 400, 1100, 600),           # 그 창이 띄운 작은 대화상자
    COMPOSE: (-9000, -9000, -8200, -8400),   # 화면 밖에 둔 쓰기 창 (800x600)
    FILE_DLG: (-9000, -9000, -8060, -8400),  # 화면 밖에 둔 파일 고르는 창 (940x600)
    MANAGER: (-9000, -9000, -7900, -8250),   # 화면 밖에 둔 메시지관리함 (1100x750)
}
SECOND = (2400, 200)   # 2번 모니터(1번 오른쪽) 위의 제자리


class Screen:
    """가짜 화면: 창 자리(RECTS)·앞 창·쿨메신저 창 목록. winui 함수를 바꿔 끼우고 옮긴 기록을 moves 에 남김."""

    def __init__(self, case, fg=BROWSER, cool=(COMPOSE, FILE_DLG, MANAGER), owners=None, covers=None):
        self.moves, self.fg, self.cool, self.rects = [], fg, list(cool), dict(RECTS)
        owners = owners or {}
        st = contextlib.ExitStack()
        case.addCleanup(st.close)
        p = lambda name, fn: st.enter_context(mock.patch.object(winui, name, fn, create=True))   # noqa: E731
        p("IS_WINDOWS", True)
        p("rect", lambda h: self.rects[h])
        p("foreground", lambda: self.fg)
        p("top_windows", lambda exe, visible_only=True: list(self.cool))
        p("owner", lambda h: owners.get(h))
        p("off_screen_spot", lambda h: (-9000, -9000))
        p("move_to", lambda h, x, y: self.moves.append(("옮김", h, x, y)) or True)
        p("move_behind", lambda h, x, y: self.moves.append(("뒤로", h, x, y)) or True)
        p("show_on_top", lambda h: self.moves.append(("위로", h)))
        p("give_focus_back", lambda h, away: True)
        p("pin_top", lambda h: True)
        p("unpin_top", lambda h: True)
        p("user32", SimpleNamespace(GetSystemMetrics=lambda n: 2 if n == coolspot.SM_CMONITORS else 0))
        ok = (BROWSER, DIALOG) if covers is None else covers
        st.enter_context(mock.patch.object(coolspot, "can_cover", lambda h: h in ok))
        coolwin.HIDE_COMPOSE["on"] = True
        case.addCleanup(coolwin.HIDE_COMPOSE.__setitem__, "on", True)


def win_ui():
    return coolwin.WinUI(profile=SimpleNamespace(body_class="Chrome_RenderWidgetHostHWND", ids={"send": 3249, "close": 1440}))


class InsideTests(unittest.TestCase):
    def test_home_already_inside_stays(self):
        self.assertEqual(coolspot.inside(RECTS[BROWSER], (800, 600), (300, 200)), (300, 200))

    def test_other_monitor_comes_to_nearest_edge(self):
        # 오른쪽 모니터의 제자리 → 선생님 창 오른쪽 끝 안쪽(여백 24), 높이는 그대로
        self.assertEqual(coolspot.inside(RECTS[BROWSER], (800, 600), SECOND), (1928 - 24 - 800, 200))
        # 왼쪽 위 모니터의 제자리 → 왼쪽 위 끝 안쪽
        self.assertEqual(coolspot.inside(RECTS[BROWSER], (800, 600), (-1500, -900)), (-8 + 24, -8 + 24))

    def test_too_small_to_hide(self):
        self.assertIsNone(coolspot.inside(RECTS[DIALOG], (800, 600), SECOND))
        self.assertIsNone(coolspot.inside((0, 0, 848, 2000), (801, 600), SECOND))   # 여백까지 치면 1px 모자람
        self.assertEqual(coolspot.inside((0, 0, 848, 2000), (800, 600), SECOND), (24, 200))


class CanCoverTests(unittest.TestCase):
    def check(self, visible=True, kind="Chrome_WidgetWin_1", iconic=0, ex=0x100, window=True):
        fake = SimpleNamespace(IsIconic=lambda h: iconic, GetWindowLongW=lambda h, i: ex)
        with mock.patch.object(winui, "user32", fake, create=True), \
                mock.patch.object(winui, "is_window", lambda h: window, create=True), \
                mock.patch.object(winui, "is_visible", lambda h: visible, create=True), \
                mock.patch.object(winui, "class_name", lambda h: kind, create=True):
            return coolspot.can_cover(BROWSER)

    def test_plain_visible_window_covers(self):
        self.assertTrue(self.check())

    def test_windows_that_cannot_hide_anything(self):
        self.assertFalse(coolspot.can_cover(None))
        self.assertFalse(self.check(window=False))              # 그 사이 닫힌 창
        self.assertFalse(self.check(visible=False))
        self.assertFalse(self.check(iconic=1))                  # 작게 접은 창
        self.assertFalse(self.check(kind="Progman"))            # 바탕 화면
        self.assertFalse(self.check(kind="Shell_TrayWnd"))      # 작업 표시줄
        self.assertFalse(self.check(ex=0x100 | coolspot.WS_EX_LAYERED))       # 비쳐 보일 수 있는 창 (화면에 그리는 도구 등)
        self.assertFalse(self.check(ex=0x100 | coolspot.WS_EX_TRANSPARENT))


class WorkWindowTests(unittest.TestCase):
    def test_foreground_then_before_focus(self):
        Screen(self, fg=DIALOG, owners={DIALOG: BROWSER})
        ui = win_ui()
        self.assertEqual(ui.work_windows(), [DIALOG, BROWSER])   # 작은 대화상자를 쓰는 중이면 그 주인(큰 창)도 후보
        ui.focus_before = 55
        with mock.patch.object(coolspot, "can_cover", lambda h: h in (BROWSER, 55)):
            self.assertEqual(ui.work_windows(), [BROWSER, 55])    # 가려 주지 못하는 창은 빼고 주인으로

    def test_cool_windows_are_never_cover(self):
        Screen(self, fg=COMPOSE)   # 쿨메신저 창이 앞 창 (입력 자리를 가져간 순간)
        ui = win_ui()
        self.assertEqual(ui.work_windows(), [])
        ui.focus_before = BROWSER   # 쪽지를 열기 전에 쓰던 창
        self.assertEqual(ui.work_windows(), [BROWSER])


class LeaveSpotTests(unittest.TestCase):
    def setUp(self):
        self.screen = Screen(self)
        self.ui = win_ui()
        self.ui.spot_notes = []

    def test_home_on_other_monitor_goes_behind_teachers_window(self):
        self.assertEqual(self.ui.leave_spot(COMPOSE, SECOND, "쓰기 창"), (1104, 200))
        self.assertEqual(self.ui.spot_notes, ["쓰기 창 뒤로"])

    def test_home_already_covered_is_kept(self):
        """모니터 하나에서 큰 창을 쓰는 보통 때: 예전과 똑같이 제자리."""
        self.assertEqual(self.ui.leave_spot(COMPOSE, (300, 200), "쓰기 창"), (300, 200))
        self.assertEqual(self.ui.spot_notes, ["쓰기 창 가려짐"])

    def test_small_dialog_in_front_uses_its_owner(self):
        self.screen.fg = DIALOG
        with mock.patch.object(winui, "owner", lambda h: {DIALOG: BROWSER}.get(h)):
            self.assertEqual(self.ui.leave_spot(COMPOSE, SECOND), (1104, 200))

    def test_home_wins_when_any_candidate_already_covers_it(self):
        """앞 창(작은 창) 안으로 옮길 수도 있지만, 쓰던 큰 창이 제자리를 이미 가리면 옮기지 않음."""
        self.screen.rects[DIALOG] = (0, 0, 1000, 800)
        self.screen.fg = DIALOG
        self.ui.focus_before = BROWSER
        self.assertEqual(self.ui.leave_spot(COMPOSE, (1000, 300)), (1000, 300))

    def test_nothing_to_hide_behind_keeps_home(self):
        self.screen.fg = DIALOG   # 작은 창뿐 (주인 없음) → 다 가릴 수 없음
        self.assertEqual(self.ui.leave_spot(COMPOSE, SECOND, "쓰기 창"), SECOND)
        self.screen.fg = None     # 앞 창을 모름
        self.assertEqual(self.ui.leave_spot(COMPOSE, SECOND, "쓰기 창"), SECOND)
        # 기록에는 까닭도 (학교 PC 기록만 보고 알 수 있게)
        self.assertEqual(self.ui.spot_notes, ["쓰기 창 그대로(쓰던 창이 작음)", "쓰기 창 그대로(쓰던 창 모름)"])

    def test_any_error_keeps_home(self):
        with mock.patch.object(winui, "rect", mock.Mock(side_effect=OSError("창이 닫힘"))):
            self.assertEqual(self.ui.leave_spot(COMPOSE, SECOND), SECOND)
        self.assertEqual(self.ui.spot_notes, ["창 그대로(창을 못 읽음)"])

    def test_summary_for_log_has_no_content(self):
        self.ui.spot_notes = ["파일 창 뒤로", "파일 창 가려짐", "파일 창 가려짐", "쓰기 창 가려짐"]
        self.assertEqual(self.ui.spot_summary(), "창 자리(모니터 2대) 파일 창 뒤로·파일 창 가려짐 ×2·쓰기 창 가려짐")
        self.ui.spot_notes = []
        self.assertEqual(self.ui.spot_summary(), "")
        self.assertEqual(win_ui().spot_summary(), "")   # 쪽지 채우기 밖(읽음 맞추기 등)에서는 적지 않음


class ComposeLeavesBehindTests(unittest.TestCase):
    def setUp(self):
        self.screen = Screen(self)
        self.ui = win_ui()
        self.screen.rects[COMPOSE] = (2400, 200, 3200, 800)   # 2번 모니터에 뜸
        self.assertTrue(self.ui.hide_compose(COMPOSE))
        self.screen.rects[COMPOSE] = RECTS[COMPOSE]           # 화면 밖으로 옮겨짐
        self.screen.moves.clear()

    def test_send_puts_window_behind_teachers_window_first(self):
        pressed = []
        self.ui._press = lambda w, cid: pressed.append(list(self.screen.moves)) or True
        self.ui._wait_gone = lambda w, s: True
        self.assertTrue(self.ui.press_send(COMPOSE))
        self.assertEqual(pressed[0], [("뒤로", COMPOSE, 1104, 200)])   # [보내기] 전에, 2번 모니터 제자리(2400)가 아니라 쓰던 창 뒤

    def test_send_that_does_not_close_shows_window_at_home(self):
        """[보내기]를 눌렀는데 창이 안 닫히면(선생님이 확인할 창) 쓰던 창 뒤에 숨겨 두지 않고 제자리에 보이게."""
        self.ui._press = lambda w, cid: True
        self.ui._wait_gone = lambda w, s: False
        self.assertFalse(self.ui.press_send(COMPOSE))
        self.assertEqual(self.screen.moves, [("뒤로", COMPOSE, 1104, 200)])
        self.assertTrue(self.ui.restore_compose(COMPOSE))        # fill 이 멈춘 창을 보여 줄 때
        self.assertEqual(self.screen.moves[1:], [("옮김", COMPOSE, 2400, 200), ("위로", COMPOSE)])
        self.assertFalse(self.ui.restore_compose(COMPOSE))       # 한 번만

    def test_closing_twice_still_shows_window_at_home(self):
        """닫기를 두 번 해 보고도 안 닫힌 창(자동으로 한 번 더 하기 전 등)도 제자리를 잊지 않고 선생님께 보여 줌."""
        self.assertTrue(self.ui.restore_compose(COMPOSE, behind=True, leaving=True))
        self.assertTrue(self.ui.restore_compose(COMPOSE, behind=True, leaving=True))
        self.assertEqual(self.screen.moves, [("뒤로", COMPOSE, 1104, 200)] * 2)
        self.assertTrue(self.ui.restore_compose(COMPOSE))
        self.assertEqual(self.screen.moves[2:], [("옮김", COMPOSE, 2400, 200), ("위로", COMPOSE)])

    def test_sent_window_is_not_moved_again(self):
        self.ui._press = lambda w, cid: True
        self.ui._wait_gone = lambda w, s: True
        self.assertTrue(self.ui.press_send(COMPOSE))
        self.assertFalse(self.ui.restore_compose(COMPOSE, behind=True))   # 다른 창 뒤로 되돌리기는 다시 하지 않음
        self.assertEqual(len(self.screen.moves), 1)

    def test_close_puts_window_behind_teachers_window_first(self):
        self.ui.is_compose = lambda c: True
        self.ui.compose_busy = lambda c: False
        self.ui._press = lambda w, cid: True
        with mock.patch.object(winui, "is_window", lambda h: False, create=True):
            self.assertTrue(self.ui.close_compose(COMPOSE))
        self.assertEqual(self.screen.moves, [("뒤로", COMPOSE, 1104, 200)])

    def test_typing_fallback_still_goes_home(self):
        """화면 밖에서 본문이 안 들어가 제자리에서 다시 넣을 때는 진짜 제자리 (가려진 창은 본문 칸이 안 잡힐 수 있음)."""
        self.assertTrue(self.ui.restore_compose(COMPOSE, behind=True))
        self.assertEqual(self.screen.moves, [("뒤로", COMPOSE, 2400, 200)])

    def test_window_shown_to_teacher_goes_home_on_top(self):
        self.assertTrue(self.ui.restore_compose(COMPOSE))
        self.assertEqual(self.screen.moves, [("옮김", COMPOSE, 2400, 200), ("위로", COMPOSE)])

    def test_single_monitor_big_window_is_unchanged(self):
        ui = win_ui()
        self.screen.rects[COMPOSE] = (300, 200, 1100, 800)
        ui.hide_compose(COMPOSE)
        self.screen.rects[COMPOSE] = RECTS[COMPOSE]
        self.screen.moves.clear()
        ui.restore_compose(COMPOSE, behind=True, leaving=True)
        self.assertEqual(self.screen.moves, [("뒤로", COMPOSE, 300, 200)])


class ManagerLeavesBehindTests(unittest.TestCase):
    def setUp(self):
        self.screen = Screen(self)
        self.ui = coolfetch.WinAttachUI(profile=SimpleNamespace(ids={"list": 3195}))
        self.screen.rects[MANAGER] = (2100, 100, 3200, 850)
        self.ui.hide_manager(MANAGER)
        self.screen.rects[MANAGER] = RECTS[MANAGER]
        self.screen.moves.clear()

    def test_close_goes_behind_teachers_window(self):
        self.ui._wait_gone = lambda w, s: True
        with mock.patch.object(winui, "close_window", lambda h: self.screen.moves.append(("닫기", h)) or True, create=True):
            self.assertTrue(self.ui.close_manager(MANAGER))
        self.assertEqual(self.screen.moves, [("뒤로", MANAGER, 1928 - 24 - 1100, 100), ("닫기", MANAGER)])

    def test_close_that_fails_leaves_window_at_home(self):
        """닫히지 않은 관리함은 쓰던 창 뒤에 숨겨 두지 않고 예전처럼 제자리(다른 창들 뒤)에 — 선생님이 찾아 닫을 수 있게."""
        self.ui._wait_gone = lambda w, s: False
        with mock.patch.object(winui, "close_window", lambda h: True, create=True):
            self.assertFalse(self.ui.close_manager(MANAGER))
        self.assertEqual(self.screen.moves, [("뒤로", MANAGER, 1928 - 24 - 1100, 100), ("뒤로", MANAGER, 2100, 100)])

    def test_show_to_teacher_goes_home(self):
        self.ui.restore_manager(MANAGER)
        self.assertEqual(self.screen.moves, [("옮김", MANAGER, 2100, 100)])


class Clock:
    """가짜 시계: sleep 한 만큼만 시간이 감."""

    def __init__(self):
        self.now = 0.0

    def monotonic(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds


class AttachTests(unittest.TestCase):
    """파일 고르는 창 60 이 [파일첨부] 뒤에 뜨고 [열기] 뒤에 닫힘. 첨부 줄은 닫힌 뒤 chip_after 초에 하나 늚."""

    def setUp(self):
        self.screen = Screen(self, cool=(COMPOSE,))
        self.clock = Clock()
        self.ui = coolcompose.ComposeUI(profile=SimpleNamespace(extra={"attach": 7}, ids={"send": 3249}))
        self.ui.focus_before = BROWSER
        self.pressed, self.chips, self.closed_at, self.chip_after = [], [], None, 0.05
        self.ui._press_extra = self.press_attach
        self.ui._file_box = lambda dlg: 61 if dlg == FILE_DLG else None
        self.ui._wait_gone = lambda w, s: True
        self.ui.attached_names = self.names
        self.ui.attached_names_all = self.names
        st = contextlib.ExitStack()
        self.addCleanup(st.close)
        p = lambda name, fn: st.enter_context(mock.patch.object(winui, name, fn, create=True))   # noqa: E731
        p("class_name", lambda h: "#32770" if h in (FILE_DLG, 70, 71) else "CoolCompose")
        p("set_text", lambda h, v: True)
        p("item", lambda w, cid: cid)
        p("post_button", self.post_button)
        st.enter_context(mock.patch.object(coolcompose, "time", self.clock))
        self.screen.rects[FILE_DLG] = (2300, 150, 3240, 750)   # 2번 모니터에 뜸

    def press_attach(self, window, name, left_open=False):
        self.pressed.append(name)
        self.screen.cool.append(FILE_DLG)
        return True

    def post_button(self, window, button):
        if window == FILE_DLG and button == coolcompose.IDOK:   # [열기] → 창이 닫히고 조금 뒤 첨부 줄이 늚
            self.screen.cool.remove(FILE_DLG)
            self.closed_at = self.clock.now
            self.chips.append("계획서.hwp")
        return True

    def names(self, compose):
        shown = len(self.chips) if self.closed_at is None or self.clock.now >= self.closed_at + self.chip_after else len(self.chips) - 1
        return self.chips[:shown]

    def attach(self):
        self.closed_at = None
        self.assertTrue(self.ui.attach_file(COMPOSE, "C:/보낼 파일/계획서.hwp"))
        return self.clock.now - self.closed_at   # [열기] 뒤 기다린 시간

    def test_file_dialog_leaves_behind_teachers_window(self):
        self.attach()
        self.assertIn(("옮김", FILE_DLG, -9000, -9000), self.screen.moves)
        # [열기] 직전: 2번 모니터 제자리(2300)가 아니라 쓰던 창 뒤 (940x600 창 → 오른쪽 끝 1928-24-940)
        self.assertEqual(self.screen.moves[-1], ("뒤로", FILE_DLG, 964, 150))

    def test_more_files_do_not_wait_the_full_second(self):
        self.ui.attach_more = True
        waited = self.attach()
        self.assertLess(waited, 0.35)                     # 첨부 줄이 는 것을 보고 한 번만 더 본 뒤 넘어감
        self.assertGreaterEqual(waited, 0.19)             # 그래도 한 번(0.1초)은 더 봄
        self.chip_after = 0.45                            # 줄이 늦게 그려지면 그때까지는 기다림
        self.assertGreaterEqual(self.attach(), 0.5)

    def test_last_file_waits_as_before(self):
        self.assertFalse(self.ui.attach_more)
        self.assertGreaterEqual(self.attach(), coolcompose.NOTICE_WAIT - 0.01)

    def test_unreadable_chips_wait_as_before(self):
        self.ui.attach_more = True
        self.ui.attached_names = lambda c: None
        self.ui.attached_names_all = mock.Mock(side_effect=OSError("못 읽음"))
        self.assertGreaterEqual(self.attach(), coolcompose.NOTICE_WAIT - 0.01)

    def test_notice_window_still_stops(self):
        self.ui.attach_more = True
        real = self.post_button

        def with_notice(window, button):
            real(window, button)
            self.screen.cool.append(70)   # 쿨메신저 안내 창 (크기 제한 등)
            return True
        with mock.patch.object(winui, "post_button", with_notice):
            with self.assertRaises(coolwin.SendError) as e:
                self.ui.attach_file(COMPOSE, "C:/보낼 파일/큰 파일.zip")
        self.assertEqual(str(e.exception), coolcompose.NOTICE_TEXT)
        self.assertTrue(e.exception.left_open)

    def test_late_notice_stops_before_next_file(self):
        """앞 파일을 넣고 넘어간 뒤 늦게 뜬 안내 창 → 다음 파일의 [파일첨부]를 누르지 않고 멈춤."""
        self.ui.attach_more = True
        self.attach()
        self.screen.cool.append(71)
        with self.assertRaises(coolwin.SendError) as e:
            self.ui.attach_file(COMPOSE, "C:/보낼 파일/둘째.hwp")
        self.assertEqual(str(e.exception), coolcompose.NOTICE_TEXT)
        self.assertEqual(self.pressed, ["attach"])   # 둘째 파일은 누르지 않음

    def test_windows_open_before_attaching_are_not_notices(self):
        self.screen.cool.append(70)   # 첨부를 넣기 전부터 떠 있던 쿨메신저 창 (새 쪽지 알림 등)
        self.ui.attach_more = True
        self.attach()
        self.attach()
        self.assertEqual(self.pressed, ["attach", "attach"])


class FillTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def files(self, n):
        out = []
        for i in range(1, n + 1):
            f = Path(self.tmp.name) / f"안내 자료 {i}.hwp"
            f.write_bytes(b"hwp")
            out.append(f)
        return out

    def test_only_last_file_waits_fully(self):
        ui = FakeComposeUI()
        seen, real = [], ui.attach_file
        ui.attach_file = lambda c, p: seen.append(ui.attach_more) or real(c, p)
        got = coolcompose.fill(coolcompose.Draft(people=[GAON], title="자료", body="보내 드립니다", files=self.files(3)),
                               ui=ui, send=True, full=True)
        self.assertTrue(got["sent"])
        self.assertEqual(seen, [True, True, False])

    def test_log_says_where_windows_went_without_content(self):
        logs = []
        ui = FakeComposeUI()
        ui.spot_summary = lambda: "창 자리(모니터 2대) 쓰기 창 뒤로" if ui.spot_notes == [] else "기록 안 비움"
        got = coolcompose.fill(coolcompose.Draft(people=[GAON], title="회의", body="내용"), ui=ui, send=True,
                               log=lambda t, level="info": logs.append(t))
        self.assertTrue(got["sent"])
        self.assertTrue(logs[-1].endswith("창 자리(모니터 2대) 쓰기 창 뒤로)"))
        for word in ("김가온", "회의", "내용"):
            self.assertNotIn(word, logs[-1])


if __name__ == "__main__":
    unittest.main()
