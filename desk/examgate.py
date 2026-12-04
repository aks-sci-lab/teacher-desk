"""수행평가 채점 앱(EvalAI) 전용 두 번째 문 (0.6.124).

채점 앱은 데스크와 다른 주소(127.0.0.1:<데스크 포트+1>)에서만 엽니다.
- 같은 주소였다면 채점 앱 안의 스크립트가 데스크 화면(토큰·조퇴·상담 기록)을 만질 수 있습니다.
  주소를 나누면 브라우저가 벽을 세워 주고, 브라우저 저장소(채점 자료)도 데스크와 저절로 나뉩니다.
- 이 문은 /exam/ 의 화면 파일만 줍니다. 데스크 API 는 열지 않습니다.
- 보안 규칙(EXAM_CSP): 채점 앱은 이 PC(같은 문)와 jsdelivr(라이브러리 받기)에만 연결할 수 있습니다.
  외부 AI·네이버 OCR·구글 Apps Script·LM Studio 로 직접 보내지 못합니다(AI 연결은 다음 단계에서 데스크를 거쳐).
- 데스크 화면(127.0.0.1:<데스크 포트>) 안에서만 iframe 으로 띄울 수 있습니다(frame-ancestors).
"""

import mimetypes
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from .config import APP_DIR

EXAM_DIR = APP_DIR / "web" / "exam"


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
            f"frame-ancestors http://127.0.0.1:{d} http://localhost:{d}; "
            "object-src 'none'; base-uri 'none'; form-action 'none'")


def make_handler(desk_port):
    port = exam_port(desk_port)
    allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
    csp = exam_csp(desk_port)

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

        def do_GET(self):
            if self.headers.get("Host", "") not in allowed_hosts:
                return self.fail(403, "허용되지 않은 주소입니다")
            path = urlparse(self.path).path
            if path in ("/", "/exam", "/exam/"):
                path = "/exam/index.html"
            if not path.startswith("/exam/"):
                return self.fail(404, "없는 파일입니다")
            root = EXAM_DIR.resolve()
            target = (EXAM_DIR / path[len("/exam/"):]).resolve()
            if root not in target.parents or not target.is_file():
                return self.fail(404, "없는 파일입니다")
            ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype == "application/javascript" or ctype == "application/json":
                ctype += "; charset=utf-8"
            extra = {"Cache-Control": "no-cache"}
            if target.suffix.lower() == ".html":
                extra["Content-Security-Policy"] = csp
            self.send(200, target.read_bytes(), ctype, extra)

        do_HEAD = do_GET

        def do_POST(self):
            self.fail(405, "허용되지 않은 요청")

        do_PUT = do_PATCH = do_DELETE = do_OPTIONS = do_POST

    return Handler


def start(desk_port, log=print):
    """뒤에서 두 번째 문을 엶. 포트를 못 쓰면 None(채점 화면만 안 열리고 데스크는 그대로)."""
    if not (EXAM_DIR / "index.html").is_file():
        return None
    try:
        httpd = ThreadingHTTPServer(("127.0.0.1", exam_port(desk_port)), make_handler(desk_port))
    except OSError:
        log(f"수행평가 채점 화면용 {exam_port(desk_port)}번 포트를 쓸 수 없어 채점 화면을 열지 않습니다.")
        return None
    threading.Thread(target=httpd.serve_forever, name="exam-gate", daemon=True).start()
    return httpd
