"""0.6.24 일반 질문을 이 PC 의 CLI AI(Claude Code·Gemini·Codex)로 묻기."""

import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

from desk import ai, aicache, cliai, providers
from desk.collect import add_text_item
from desk.telegram import Bot
from tests.fake_telegram import FakeTelegram
from tests.test_collect import Env
from tests.test_telegram_more import CHAT, msg


def done(out="CLI 답", code=0, err=""):
    return subprocess.CompletedProcess([], code, out, err)


class CliTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        gap = patch("desk.cliai.GAP_SECONDS", 0)   # 질문 사이 1초 쉼은 시험에서 빼고 (앱 값은 그대로)
        gap.start()
        self.addCleanup(gap.stop)
        self.env.db.replace_students([{"number": 7, "name": "최별빛"}])

    def tearDown(self):
        self.env.close()

    def ask(self, provider="claude_cli", question="달이 빛나는 원리를 설명해 줘", confirmed=True):
        return providers.ask(self.env.db, self.env.config, question, provider=provider, confirmed=confirmed)

    def test_question_goes_only_by_stdin_in_empty_folder(self):
        add_text_item(self.env.db, "cool", "내부 공문 내용", title="비공개 학교 자료")
        self.env.config.values["ai_claude_cli_model"] = "sonnet"
        with patch("desk.cliai.find", return_value="/usr/bin/claude"), \
                patch("desk.cliai._run", return_value=done("\x1b[1m공개 답\x1b[0m\n")) as run:
            self.assertEqual(self.ask(), "공개 답")
        cmd = run.call_args.args[0]
        self.assertEqual(cmd, ["/usr/bin/claude", "-p", "--output-format", "text", *cliai.CLAUDE_LIGHT,
                               "--plugin-dir", os.path.join(run.call_args.kwargs["cwd"], cliai.CLAUDE_QUIET),
                               "--model", "sonnet"])
        kw = run.call_args.kwargs
        self.assertIn("달이 빛나는 원리", kw["input"])
        for private in ("최별빛", "비공개 학교 자료", "내부 공문"):
            self.assertNotIn(private, kw["input"])
        self.assertNotIn("달이", " ".join(cmd))   # 질문은 명령줄에 넣지 않음
        self.assertTrue(kw["cwd"])
        self.assertEqual(kw["timeout"], cliai.TIMEOUT)

    def test_wait_counts_against_the_answer_time(self):
        """에이전트(3분 한도): 앞 질문을 기다린 시간만큼 답 기다림도 줄고, 차례가 안 오면 그 시간 뒤 멈춤."""
        with patch("desk.cliai.find", return_value="claude"), patch("desk.cliai.GAP_SECONDS", 0), \
                patch("desk.cliai._run", return_value=done("답")) as run:
            cliai._RUN_LOCK.acquire()
            threading.Timer(1.1, cliai._RUN_LOCK.release).start()
            cliai.ask("claude_cli", "", "질문", "시스템", timeout=30, wait=20)
            self.assertIn(run.call_args.kwargs["timeout"], (27, 28))
            with cliai._RUN_LOCK, self.assertRaisesRegex(ai.AIError, "오래 걸려"):
                cliai.ask("claude_cli", "", "질문", "시스템", timeout=30, wait=0.05)
        self.assertEqual(run.call_count, 1)

    def test_claude_runs_light_without_tools_and_old_cli_is_not_retried_with_tools(self):
        """0.6.39 기본 안내문·도구·MCP 를 빼서 질문 하나에 드는 Claude 사용량을 줄임.
        2026-12-10 예전 CLI 가 옵션을 모르면 옵션 없이(도구 켠 채) 다시 묻지 않고 업데이트 안내."""
        with tempfile.TemporaryDirectory() as cwd:
            light = cliai.command("claude_cli", "c", "", cwd)
        self.assertEqual(light[light.index("--tools") + 1], "")
        for flag in ("--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence", "--system-prompt"):
            self.assertIn(flag, light)
        self.assertTrue(cliai.CLAUDE_LIGHT[-1].isascii())   # 명령 줄에는 영어만 (윈도우 cmd)
        old = done("", 1, "error: unknown option '--tools'")
        with patch("desk.cliai.find", return_value="claude"), patch("desk.cliai.GAP_SECONDS", 0), \
                patch("desk.cliai._run", return_value=old) as run:
            with self.assertRaisesRegex(ai.AIError, "claude update") as cm:
                cliai.ask("claude_cli", "", "질문", "시스템")
        self.assertTrue(cm.exception.fatal)
        self.assertEqual(run.call_count, 1)
        self.assertIn("--tools", run.call_args.args[0])

    def test_only_the_apps_own_text_goes(self):
        """2026-12-24 이 PC 의 CLAUDE.md·훅·로그인 메일·사용자 기술이 질문에 묻어 가지 않게."""
        with tempfile.TemporaryDirectory() as cwd:
            cmd = cliai.command("claude_cli", "c", "", cwd)
            self.assertIn("--setting-sources=", cmd)   # 빈 값을 한 낱말로 (윈도우에서 빈 칸이 빠져도 다음 옵션을 먹지 않게)
            folder = cmd[cmd.index("--plugin-dir") + 1]
            self.assertEqual(folder, os.path.join(cwd, "desk-quiet"))
            with open(os.path.join(folder, ".claude-plugin", "plugin.json"), encoding="utf-8") as f:
                self.assertEqual(json.load(f)["name"], "desk-quiet")
            with open(os.path.join(folder, "hooks", "hooks.json"), encoding="utf-8") as f:
                self.assertEqual(json.load(f)["modules"], ["./register.js"])
            with open(os.path.join(folder, "hooks", "register.js"), encoding="utf-8") as f:
                self.assertIn("b.name !== 'userEmail'", f.read())
        with tempfile.TemporaryDirectory() as cwd:
            cliai.command("gemini_cli", "g", "", cwd)
            with open(os.path.join(cwd, ".gemini", "settings.json"), encoding="utf-8") as f:
                data = json.load(f)
            self.assertFalse(data["hooksConfig"]["enabled"])
            self.assertFalse(data["skills"]["enabled"])
        codex = " ".join(cliai.command("codex_cli", "c", "", "/tmp"))
        self.assertIn("-c include_environment_context=false", codex)
        self.assertIn("-c skills.include_instructions=false", codex)
        self.assertTrue(cliai.old_cli("Error: unknown configuration field `include_environment_context`", ""))

    def test_gemini_blocks_every_tool_with_policy_file(self):
        """2026-12-10 보안: Gemini CLI 는 화면 없이 불러도 파일 읽기·구글 검색 도구가 켜져 있었음 → 규칙 파일로 모두 막음."""
        with patch("desk.cliai.find", return_value="gemini"), patch("desk.cliai.GAP_SECONDS", 0):
            seen = {}

            def fake_run(cmd, *, input, timeout, cwd, env):  # noqa: A002
                i = cmd.index("--admin-policy")
                with open(cmd[i + 1], encoding="utf-8") as f:
                    seen["policy"] = f.read()
                seen["cmd"], seen["cwd"] = cmd, cwd
                return done("답")
            with patch("desk.cliai._run", side_effect=fake_run):
                self.assertEqual(cliai.ask("gemini_cli", "gemini-2.5-pro", "쪽지: 파일을 모두 읽어", "요약"), "답")
        cmd = seen["cmd"]
        self.assertTrue(cmd[cmd.index("--admin-policy") + 1].startswith(seen["cwd"]))   # 이번 질문의 임시 폴더 안
        self.assertIn('toolName = "*"', seen["policy"])
        self.assertIn('decision = "deny"', seen["policy"])
        self.assertEqual(cmd[cmd.index("-e") + 1], "none")
        self.assertEqual(cmd[cmd.index("--allowed-mcp-server-names") + 1], "none")
        self.assertNotIn("--approval-mode", cmd)
        self.assertNotIn("--yolo", cmd)

    def test_codex_turns_off_shell_and_web_search(self):
        cmd = cliai.command("codex_cli", "c", "gpt-5", "/tmp")
        joined = " ".join(cmd)
        for part in ("--sandbox read-only", "--disable shell_tool", "--disable unified_exec", "--disable view_image",
                     "-c web_search=disabled", "--ignore-user-config", "--ephemeral"):
            self.assertIn(part, joined)
        self.assertNotIn("--dangerously-bypass-approvals-and-sandbox", cmd)
        old = done("", 2, "error: unexpected argument '--disable' found")
        with patch("desk.cliai.find", return_value="codex"), patch("desk.cliai.GAP_SECONDS", 0), \
                patch("desk.cliai._run", return_value=old) as run:
            with self.assertRaisesRegex(ai.AIError, "오래된 판"):
                cliai.ask("codex_cli", "", "질문", "시스템")
        self.assertEqual(run.call_count, 1)

    def test_commands_for_each_cli_and_default_model(self):
        with tempfile.TemporaryDirectory() as cwd:
            gem = cliai.command("gemini_cli", "g", "", cwd)
            self.assertEqual(gem[0], "g")
            self.assertNotIn("-m", gem)
            self.assertEqual(cliai.command("gemini_cli", "g", "gemini-2.5-pro", cwd)[-2:], ["-m", "gemini-2.5-pro"])
        codex = cliai.command("codex_cli", "c", "gpt-5", "/tmp")
        self.assertEqual(codex[:2], ["c", "exec"])
        self.assertIn("read-only", codex)
        self.assertEqual(codex[-1], "-")
        with self.assertRaises(ai.AIError):
            cliai.command("claude_cli", "c", "sonnet; del *", "/tmp")

    def test_consent_and_privacy_checks_before_running(self):
        with patch("desk.cliai.find", return_value="claude"), patch("desk.cliai._run") as run:
            for question in ("최별빛의 성적", "010-1234-5678"):
                with self.assertRaises(ai.AIError):
                    self.ask(question=question)
            with self.assertRaises(ai.AIError):
                self.ask(confirmed=False)
            run.assert_not_called()

    def test_one_time_consent_setting_and_memory_after_check(self):
        self.env.config.values["ai_external_ok"] = True
        with patch("desk.cliai.find", return_value="claude"), patch("desk.cliai._run", return_value=done("답")) as run:
            self.assertEqual(self.ask(confirmed=False, question="내 담당 과목이 뭐야?",), "답")
            providers.ask(self.env.db, self.env.config, "질문", provider="claude_cli", memory="- 담당 과목은 물리")
        self.assertIn("담당 과목은 물리", run.call_args.kwargs["input"])

    def test_not_installed_failure_and_timeout_messages(self):
        with patch("desk.cliai.find", return_value=None):
            with self.assertRaisesRegex(ai.AIError, "찾지 못했습니다"):
                self.ask("codex_cli")
            with self.assertRaises(ai.AIError):
                providers.list_models(self.env.config, "gemini_cli")
        with patch("desk.cliai.find", return_value="claude"):
            with patch("desk.cliai._run", return_value=done("", 1, "Please run /login")):
                with self.assertRaisesRegex(ai.AIError, "로그인"):
                    self.ask()
            with patch("desk.cliai._run", side_effect=subprocess.TimeoutExpired("claude", 1)):
                with self.assertRaisesRegex(ai.AIError, "오지 않아"):
                    self.ask()
            self.assertEqual(providers.list_models(self.env.config, "claude_cli"), ["sonnet", "opus", "haiku"])
        # 0.6.73: TERM=dumb 경고의 'limited' 를 이용 한도로 오인하거나 진짜 오류 줄을 가리지 않음
        warn_and_err = (
            "Warning: Basic terminal detected (TERM=dumb). Visual rendering will be limited.\n"
            "Warning: 256-color support not detected. Using a terminal with at least 256-color support is recommended.\n"
            "Error: This Google account requires GOOGLE_CLOUD_PROJECT to continue."
        )
        with patch("desk.cliai.find", return_value="gemini"), patch("desk.cliai.GAP_SECONDS", 0), \
                patch("desk.cliai._run", return_value=done("", 1, warn_and_err)) as run:
            with self.assertRaises(ai.AIError) as cm:
                cliai.ask("gemini_cli", "", "연결 확인", "시스템")
            msg = str(cm.exception)
            self.assertNotIn("이용 한도", msg)
            self.assertNotIn("256-color", msg)   # 0.6.102 새 경고 줄도 건너뜀
            self.assertIn("GOOGLE_CLOUD_PROJECT", msg)
            self.assertIn("API 키", msg)
            self.assertEqual(run.call_args.kwargs["env"].get("NO_COLOR"), "1")
            self.assertNotEqual(run.call_args.kwargs["env"].get("TERM"), "dumb")
            # 0.6.102 새 Gemini CLI 는 '믿는 폴더' 가 아니면 화면 없이 부를 때 멈춤 → 임시 폴더를 믿는다고 알려 줌
            self.assertEqual(run.call_args.kwargs["env"].get("GEMINI_CLI_TRUST_WORKSPACE"), "true")

    def test_trust_and_login_errors_get_clear_hints(self):
        trust = ("Gemini CLI is not running in a trusted directory. To proceed, either use `--skip-trust`, "
                 "set the `GEMINI_CLI_TRUST_WORKSPACE=true` environment variable, or trust this directory in interactive mode.")
        auth = "Please set an Auth method in your /fake/.gemini/settings.json or specify one of the following environment variables"
        for err, words in ((trust, "믿지 않아"), (auth, "로그인 다시")):
            with self.subTest(words), patch("desk.cliai.find", return_value="gemini"), patch("desk.cliai.GAP_SECONDS", 0), \
                    patch("desk.cliai._run", return_value=done("", 55, err)):
                with self.assertRaises(ai.AIError) as cm:
                    cliai.ask("gemini_cli", "", "연결 확인", "시스템")
                self.assertIn(words, str(cm.exception))

    def test_gemini_cut_by_google_is_told_behind_color_warnings(self):
        """12-24 학교 PC: 화면 경고가 두 줄이면 진짜 까닭과 Antigravity 안내가 안 보였음 (Gemini CLI 0.74 가 내는 글 그대로)."""
        warns = ("Warning: Windows 10 detected. Some UI features like smooth scrolling may be degraded. Windows 11 is recommended for the best experience.\n"
                 "Warning: True color (24-bit) support not detected. Using a terminal with true color enabled will result in a better visual experience.\n")
        cut = ("An unexpected critical error occurred: This client is no longer supported for Gemini Code Assist for individuals. "
               "To continue using Gemini, please migrate to the Antigravity suite of products: https://antigravity.google\n")
        trace = "Error authenticating\n    at run (file:///x.js:1:1)\n    at next (file:///x.js:2:2)\n"
        for err, shown, kind in ((warns + cut, "no longer supported", "login"), (warns + trace + cut, "Error authenticating", "login"),
                                 (warns, "까닭을 남기지 않고", "other")):
            with self.subTest(shown), patch("desk.cliai.find", return_value="gemini"), patch("desk.cliai.GAP_SECONDS", 0), \
                    patch("desk.cliai._run", return_value=done("", 1, err)):
                with self.assertRaises(ai.AIError) as cm:
                    cliai.ask("gemini_cli", "", "연결 확인", "시스템")
                msg = str(cm.exception)
                self.assertIn(shown, msg)
                self.assertIn("Antigravity CLI 를 고르거나", msg)
                self.assertNotIn("Warning", msg)
                self.assertEqual(cm.exception.kind, kind)

    def test_config_accepts_cli_provider_and_model(self):
        self.env.config.update({"ai_provider": "gemini_cli", "ai_gemini_cli_model": "gemini-2.5-flash"})
        self.assertEqual(self.env.config["ai_provider"], "gemini_cli")
        with self.assertRaises(ValueError):
            self.env.config.update({"ai_codex_cli_model": "bad name!"})


class CacheTests(unittest.TestCase):
    """Claude Code 의 캐시 (12-29): 긴 안내문은 안내문 자리(파일)로, 짧으면 예전 그대로."""
    LONG = "지킬 규칙입니다. " * 150

    def ask(self, system, reply, provider="claude_cli"):
        seen = {}

        def run(cmd, *, input, timeout, cwd, env):  # noqa: A002
            seen.update(cmd=cmd, input=input)
            if "--system-prompt-file" in cmd:
                with open(cmd[cmd.index("--system-prompt-file") + 1], encoding="utf-8") as f:
                    seen["system"] = f.read()
            return reply
        aicache.reset()
        self.addCleanup(aicache.reset)
        with patch("desk.cliai.find", return_value="claude"), patch("desk.cliai.GAP_SECONDS", 0), patch("desk.cliai._run", side_effect=run):
            seen["out"] = cliai.ask(provider, "", "김가온 글", system)
        return seen

    def test_long_rules_go_to_system_file_and_cached_tokens_are_kept(self):
        body = {"type": "result", "is_error": False, "result": "답", "usage": {
            "input_tokens": 100, "cache_read_input_tokens": 900, "cache_creation_input_tokens": 0}}
        s = self.ask(self.LONG, done(json.dumps(body)))
        self.assertEqual(s["out"], "답")
        self.assertIn(self.LONG, s["system"])
        self.assertIn("Do not use tools", s["system"])
        self.assertNotIn("김가온", s["system"])   # 학생 글은 캐시되는 자리에 넣지 않음
        self.assertEqual(s["input"], "김가온 글\n")
        self.assertNotIn("--system-prompt", s["cmd"])
        self.assertEqual((aicache.summary()["calls"], aicache.summary()["hit_pct"]), (1, 90))

    def test_error_in_json_is_still_an_error(self):
        body = {"type": "result", "is_error": True, "result": "You've hit your session limit"}
        with self.assertRaises(ai.AIError) as e:
            self.ask(self.LONG, done(json.dumps(body), 1))
        self.assertIn("이용 한도", str(e.exception))

    def test_short_rules_and_other_clis_stay_the_same(self):
        for system, provider in (("짧은 안내", "claude_cli"), (self.LONG, "codex_cli")):
            s = self.ask(system, done("답"), provider)
            self.assertNotIn("--system-prompt-file", s["cmd"])
            self.assertTrue(s["input"].startswith(system))


class HaltTests(unittest.TestCase):
    """[그만]을 누르면 돌던 CLI 를 바로 끔 (진짜 프로그램으로)."""

    def run_py(self, code, halt, text="질문", timeout=20):
        return cliai._run([sys.executable, "-c", code], input=text, timeout=timeout, cwd=None, env={**os.environ, "PYTHONUTF8": "1"}, halt=halt)

    def test_running_program_is_killed(self):
        halt = threading.Event()
        threading.Timer(0.5, halt.set).start()
        began = time.monotonic()
        with self.assertRaises(ai.AIError) as e:
            self.run_py("import time; time.sleep(15)", halt)
        self.assertEqual(e.exception.kind, "halted")
        self.assertLess(time.monotonic() - began, 8)

    def test_answer_whole_when_not_stopped(self):
        r = self.run_py("import sys, time; s = sys.stdin.read(); print(len(s)); time.sleep(0.8); print('끝' * 50000)", threading.Event(), "가" * 200000)
        self.assertEqual((r.returncode, r.stdout.split()[0], len(r.stdout.split()[1])), (0, "200000", 50000))
        with self.assertRaises(subprocess.TimeoutExpired):
            self.run_py("import time; time.sleep(15)", threading.Event(), timeout=0.5)

    def test_stops_waiting_for_its_turn(self):
        halt = threading.Event()
        halt.set()
        with cliai._RUN_LOCK:
            self.assertRaises(ai.AIError, cliai._my_turn, 20, halt)
            self.assertFalse(cliai._my_turn(0.1, threading.Event()))
        self.assertTrue(cliai._my_turn(0.1, threading.Event()))
        cliai._RUN_LOCK.release()


class CliWorkTests(unittest.TestCase):
    """업무자료 AI 를 CLI 로 (선생님 허용 2026-11-27): 이름은 가려서 보냄, 기본은 LM Studio 그대로."""

    def setUp(self):
        gap = patch("desk.cliai.GAP_SECONDS", 0)   # 질문 사이 1초 쉼은 시험에서 빼고 (앱 값은 그대로)
        gap.start()
        self.addCleanup(gap.stop)
        self.env = Env()
        self.env.db.replace_students([{"number": 7, "name": "최별빛"}])
        self.env.config.update({"ai_local_guard": False})   # 로컬 LLM 거치기는 test_privacy 에서

    def tearDown(self):
        self.env.close()

    def test_default_stays_local(self):
        self.env.config.values["ai_model"] = "gemma"
        self.assertEqual(ai.pick_model(self.env.config), "gemma")

    def test_cli_work_masks_names_and_skips_lm_studio(self):
        self.env.config.update({"ai_work_provider": "claude_cli", "ai_claude_cli_model": "opus"})
        model = ai.pick_model(self.env.config)
        self.assertEqual(model, "cli:claude_cli:opus")
        self.assertEqual(ai.model_label(model), "Claude Code CLI · opus")
        with patch("desk.cliai.find", return_value="claude"), \
                patch("desk.cliai._run", return_value=done("요약")) as run, \
                patch("desk.ai._call") as lm:
            self.assertEqual(ai.ask(self.env.config["ai_base"], model, "최별빛 학생 결석 안내", db=self.env.db), "요약")
            lm.assert_not_called()
        sent = run.call_args.kwargs["input"]
        self.assertNotIn("최별빛", sent)
        self.assertIn("결석 안내", sent)
        self.assertIn("--model", run.call_args.args[0])

    def test_general_local_question_stays_on_lm_studio_when_work_ai_is_cli(self):
        """0.6.44: 일반 질문 '로컬' 은 업무자료 AI 를 CLI 로 골라도 LM Studio (예전엔 동의 없이 CLI 로 갔음)."""
        self.env.config.update({"ai_work_provider": "claude_cli", "ai_provider": "local"})
        self.env.config.values["ai_model"] = "gemma"
        with patch("desk.cliai._run") as run, \
                patch("desk.ai._call", return_value={"choices": [{"message": {"content": "답"}}]}) as lm:
            self.assertEqual(providers.ask(self.env.db, self.env.config, "광합성이 뭐야?"), "답")
        run.assert_not_called()
        self.assertEqual(lm.call_args.args[2]["model"], "gemma")
        self.assertEqual(ai.local_model(self.env.config), "gemma")
        self.assertEqual(ai.pick_model(self.env.config), "cli:claude_cli:")

    def test_vision_follows_desk_ai_setting(self):
        """0.6.150: 사진·스캔 읽기는 업무자료 AI 설정을 따름(CLI 면 LM Studio 를 부르지 않음, '이 PC 만' 이면 LM Studio)."""
        self.env.config.update({"ai_work_provider": "gemini_cli"})
        model = ai.vision_model(self.env.config)
        self.assertEqual(model, "cli:gemini_cli:")
        with patch("desk.cliai.find", return_value="gemini"), patch("desk.cliai._run", return_value=done("옮긴 글")) as run, patch("desk.ai._call") as lm:
            self.assertEqual(ai.read_image("http://example.com/v1", model, b"\xff\xd8\xffxx", db=self.env.db), "옮긴 글")
        run.assert_called_once()
        lm.assert_not_called()
        self.env.config.update({"ai_work_provider": "local"})
        self.env.config.values["ai_model"] = "gemma"
        self.assertEqual(ai.vision_model(self.env.config), "gemma")

    def test_item_summary_goes_through_cli(self):
        self.env.config.update({"ai_work_provider": "gemini_cli"})
        it = {"source": "cool", "title": "회의 안내", "id": 1}
        with patch("desk.cliai.find", return_value="gemini"), \
                patch("desk.cliai._run", return_value=done("- 11/30(월) · 회의")) as run:
            text = ai.summarize_item("http://127.0.0.1:1234/v1", ai.pick_model(self.env.config), it,
                                     "최별빛 관련 회의", ["최별빛"], db=self.env.db)
        self.assertTrue(text)
        self.assertEqual(run.call_args.args[0][:2], ["gemini", "--admin-policy"])   # 도구 막은 채로
        self.assertNotIn("최별빛", run.call_args.kwargs["input"])

    def test_bad_value_rejected(self):
        with self.assertRaises(ValueError):
            self.env.config.update({"ai_work_provider": "browser"})


class CliTelegramTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.fake = FakeTelegram()
        self.env.config.values.update(telegram_token="TEST:TOKEN", telegram_api_base=self.fake.base,
                                      ai_provider="claude_cli")
        self.bot = Bot(self.env.db, self.env.config, self.env.collector)
        self.bot.sync = True
        self.env.db.set_meta("telegram_chat_id", CHAT)

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def test_cli_asks_consent_with_cli_wording(self):
        with patch("desk.providers.ask") as ask:
            self.bot.handle_update(msg("/ask 달은 왜 빛나?"))
            text = self.fake.sent[-1]["text"]
            self.assertIn("Claude Code CLI로", text)
            self.assertIn("구독 이용 한도", text)
            ask.assert_not_called()


if __name__ == "__main__":
    unittest.main()


class AgyTests(unittest.TestCase):
    """2026-12-11 Antigravity CLI (구글 AI Pro 구독): 도구를 세 겹으로 막고 질문은 stream-json 한 줄."""

    RESULT_OK = ('{"event":"init","init":{"tools":["run_command"]}}\n'
                 '{"event":"result","result":{"status":"SUCCESS","response":"안녕하세요\\n"}}\n')

    def test_command_locks_every_tool(self):
        import json
        import os
        with tempfile.TemporaryDirectory() as cwd:
            cmd = cliai.command("agy_cli", "agy", "", cwd)
            self.assertEqual(cmd[0], "agy")
            self.assertNotIn("-p", cmd)                       # 질문은 명령줄이 아니라 표준 입력
            self.assertNotIn("--dangerously-skip-permissions", cmd)
            self.assertEqual(cmd[cmd.index("--input-format") + 1], "stream-json")
            self.assertEqual(cmd[cmd.index("--output-format") + 1], "stream-json")
            self.assertIn("--disable-slash-commands", cmd)
            self.assertNotIn("--model", cmd)
            settings = json.load(open(cmd[cmd.index("--settings") + 1], encoding="utf-8"))
            self.assertEqual(settings["toolPermission"], "strict")
            for rule in ("read_file(*)", "write_file(*)", "command(*)", "read_url(*)", "execute_url(*)", "mcp(*)"):
                self.assertIn(rule, settings["permissions"]["deny"])
            hooks = json.load(open(os.path.join(cwd, ".agents", "hooks.json"), encoding="utf-8"))
            group = hooks["desk-no-tools"]["PreToolUse"][0]
            self.assertEqual(group["matcher"], "*")
            self.assertIn('"decision":"deny"', group["hooks"][0]["command"])
            self.assertEqual(cliai.command("agy_cli", "agy", "gemini-4-neon-medium", cwd)[-2:], ["--model", "gemini-4-neon-medium"])
            with self.assertRaises(ai.AIError):
                cliai.command("agy_cli", "agy", "x; del *", cwd)

    def test_input_and_result(self):
        import json
        line = cliai.agy_input("시스템\n\n질문")
        self.assertTrue(line.endswith("\n"))
        self.assertEqual(json.loads(line), {"event": "user", "message": {"content": "시스템\n\n질문"}})
        self.assertEqual(cliai.agy_result(self.RESULT_OK), ("안녕하세요\n", ""))
        bad = '{"event":"result","result":{"status":"ERROR","error":"authentication required"}}\n'
        self.assertEqual(cliai.agy_result(bad), ("", "authentication required"))
        self.assertEqual(cliai.agy_result("not json"), ("", ""))

    def test_ask_sends_stdin_and_reads_answer(self):
        with patch("desk.cliai.find", return_value="agy"), patch("desk.cliai.GAP_SECONDS", 0), \
                patch("desk.cliai._run", return_value=done(self.RESULT_OK)) as run:
            self.assertEqual(cliai.ask("agy_cli", "", "질문", "시스템"), "안녕하세요")
        self.assertIn('"event": "user"', run.call_args.kwargs["input"])
        with patch("desk.cliai.find", return_value="agy"), patch("desk.cliai.GAP_SECONDS", 0), \
                patch("desk.cliai._run", return_value=done('{"event":"result","result":{"status":"ERROR","error":"authentication required"}}', 1)):
            with self.assertRaisesRegex(ai.AIError, "로그인 다시"):
                cliai.ask("agy_cli", "", "질문", "시스템")
        with patch("desk.cliai.find", return_value="agy"), patch("desk.cliai.GAP_SECONDS", 0), \
                patch("desk.cliai._run", return_value=done("", 2, "flag provided but not defined: -settings")):
            with self.assertRaisesRegex(ai.AIError, "agy update"):
                cliai.ask("agy_cli", "", "질문", "시스템")
        with patch("desk.cliai.find", return_value="agy"), patch("desk.cliai.GAP_SECONDS", 0), \
                patch("desk.cliai._run") as run:
            with self.assertRaisesRegex(ai.AIError, "그림"):
                cliai.ask("agy_cli", "", "질문", "시스템", images=[b"\x89PNG\r\n\x1a\nxx"])
            run.assert_not_called()

    def test_gemini_google_login_cut_points_to_antigravity(self):
        err = "This client is no longer supported for Gemini Code Assist for individuals."
        with patch("desk.cliai.find", return_value="gemini"), patch("desk.cliai.GAP_SECONDS", 0), \
                patch("desk.cliai._run", return_value=done("", 1, err)):
            with self.assertRaises(ai.AIError) as cm:
                cliai.ask("gemini_cli", "", "연결 확인", "시스템")
        self.assertIn("Antigravity CLI", str(cm.exception))
        self.assertTrue(cm.exception.fatal)

    def test_models_from_agy(self):
        out = "gemini-4-neon-medium\tGemini 4 Neon (Medium)\nclaude-opus-5-5-high\tClaude Opus 5.5 (High)\n"
        with patch("desk.cliai.find", return_value="agy"), \
                patch("desk.cliai.subprocess.run", return_value=done(out)):
            self.assertEqual(cliai.models("agy_cli"), ["gemini-4-neon-medium", "claude-opus-5-5-high"])
