import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path
from unittest.mock import patch

from desk import background


class _Cfg(dict):
    data_dir = "data"


class BackgroundTests(unittest.TestCase):
    def test_existing_app_is_reused_without_another_process(self):
        with patch.object(background.os, "name", "nt"), \
                patch.object(background, "is_running", return_value=True), \
                patch.object(background.subprocess, "Popen") as start, \
                patch.object(background.window, "show_ui") as show:
            config = _Cfg({"port": 8770, "app_window": True})
            self.assertEqual(background.launch(config, ["--background"]), 0)
            start.assert_not_called()   # 두 번째 프로세스를 만들지 않고, 열린 창을 앞으로(없으면 전용 창을 새로)
            show.assert_called_once_with(8770, "data", True, True)   # 웹 게시 H4: 설정이 없으면 웹 화면(기본 켬)

    @unittest.skipUnless(os.name == "nt", "Windows 실행 방식 검사")
    def test_new_process_has_no_console_and_startup_failure_is_reported(self):
        with tempfile.TemporaryDirectory() as tmp, \
                patch.object(background, "is_running", return_value=False), \
                patch.object(background.subprocess, "Popen") as start:
            start.return_value.poll.return_value = 1
            config = _Cfg({"port": 18774})
            config.data_dir = tmp
            prepared = []
            with self.assertRaises(background.BackgroundError) as failed:
                background.launch(config, ["--background", "--no-browser", "--config", "example.json"],
                                  prepare=lambda: prepared.append(1))
            args, kwargs = start.call_args
            self.assertNotIn("--background", args[0])
            self.assertIn("--no-browser", args[0])
            self.assertEqual(kwargs["creationflags"],
                             subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP)
            # 코드 분석 리포트 ④: 켜기 전에 깨진 자료 파일을 살피고, 켜다 멈춘 까닭을 받을 파일을 넘김
            self.assertEqual(prepared, [1])
            self.assertEqual(kwargs["env"][background.CHILD_ENV], "1")
            self.assertEqual(Path(kwargs["stderr"].name), Path(tmp) / background.ERROR_FILE)
            self.assertIn("같은 포트", str(failed.exception))   # 남긴 오류가 없으면 포트 안내

    @unittest.skipUnless(os.name == "nt", "Windows 실행 방식 검사")
    def test_single_instance_lock_is_released(self):
        with background.single_instance(18773) as first:
            self.assertTrue(first)
            with background.single_instance(18773) as second:
                self.assertFalse(second)
        with background.single_instance(18773) as again:
            self.assertTrue(again)

    @unittest.skipUnless(os.name == "nt", "Windows 백그라운드 실제 실행 검사")
    def test_background_server_survives_launcher_and_shuts_down(self):
        with tempfile.TemporaryDirectory() as tmp:
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                port = sock.getsockname()[1]
            config = Path(tmp) / "config.json"
            config.write_text(json.dumps({
                "data_dir": str(Path(tmp) / "data"), "port": port,
                "auto_update": False, "watch_enabled": False,
            }), encoding="utf-8")
            command = [sys.executable, str(background.APP_DIR / "desk.py"),
                       "--background", "--no-browser", "--config", str(config)]
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            try:
                result = subprocess.run(command, capture_output=True, timeout=40)
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertTrue(background.is_running(port))
                with opener.open(f"http://127.0.0.1:{port}/") as response:
                    html = response.read().decode("utf-8")
                token = re.search(r'name="desk-token"\s+content="([^"]+)"', html)[1]
                result = subprocess.run(command, capture_output=True, timeout=10)
                self.assertEqual(result.returncode, 0, result.stdout)
                # 다 켜지면 '켜다 멈춘 까닭' 파일을 놓아 줌 (쥔 채 남으면 윈도우에서 지워지지 않음)
                errors = Path(tmp) / "data" / background.ERROR_FILE
                self.assertEqual(errors.read_bytes(), b"")
                deadline = time.monotonic() + 20
                while True:
                    try:
                        errors.unlink()
                        break
                    except PermissionError:
                        self.assertLess(time.monotonic(), deadline, "오류 파일을 놓아 주지 않았습니다")
                        time.sleep(0.2)
            finally:
                if background.is_running(port):
                    request = urllib.request.Request(
                        f"http://127.0.0.1:{port}/api/shutdown", data=b"{}",
                        headers={"X-Desk-Token": token, "Content-Type": "application/json"})
                    with opener.open(request, timeout=5) as response:
                        self.assertEqual(response.status, 200)
                    deadline = time.monotonic() + 10
                    while background.is_running(port) and time.monotonic() < deadline:
                        time.sleep(0.1)
                    self.assertFalse(background.is_running(port))

    @unittest.skipUnless(os.name == "nt", "Windows 백그라운드 실제 실행 검사")
    def test_background_start_failure_shows_the_real_reason(self):
        """코드 분석 리포트 ④: 켜다 멈추면 '같은 포트' 가 아니라 진짜 까닭이 보임."""
        with tempfile.TemporaryDirectory() as tmp:
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                port = sock.getsockname()[1]
            data = Path(tmp) / "data"
            (data / "desk.db").mkdir(parents=True)   # 자료 파일 자리에 폴더 = 열 수 없음
            config = Path(tmp) / "config.json"
            config.write_text(json.dumps({
                "data_dir": str(data), "port": port,
                "auto_update": False, "watch_enabled": False,
            }), encoding="utf-8")
            command = [sys.executable, str(background.APP_DIR / "desk.py"),
                       "--background", "--no-browser", "--config", str(config)]
            result = subprocess.run(command, capture_output=True, timeout=60)
            out = result.stdout.decode("utf-8", "replace")
            self.assertEqual(result.returncode, 1, out)
            self.assertIn("자료 파일(desk.db)을 열 수 없습니다", out)
            self.assertNotIn("같은 포트", out)
            saved = (data / background.ERROR_FILE).read_bytes().decode("utf-8", "replace")
            self.assertIn("unable to open database", saved)
            self.assertFalse(background.is_running(port))
