"""0.6.26 CLI AI [연결] 단추: 설치·로그인 창·시험 질문."""

import hashlib
import io
import os
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from desk import ai, cliai, cliconnect


def node_zip(name="node-v24.1.0-win-x64"):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(f"{name}/node.exe", b"node")
        z.writestr(f"{name}/npm.cmd", b"@echo npm")
        z.writestr(f"{name}/../evil.txt", b"x")   # 폴더 밖으로 나가는 이름은 무시
    return buf.getvalue()


class CliConnectTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.home = Path(self.tmp.name)
        self.env = patch.dict(os.environ, {"LOCALAPPDATA": str(self.home / "local"), "HOME": str(self.home),
                                           "USERPROFILE": str(self.home)})
        self.env.start()

    def tearDown(self):
        self.env.stop()
        self.tmp.cleanup()

    def test_tools_live_outside_app_folder(self):
        self.assertEqual(cliconnect.home_dir(), self.home / "local" / "TeacherDesk" / "cli")
        self.assertNotIn(str(cliconnect.home_dir()), cliconnect.env()["PATH"])   # 받기 전에는 PATH 그대로
        (cliconnect.node_dir()).mkdir(parents=True)
        self.assertTrue(cliconnect.env()["PATH"].startswith(str(cliconnect.node_dir())))

    def test_cli_found_in_desk_npm_folder(self):
        cliconnect.npm_prefix().mkdir(parents=True)
        exe = cliconnect.npm_prefix() / "gemini.cmd"
        exe.write_text("x")
        with patch("desk.cliai.shutil.which", return_value=None):
            self.assertEqual(cliai.find("gemini_cli"), str(exe))

    def test_status_reads_login_file(self):
        with patch("desk.cliai.find", side_effect=lambda p: "/x/codex" if p == "codex_cli" else None):
            rows = {r["provider"]: r for r in cliconnect.status()}
            self.assertFalse(rows["claude_cli"]["installed"])
            self.assertTrue(rows["codex_cli"]["installed"])
            self.assertFalse(rows["codex_cli"]["logged_in"])
            (self.home / ".codex").mkdir()
            (self.home / ".codex" / "auth.json").write_text("{}")
            rows = {r["provider"]: r for r in cliconnect.status()}
            self.assertTrue(rows["codex_cli"]["logged_in"])
            self.assertTrue(rows["codex_cli"]["guide"])

    def test_node_download_checks_hash_and_unpacks(self):
        data = node_zip()
        sums = (f"{'0' * 64}  node-v24.1.0-win-x86.zip\n"
                f"{hashlib.sha256(data).hexdigest()}  node-v24.1.0-win-x64.zip\n")
        urls = []

        def get(url, limit):
            urls.append(url)
            return sums.encode() if url.endswith("SHASUMS256.txt") else data

        with patch("desk.cliconnect.platform.machine", return_value="AMD64"):
            cliconnect.install_node(get=get)
        self.assertTrue(all(u.startswith("https://nodejs.org/dist/") for u in urls))
        self.assertTrue((cliconnect.node_dir() / "npm.cmd").is_file())
        self.assertFalse((cliconnect.home_dir() / "evil.txt").exists())

        bad = lambda url, limit: sums.encode() if url.endswith(".txt") else b"other"
        with patch("desk.cliconnect.platform.machine", return_value="AMD64"), \
                self.assertRaisesRegex(ai.AIError, "확인값"):
            cliconnect.install_node(get=bad)

    def test_login_commands_and_verify(self):
        self.assertEqual(cliconnect.login_command("codex_cli", "c"), ["c", "login"])
        self.assertEqual(cliconnect.login_command("claude_cli", "c"), ["c"])
        with patch("desk.cliconnect.cliai.ask", return_value="확인") as ask:
            self.assertTrue(cliconnect.verify("gemini_cli")["ok"])
        prompt = " ".join(str(a) for a in ask.call_args.args)
        self.assertIn("확인", prompt)
        self.assertEqual(ask.call_args.kwargs["timeout"], cliconnect.VERIFY_TIMEOUT)

    def test_job_runs_one_at_a_time_and_reports_errors(self):
        job = cliconnect.Job()
        with self.assertRaises(ai.AIError):
            job.start("rm -rf", run=False)
        job.start("claude_cli", run=False)
        with self.assertRaisesRegex(ai.AIError, "설치하는 중"):
            job.start("gemini_cli", run=False)
        with patch.object(job, "_exec", side_effect=ai.AIError("설치 명령이 실패했습니다")), \
                patch("desk.cliconnect.applog.timed"):
            job.run("claude_cli")
        s = job.snapshot()
        self.assertFalse(s["running"])
        self.assertIn("실패", s["error"])

    def test_npm_install_uses_own_prefix_when_node_is_ours(self):
        job = cliconnect.Job()
        job.start("codex_cli", run=False)
        npm = str(cliconnect.node_dir() / "npm.cmd")
        with patch("desk.cliconnect.find_npm", return_value=npm), \
                patch("desk.cliconnect.shutil.which", return_value=None), \
                patch("desk.cliconnect.cliai.find", return_value="codex"), \
                patch.object(job, "_exec") as run:
            job.run("codex_cli")
        cmd = run.call_args.args[0]
        self.assertEqual(cmd[:2], [npm, "install"])
        self.assertIn("--prefix", cmd)
        self.assertEqual(cmd[-1], "@openai/codex")
        self.assertTrue(job.snapshot()["done"])

    def test_server_routes(self):
        from types import SimpleNamespace
        from desk import server
        app = SimpleNamespace(config={"ai_work_provider": "local", "ai_provider": "local", "ai_codex_cli_model": ""})
        with patch("desk.cliai.find", return_value=None):
            r = server.route(app, "GET", "/api/cli/status", {}, {})
        self.assertEqual(len(r["tools"]), 3)
        self.assertEqual(r["work"], "local")
        with self.assertRaises(server.ApiError):
            server.route(app, "POST", "/api/cli/install", {}, {"provider": "local"})
        with patch("desk.cliconnect.cliai.ask", return_value="확인"):
            self.assertTrue(server.route(app, "POST", "/api/cli/verify", {}, {"provider": "codex_cli"})["ok"])


if __name__ == "__main__":
    unittest.main()
