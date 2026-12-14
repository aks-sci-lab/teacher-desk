"""업데이트 창(파워셸)과 update-desk.bat 이 파일을 안전하게 바꾸는지 보는 정적 검사 (리눅스에서도 돎).

진짜 파일 바꾸기는 tests/test_updapply.py 가, 윈도우에서 실제로 도는지는 CI 의 windows-zip 이 본다.
"""

import re
import subprocess
import unittest
from pathlib import Path

from desk import updater
from tools import make_bats

ROOT = Path(__file__).resolve().parents[1]


class WindowScriptTests(unittest.TestCase):
    def setUp(self):
        self.s = updater.build_script("C:/d", 1, ["u"])

    def test_swap_tool_runs_from_the_new_copy_first(self):
        tool, old_way = self.s.index("desk\\updapply.py"), self.s.index("robocopy $src $dir")
        self.assertLess(tool, old_way, "새 도구를 먼저 쓰고, 못 쓸 때만 예전 방식")
        self.assertIn("& $py -X utf8 $tool apply $src $dir --log $log", self.s)
        self.assertIn("Join-Path $src 'python\\python.exe'", self.s)   # 받은 새 버전에 들어 있는 파이썬으로

    def test_refusal_and_half_done_stop_without_the_old_way(self):
        for code in ("-eq 40", "-eq 41"):
            line = next(l for l in self.s.splitlines() if code in l)
            self.assertIn("throw", line, "바꾸지 않았거나 섞였으면 예전 방식으로 덮어쓰지 않고 멈춤")
        self.assertIn("update-desk.bat", next(l for l in self.s.splitlines() if "-eq 41" in l))

    def test_old_way_keeps_data_and_does_not_wait_forever(self):
        lines = [l for l in self.s.splitlines() if "robocopy " in l and "Log (" not in l and "throw" not in l]
        self.assertEqual(len(lines), 2, lines)
        for line in lines:
            self.assertIn("/R:3 /W:2", line, "기본값은 30초씩 백만 번 다시 해 봄 → 창이 멈춘 것처럼 보임")
            self.assertNotIn("/MIR", line)      # 자료 폴더를 지울 수 있는 옵션은 쓰지 않음
            self.assertNotIn("/PURGE", line)
        self.assertIn("/XD data /XF config.json", lines[0])

    def test_download_has_no_slow_progress_bar(self):
        self.assertIn("$ProgressPreference = 'SilentlyContinue'", self.s)
        self.assertLess(self.s.index("$ProgressPreference"), self.s.index("Invoke-WebRequest"))

    def test_waits_longer_and_does_not_swap_under_a_running_app(self):
        self.assertEqual(self.s.count("Wait-Process -Id 1 "), 2)
        stop = next(l for l in self.s.splitlines() if "꺼지지 않아" in l)
        self.assertIn("Get-Process -Id 1 ", stop)
        self.assertIn("throw", stop)
        self.assertLess(self.s.index(stop), self.s.index("Invoke-WebRequest"), "받기 전에 멈춤")
        self.assertLess(self.s.index("\ntry {"), self.s.index(stop), "try 안이어야 기록을 남기고 다시 켬")


class BatTests(unittest.TestCase):
    def test_saved_bats_are_what_the_generator_makes(self):
        """tools/make_bats.py 만 고치고 다시 만들지 않으면 학교 PC 에는 옛 .bat 이 감 (서명 확인이 그렇게 빠져 있었음)."""
        for name, template, ps in make_bats.BATS:
            self.assertEqual((ROOT / name).read_bytes(), make_bats.bat_bytes(template, ps),
                             f"{name}: python tools/make_bats.py 를 다시 실행하세요")

    def test_manual_update_checks_signature_and_does_not_wait_forever(self):
        ps = make_bats.UPDATE_PS
        self.assertIn("desk.updsig", ps)
        runs = re.findall(r"; robocopy \(.*?\| Out-Null", ps)
        self.assertEqual(len(runs), 2, runs)
        for run in runs:
            self.assertIn("/R:3 /W:2", run)
        self.assertNotIn("/MIR", ps)
        self.assertNotIn("/PURGE", ps)
        self.assertIn("$ProgressPreference = 'SilentlyContinue'", ps)
        self.assertNotIn("  ", ps)   # 한 줄 한도(8000자)를 넘지 않게 빈칸을 줄여 둠


class RepoShapeTests(unittest.TestCase):
    def test_no_program_file_hides_behind_a_kept_name(self):
        """ZIP 만들기와 예전 방식 복사는 깊이와 상관없이 data·config.json 이름을 건너뜀 → 그런 이름의 프로그램 파일은 배포되지 않음."""
        try:
            out = subprocess.run(["git", "-C", str(ROOT), "ls-files", "-z"], capture_output=True, check=True).stdout
        except (OSError, subprocess.CalledProcessError):
            self.skipTest("git 저장소가 아님 (윈도우 ZIP 안)")
        bad = [f for f in out.decode("utf-8").split("\0")
               if f and ("data" in Path(f).parts[:-1] or Path(f).name == "config.json")]
        self.assertEqual(bad, [])


if __name__ == "__main__":
    unittest.main()
