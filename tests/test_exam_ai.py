"""0.6.127 평가 앱(EvalAI) AI 연결: 두 번째 문의 'CLI 중계' 주소 · 데스크 설정 AI 로 보내기 (가짜 CLI·API)."""

import base64
import http.client
import json
from pathlib import Path
import subprocess
import threading
import unittest
from http.server import ThreadingHTTPServer
from unittest import mock

from desk import examai, examgate, seteuk_text

PNG = "data:image/png;base64," + base64.b64encode(b"\x89PNG fake").decode()


def fake_config(**kw):
    c = {"ai_enabled": True, "exam_ai_ok": True, "ai_work_provider": "anthropic",
         "ai_claude_cli_model": "", "ai_gemini_cli_model": "", "ai_codex_cli_model": "", "ai_agy_cli_model": "",
         "ai_anthropic_key": "sk-ant-fake", "ai_anthropic_model": "claude-sonnet-5-5",
         "ai_openai_key": "", "ai_openai_model": "", "ai_gemini_key": "", "ai_gemini_model": "",
         "ai_compat_key": "", "ai_compat_model": "", "ai_compat_base": ""}
    c.update(kw)
    return c


def no_cli(provider):
    return None


class ModelTests(unittest.TestCase):
    def test_only_registered_connections_work_provider_first(self):
        cfg = fake_config(ai_openai_key="sk-x", ai_openai_model="gpt-5")
        with mock.patch.object(examai.cliai, "find", lambda p: "/bin/claude" if p == "claude_cli" else None):
            ids = examai.models(cfg)
        self.assertEqual(ids[0], "desk-cli/anthropic.claude-sonnet-5-5")
        self.assertIn("desk-cli/claude_cli.sonnet", ids)
        self.assertIn("desk-cli/openai.gpt-5", ids)
        self.assertFalse(any("gemini" in i for i in ids))
        with mock.patch.object(examai.cliai, "find", no_cli):
            with self.assertRaises(examai.ExamAIError):
                examai.parse_model(cfg, "desk-cli/claude_cli.sonnet")
            with self.assertRaises(examai.ExamAIError):
                examai.parse_model(cfg, "desk-cli/anthropic.bad name;rm")

    def test_chosen_api_without_model_is_told_not_replaced(self):
        """점검 115: 데스크에서 고른 API 의 모델이 비었으면 말없이 다른 AI 로 채점하지 않음."""
        cfg = fake_config(ai_work_provider="openai", ai_openai_key="sk-x", ai_openai_model="")
        with mock.patch.object(examai.cliai, "find", lambda p: "/bin/claude"):
            with self.assertRaisesRegex(examai.ExamAIError, "모델이 비어"):
                examai.models(cfg)

    def test_split_messages_keeps_images_and_system(self):
        system, text, images = examai.split_messages([
            {"role": "system", "content": "채점 규칙"},
            {"role": "user", "content": [{"type": "text", "text": "김가온 답안 채점"},
                                         {"type": "image_url", "image_url": {"url": PNG}}]}])
        self.assertEqual(system, "채점 규칙")
        self.assertIn("김가온", text)   # 선생님 결정: 평가 앱은 이름을 가리지 않음
        self.assertEqual(images, [("image/png", b"\x89PNG fake")])
        with self.assertRaises(examai.ExamAIError):
            examai.split_messages([{"role": "user", "content": [
                {"type": "image_url", "image_url": {"url": "https://evil.example/a.png"}}]}])


class ChatTests(unittest.TestCase):
    def test_api_gets_text_and_image_unmasked(self):
        seen = {}

        def fake_request(url, headers, payload, timeout=90):
            seen.update(url=url, payload=payload)
            return {"content": [{"type": "text", "text": "점수 8"}]}

        with mock.patch.object(examai.providers, "_request", fake_request), mock.patch.object(examai.cliai, "find", no_cli):
            out = examai.chat(fake_config(), {"model": "desk-cli/anthropic.claude-sonnet-5-5", "messages": [
                {"role": "user", "content": [{"type": "text", "text": "이하늘 답안"},
                                             {"type": "image_url", "image_url": {"url": PNG}}]}]})
        self.assertEqual(out, "점수 8")
        self.assertEqual(seen["url"], "https://api.anthropic.com/v1/messages")
        content = seen["payload"]["messages"][0]["content"]
        self.assertEqual(content[0]["type"], "image")
        self.assertIn("이하늘", content[-1]["text"])

    def test_api_caches_grading_rules(self):
        """채점 기준(system)은 학생마다 같아 캐시: Claude cache_control, OpenAI prompt_cache_key (providers 와 같은 방식)."""
        seen = []

        def fake_request(url, headers, payload, timeout=90):
            seen.append(payload)
            if "anthropic" in url:
                return {"content": [{"type": "text", "text": "점수 8"}], "usage": {"cache_read_input_tokens": 900}}
            return {"output": [{"type": "message", "content": [{"type": "output_text", "text": "점수 7"}]}]}

        rules = "한국 고등학교 서술형 채점 보조.\n채점 기준: 가설·변인·결론을 모두 쓰면 만점. " * 12
        msgs = [{"role": "system", "content": "요청한 JSON만 출력하세요."},
                {"role": "user", "content": rules + "\n학생 답안 전사:\n이하늘 답안"}]
        cfg = fake_config(ai_openai_key="sk-x", ai_openai_model="gpt-5")
        with mock.patch.object(examai.providers, "_request", fake_request), mock.patch.object(examai.cliai, "find", no_cli):
            examai.chat(cfg, {"model": "desk-cli/anthropic.claude-sonnet-5-5", "messages": msgs})
            examai.chat(cfg, {"model": "desk-cli/openai.gpt-5", "messages": msgs})
        self.assertEqual(seen[0]["system"][0]["cache_control"], {"type": "ephemeral"})
        self.assertIn("diagnostics", seen[0])   # 캐시 진단(aicache)도 데스크 AI 와 같이
        content = seen[0]["messages"][0]["content"]
        self.assertEqual(content[0], {"type": "text", "text": rules, "cache_control": {"type": "ephemeral"}})
        self.assertIn("이하늘", content[1]["text"])          # 학생 답안은 캐시 지점 뒤
        self.assertNotIn("cache_control", content[1])
        self.assertTrue(seen[1]["prompt_cache_key"].startswith("td-"))
        self.assertNotIn("채점", seen[1]["prompt_cache_key"])

    def test_stop_reason_and_usage_of_each_provider(self):
        why, used = examai.why_stopped, examai.tokens_used
        self.assertEqual([why("anthropic", {"stop_reason": r}) for r in ("end_turn", "max_tokens", "refusal", None)],
                         ["stop", "length", "content_filter", "stop"])
        self.assertEqual(why("openai", {"status": "incomplete", "incomplete_details": {"reason": "max_output_tokens"}}), "length")
        self.assertEqual(why("openai", {"status": "incomplete", "incomplete_details": {"reason": "content_filter"}}), "content_filter")
        self.assertEqual(why("openai", {"status": "completed"}), "stop")
        self.assertEqual([why("gemini", {"candidates": [{"finishReason": r}]}) for r in ("STOP", "MAX_TOKENS", "SAFETY", "RECITATION")],
                         ["stop", "length", "content_filter", "content_filter"])
        self.assertEqual(why("gemini", {"promptFeedback": {"blockReason": "PROHIBITED_CONTENT"}}), "content_filter")
        self.assertEqual([why("compat", {"choices": [{"finish_reason": r}]}) for r in ("stop", "length", "content_filter")],
                         ["stop", "length", "content_filter"])
        self.assertEqual(why("compat", {}), "stop")
        g = used("gemini", {"usageMetadata": {"promptTokenCount": 700, "cachedContentTokenCount": 200,
                                              "candidatesTokenCount": 30, "thoughtsTokenCount": 500}})
        self.assertEqual((g["prompt_tokens"], g["completion_tokens"], g["completion_tokens_details"]["reasoning_tokens"]), (700, 530, 500))
        o = used("openai", {"usage": {"input_tokens": 400, "output_tokens": 90, "input_tokens_details": {"cached_tokens": 300},
                                      "output_tokens_details": {"reasoning_tokens": 64}}})
        self.assertEqual((o["prompt_tokens"], o["completion_tokens"], o["prompt_tokens_details"]["cached_tokens"],
                          o["completion_tokens_details"]["reasoning_tokens"]), (400, 90, 300, 64))
        c = used("compat", {"usage": {"prompt_tokens": 55, "completion_tokens": 7}})
        self.assertEqual((c["prompt_tokens"], c["completion_tokens"], c["total_tokens"]), (55, 7, 62))
        self.assertIsNone(used("compat", {}))

    def test_grading_marks_match_exam_app(self):
        """경계 글이 채점 앱(web/exam)의 채점 글과 같아야 캐시가 걸림 — 앱 글을 바꾸면 여기서 알림."""
        from tests.test_exam import exam_source
        app = exam_source()
        self.assertIn("\\n${INJ}학생 답안 전사:\\n", app)          # 한 명 채점
        self.assertIn("\n학생 답안 ${items.length}건:", app)        # 묶음 채점
        self.assertEqual(examai._split_grading("짧은 글\n학생 답안 전사:\n답"), ("", "짧은 글\n학생 답안 전사:\n답"))

    def test_teacher_note_for_one_student_stays_out_of_cached_part(self):
        from tests.test_exam import exam_source
        self.assertIn("\\n교사 판정(", exam_source())
        rules = "채점 기준입니다. " * 60
        self.assertEqual(examai._split_grading(rules + "\n교사 판정(반드시): 부분 인정\n학생 답안 전사:\n답")[0], rules)

    def test_claude_cli_puts_rules_in_system_file(self):
        seen, rules = {}, "채점 기준입니다. " * 60

        def fake_run(cmd, *, input, timeout, cwd, env):  # noqa: A002
            with open(cmd[cmd.index("--system-prompt-file") + 1], encoding="utf-8") as f:
                seen.update(system=f.read(), input=input)
            line = {"type": "result", "result": "점수 8", "is_error": False, "usage": {"input_tokens": 10, "cache_read_input_tokens": 90}}
            return mock.Mock(returncode=0, stdout=json.dumps(line), stderr="")
        examai.aicache.reset()
        self.addCleanup(examai.aicache.reset)
        with mock.patch.object(examai.cliai, "need", lambda p: "claude"), mock.patch.object(examai.cliai, "_run", fake_run):
            self.assertEqual(examai._cli("claude_cli", "opus", "JSON만", rules + "\n학생 답안 전사:\n이하늘 답", []), "점수 8")
        self.assertEqual(seen["system"], "JSON만\n\n" + rules)
        self.assertNotIn("이하늘", seen["system"])
        self.assertIn("이하늘", json.loads(seen["input"])["message"]["content"][0]["text"])
        self.assertEqual(examai.aicache.summary()["hit_pct"], 90)

    def test_ai_off_is_refused(self):
        with self.assertRaises(examai.ExamAIError) as cm:
            examai.chat(fake_config(ai_enabled=False), {"model": "desk-cli/anthropic.x", "messages": []})
        self.assertEqual(cm.exception.status, 403)

    def test_no_consent_is_refused(self):
        """공유 준비 ③: 새 설치(동의 전)는 학생 답안을 외부로 보내지 않음."""
        with self.assertRaises(examai.ExamAIError) as cm:
            examai.chat(fake_config(exam_ai_ok=False), {"model": "desk-cli/anthropic.x", "messages": []})
        self.assertEqual(cm.exception.status, 403)
        self.assertIn("동의", str(cm.exception))

    def test_claude_cli_gets_images_by_stream_json_without_tools(self):
        seen = {}

        def fake_run(cmd, *, input, timeout, cwd, env):  # noqa: A002
            seen.update(cmd=cmd, input=input)
            lines = [json.dumps({"type": "system"}), json.dumps({"type": "result", "result": "전사 끝", "is_error": False})]
            return subprocess.CompletedProcess(cmd, 0, "\n".join(lines), "")

        with mock.patch.object(examai.cliai, "find", lambda p: "/bin/claude" if p == "claude_cli" else None), \
                mock.patch.object(examai.cliai, "_run", fake_run):
            out = examai.chat(fake_config(), {"model": "desk-cli/claude_cli.sonnet", "messages": [
                {"role": "user", "content": [{"type": "text", "text": "글자 읽기"},
                                             {"type": "image_url", "image_url": {"url": PNG}}]}]})
        self.assertEqual(out, "전사 끝")
        cmd = seen["cmd"]
        self.assertEqual(cmd[cmd.index("--tools") + 1], "")
        self.assertIn("--setting-sources=", cmd)   # 2026-12-24 이 PC 의 CLAUDE.md·훅은 안 읽음
        self.assertTrue(cmd[cmd.index("--plugin-dir") + 1].endswith("desk-quiet"))
        self.assertIn("--no-session-persistence", cmd)
        msg = json.loads(seen["input"])
        self.assertEqual([c["type"] for c in msg["message"]["content"]], ["text", "image"])

    def test_agy_cli_runs_with_tools_locked(self):
        """2026-12-11 Antigravity CLI: 훅·설정으로 도구를 막고, 질문은 stream-json 한 줄, 그림은 안 보냄."""
        seen = {}

        def fake_run(cmd, *, input, timeout, cwd, env):  # noqa: A002
            seen["cmd"], seen["input"] = list(cmd), input
            seen["hooks"] = (Path(cwd) / ".agents" / "hooks.json").read_text(encoding="utf-8")
            return subprocess.CompletedProcess(cmd, 0, '{"event":"result","result":{"status":"SUCCESS","response":"채점 끝"}}\n', "")

        with mock.patch.object(examai.cliai, "find", {"agy_cli": "/bin/agy"}.get), mock.patch.object(examai.cliai, "_run", fake_run):
            self.assertIn("desk-cli/agy_cli.gemini-4-carbon-medium", examai.models(fake_config()))
            out = examai.chat(fake_config(), {"model": "desk-cli/agy_cli.gemini-4-carbon-medium", "messages": [
                {"role": "user", "content": [{"type": "text", "text": "채점"}]}]})
            self.assertEqual(out, "채점 끝")
            with self.assertRaises(examai.ExamAIError):
                examai.chat(fake_config(), {"model": "desk-cli/agy_cli.gemini-4-carbon-medium", "messages": [
                    {"role": "user", "content": [{"type": "text", "text": "채점"},
                                                 {"type": "image_url", "image_url": {"url": PNG}}]}]})
        self.assertIn("--settings", seen["cmd"])
        self.assertNotIn("--dangerously-skip-permissions", seen["cmd"])
        self.assertEqual(json.loads(seen["input"])["event"], "user")
        self.assertIn('"decision":"deny"', json.loads(seen["hooks"])["desk-no-tools"]["PreToolUse"][0]["hooks"][0]["command"])

    def test_codex_and_gemini_cli_run_without_tools(self):
        """2026-12-10 보안: 채점 앱의 Codex·Gemini CLI 도 명령 실행·파일 읽기·웹 검색 도구를 끈 채로."""
        seen = {}

        def fake_run(cmd, *, input, timeout, cwd, env):  # noqa: A002
            seen[cmd[0]] = list(cmd)
            if "--admin-policy" in cmd:
                seen["policy"] = Path(cmd[cmd.index("--admin-policy") + 1]).read_text(encoding="utf-8")
            return subprocess.CompletedProcess(cmd, 0, "채점 끝", "")

        found = {"codex_cli": "/bin/codex", "gemini_cli": "/bin/gemini"}
        with mock.patch.object(examai.cliai, "find", found.get), mock.patch.object(examai.cliai, "_run", fake_run):
            for model in ("desk-cli/codex_cli.gpt-5", "desk-cli/gemini_cli.gemini-2.5-pro"):
                out = examai.chat(fake_config(), {"model": model, "messages": [
                    {"role": "user", "content": [{"type": "text", "text": "채점"}]}]})
                self.assertEqual(out, "채점 끝")
        codex = " ".join(seen["/bin/codex"])
        for part in ("--sandbox read-only", "--disable shell_tool", "--disable unified_exec", "-c web_search=disabled"):
            self.assertIn(part, codex)
        self.assertIn('decision = "deny"', seen["policy"])


class GateAITests(unittest.TestCase):
    TOKEN = "t" * 40

    @classmethod
    def setUpClass(cls):
        cls.config = fake_config()
        for _ in range(20):
            probe = ThreadingHTTPServer(("127.0.0.1", 0), None)
            desk = probe.server_address[1]
            probe.server_close()
            try:
                cls.httpd = ThreadingHTTPServer(("127.0.0.1", desk + 1),
                                                examgate.make_handler(desk, cls.config, cls.TOKEN))
                break
            except OSError:
                continue
        cls.port = desk + 1
        threading.Thread(target=cls.httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def req(self, method, path, body=None, token=True, origin=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        headers = {"Host": f"127.0.0.1:{self.port}"}
        if token:
            headers["Authorization"] = f"Bearer {self.TOKEN if token is True else token}"
        if origin:
            headers["Origin"] = origin
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        c.request(method, path, body=data, headers=headers)
        r = c.getresponse()
        raw = r.read()
        c.close()
        return r.status, raw

    def test_page_gets_token_and_root_says_bridge(self):
        status, raw = self.req("GET", "/exam/", token=False)
        self.assertEqual(status, 200)
        self.assertIn(b"window.EVALAI_DESKTOP=", raw)
        self.assertIn(self.TOKEN.encode(), raw)
        got = json.loads(raw.split(b"window.EVALAI_DESKTOP=")[1].split(b"</script>")[0])["seteuk"]   # 세특 말투는 데스크 한 곳에서
        self.assertEqual((got["tone"], got["plain"]), (seteuk_text.TONE, seteuk_text.NO_MEMO))
        self.assertTrue("{text}" in got["shrink"] and "{limit}자" in got["shrink"])
        status, raw = self.req("GET", "/", token=False)
        info = json.loads(raw)
        self.assertEqual(info["app"], "eval-ai-cli-bridge")
        self.assertNotIn(self.TOKEN, raw.decode())

    def test_models_and_chat_need_token(self):
        self.assertEqual(self.req("GET", "/v1/models", token=False)[0], 401)
        self.assertEqual(self.req("GET", "/v1/models", token="wrong")[0], 401)
        with mock.patch.object(examai.cliai, "find", no_cli):
            status, raw = self.req("GET", "/v1/models")
        self.assertEqual(status, 200)
        self.assertEqual([m["id"] for m in json.loads(raw)["data"]], ["desk-cli/anthropic.claude-sonnet-5-5"])
        body = {"model": "desk-cli/anthropic.claude-sonnet-5-5", "messages": [{"role": "user", "content": "안녕"}]}
        self.assertEqual(self.req("POST", "/v1/chat/completions", body, token=False)[0], 401)
        self.assertEqual(self.req("POST", "/v1/chat/completions", body, origin="https://evil.example")[0], 403)
        with mock.patch.object(examai.providers, "_request", lambda *a, **k: {"content": [{"type": "text", "text": "네"}]}), \
                mock.patch.object(examai.cliai, "find", no_cli):
            status, raw = self.req("POST", "/v1/chat/completions", body, origin=f"http://127.0.0.1:{self.port}")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(raw)["choices"][0]["message"]["content"], "네")

    def test_real_stop_reason_and_usage_reach_the_exam_app(self):
        """문이 늘 'stop' 이라 하고 쓴 토큰을 버려, 채점 앱이 잘린 답을 못 알아채고 비용도 어림으로만 셌음 (코드 분석 리포트)."""
        body = {"model": "desk-cli/anthropic.claude-sonnet-5-5", "messages": [{"role": "user", "content": "이하늘 답안 채점"}]}
        cut = {"content": [{"type": "text", "text": '{"results":[{"id":"a1","score":3},{"id":"a2"'}], "stop_reason": "max_tokens",
               "usage": {"input_tokens": 100, "cache_read_input_tokens": 900, "cache_creation_input_tokens": 50, "output_tokens": 16000}}
        with mock.patch.object(examai.providers, "_request", lambda *a, **k: cut), mock.patch.object(examai.cliai, "find", no_cli):
            status, raw = self.req("POST", "/v1/chat/completions", body)
        d = json.loads(raw)
        self.assertEqual((status, d["choices"][0]["finish_reason"]), (200, "length"))
        self.assertTrue(d["choices"][0]["message"]["content"].startswith('{"results"'))      # 잘린 글도 그대로 (앱이 읽을 만큼 읽음)
        self.assertEqual((d["usage"]["prompt_tokens"], d["usage"]["completion_tokens"]), (1050, 16000))
        self.assertEqual(d["usage"]["prompt_tokens_details"]["cached_tokens"], 900)
        done = {"content": [{"type": "text", "text": "점수 8"}], "stop_reason": "end_turn"}
        with mock.patch.object(examai.providers, "_request", lambda *a, **k: done), mock.patch.object(examai.cliai, "find", no_cli):
            d = json.loads(self.req("POST", "/v1/chat/completions", body)[1])
        self.assertEqual(d["choices"][0]["finish_reason"], "stop")
        self.assertNotIn("usage", d)                                                          # 모르는 값은 지어내지 않음 (앱이 어림)

    def test_empty_answer_keeps_its_reason_instead_of_server_error(self):
        """빈 답을 502 로 바꾸면 화면이 '서버 오류'로 알고 같은 요청을 5번 더 보냄 → 까닭과 함께 200 으로."""
        body = {"model": "desk-cli/anthropic.claude-sonnet-5-5", "messages": [{"role": "user", "content": "채점"}]}
        for answer, why in (({"content": [], "stop_reason": "max_tokens", "usage": {"input_tokens": 10, "output_tokens": 16000}}, "length"),
                            ({"content": [], "stop_reason": "refusal"}, "content_filter"), ({"content": []}, "stop")):
            with mock.patch.object(examai.providers, "_request", lambda *a, **k: answer), mock.patch.object(examai.cliai, "find", no_cli):
                status, raw = self.req("POST", "/v1/chat/completions", body)
            choice = json.loads(raw)["choices"][0]
            self.assertEqual((status, choice["finish_reason"], choice["message"]["content"]), (200, why, ""))
        from tests.test_exam import exam_source
        self.assertIn("출력 길이 제한${deskCx(n)?'':`(${mt}토큰)`}에 걸려", exam_source())   # 데스크 연결엔 화면이 정한 숫자를 적지 않음(한도는 데스크 것)

    def test_errors_come_back_in_openai_shape(self):
        with mock.patch.object(examai.cliai, "find", no_cli):
            status, raw = self.req("POST", "/v1/chat/completions",
                                   {"model": "desk-cli/gemini.x", "messages": [{"role": "user", "content": "a"}]})
        self.assertEqual(status, 400)
        self.assertIn("설정", json.loads(raw)["error"]["message"])

    def test_old_cli_and_update_doors_are_gone(self):
        # M2: 채점 앱 안의 CLI 설치·로그인·따로 업데이트 길은 없앰 — 두 번째 문도 받지 않음
        for path in ("/cli/connect", "/setcli", "/update/check"):
            self.assertEqual(self.req("POST", path, {})[0], 405, path)
        self.assertEqual(self.req("GET", "/cli/status")[0], 404)


if __name__ == "__main__":
    unittest.main()
