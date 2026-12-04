"""[🔄 쿨메신저 다시 켜기] (0.6.122 시험 도구 → 0.6.125 coolpower.restart_with_a11y): 쓰기 창이 있으면 손대지 않고,
꺼진 뒤에만 크롬 접근성 옵션을 붙여 켬. 쪽지 보내기와 겹치지 않음."""

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import cool_restart_a11y as tool  # noqa: E402
from desk import coolpower, coolsend  # noqa: E402

EXE = r"C:\Program Files (x86)\CoolMessenger Gentoo\CoolMessenger.exe"
SWITCH = ("--force-renderer-accessibility",)


class FakePower:
    def __init__(self, running=True, compose=False, closes=True, close_problem=None, exe=EXE):
        self.on, self.compose, self.closes, self.problem, self.exe = running, compose, closes, close_problem, exe
        self.calls = []

    def running(self):
        return [EXE] if self.on else []

    def registry_texts(self):
        return [f'"{self.exe}" /auto'] if self.exe else []

    def is_file(self, path):
        return bool(self.exe) and path == self.exe

    def compose_open(self):
        return self.compose

    def close(self):
        self.calls.append("close")
        if self.problem:
            return self.problem
        if self.closes:
            self.on = False
        return None

    def launch(self, exe, *args):
        self.calls.append(("launch", exe, args))
        self.on = True


class FakeUI:
    def __init__(self, ready_after=0):
        self.left = ready_after

    def main_window(self):
        if self.left > 0:
            self.left -= 1
            raise coolsend.SendError("아직")
        return 1


def restart(power, ui=None, **kw):
    return coolpower.restart_with_a11y(power=power, ui=ui or FakeUI(), sleep=lambda s: None,
                                       wait_off=kw.get("wait_off", 0.05), wait_on=kw.get("wait_on", 0.05))


class RestartTests(unittest.TestCase):
    def test_restarts_with_switch(self):
        power = FakePower()
        ok, message = restart(power, FakeUI(ready_after=3), wait_on=5)
        self.assertTrue(ok, message)
        self.assertEqual(power.calls, ["close", ("launch", EXE, SWITCH)])

    def test_compose_open_untouched(self):
        power = FakePower(compose=True)
        ok, message = restart(power)
        self.assertFalse(ok)
        self.assertIn("쓰기 창", message)
        self.assertEqual(power.calls, [])

    def test_not_running_launches_with_switch(self):
        power = FakePower(running=False)
        ok, _ = restart(power)
        self.assertTrue(ok)
        self.assertEqual(power.calls, [("launch", EXE, SWITCH)])   # 끄지 않고 켜기만
        power = FakePower(running=False, exe=None)
        ok, message = restart(power)
        self.assertFalse(ok)
        self.assertIn("실행 파일", message)
        self.assertEqual(power.calls, [])

    def test_does_not_launch_when_still_running(self):
        power = FakePower(closes=False)
        ok, message = restart(power)
        self.assertFalse(ok)
        self.assertEqual(power.calls, ["close"])   # 앞 쿨메신저가 남아 있으면 새로 켜지 않음 (강제로 끄지 않음)

    def test_close_problem(self):
        power = FakePower(close_problem="쿨메신저 메인 창을 찾지 못함")
        self.assertFalse(restart(power)[0])
        self.assertEqual(power.calls, ["close"])

    def test_main_window_never_ready(self):
        ok, message = restart(FakePower(), FakeUI(ready_after=10 ** 6))
        self.assertFalse(ok)
        self.assertIn("로그인", message)

    def test_waits_for_sending(self):
        """쪽지 보내기·첨부 받기가 쿨메신저 창을 쓰는 중이면 끄지 않음 (같은 자물쇠)."""
        power = FakePower()
        self.assertTrue(coolsend._lock.acquire(blocking=False))
        try:
            ok, message = restart(power)
        finally:
            coolsend._lock.release()
        self.assertFalse(ok)
        self.assertIn("보내거나", message)
        self.assertEqual(power.calls, [])
        self.assertTrue(restart(power)[0])   # 자물쇠는 돌려줌

    def test_tool_wrapper(self):
        said = []
        code = tool.run(power=FakePower(), ui=FakeUI(), say=said.append, sleep=lambda s: None, wait_off=0.05, wait_on=0.05)
        self.assertEqual(code, 0)
        self.assertTrue(said[-1].startswith("✅"))
        self.assertEqual(tool.run(power=FakePower(compose=True), ui=FakeUI(), say=said.append), 1)


if __name__ == "__main__":
    unittest.main()
