"""0.6.127 평가 앱(EvalAI) AI 연결: 두 번째 문의 'CLI 중계' 주소 · 데스크 설정 AI 로 보내기 (가짜 CLI·API)."""

import base64
import http.client
import json
import subprocess
import threading
import unittest
from http.server import ThreadingHTTPServer
from unittest import mock

from desk import examai, examgate

PNG = "data:image/png;base64," + base64.b64encode(b"\x89PNG fake").decode()


def fake_config(**kw):
    c = {"ai_enabled": True, "exam_ai_ok": True, "ai_work_provider": "anthropic",
         "ai_claude_cli_model": "", "ai_gemini_cli_model": "", "ai_codex_cli_model": "",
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
        self.assertIn("--no-session-persistence", cmd)
        msg = json.loads(seen["input"])
        self.assertEqual([c["type"] for c in msg["message"]["content"]], ["text", "image"])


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
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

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

    def test_errors_come_back_in_openai_shape(self):
        with mock.patch.object(examai.cliai, "find", no_cli):
            status, raw = self.req("POST", "/v1/chat/completions",
                                   {"model": "desk-cli/gemini.x", "messages": [{"role": "user", "content": "a"}]})
        self.assertEqual(status, 400)
        self.assertIn("설정", json.loads(raw)["error"]["message"])
        status, raw = self.req("POST", "/cli/connect", {"name": "claude"})
        self.assertEqual(status, 403)
        self.assertEqual(json.loads(self.req("POST", "/update/check", {})[1])["step"], "none")
        self.assertEqual(json.loads(self.req("GET", "/cli/status")[1]), {"state": {}})


if __name__ == "__main__":
    unittest.main()
