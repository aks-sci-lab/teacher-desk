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



class MixedReleaseTests(unittest.TestCase):
    """학교 PC 12-22: 새 판이 올라가는 순간 ZIP 이 없거나(404) 배포 정보와 다른 판이 받아져 업데이트가 멈춤."""

    def test_window_retries_but_never_skips_the_check(self):
        s = updater.build_script("C:/d", 1, ["u1", "u2"], want_sha="a" * 64)
        loop = s[s.index("foreach ($try in 1..3)"):s.index("ExtractToDirectory")]
        self.assertIn("foreach ($url in @('u1', 'u2'))", loop)
        self.assertLess(loop.index("$have -ne $want"), loop.index("$got = $true"), "확인값이 맞아야만 받은 것으로 침")
        self.assertIn("continue }", next(l for l in loop.splitlines() if "$have -ne $want" in l))
        self.assertIn("if (-not $got) { throw", loop)

    def test_advice_fits_the_failure(self):
        s = updater.build_script("C:/d", 1, ["u"], want_sha="a" * 64)
        self.assertIn("다시 켰습니다. " + '" + $hint', s)
        wait, files = s.index("$hint = '새 버전이 올라가는 중"), s.index("$hint = '위 파일을 쓰는 프로그램")
        self.assertLess(wait, s.index("Invoke-WebRequest"))
        self.assertLess(s.index("확인값이 배포 정보와 달라"), files, "내려받기 실패엔 '위 파일을 닫고' 라고 하지 않음")
        self.assertLess(files, s.index("-eq 40"))

    def test_release_uploads_a_versioned_zip_before_telling_the_app(self):
        wf_path = ROOT / ".github" / "workflows" / "desk-portable.yml"
        if not wf_path.is_file():
            self.skipTest("윈도우 ZIP 안에는 .github 가 없음 (저장소 시험에서 확인)")
        yml = wf_path.read_text(encoding="utf-8")
        order = [yml.index(x) for x in ('"zip": "%s.zip"', 'upload desk-latest "dist/$name.zip"', 'upload desk-latest "dist/$name.json.sig"',
                                        "upload desk-latest dist/latest.json --clobber")]
        self.assertEqual(order, sorted(order))
        self.assertIn('name="teacher-desk-windows-$version"', yml)

    def test_bat_reads_release_info_before_the_zip(self):
        ps = make_bats.UPDATE_PS
        self.assertLess(ps.index("'latest.json')"), ps.index("'desk.zip')"))
        self.assertIn("$urls = @($b + '.zip') + $urls", ps)
        self.assertIn("-not $want -or $have -ne $want", ps)
        self.assertIn("if ($sigrc -ne 0) { throw", ps)


class HiddenWindowTests(unittest.TestCase):
    """선생님 12-16 "업데이트시 커맨드 창 안나오게": 명령 창은 숨기고 작은 진행 창, 실패하면 다시 켠 뒤 팝업."""

    def test_progress_window_and_popup_only_with_ui(self):
        s = updater.build_script("C:/d", 1, ["u"])
        self.assertIn("'-EncodedCommand', '" + updater._encoded(updater.PROGRESS_PS) + "'", s)
        self.assertIn("Start-Process powershell -WindowStyle Hidden", s)
        self.assertLess(s.index("Start-Process powershell"), s.index("Invoke-WebRequest"), "받기 전에 진행 창")
        self.assertLess(s.index("start-desk.bat"), s.index("MessageBox"), "앱부터 다시 켠 뒤 팝업(팝업이 앱 켜기를 막지 않게)")
        self.assertIn("-WindowStyle Minimized", s)              # 다시 켤 때 명령 창도 작게
        quiet = updater.build_script("C:/d", 1, ["u"], relaunch=False, ui=False)
        self.assertNotIn("MessageBox", quiet)                     # 자동 시험에서 팝업이 기다리지 않게
        self.assertNotIn("EncodedCommand", quiet)

    def test_progress_window_follows_status_file_and_closes(self):
        ps = updater.PROGRESS_PS
        self.assertIn("$env:DESK_UPD_STATUS", ps)
        self.assertIn("Get-Process -Id $owner", ps)               # 업데이트가 끝나면 닫힘
        self.assertIn("Test-Path -LiteralPath $stat", ps)         # 상태 파일이 지워지면 닫힘
        self.assertIn("'Marquee'", ps)
        s = updater.build_script("C:/d", 1, ["u"])
        self.assertIn("[IO.File]::WriteAllText($stat, $m)", s)    # Log 가 진행 창 글도 바꿈
        fin = s[s.index("} finally {"):]
        self.assertIn("Remove-Item -Force $stat", fin)

    def test_failure_message_names_blocked_files(self):
        s = updater.build_script("C:/d", 1, ["u"])
        self.assertIn("$fail = $_.Exception.Message", s)
        for code in ("-eq 40", "-eq 41"):
            self.assertIn("(Tail)", next(l for l in s.splitlines() if code in l))   # updapply 가 적은 막힌 파일
        self.assertIn("([A-Za-z]:\\\\.+)$", s)                    # robocopy 오류 줄의 파일 경로

    def test_window_is_hidden_from_the_start(self):
        import os
        from unittest.mock import patch
        with patch.dict(os.environ, {"DESK_UPDATE_JSON": "", "DESK_NO_RELAUNCH": ""}), \
                patch("desk.updater.updsig.enforced", return_value=False), \
                patch("desk.updater.subprocess.Popen") as popen:
            path = updater.start_update("C:/d", pid=1, zip_urls=["u"])
        os.unlink(path)
        args, kw = popen.call_args
        self.assertIn("Hidden", args[0])
        self.assertIn("startupinfo", kw)
        if hasattr(subprocess, "STARTUPINFO"):
            self.assertEqual(kw["startupinfo"].wShowWindow, 0)

    def test_no_popup_in_automatic_tests(self):
        import os
        from unittest.mock import patch
        with patch.dict(os.environ, {"DESK_UPDATE_JSON": "", "DESK_NO_RELAUNCH": "1"}), \
                patch("desk.updater.updsig.enforced", return_value=False), \
                patch("desk.updater.subprocess.Popen"):
            path = updater.start_update("C:/d", pid=1, zip_urls=["u"])
        script = Path(path).read_text(encoding="utf-8-sig")
        os.unlink(path)
        self.assertNotIn("MessageBox", script)


class BatTests(unittest.TestCase):
    def test_saved_bats_are_what_the_generator_makes(self):
        """tools/make_bats.py 만 고치고 다시 만들지 않으면 학교 PC 에는 옛 .bat 이 감 (서명 확인이 그렇게 빠져 있었음)."""
        for name, template, ps in make_bats.BATS:
            self.assertEqual((ROOT / name).read_bytes(), make_bats.bat_bytes(template, ps),
                             f"{name}: python tools/make_bats.py 를 다시 실행하세요")

    def test_manual_update_checks_signature_and_does_not_wait_forever(self):
        ps = make_bats.UPDATE_PS
        self.assertIn("desk.updsig", ps)
        runs = re.findall(r"robocopy \(Join-Path.*?/NP", ps)
        self.assertEqual(len(runs), 2, runs)
        for run in runs:
            self.assertRegex(run, r"/R:[23] /W:2")   # 프로그램 파일은 /R:2 를 세 번 돌림(사이에 남은 업무 데스크 끄기)
        self.assertNotIn("/MIR", ps)
        self.assertNotIn("/PURGE", ps)
        self.assertIn("$ProgressPreference = 'SilentlyContinue'", ps)
        self.assertNotIn("  ", ps)   # 한 줄 한도(8000자)를 넘지 않게 빈칸을 줄여 둠

    def test_manual_update_stops_leftover_desk_and_retries(self):
        """학교 PC 12-16: 파이썬이 뒤에 남아 파일이 잠겨 robocopy 10 으로 멈춤 → 남은 업무 데스크를 끄고 세 번까지 다시 해 봄."""
        ps = make_bats.UPDATE_PS
        stop, loop, copy = ps.index("$stop = {"), ps.index("for ($i = 1; $i -le 3"), ps.index("robocopy (Join-Path $new 'teacher-desk')")
        self.assertLess(stop, loop)
        self.assertLess(loop, copy, "다시 해 보기 안에서 복사")
        self.assertLess(ps.index("& $stop", loop), copy, "복사 전에 남은 업무 데스크를 끔")
        self.assertIn("$p.ProcessId -ne $PID", ps)               # 업데이트 창 자신은 끄지 않음
        self.assertIn("$e.StartsWith($low + '\\')", ps)          # 이 폴더 안의 파이썬만 (다른 파이썬은 그대로)
        self.assertIn("$c.Contains('desk.py')", ps)
        self.assertNotIn("Get-CimInstance", ps)                  # PowerShell 7 에서 불리면 모듈이 섞임
        self.assertNotIn("taskkill", ps)

    def test_manual_update_names_blocked_files(self):
        ps = make_bats.UPDATE_PS
        fail = ps[ps.index("if ($rc -ge 8)"):]
        self.assertLess(fail.index("바꾸지 못한 파일"), fail.index("throw"), "멈추기 전에 막힌 파일을 보여 줌")
        self.assertIn("([A-Za-z]:\\\\.+)$", fail)                  # robocopy 오류 줄에서 파일 경로만(한국어·영어 윈도우 둘 다)

    def test_update_bat_runs_the_same_script(self):
        """한 줄 한도 때문에 update-desk.bat 은 UTF-8 base64 로 담음 → 풀면 UPDATE_PS 와 같아야 함."""
        import base64
        text = (ROOT / "update-desk.bat").read_bytes().decode("cp949")
        line = next(l for l in text.split("\r\n") if "FromBase64String" in l)
        self.assertIn("-Command \"iex ([Text.Encoding]::UTF8.GetString(", line)
        b64 = re.search(r"'([A-Za-z0-9+/=]+)'", line).group(1)
        self.assertEqual(base64.b64decode(b64).decode("utf-8"), make_bats.UPDATE_PS)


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
