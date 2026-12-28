"""HTTP 문지기: 이 PC 안(127.0.0.1) 웹 서버가 요청을 받아 검사하고 길(API)로 보내는 곳 (뼈대 S2b, desk/server.py 에서 옮김).

보안
- 127.0.0.1 에만 열려 있어 다른 컴퓨터·폰에서는 접속할 수 없습니다.
- 다른 웹사이트가 몰래 이 서버를 부르지 못하게, 화면에 심은 토큰과 Host·Origin 을 확인합니다.
- Origin 예외는 공식 웹 주소 하나(desk/webhost.py, /api/·토큰 필요)와 브라우저 확장(등록된 /capture 길·연결 키 필요)뿐.

여기 이름(길 등록 @api·@capture_api, ApiError·need, 길 목록, make_handler 등)은 desk/server.py 가 그대로 다시 내보냄
→ desk/api/*.py 의 `from ..server import *` 와 시험은 그대로. 이 파일은 desk.server 를 불러오지 않음(거꾸로만).
길마다 하는 일은 server.py 와 desk/api/*.py. 시험이 이 검사를 바꿔 끼울 때는 desk.server 가 아니라 이 모듈을 바꿔 끼움.
"""

import json
import mimetypes
import os
import re
import secrets
import shutil
import sqlite3
import time
from html import escape
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, unquote, urlparse

from . import applog, capture as capture_mod, cloudfs, cloudlogin, cloudsync, dbhealth, examgate, gdrive, lessonyear, neisfill, visits, webhost, window as window_mod
from .config import APP_DIR

mimetypes.add_type("text/javascript", ".mjs")   # 0.6.120 pdf.js (윈도우 레지스트리가 모를 수 있음)
mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("font/woff2", ".woff2")   # 0.6.42 ZIP 안 글꼴 (윈도우 Python 은 모르는 확장자)
mimetypes.add_type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx")
WEB_DIR = APP_DIR / "web"
# 저장소에서는 teacher-desk/pass, 윈도우용 ZIP 에서는 TeacherDesk/pass (teacher-desk 옆)
PASS_DIR = APP_DIR / "pass" if (APP_DIR / "pass").is_dir() else APP_DIR.parent / "pass"


MAX_BODY = 20 * 1024 * 1024  # 학사일정 파일 올리기(base64) 때문에 넉넉히
RAW_MAX = 200 * 1024 * 1024   # 0.6.60 파일 그대로 받는 요청(한글 편집기 저장) 한도
RAW_PATHS = set()             # 파일 그대로 받는 주소: @api(..., raw=True) 가 채움(뼈대 S2a, 예전엔 여기 목록)
RAW_FILE_PATHS = set()        # 그 가운데 아주 큰 파일: 메모리에 안 올리고 data 안 임시 파일로 받아 경로를 줌(@api(..., raw="file"), 끝나면 지움)
RAW_KEY = "\0raw"            # JSON 에서는 만들 수 없는 이름 (값이 bytes 인지도 따로 봄)


CSP = ("default-src 'self'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
       # 글꼴 Pretendard 는 jsdelivr 에서 (못 받으면 맑은 고딕으로 그대로 보임, 0.6.20)
       "font-src 'self' https://cdn.jsdelivr.net; "
       # 쿨메신저 사진·스티커가 인터넷 주소일 수 있어 http(s) 그림은 허용 (스크립트·연결은 이 PC 만)
       "img-src 'self' data: blob: http: https:; "
       # 0.6.46 한글 편집기: rhwp 엔진(WASM)을 jsdelivr 에서 받아 지문 확인 뒤 실행 (보내는 것 없음, 받기만)
       # 0.6.79 교육과정 관리(web/curriculum/) 내장 iframe 허용(frame-src 'self')
       "connect-src 'self' https://cdn.jsdelivr.net; frame-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")


def desk_csp(port):
    """0.6.124 수행평가 채점 앱은 두 번째 문(포트+1)에서 — 데스크 화면 iframe 에 그 주소만 더 허용."""
    p = examgate.exam_port(port)
    return CSP.replace("frame-src 'self' blob:", f"frame-src 'self' blob: http://127.0.0.1:{p} http://localhost:{p}")

# 0.6.79 교육과정 관리: 화면은 이 PC 안에서만. 웹 수강신청도 창은 데스크 API(/api/coursecloud)만 부르고
# 클라우드(Firebase)는 데스크 서버가 대신 연결하므로 바깥 주소가 필요 없음(C2-4 에서 Supabase 주소 뺌)
CURRICULUM_CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "font-src 'self' data:; img-src 'self' data: blob:; "
    "connect-src 'self'; "
    "frame-src 'self' blob:; frame-ancestors 'self' " + webhost.OFFICIAL_ORIGIN + "; base-uri 'self'; form-action 'self'"
)   # C2-5: 자료 원본이 PC 라서 공식 웹 화면 안 칸에서도 같은 자료 → 그 화면 안에서만 띄울 수 있게


class ApiError(Exception):
    def __init__(self, status, message, extra=None):
        super().__init__(message)
        self.status, self.message = status, message
        self.extra = extra or {}   # 화면이 더 쓸 값 (오류 글과 같이 보냄, 0.6.166)


def need(cond, message, status=400):
    if not cond:
        raise ApiError(status, message)


# ---------------------------------------------------------------- 길(API) 등록
ROUTES = []
# 0.6.15 사용 기록: 화면이 몇 초마다 묻는 요청과 기록 받기 자체는 남기지 않음
QUIET_PATHS = set()           # @api(..., quiet=True) 가 채움
CLOUD_OPEN_PATHS = set()      # @api(..., cloud_open=True) 가 채움(아래 CLOUD_OPEN 앞부분과 함께 봄)
CAPTURE = {}                  # (방법, 주소) → 함수: @capture_api 가 채움(desk/api/capture.py)
SLOW_GET_MS = 1500


def log_path(path):
    """주소에 한글(이름·낱말)이 들어갈 수 있어 그런 칸은 * 로."""
    return "/".join(p if re.fullmatch(r"[A-Za-z0-9._-]*", p) else "*" for p in path.split("/"))[:80]


class SendFile:
    """답으로 보낼 임시 파일. 조금씩 읽어 보내고 끝나면(끊겨도) 지움."""
    def __init__(self, path):
        self.path = path


def api(method, pattern, raw=False, quiet=False, cloud_open=False):
    """길 등록. raw: 파일 그대로 받음("file" 이면 임시 파일 경로로) · quiet: 사용 기록에 안 남김 · cloud_open: 드라이브 읽기 전용 중에도 받음(셋 다 정확한 주소에만)."""
    if (raw or quiet or cloud_open) and not re.fullmatch(r"/api/[A-Za-z0-9/_.-]+", pattern):
        raise ValueError(f"raw·quiet·cloud_open 은 정확한 주소에만: {pattern}")
    def deco(fn):
        ROUTES.append((method, re.compile("^" + pattern + "$"), fn))
        for flag, bucket in ((raw, RAW_PATHS), (raw == "file", RAW_FILE_PATHS), (quiet, QUIET_PATHS), (cloud_open, CLOUD_OPEN_PATHS)):
            if flag:
                bucket.add(pattern)
        return fn
    return deco


def capture_api(method, path):
    """브라우저 확장 프로그램이 부르는 길(/capture…) 등록. 연결 키·확장 출처 확인은 Handler 가 함."""
    if not re.fullmatch(r"/capture(/[a-z/]+)?", path):
        raise ValueError(f"확장 길은 /capture 로 시작하는 정확한 주소만: {path}")
    def deco(fn):
        CAPTURE[(method, path)] = fn
        return fn
    return deco


def route(app, method, path, q, body):
    for m, rx, fn in ROUTES:
        match = rx.match(path)
        if match and m == method:
            return fn(app, q, body, *match.groups())
    raise ApiError(404, "없는 기능입니다")


# ---- 여러 PC 이어 쓰기·구글 드라이브 (0.5.96, desk/cloudsync.py) ----
# 읽기 전용·충돌 중에도 되는 요청: 드라이브 설정 자체, 화면 열림 신호, 설정(이 PC 의 config), 업데이트·종료
CLOUD_OPEN = ("/api/cloud", "/api/ui", "/api/settings", "/api/update", "/api/whatsnew", "/api/shutdown", "/api/pick")


def cloud_block_message(app):
    st = app.cloud.status()
    if st["mode"] == "conflict":
        return "드라이브 자료와 이 PC 자료 중 어느 것을 쓸지 먼저 고르세요 (⚙ 설정 → 여러 PC 이어 쓰기)"
    if st["mode"] == "starting":
        return "드라이브에서 최신 자료를 확인하는 중입니다. 잠시 뒤 다시 하세요"
    holder = (st.get("holder") or {}).get("pc_name") or "다른 PC"
    return f"{holder} 에서 쓰는 중이라 이 PC 는 읽기 전용입니다. ⚙ 설정 → 여러 PC 이어 쓰기에서 [이 PC 에서 쓰기]를 누르면 바꿀 수 있습니다"


def _curriculum_defaults(html, school):
    """교육과정 화면의 학교명·학년도 칸 처음 값을 데스크 설정과 오늘 학년도로 (12-28 업무 잇기 가13).
    칸의 처음 값만 바꾸므로, 교육과정에 저장해 둔 값이 있으면 앱이 그 값을 그대로 씀(web/curriculum/app.js 되살리기)."""
    html = html.replace(b'id="schoolYear" type="number" value="2026"', f'id="schoolYear" type="number" value="{lessonyear.school_year()}"'.encode(), 1)
    school = str(school or "").strip()
    if school and "○" not in school:   # 보기 글('○○고등학교')은 넣지 않음
        html = html.replace(b'id="schoolName" type="text" value=""', f'id="schoolName" type="text" value="{escape(school)}"'.encode(), 1)
    return html


def html_escape(text):
    return str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def make_handler(app):
    port = app.config["port"]
    allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
    allowed_origins = {f"http://{h}" for h in allowed_hosts}

    class Handler(BaseHTTPRequestHandler):
        server_version = "TeacherDesk"

        def log_message(self, fmt, *args):  # 화면을 어지럽히지 않게 기본 접속 기록은 끔
            pass

        # ---- 공통 ----
        def guard(self, capture=False, web=False):
            host = self.headers.get("Host", "")
            if host not in allowed_hosts:
                raise ApiError(403, "허용되지 않은 주소입니다")
            origin = self.headers.get("Origin")
            if origin and origin not in allowed_origins:
                if not (capture and capture_mod.is_extension_origin(origin)) \
                        and not (web and webhost.is_web_origin(origin)):   # 웹 게시 H1: 공식 웹 주소 하나, 자료 주소(/api/)만
                    raise ApiError(403, "다른 사이트의 요청은 받지 않습니다")

        def send_json(self, status, obj):
            body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.sent_status = status
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.send_cors()
            self.end_headers()
            self.wfile.write(body)

        def send_cors(self):
            """/capture 는 브라우저 확장 프로그램의 요청만 (그 확장의 origin 하나만 돌려 줌).
            /api/ 는 공식 웹 주소에서 연 화면에만 (웹 게시 H1, 화면 파일 자체에는 붙이지 않음)."""
            origin = self.headers.get("Origin")
            if (self.path.startswith("/capture") and capture_mod.is_extension_origin(origin)) \
                    or (self.path.startswith("/api/") and webhost.is_web_origin(origin)):
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")

        def send_file(self, status, path, ctype, extra=None):
            try:
                with open(path, "rb") as f:
                    self.send_bytes(status, f, ctype, extra, os.fstat(f.fileno()).st_size)
            finally:
                path.unlink(missing_ok=True)

        def send_bytes(self, status, body, ctype, extra=None, size=None):
            self.sent_status = status
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body) if size is None else size))
            self.send_header("X-Content-Type-Options", "nosniff")
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.send_cors()   # 파일로 주는 자료(/api/…)도 웹 화면이 읽을 수 있게
            self.end_headers()
            if size is None:
                self.wfile.write(body)
            else:
                shutil.copyfileobj(body, self.wfile, 1024 * 1024)

        def read_body(self, path):
            """0.6.60 큰 파일(한글 편집기 저장)은 base64 JSON 대신 파일 그대로(application/octet-stream) 받음.
            다른 칸은 머리글 X-Desk-Meta(주소 인코딩한 JSON). 정한 주소만, RAW_MAX 까지."""
            if not (self.headers.get("Content-Type") or "").startswith("application/octet-stream"):
                return self.read_json()
            need(path in RAW_PATHS, "이 주소는 파일을 그대로 받지 않습니다", 415)
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                raise ApiError(400, "Content-Length 가 잘못되었습니다")
            to_file = path in RAW_FILE_PATHS
            need(0 < length and (to_file or length <= RAW_MAX), "보낸 파일이 비었거나 너무 큽니다", 413)
            try:
                meta = json.loads(unquote(self.headers.get("X-Desk-Meta") or "{}"))
            except json.JSONDecodeError:
                raise ApiError(400, "X-Desk-Meta 가 JSON 이 아닙니다")
            need(isinstance(meta, dict), "X-Desk-Meta 는 JSON 객체여야 합니다")
            if to_file:
                meta[RAW_KEY] = self.spool(length)
                return meta
            raw = self.rfile.read(length)
            need(len(raw) == length, "파일을 끝까지 받지 못했습니다")
            meta[RAW_KEY] = raw
            return meta

        def spool(self, length):
            """큰 파일을 조금씩 data 안 임시 파일로 받음. 지우는 것은 요청을 마친 뒤(dispatch)."""
            data = app.config.data_dir
            need(shutil.disk_usage(data).free > length * 2, "디스크 자리가 모자라 파일을 받을 수 없어요. 자리를 비운 뒤 다시 해 주세요.", 413)
            self.spooled = data / f"upload-{secrets.token_hex(8)}.tmp"
            left = length
            with open(self.spooled, "wb") as f:
                while left:
                    part = self.rfile.read(min(left, 1024 * 1024))
                    need(part, "파일을 끝까지 받지 못했습니다")
                    f.write(part)
                    left -= len(part)
            return self.spooled

        def read_json(self):
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                raise ApiError(400, "Content-Length 가 잘못되었습니다")
            need(length >= 0, "Content-Length 가 잘못되었습니다")  # 음수면 read(-1) 이 연결이 끊길 때까지 기다림
            need(length <= MAX_BODY, "보낸 자료가 너무 큽니다", 413)
            raw = self.rfile.read(length) if length else b"{}"
            try:
                data = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                raise ApiError(400, "JSON 형식이 아닙니다")
            need(isinstance(data, dict), "JSON 객체여야 합니다")
            return data

        def capture(self, method, path):
            """브라우저 확장 프로그램이 부른 길(연결 키 필요, 설정에서 켠 경우만). 길마다 하는 일은 desk/api/capture.py(@capture_api)."""
            key = app.config["capture_key"]
            if not key:
                raise ApiError(403, "업무 데스크 ⚙ 설정 → 크롬 확장에서 연결을 먼저 켜세요")
            if not secrets.compare_digest(self.headers.get("X-Desk-Capture-Key", "").encode("utf-8"), key.encode("utf-8")):
                raise ApiError(401, "연결 키가 맞지 않습니다 (설정에서 키를 다시 복사하세요)")
            fn = CAPTURE.get((method, path))
            if fn is None:
                raise ApiError(405, "허용되지 않은 요청")
            if method == "POST" and cloudsync.paused():   # 다른 PC 가 쓰는 중(드라이브 읽기 전용, 0.5.96): 받아도 버려지므로 받지 않음
                raise ApiError(423, "업무 데스크가 다른 PC 에서 사용 중이라 이 PC 는 받지 않았습니다. "
                                    "지금 쓰는 PC 에서 보내거나, 이 PC 의 ⚙ 설정 → 여러 PC 이어 쓰기에서 [이 PC 에서 쓰기]를 누르세요")
            q = {k: v[-1] for k, v in parse_qs(urlparse(self.path).query).items()}
            body = self.read_json() if method == "POST" else {}
            try:
                return self.send_json(200, fn(app, q, body))
            except neisfill.FillError as e:
                raise ApiError(400, str(e))

        def do_OPTIONS(self):
            """사전 확인: 확장 프로그램(/capture)과 공식 웹 주소 화면(/api/, 웹 게시 H1)만. 그 외는 모두 거절."""
            try:
                path = urlparse(self.path).path
                is_web = path.startswith("/api/")
                self.guard(capture=path.startswith("/capture"), web=is_web)
                origin = self.headers.get("Origin")
                if is_web and webhost.is_web_origin(origin):
                    methods, headers = webhost.CORS_METHODS, webhost.CORS_HEADERS
                elif path.startswith("/capture") and capture_mod.is_extension_origin(origin):
                    methods, headers = "GET, POST", "content-type, x-desk-capture-key"
                else:
                    raise ApiError(403, "허용되지 않은 요청")
                self.send_response(204)
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Methods", methods)
                self.send_header("Access-Control-Allow-Headers", headers)
                self.send_header("Access-Control-Allow-Private-Network", "true")
                self.send_header("Access-Control-Max-Age", "600")
                self.send_header("Content-Length", "0")
                self.end_headers()
            except ApiError as e:
                self.send_json(e.status, {**e.extra, "error": e.message})

        def dispatch(self, method):
            start, self.sent_status, self.spooled = time.monotonic(), None, None
            try:
                self._dispatch(method)
            finally:   # 0.6.15 사용 기록: 바꾸는 요청은 모두, 읽기(GET)는 실패·느린 것만 (화면이 자주 묻는 것은 빼고)
                if self.spooled:
                    self.spooled.unlink(missing_ok=True)
                path = urlparse(self.path).path
                if path.startswith("/api/") and path not in QUIET_PATHS:
                    ms = (time.monotonic() - start) * 1000
                    st = self.sent_status or 0
                    if method != "GET" or st >= 400 or ms >= SLOW_GET_MS:
                        applog.event("server", f"{method} {log_path(path)}", "warn" if st >= 500 or ms >= 10000 else "info",
                                     status=st, ms=ms)

        def _dispatch(self, method):
            try:
                url = urlparse(self.path)
                is_capture = any(url.path == p for _, p in CAPTURE)   # 확장 출처를 받아 주는 주소는 등록된 /capture 길만
                self.guard(capture=is_capture, web=url.path.startswith("/api/"))
                if is_capture:
                    return self.capture(method, url.path)
                if url.path == webhost.HELLO_PATH and method == "GET":
                    return self.send_json(200, webhost.hello(port))   # 웹 게시 H1: 토큰 없이 '도우미 있음·판'만
                if url.path == webhost.OPEN_PATH and method == "GET":
                    return self.open_web(url)
                if url.path == gdrive.REDIRECT_PATH and method == "GET":
                    return self.oauth_return(url)   # 구글 로그인에서 돌아옴 (토큰 대신 한 번 쓰는 state 로 확인)
                if url.path in ("/drivepick/", "/drivepick/app.js") and method == "GET":
                    return self.drive_pick(url.path)   # 수업 진도표 R2: 드라이브 고르기 작은 창 (구글 스크립트는 이 창 CSP 에만)
                if url.path.startswith("/api/"):
                    if not secrets.compare_digest(self.headers.get("X-Desk-Token", "").encode("utf-8", "replace"), app.token.encode("utf-8")):
                        raise ApiError(401, "화면을 새로 고침하세요 (서버가 다시 시작되었습니다)")
                    cid = self.headers.get("X-Desk-Client", "")
                    if window_mod.CLIENT_ID_RE.match(cid):
                        app.ui.touch(cid)   # 이 화면이 아직 열려 있다는 신호
                        if self.headers.get("X-Desk-Active") == "1":
                            try:
                                visits.record_active(app.db)   # 선생님이 화면을 쓰는 중 (브리핑 '마지막으로 닫은 이후' 기준)
                            except sqlite3.DatabaseError as e:   # 자료 파일이 상했어도 되살리기는 눌러지게
                                dbhealth.damaged_by(e, app.db, app.config.data_dir)
                            app.cloud.touch()   # 드라이브 잠금: 이 PC 를 선생님이 쓰는 중
                    if method != "GET" and cloudsync.paused() and not (url.path.startswith(CLOUD_OPEN) or url.path in CLOUD_OPEN_PATHS):
                        raise ApiError(423, cloud_block_message(app))
                    q = {k: v[-1] for k, v in parse_qs(url.query).items()}
                    body = self.read_body(url.path) if method in ("POST", "PUT", "PATCH") else {}
                    result = route(app, method, url.path, q, body)
                    if isinstance(result, tuple) and isinstance(result[1], SendFile):
                        self.send_file(result[0], result[1].path, *result[2:])
                    elif isinstance(result, tuple):  # (상태, 바이트, 형식, 머리글)
                        self.send_bytes(*result)
                    else:
                        self.send_json(200, result)
                elif method == "GET":
                    self.serve_static(url.path)
                else:
                    raise ApiError(405, "허용되지 않은 요청")
            except ApiError as e:
                self.send_json(e.status, {**e.extra, "error": e.message})
            except (ConnectionAbortedError, BrokenPipeError, ConnectionResetError) as e:
                # 답을 쓰기 전에 브라우저(확장 프로그램) 탭이 닫힘: 오류가 아니므로 한 줄만 남기고 조용히 끝냄
                applog.event("server", f"연결이 먼저 끊김 {log_path(urlparse(self.path).path)}", "info", error=type(e).__name__)
            except cloudfs.UnreadableFile as e:   # 업무 폴더 파일을 못 읽음: 까닭과 할 일을 우리말로 (기록엔 파일 이름 없이 오류만)
                applog.event("server", f"파일을 읽지 못함 {log_path(urlparse(self.path).path)}", "warn", error=type(e.__cause__).__name__,
                             errno=e.__cause__.errno, winerror=getattr(e.__cause__, "winerror", None))
                self.send_json(409, {"error": str(e)})
            except Exception as e:  # 예상 못 한 오류도 화면에 알림
                applog.exception("server", f"서버 오류 {log_path(urlparse(self.path).path)}", e)
                damaged = dbhealth.damaged_by(e, app.db, app.config.data_dir)
                try:
                    app.db.log(f"서버 오류: {type(e).__name__}: {e}", "error")
                except sqlite3.DatabaseError:
                    pass   # 기록 표도 상했을 수 있음: 화면에 답은 꼭 보냄
                if damaged:
                    return self.send_json(500, {"error": dbhealth.MESSAGE, "damaged": True})
                try:
                    # 파일 오류는 영어 이름 대신 할 일을 (주소·연결 오류도 OSError 라 파일 것만)
                    file_err = type(e) in (OSError, PermissionError, FileNotFoundError)
                    self.send_json(500, {"error": "파일을 읽거나 저장하지 못했어요. 다른 프로그램에서 열어 둔 파일이면 닫고 다시 해 주세요."
                                         if file_err else f"서버 오류: {type(e).__name__}"})
                except (ConnectionAbortedError, BrokenPipeError, ConnectionResetError):
                    pass   # 알려 줄 상대가 이미 없음

        def open_web(self, url):
            """웹 게시 H1: 공식 웹 주소로 되돌려 보내며 토큰을 '#' 뒤에 실어 줌 (그 주소로만)."""
            q = {k: v[-1] for k, v in parse_qs(url.query).items()}
            self.sent_status = 303
            self.send_response(303)
            self.send_header("Location", webhost.open_location(app.token, port, q.get("next"), home=q.get("home") == "1"))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def drive_pick(self, path):
            from . import lessondrive
            if path.endswith("app.js"):
                return self.send_bytes(200, (lessondrive.PAGE_DIR / "app.js").read_bytes(), "application/javascript; charset=utf-8",
                                       {"Cache-Control": "no-cache"})
            self.send_bytes(200, lessondrive.page(app.token, app.config), "text/html; charset=utf-8",
                            {"Content-Security-Policy": lessondrive.CSP, "Cache-Control": "no-store",
                             "X-Frame-Options": "DENY", "Referrer-Policy": "strict-origin-when-cross-origin"})

        def oauth_return(self, url):
            q = {k: v[-1] for k, v in parse_qs(url.query).items()}
            login = app.cloud.login
            if not login or login.expired() or not secrets.compare_digest(q.get("state", ""), login.state):
                msg = "로그인 요청이 오래되었거나 맞지 않습니다. 업무 데스크 설정에서 [구글로 로그인]을 다시 누르세요."
            elif q.get("error"):
                msg = "구글 로그인을 취소했습니다. 이 창을 닫으세요."
                app.cloud.login = None
            else:
                try:
                    app.config.set_value("gdrive_token", login.finish(q.get("code", "")))
                    app.cloud.login = app.cloud.drive._access = None   # 계정을 바꿔 로그인했을 수 있어 예전 접근 토큰은 버림
                    app.db.log("드라이브: 구글 로그인 완료")
                    msg = cloudlogin.finish(app.cloud)
                except gdrive.DriveError as e:
                    msg = f"로그인을 마치지 못했습니다: {e}"
            page = ("<!doctype html><meta charset='utf-8'><title>업무 데스크</title>"
                    "<body style='font-family:sans-serif;padding:40px;font-size:18px'><p>"
                    + html_escape(msg) + "</p></body>")
            self.send_bytes(200, page.encode("utf-8"), "text/html; charset=utf-8",
                            {"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
                             "Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})

        def serve_static(self, path):
            if path in ("/", "/index.html"):
                html = (WEB_DIR / "index.html").read_text(encoding="utf-8").replace("__DESK_TOKEN__", app.token)
                return self.send_bytes(200, html.encode("utf-8"), "text/html; charset=utf-8",
                                       {"Content-Security-Policy": desk_csp(port), "Cache-Control": "no-store",
                                        "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer"})
            if path == "/exam" or path.startswith("/exam/"):   # 0.6.124 채점 앱은 두 번째 문에서만 (examgate)
                raise ApiError(404, "없는 파일입니다")
            if path in ("/curriculum", "/curriculum/"):
                path = "/curriculum/index.html"
            if path in ("/neis-mock", "/neis-mock/"):   # 모의 나이스(확장 시험용, 가짜 학생)
                path = "/neis-mock/index.html"
            root, rel = (PASS_DIR, path[len("/pass/"):]) if path.startswith("/pass/") else (WEB_DIR, path.lstrip("/"))
            if path == "/pass/" or rel == "":
                rel = "index.html"
            target = (root / rel).resolve()
            if root.resolve() not in target.parents or not target.is_file():
                raise ApiError(404, "없는 파일입니다")
            # .js·.css·.html·.json 은 채점 문과 같은 표로 직접 — 윈도우 등록부가 .js 를 text/plain 으로 알면 화면 모듈이 통째로 막힘
            ctype = examgate.TYPES.get(target.suffix.lower()) or mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype in ("application/javascript",):
                ctype += "; charset=utf-8"
            headers = {"Cache-Control": "no-cache"}
            if path.startswith("/curriculum/") and target.suffix.lower() == ".html":
                # 어디에 끼울 수 있는지는 CSP frame-ancestors 가 정함(데스크 화면·공식 웹 화면만, C2-5). X-Frame-Options 는 웹 화면을 막아 뺌
                headers.update({"Content-Security-Policy": CURRICULUM_CSP,
                                "Referrer-Policy": "no-referrer", "Cache-Control": "no-store"})
            data = target.read_bytes()
            if path == "/curriculum/index.html":
                # 교육과정 C1: 교육과정 창이 이 PC 로 자동 백업을 보내도록 데스크 화면과 같은 토큰을 심어 줌(화면 index.html 과 같은 방식)
                data = _curriculum_defaults(data.replace(b"__DESK_TOKEN__", app.token.encode("ascii")), app.config["school_name"])
            self.send_bytes(200, data, ctype, headers)

        def do_GET(self):
            self.dispatch("GET")

        def do_POST(self):
            self.dispatch("POST")

        def do_PUT(self):
            self.dispatch("PUT")

        def do_PATCH(self):
            self.dispatch("PATCH")

        def do_DELETE(self):
            self.dispatch("DELETE")

    return Handler
