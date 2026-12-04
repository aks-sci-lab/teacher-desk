"""쿨메신저를 접근성 옵션으로 다시 켜는 시험 도구 (0.6.122): 쓰기 창이 있으면 손대지 않고, 꺼진 뒤에만 옵션을 붙여 켬."""

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import cool_restart_a11y as tool  # noqa: E402
from desk import coolsend  # noqa: E402

EXE = r"C:\Program Files (x86)\CoolMessenger Gentoo\CoolMessenger.exe"


class FakePower:
    def __init__(self, running=True, compose=False, closes=True, close_problem=None):
        self.on, self.compose, self.closes, self.problem = running, compose, closes, close_problem
        self.calls = []

    def running(self):
        return [EXE] if self.on else []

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


class RestartTests(unittest.TestCase):
    def run_tool(self, power, ui=None, **kw):
        said = []
        code = tool.run(power=power, ui=ui or FakeUI(), say=said.append, sleep=lambda s: None,
                        wait_off=kw.get("wait_off", 0.05), wait_on=kw.get("wait_on", 0.05))
        return code, said

    def test_restarts_with_switch(self):
        power = FakePower()
        code, said = self.run_tool(power, FakeUI(ready_after=3), wait_on=5)
        self.assertEqual(code, 0)
        self.assertEqual(power.calls, ["close", ("launch", EXE, ("--force-renderer-accessibility",))])

    def test_compose_open_untouched(self):
        power = FakePower(compose=True)
        code, _ = self.run_tool(power)
        self.assertEqual(code, 3)
        self.assertEqual(power.calls, [])

    def test_not_running(self):
        self.assertEqual(self.run_tool(FakePower(running=False))[0], 2)

    def test_does_not_launch_when_still_running(self):
        power = FakePower(closes=False)
        code, said = self.run_tool(power)
        self.assertEqual(code, 5)
        self.assertEqual(power.calls, ["close"])   # 앞 쿨메신저가 남아 있으면 새로 켜지 않음

    def test_close_problem(self):
        power = FakePower(close_problem="쿨메신저 메인 창을 찾지 못함")
        self.assertEqual(self.run_tool(power)[0], 4)
        self.assertEqual(power.calls, ["close"])

    def test_main_window_never_ready(self):
        code, said = self.run_tool(FakePower(), FakeUI(ready_after=10 ** 6))
        self.assertEqual(code, 7)
        self.assertIn("로그인", said[-1])


if __name__ == "__main__":
    unittest.main()
