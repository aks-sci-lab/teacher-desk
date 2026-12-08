"""수행평가 채점 앱(EvalAI) 전용 두 번째 문 (0.6.124).

채점 앱은 데스크와 다른 주소(127.0.0.1:<데스크 포트+1>)에서만 엽니다.
- 같은 주소였다면 채점 앱 안의 스크립트가 데스크 화면(토큰·조퇴·상담 기록)을 만질 수 있습니다.
  주소를 나누면 브라우저가 벽을 세워 주고, 브라우저 저장소(채점 자료)도 데스크와 저절로 나뉩니다.
- 이 문은 /exam/ 의 화면 파일만 줍니다. 데스크 API 는 열지 않습니다.
- 보안 규칙(EXAM_CSP): 채점 앱은 이 PC(같은 문)와 jsdelivr(라이브러리 받기)에만 연결할 수 있습니다.
  외부 AI·네이버 OCR·구글 Apps Script·LM Studio 로 직접 보내지 못합니다.
- 0.6.127 AI 연결: 이 문이 EvalAI 데스크톱 프로그램(EvalAI.exe)과 같은 모양의 'CLI 중계' 주소를 엽니다
  (/v1/models · /v1/chat/completions). 요청은 desk/examai.py 가 데스크 ⚙ 설정 → AI 의 연결로 보냅니다.
  암호(token)는 켤 때마다 새로 만들어 화면 파일에만 넣어 주고, 모든 AI 요청은 이 암호가 있어야 받습니다.
- 데스크 화면(127.0.0.1:<데스크 포트>, 웹 게시 뒤에는 공식 웹 주소 화면도) 안에서만 iframe 으로 띄울 수 있습니다(frame-ancestors).
"""

import hmac
import json
import mimetypes
import secrets
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from . import webhost
from .config import APP_DIR

EXAM_DIR = APP_DIR / "web" / "exam"
# M1(2026-12-08) 채점 앱을 여러 파일로 나눔 → 종류를 직접 정함(윈도우 레지스트리가 .js 를 text/plain 으로 알면
# nosniff 때문에 스크립트가 안 돎)
TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json"}
MAX_BODY = 64 * 1024 * 1024   # 답안 그림 여러 장(데이터 주소)이 한 요청에 들어감
BRIDGE = "eval-ai-cli-bridge"  # 채점 앱이 '데스크톱 연결'로 알아보는 이름


def exam_port(desk_port):
    return int(desk_port) + 1


def exam_csp(desk_port):
    d = int(desk_port)
    return ("default-src 'self'; "
            # EvalAI 는 스크립트·onclick 이 HTML 안에 있어 'unsafe-inline' 이 필요 — 그래서 주소를 데스크와 나눔
            "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net https://cdn.sheetjs.com; "
            "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; font-src 'self' data: https://cdn.jsdelivr.net; "
            "img-src 'self' data: blob:; media-src 'self' data: blob:; worker-src 'self' blob:; "
            "connect-src 'self' data: blob: https://cdn.jsdelivr.net; "
            f"frame-ancestors http://127.0.0.1:{d} http://localhost:{d} {webhost.OFFICIAL_ORIGIN}; "   # 웹 게시 H1: 공식 웹 화면 안에서도
            "object-src 'none'; base-uri 'none'; form-action 'none'")


def make_handler(desk_port, config=None, token=None):
    """config·token 이 없으면 화면 파일만 줌(AI 주소는 꺼짐)."""
    port = exam_port(desk_port)
    allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
    allowed_origins = {f"http://{h}" for h in allowed_hosts}
    csp = exam_csp(desk_port)
    ai_on = config is not None and bool(token)
    inject = ("<script>window.EVALAI_DESKTOP=" + json.dumps(
        {"token": token, "base": f"http://127.0.0.1:{port}/v1", "ver": "desk"}) + "</script>").encode() if ai_on else b""

    class Handler(BaseHTTPRequestHandler):
        server_version = "TeacherDesk-Exam"

        def log_message(self, fmt, *args):
            pass

        def send(self, status, body, ctype, extra=None):
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def fail(self, status, msg):
            self.send(status, msg.encode("utf-8"), "text/plain; charset=utf-8")

        def send_json(self, status, data):
            self.send(status, json.dumps(data, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8",
                      {"Cache-Control": "no-store"})

        def error_json(self, status, msg):
            self.send_json(status, {"error": {"message": msg, "type": "desk_error"}})

        def host_ok(self):
            if self.headers.get("Host", "") in allowed_hosts:
                return True
            self.fail(403, "허용되지 않은 주소입니다")
            return False

        def authed(self):
            got = self.headers.get("Authorization", "")
            if ai_on and hmac.compare_digest(got.encode(), f"Bearer {token}".encode()):
                return True
            self.error_json(401, "연결 암호가 맞지 않습니다. 평가 화면을 새로 고친 뒤(F5) 다시 하세요 — 자료는 그대로입니다.")
            return False

        def do_GET(self):
            if not self.host_ok():
                return
            path = urlparse(self.path).path
            if path == "/" and ai_on:   # 채점 앱이 '데스크톱 연결'인지 확인하는 곳 (비밀 없음)
                from . import cliai
                return self.send_json(200, {"app": BRIDGE, "ready": True, "desk": True,
                                            "cli": {"claude": bool(cliai.find("claude_cli")),
                                                    "gemini": bool(cliai.find("gemini_cli")),
                                                    "codex": bool(cliai.find("codex_cli")), "agy": False}})
            if path in ("/v1/models", "/cli/status"):
                if not self.authed():
                    return
                if path == "/cli/status":
                    return self.send_json(200, {"state": {}})
                from . import examai
                return self.send_json(200, {"object": "list", "data": [
                    {"id": m, "object": "model", "owned_by": "teacher-desk"} for m in examai.models(config)]})
            if path in ("/", "/exam", "/exam/"):
                path = "/exam/index.html"
            if not path.startswith("/exam/"):
                return self.fail(404, "없는 파일입니다")
            root = EXAM_DIR.resolve()
            target = (EXAM_DIR / path[len("/exam/"):]).resolve()
            if root not in target.parents or not target.is_file():
                return self.fail(404, "없는 파일입니다")
            ctype = TYPES.get(target.suffix.lower()) or mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype == "application/javascript" or ctype == "application/json":
                ctype += "; charset=utf-8"
            extra = {"Cache-Control": "no-cache"}
            body = target.read_bytes()
            if target.suffix.lower() == ".html":
                extra["Content-Security-Policy"] = csp
                if inject:   # 이번에 켤 때 만든 암호를 화면에만 넣어 줌 (저장 안 함)
                    extra["Cache-Control"] = "no-store"
                    body = body.replace(b"<head>", b"<head>" + inject, 1)
            self.send(200, body, ctype, extra)

        do_HEAD = do_GET

        def do_POST(self):
            if not self.host_ok():
                return
            path = urlparse(self.path).path
            if not ai_on or not (path.startswith("/v1/") or path in ("/update/check", "/cli/connect", "/setcli")):
                return self.fail(405, "허용되지 않은 요청")
            origin = self.headers.get("Origin")
            if origin is not None and origin not in allowed_origins:
                return self.fail(403, "허용되지 않은 요청")
            if not self.authed():
                return
            try:
                size = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                size = -1
            if size < 0 or size > MAX_BODY:
                return self.error_json(413, "보낼 자료가 너무 큽니다(64MB 넘음). 그림 수를 줄여 다시 하세요.")
            raw = self.rfile.read(size) if size else b""
            if path == "/update/check":   # 채점 앱 업데이트는 데스크 업데이트가 함께 함
                return self.send_json(200, {"step": "none", "desk": True})
            if path in ("/cli/connect", "/setcli"):
                return self.error_json(403, "업무 데스크 안에서는 ⚙ 설정 → AI 에서 연결을 고릅니다(평가 화면에서 설치·로그인하지 않음).")
            if path != "/v1/chat/completions":
                return self.error_json(404, "없는 주소입니다")
            try:
                body = json.loads(raw.decode("utf-8"))
                if not isinstance(body, dict):
                    raise ValueError
            except (UnicodeDecodeError, ValueError):
                return self.error_json(400, "요청 모양이 잘못되었습니다.")
            from . import examai
            try:
                text = examai.chat(config, body)
            except examai.ExamAIError as e:
                return self.error_json(e.status, str(e))
            except Exception as e:   # noqa: BLE001 — 예상 못 한 오류도 채점 앱이 읽을 수 있는 모양으로
                return self.error_json(500, f"데스크에서 AI 요청을 처리하지 못했습니다({type(e).__name__}).")
            self.send_json(200, {"id": "desk-" + secrets.token_hex(6), "object": "chat.completion",
                                 "model": body.get("model"),
                                 "choices": [{"index": 0, "finish_reason": "stop",
                                              "message": {"role": "assistant", "content": text}}]})

        def do_PUT(self):
            self.fail(405, "허용되지 않은 요청")

        do_PATCH = do_DELETE = do_OPTIONS = do_PUT

    return Handler


def start(desk_port, log=print, config=None):
    """뒤에서 두 번째 문을 엶. 포트를 못 쓰면 None(채점 화면만 안 열리고 데스크는 그대로).
    config 를 주면 AI 연결 주소도 엶(암호는 켤 때마다 새로)."""
    if not (EXAM_DIR / "index.html").is_file():
        return None
    try:
        httpd = ThreadingHTTPServer(("127.0.0.1", exam_port(desk_port)), make_handler(desk_port, config, secrets.token_urlsafe(32) if config is not None else None))
    except OSError:
        log(f"수행평가 채점 화면용 {exam_port(desk_port)}번 포트를 쓸 수 없어 채점 화면을 열지 않습니다.")
        return None
    threading.Thread(target=httpd.serve_forever, name="exam-gate", daemon=True).start()
    return httpd
