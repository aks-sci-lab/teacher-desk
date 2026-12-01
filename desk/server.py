"""로컬 웹 서버: 화면(web/)과 자료(API)를 이 PC 안(127.0.0.1)에서만 제공합니다.

보안
- 127.0.0.1 에만 열려 있어 다른 컴퓨터·폰에서는 접속할 수 없습니다.
- 다른 웹사이트가 몰래 이 서버를 부르지 못하게, 화면에 심은 토큰과 Host·Origin 을 확인합니다.
"""

import json
import mimetypes
import os
import re
import secrets
import threading
import time
from datetime import date, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from urllib.request import url2pathname

import base64
import binascii
import ipaddress
import socket
import urllib.error
import urllib.request

from . import VERSION, applog, aiclass, attcheck, cliconnect, fileorg, folderdoc, register, cloudcrypt, cloudsync, gdrive, schoolshare, gcal, calllog, classrecords, classroom, classvote, visits, neisfill, capture as capture_mod, updater, window as window_mod, absence, ai, bell, coolmsg, extract, holidays, localai, neis, picker, printing, preview, providers, queries, schoolcal, timetable, weekplan
from .collect import SOURCES, add_text_item, cool_me, diagnose, item_file
from .config import APP_DIR
from .db import now_str
from .ics import to_ics
from .scheduler import next_slot

WEB_DIR = APP_DIR / "web"
# 저장소에서는 teacher-desk/pass, 윈도우용 ZIP 에서는 TeacherDesk/pass (teacher-desk 옆)
PASS_DIR = APP_DIR / "pass" if (APP_DIR / "pass").is_dir() else APP_DIR.parent / "pass"
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
CATEGORIES = set(extract.CATEGORIES)
MAX_BODY = 20 * 1024 * 1024  # 학사일정 파일 올리기(base64) 때문에 넉넉히

CSP = ("default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
       # 글꼴 Pretendard 는 jsdelivr 에서 (못 받으면 맑은 고딕으로 그대로 보임, 0.6.20)
       "font-src 'self' https://cdn.jsdelivr.net; "
       # 쿨메신저 사진·스티커가 인터넷 주소일 수 있어 http(s) 그림은 허용 (스크립트·연결은 이 PC 만)
       "img-src 'self' data: blob: http: https:; connect-src 'self'; frame-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status, self.message = status, message


def need(cond, message, status=400):
    if not cond:
        raise ApiError(status, message)


def check_date(v, name="날짜"):
    need(isinstance(v, str) and DATE_RE.match(v), f"{name} 형식이 잘못되었습니다 (예: 2026-11-03)")
    try:
        date.fromisoformat(v)
    except ValueError:
        raise ApiError(400, f"{name}가 달력에 없는 날짜입니다")
    return v


def check_time(v, name="시각"):
    if v in (None, ""):
        return None
    need(isinstance(v, str) and TIME_RE.match(v), f"{name} 형식이 잘못되었습니다 (예: 13:20)")
    return v


def text_field(v, name, limit, required=False):
    if v is None:
        v = ""
    need(isinstance(v, str), f"{name}은(는) 글자여야 합니다")
    v = v.strip()
    need(v or not required, f"{name}을(를) 입력하세요")
    need(len(v) <= limit, f"{name}이(가) 너무 깁니다 ({limit}자 이하)")
    return v


def month_range(v):
    """'2026-10' → ('2026-10-01', '2026-10-31') (목록을 월별로 볼 때)."""
    need(isinstance(v, str) and re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", v), "월 형식이 잘못되었습니다 (예: 2026-10)")
    year, number = map(int, v.split("-"))
    try:
        start = date(year, number, 1)
        nxt = date(year + 1, 1, 1) if number == 12 else date(year, number + 1, 1)
    except ValueError:
        raise ApiError(400, "월 형식이 잘못되었습니다 (예: 2026-10)")
    return start.isoformat(), (nxt - timedelta(days=1)).isoformat()


P_PHONE = re.compile(r"0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}")
# 명단 붙여넣기에서 찾는 전화번호: 010-…, 01012345678, +82 10-… (앞뒤가 숫자면 아님)
P_ROSTER_PHONE = re.compile(r"(?<![\d+])(?:\+\s?82[-. ]?\(?0?\)?|0)\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)")


def clean_phone(value):
    """전화번호 한 개를 010-1234-5678 꼴로 ('+82 10-…' 은 010 으로). 아니면 None."""
    text = str(value or "").strip()
    if not P_ROSTER_PHONE.fullmatch(text):
        return None
    digits = re.sub(r"\D", "", text)
    if text.startswith("+"):
        digits = "0" + digits[2:].lstrip("0")
    if not P_PHONE.fullmatch(digits):
        return None
    return f"{digits[:3]}-{digits[3:-4]}-{digits[-4:]}" if len(digits) >= 10 else None


def parse_roster(text):
    """엑셀에서 복사한 '번호  이름  학부모 연락처(  연락처 2)' 줄들
    → [{number, name, parent_phone, parent_phone2, warning?}]. 번호가 없으면 순서대로.
    한 칸에 번호가 둘이면('010-… / 010-…', 쉼표·슬래시·공백) 1·2칸에 나눔.
    번호처럼 보이는데 못 읽은 것이 있거나 셋 이상이면 조용히 버리지 않고 warning 에 적음."""
    rows, auto = [], 0
    for line in text.splitlines():
        phones = [clean_phone(m.group()) for m in P_ROSTER_PHONE.finditer(line)]
        phones = [p for p in phones if p]
        rest = P_ROSTER_PHONE.sub("\t", line)          # 연락처를 빼고 번호·이름을 찾음
        cells = [c.strip() for c in re.split(r"[\t,/;]+|\s{2,}", rest.strip()) if c.strip()]
        if len(cells) == 1 and " " in cells[0]:
            cells = cells[0].split()
        if not cells:
            continue
        number = next((int(c) for c in cells if c.isdigit() and int(c) < 1000), None)
        name = next((c for c in cells if re.search(r"[가-힣A-Za-z]", c)
                     and c not in ("번호", "이름", "성명") and not re.search(r"연락처|전화|학부모|보호자", c)), None)
        if not name:
            continue
        auto += 1
        warnings = []
        leftover = [c for c in cells if c != name and (len(re.sub(r"\D", "", c)) >= 6 or "+82" in c)]
        if leftover:
            warnings.append(f"연락처로 읽지 못한 칸: {' '.join(leftover)[:40]}")
        if len(phones) > 2:
            warnings.append(f"연락처가 {len(phones)}개라 앞의 둘만 넣었습니다")
        row = {"number": number if number is not None else auto, "name": name[:20],
               "parent_phone": phones[0] if phones else None,
               "parent_phone2": phones[1] if len(phones) > 1 else None}
        if warnings:
            row["warning"] = " · ".join(warnings)
        rows.append(row)
    return rows


class App:
    """서버가 쓰는 부품 묶음."""

    def __init__(self, db, config, collector, bot):
        self.db, self.config, self.collector, self.bot = db, config, collector, bot
        self.token = secrets.token_urlsafe(24)
        self.neis = neisfill.NeisFill(db)   # 나이스 입력 칸 채우기 (시험 단계)
        self.ui = window_mod.UiTracker()   # 지금 열려 있는 화면들 (전용 창 하나만 쓰게)
        self.watcher = None
        self.shutdown = None
        self.update_checker = None   # desk.py 가 켬 (시험에서는 없음)
        self.ai_job = ai.Job(db, config)   # AI 요약은 뒤에서 하나씩
        # 항목별 AI 요약 대기열: 새 항목은 자동으로, 눌렀거나 연 항목은 맨 앞으로 (브리핑 요약이 도는 중이면 기다림)
        # 0.5.98: 선생님이 누르지 않은 자동 요약은 내 수업 시간에만 (aiclass)
        self.item_ai = ai.ItemJob(db, config, busy=lambda: self.ai_job.running,
                                  gate=lambda: aiclass.allowed(db, config))
        self.gcal = gcal.Sync(db, config)   # 선생님 구글 캘린더와 일정 공유 (desk.py 가 뒤에서 켬)
        self.cloud = cloudsync.Sync(db, config)   # 여러 PC 이어 쓰기·구글 드라이브 (desk.py 가 켤 때 받고 끌 때 올림)
        # 0.6.0 문서 작성: 폴더 색인·문서 만들기는 선생님이 눌렀을 때만 뒤에서 하나씩
        self.folderdoc = folderdoc.Job(db, config, Path(config.data_dir) / "documents")
        # 0.6.32 파일 정리: 미리보기 → 확인 → 옮기기, 되돌리기 기록은 data/fileorg/
        self.fileorg = fileorg.Organizer(db, config, Path(config.data_dir) / "fileorg",
                                         app_dir=Path(__file__).resolve().parent.parent,
                                         on_moved=lambda root, pairs: fileorg_moved(db, config, root, pairs),
                                         busy=self.folderdoc.busy, ask_factory=self.folderdoc.ask_factory)
        # 0.6.36 쿨메신저 첨부 자동 분류: 받은 파일을 업무 폴더/학년도/분류 로 (desk.py 가 1분마다 살펴봄)
        from . import attachfile, coolsend
        self.attach_filer = attachfile.Filer(db, config, self.fileorg, ask_factory=self.folderdoc.ask_factory,
                                             download_dir=lambda: coolsend.WinAttachUI().download_dir())
        try:   # 예전에 같은 날이 결석계 두 장(초안+작성 완료)에 들어간 것 정리 (0.6.22)
            register.absorb_all(db, config["grade"])
        except Exception as e:   # 정리가 안 돼도 통계는 겹친 날을 한 번만 셈
            db.log(f"결석계 겹침 정리 실패: {type(e).__name__}")


def make_handler(app):
    port = app.config["port"]
    allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
    allowed_origins = {f"http://{h}" for h in allowed_hosts}

    class Handler(BaseHTTPRequestHandler):
        server_version = "TeacherDesk"

        def log_message(self, fmt, *args):  # 화면을 어지럽히지 않게 기본 접속 기록은 끔
            pass

        # ---- 공통 ----
        def guard(self, capture=False):
            host = self.headers.get("Host", "")
            if host not in allowed_hosts:
                raise ApiError(403, "허용되지 않은 주소입니다")
            origin = self.headers.get("Origin")
            if origin and origin not in allowed_origins:
                if not (capture and capture_mod.is_extension_origin(origin)):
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
            """/capture 는 브라우저 확장 프로그램의 요청만 (그 확장의 origin 하나만 돌려 줌)."""
            origin = self.headers.get("Origin")
            if self.path.startswith("/capture") and capture_mod.is_extension_origin(origin):
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")

        def send_bytes(self, status, body, ctype, extra=None):
            self.sent_status = status
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Content-Type-Options", "nosniff")
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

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
            """브라우저 확장 프로그램이 단축키로 보낸 화면 (연결 키 필요, 설정에서 켠 경우만)."""
            key = app.config["capture_key"]
            if not key:
                raise ApiError(403, "업무 데스크 ⚙ 설정에서 '브라우저 단축키 연결'을 먼저 켜세요")
            if not secrets.compare_digest(self.headers.get("X-Desk-Capture-Key", "").encode("utf-8"), key.encode("utf-8")):
                raise ApiError(401, "연결 키가 맞지 않습니다 (설정에서 키를 다시 복사하세요)")
            if path == "/capture/ping" and method == "GET":
                return self.send_json(200, {"ok": True, "version": VERSION, "read_only": cloudsync.paused()})
            if method == "POST" and cloudsync.paused():   # 다른 PC 가 쓰는 중(드라이브 읽기 전용, 0.5.96): 받아도 버려지므로 받지 않음
                raise ApiError(423, "업무 데스크가 다른 PC 에서 사용 중이라 이 PC 는 받지 않았습니다. "
                                    "지금 쓰는 PC 에서 보내거나, 이 PC 의 ⚙ 설정 → 드라이브에서 [이 PC 에서 쓰기]를 누르세요")
            if path == "/capture" and method == "POST":
                return self.send_json(200, capture_mod.receive(app, self.read_json()))
            try:
                # 나이스 입력 칸 채우기: 구조 받기 · 채우기 요청 가져가기(기다려 받기) · 결과 받기
                if path == "/capture/form" and method == "POST":
                    b = self.read_json()
                    form = app.neis.save_form(b.get("host"), b.get("frame_path"), b.get("title"), b.get("fields"))
                    app.db.log(f"나이스 입력 칸 구조를 받았습니다: {form['title']} ({len(form['fields'])}칸)")
                    return self.send_json(200, {"ok": True, "id": form["id"], "fields": len(form["fields"])})
                if path == "/capture/fill" and method == "GET":
                    query = parse_qs(urlparse(self.path).query)
                    if query.get("peek", ["0"])[-1] == "1":   # 가져가지 않고 대기 중인 요청만 확인
                        return self.send_json(200, {"job": app.neis.peek()})
                    wait = query.get("wait", ["0"])[-1]
                    try:
                        wait = float(wait)
                    except ValueError:
                        wait = 0
                    return self.send_json(200, {"job": app.neis.take(wait)})
                if path == "/capture/fill/result" and method == "POST":
                    b = self.read_json()
                    job = app.neis.report(str(b.get("id") or ""), b)
                    app.db.log(f"나이스 채우기 결과: {job['title']} · {job['result']['filled']}칸 채움"
                               + (f" · 못 찾음 {len(job['result']['missing'])}칸" if job['result']['missing'] else "")
                               + (f" · {job['result']['error']}" if job['result']['error'] else ""))
                    return self.send_json(200, {"ok": True})
            except neisfill.FillError as e:
                raise ApiError(400, str(e))
            raise ApiError(405, "허용되지 않은 요청")

        def do_OPTIONS(self):
            """확장 프로그램의 사전 확인 (그 외 요청은 모두 거절)."""
            try:
                path = urlparse(self.path).path
                self.guard(capture=path.startswith("/capture"))
                origin = self.headers.get("Origin")
                if not (path.startswith("/capture") and capture_mod.is_extension_origin(origin)):
                    raise ApiError(403, "허용되지 않은 요청")
                self.send_response(204)
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Methods", "GET, POST")
                self.send_header("Access-Control-Allow-Headers", "content-type, x-desk-capture-key")
                self.send_header("Access-Control-Allow-Private-Network", "true")
                self.send_header("Access-Control-Max-Age", "600")
                self.send_header("Content-Length", "0")
                self.end_headers()
            except ApiError as e:
                self.send_json(e.status, {"error": e.message})

        def dispatch(self, method):
            start, self.sent_status = time.monotonic(), None
            try:
                self._dispatch(method)
            finally:   # 0.6.15 사용 기록: 바꾸는 요청은 모두, 읽기(GET)는 실패·느린 것만 (화면이 자주 묻는 것은 빼고)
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
                is_capture = url.path in ("/capture", "/capture/ping", "/capture/form", "/capture/fill", "/capture/fill/result")
                self.guard(capture=is_capture)
                if is_capture:
                    return self.capture(method, url.path)
                if url.path == gdrive.REDIRECT_PATH and method == "GET":
                    return self.oauth_return(url)   # 구글 로그인에서 돌아옴 (토큰 대신 한 번 쓰는 state 로 확인)
                if url.path.startswith("/api/"):
                    if not secrets.compare_digest(self.headers.get("X-Desk-Token", ""), app.token):
                        raise ApiError(401, "화면을 새로 고침하세요 (서버가 다시 시작되었습니다)")
                    cid = self.headers.get("X-Desk-Client", "")
                    if window_mod.CLIENT_ID_RE.match(cid):
                        app.ui.touch(cid)   # 이 화면이 아직 열려 있다는 신호
                        if self.headers.get("X-Desk-Active") == "1":
                            visits.record_active(app.db)   # 선생님이 화면을 쓰는 중 (브리핑 '마지막으로 닫은 이후' 기준)
                            app.cloud.touch()   # 드라이브 잠금: 이 PC 를 선생님이 쓰는 중
                    if method != "GET" and cloudsync.paused() and not url.path.startswith(CLOUD_OPEN):
                        raise ApiError(423, cloud_block_message(app))
                    q = {k: v[-1] for k, v in parse_qs(url.query).items()}
                    body = self.read_json() if method in ("POST", "PUT", "PATCH") else {}
                    result = route(app, method, url.path, q, body)
                    if isinstance(result, tuple):  # (상태, 바이트, 형식, 머리글)
                        self.send_bytes(*result)
                    else:
                        self.send_json(200, result)
                elif method == "GET":
                    self.serve_static(url.path)
                else:
                    raise ApiError(405, "허용되지 않은 요청")
            except ApiError as e:
                self.send_json(e.status, {"error": e.message})
            except Exception as e:  # 예상 못 한 오류도 화면에 알림
                applog.exception("server", f"서버 오류 {log_path(urlparse(self.path).path)}", e)
                app.db.log(f"서버 오류: {type(e).__name__}: {e}", "error")
                self.send_json(500, {"error": f"서버 오류: {type(e).__name__}"})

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
                    app.cloud.login = None
                    app.db.log("드라이브: 구글 로그인 완료")
                    msg = "구글 로그인이 끝났습니다. 이 창을 닫고 업무 데스크로 돌아가세요."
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
                                       {"Content-Security-Policy": CSP, "Cache-Control": "no-store",
                                        "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer"})
            root, rel = (PASS_DIR, path[len("/pass/"):]) if path.startswith("/pass/") else (WEB_DIR, path.lstrip("/"))
            if path == "/pass/" or rel == "":
                rel = "index.html"
            target = (root / rel).resolve()
            if root.resolve() not in target.parents or not target.is_file():
                raise ApiError(404, "없는 파일입니다")
            ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype in ("application/javascript",):
                ctype += "; charset=utf-8"
            self.send_bytes(200, target.read_bytes(), ctype, {"Cache-Control": "no-cache"})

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


# ---------------------------------------------------------------- API
ROUTES = []
# 0.6.15 사용 기록: 화면이 몇 초마다 묻는 요청과 기록 받기 자체는 남기지 않음
QUIET_PATHS = {"/api/log/client", "/api/ui/bye", "/api/logs"}
SLOW_GET_MS = 1500


def log_path(path):
    """주소에 한글(이름·낱말)이 들어갈 수 있어 그런 칸은 * 로."""
    return "/".join(p if re.fullmatch(r"[A-Za-z0-9._-]*", p) else "*" for p in path.split("/"))[:80]


def api(method, pattern):
    def deco(fn):
        ROUTES.append((method, re.compile("^" + pattern + "$"), fn))
        return fn
    return deco


def route(app, method, path, q, body):
    for m, rx, fn in ROUTES:
        match = rx.match(path)
        if match and m == method:
            return fn(app, q, body, *match.groups())
    raise ApiError(404, "없는 기능입니다")


def pypdf_ready():
    import importlib.util
    return importlib.util.find_spec("pypdf") is not None


@api("GET", "/api/state")
def get_state(app, q, body):
    db, cfg = app.db, app.config
    now = datetime.now()
    return {
        "version": VERSION,
        "settings": cfg.public(),
        "today": date.today().isoformat(),
        "next_collect": next_slot(now, cfg["collect_times"]),
        "last_run": db.one("SELECT * FROM runs WHERE finished_at IS NOT NULL ORDER BY id DESC LIMIT 1"),
        "counts": {
            "new_items": db.one("SELECT COUNT(*) AS n FROM items WHERE status = 'new'")["n"],
            "students": db.one("SELECT COUNT(*) AS n FROM students")["n"],
            # 텔레그램으로 발급하면 화면이 알아채고 목록을 새로 고침
            # 마지막 번호 + 고치기·취소 변경 번호 (둘 다 줄지 않으므로 무엇이 바뀌든 값이 커짐)
            "passes": db.one("SELECT COALESCE(MAX(id), 0) AS last FROM passes")["last"]
            + (db.get_meta("attendance_rev") or 0),
            "absences": db.one("SELECT COALESCE(MAX(id), 0) AS last FROM absences")["last"]
            + (db.get_meta("attendance_rev") or 0),
            # 텔레그램 '일정 추가'(따로 넣은 일정)가 더해지거나 취소되면 화면이 알아채고 새로 고침
            "manual_events": db.get_meta("events_rev") or 0,
        },
        "print_requests": [db.one("SELECT * FROM passes WHERE id = ?", (pid,))
                           for pid in printing.queue(db)],
        "telegram": {
            "status": app.bot.status if app.bot else "꺼짐",
            "alive": bool(app.bot and app.bot.alive()),
            "last_poll": app.bot.last_poll if app.bot else None,
            "last_error": app.bot.last_error if app.bot else None,
            "linked": bool(app.bot and app.bot.chat_id),
            "pair_code": app.bot.pair_code() if app.bot else None,
        },
        "ui": app.ui.state(),
        "update": app.update_checker.state() if app.update_checker else None,
        "pdf_ready": pypdf_ready(),
        "watch": {"enabled": bool(cfg["watch_enabled"]), "running": bool(app.watcher), "interval": cfg["watch_interval"]},
        "cloud": app.cloud.status(),
    }


@api("PUT", "/api/settings")
def put_settings(app, q, body):
    try:
        app.config.update(body)
    except ValueError as e:
        raise ApiError(400, str(e))
    if any(k.startswith("gcal_") for k in body):
        if "gcal_ical_url" in body or "gcal_import" in body:
            app.gcal.next_import = None   # 주소를 바꾸거나 켜면 곧 다시 가져옴
            if not app.config["gcal_import"]:
                app.gcal.clear_import()
        app.gcal.poke()
    if any(k.startswith("gdrive_") for k in body):
        app.cloud.last_try = 0   # 켜거나 바꾸면 다음 확인(1분 안)에 바로 연결
    if "teacher_name" in body:
        schoolshare.find_me(app.db, app.config)   # 공통 설정으로 시간표를 먼저 받은 뒤 이름을 넣은 경우 내 시간표 찾기
    return {"ok": True, "settings": app.config.public()}


def capture_state(app):
    key = app.config["capture_key"]
    folder = str(APP_DIR / "browser-extension")
    return {"enabled": bool(key), "key": key, "folder": folder, "url": f"http://127.0.0.1:{app.config['port']}",
            "folder_exists": (APP_DIR / "browser-extension" / "manifest.json").is_file()}


@api("GET", "/api/capture")
def get_capture(app, q, body):
    return capture_state(app)


@api("POST", "/api/capture")
def set_capture(app, q, body):
    """브라우저 단축키 연결: enable(켜기·이미 켜져 있으면 그대로), renew(키 새로 만들기), disable(끄기)."""
    action = body.get("action")
    need(action in ("enable", "renew", "disable"), "동작이 잘못되었습니다")
    if action == "disable":
        app.config.set_value("capture_key", "")
        app.db.log("브라우저 단축키 연결을 껐습니다")
    elif action == "renew" or not app.config["capture_key"]:
        app.config.set_value("capture_key", capture_mod.new_key())
        app.db.log("브라우저 단축키 연결 키를 만들었습니다")
    return capture_state(app)


def ui_id(body):
    cid = body.get("id")
    need(isinstance(cid, str) and window_mod.CLIENT_ID_RE.match(cid), "화면 번호가 잘못되었습니다")
    return cid


@api("GET", "/api/ui")
def get_ui(app, q, body):
    """지금 열려 있는 업무 데스크 화면 (이미 켜진 앱을 다시 켤 때 새 창을 열지 앞으로 가져올지 정함)."""
    return app.ui.state()


@api("POST", "/api/ui/claim")
def ui_claim(app, q, body):
    """이 화면을 '쓰는 화면'으로 (가장 나중에 연 화면이 이김, 다른 화면에는 안내가 덮임)."""
    app.ui.claim(ui_id(body))
    return app.ui.state()


@api("POST", "/api/ui/bye")
def ui_bye(app, q, body):
    """화면이 닫힐 때 (바로 알려 줘야 다음에 켤 때 새 창을 엶)."""
    app.ui.bye(ui_id(body))
    if not app.ui.state()["open"]:
        visits.record_leave(app.db)   # 마지막 화면을 닫음 = 업무 데스크를 떠남 (브리핑 '마지막으로 닫은 이후' 기준)
    return {"ok": True}


# ---- 나이스 입력 칸 채우기 (시험 단계) ----
@api("GET", "/api/neis-fill")
def neis_fill_state(app, q, body):
    return {"forms": app.neis.forms(), "jobs": app.neis.jobs()}


@api("DELETE", r"/api/neis-fill/forms/(\w+)")
def neis_fill_delete_form(app, q, body, form_id):
    app.neis.delete_form(form_id)
    return {"ok": True}


@api("POST", "/api/neis-fill/jobs")
def neis_fill_request(app, q, body):
    """선생님이 정한 값으로 나이스 채우기 요청 (나이스 탭이 열린 브라우저의 확장 프로그램이 가져가 채움)."""
    try:
        return app.neis.request(str(body.get("form_id") or ""), body.get("values"))
    except neisfill.FillError as e:
        raise ApiError(400, str(e))


@api("DELETE", r"/api/neis-fill/jobs/(\w+)")
def neis_fill_cancel(app, q, body, job_id):
    app.neis.cancel(job_id)
    return {"ok": True}


@api("GET", "/api/logs")
def get_logs(app, q, body):
    after = int(q.get("after") or 0)
    return app.db.query("SELECT * FROM logs WHERE id > ? ORDER BY id DESC LIMIT 100", (after,))[::-1]


# ---- 사용 기록 파일 (0.6.15) ----
CLIENT_KINDS = {"view", "tab", "click", "error", "api", "toast", "slow"}


@api("POST", "/api/log/client")
def post_client_log(app, q, body):
    """화면에서 모아 보낸 동작 (연 메뉴·누른 단추·오류). 글은 짧게 자르고 이름은 applog 가 가림."""
    events = body.get("events")
    need(isinstance(events, list), "events 가 없습니다")
    for ev in events[:60]:
        if not isinstance(ev, dict) or ev.get("kind") not in CLIENT_KINDS:
            continue
        fields = {k: str(ev[k])[:80] for k in ("view", "status", "where") if ev.get(k) not in (None, "")}
        if isinstance(ev.get("ms"), (int, float)):
            fields["ms"] = float(ev["ms"])
        level = "error" if ev["kind"] == "error" else "warn" if ev["kind"] in ("api", "toast", "slow") else "info"
        applog.event("web", f"{ev['kind']} {str(ev.get('what') or '')[:80]}", level, **fields)
    return {"ok": True}


@api("GET", "/api/logs/usage")
def get_usage_log(app, q, body):
    try:
        days = max(0, min(int(q.get("days") or 3), 31))
    except ValueError:
        days = 3
    data, _ = applog.export_text(VERSION, days)
    name = f"teacher-desk-log-{datetime.now():%Y%m%d-%H%M}.txt"
    return (200, data, "text/plain; charset=utf-8",
            {"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"})


# ---- 학생 명단 ----
@api("GET", "/api/students")
def get_students(app, q, body):
    return app.db.students()


@api("POST", "/api/students/parse")
def parse_students(app, q, body):
    return parse_roster(text_field(body.get("text"), "명단", 20000))


@api("PUT", "/api/students")
def put_students(app, q, body):
    rows = body.get("rows")
    need(isinstance(rows, list) and len(rows) <= 100, "명단 형식이 잘못되었습니다 (100명 이하)")
    clean = []
    for r in rows:
        need(isinstance(r, dict) and isinstance(r.get("number"), int), "번호가 잘못되었습니다")
        row = {"number": r["number"], "name": text_field(r.get("name"), "이름", 20, True)}
        # 연락처: 없거나 None = 예전 값 그대로, "" = 지움, 값 = 바꿈 (직접 고치기에서 지울 수 있게)
        for key, label in (("parent_phone", "학부모 연락처"), ("parent_phone2", "학부모 연락처 2")):
            if r.get(key) == "":
                row[key] = ""
            elif r.get(key) is not None:
                row[key] = clean_phone(r[key])
                need(row[key], f"{label}는 010-1234-5678 처럼 입력하세요 ({r['number']}번)")
        clean.append(row)
    app.db.replace_students(clean)
    app.db.log(f"학생 명단 {len(clean)}명 저장")
    return app.db.students()


# ---- 조퇴증·외출증 ----
def pass_fields(body, partial=False):
    out = {}
    if "kind" in body or not partial:
        need(body.get("kind") in ("early", "out"), "조퇴/외출을 고르세요")
        out["kind"] = body["kind"]
    if "student_name" in body or not partial:
        out["student_name"] = text_field(body.get("student_name"), "학생 이름", 20, True)
    if "student_number" in body:
        n = body["student_number"]
        need(n is None or (isinstance(n, int) and not isinstance(n, bool) and 0 <= n < 1000), "번호가 잘못되었습니다")
        out["student_number"] = n
    if "date" in body or not partial:
        out["date"] = check_date(body.get("date"))
    for k, name in (("time_out", "나가는 시각"), ("time_return", "복귀 시각")):
        if k in body:
            out[k] = check_time(body[k], name)
    if "reason" in body:
        out["reason"] = text_field(body["reason"], "사유", 200)
    if "note" in body:
        out["note"] = text_field(body["note"], "메모", 200)
    for k in ("guardian_ok", "share_reason"):
        if k in body:
            out[k] = 1 if body[k] else 0
    return out


@api("GET", "/api/passes")
def list_passes(app, q, body):
    if q.get("date"):
        return app.db.query("SELECT * FROM passes WHERE date = ? ORDER BY time_out, id", (check_date(q["date"]),))
    if q.get("month"):   # 그 달 전체, 최근 날짜가 위로 (날짜 안에서는 시각 순)
        first, last = month_range(q["month"])
        return app.db.query("SELECT * FROM passes WHERE date >= ? AND date <= ? ORDER BY date DESC, time_out, id",
                            (first, last))
    return app.db.query("SELECT * FROM passes ORDER BY date DESC, id DESC LIMIT 200")


@api("GET", r"/api/passes/(\d+)")
def get_pass(app, q, body, pid):
    row = app.db.one("SELECT * FROM passes WHERE id = ?", (pid,))
    need(row, "없는 발급 기록입니다", 404)
    return row


@api("POST", "/api/passes")
def create_pass(app, q, body):
    return queries.issue_pass(app.db, pass_fields(body))


@api("PATCH", r"/api/passes/(\d+)")
def update_pass(app, q, body, pid):
    f = pass_fields(body, partial=True)
    if "status" in body:
        need(body["status"] in ("issued", "returned", "cancelled"), "상태가 잘못되었습니다")
        f["status"] = body["status"]
        f["returned_at"] = now_str() if body["status"] == "returned" else None
    need(app.db.one("SELECT id FROM passes WHERE id = ?", (pid,)), "없는 발급 기록입니다", 404)
    if f:
        app.db.execute(f"UPDATE passes SET {', '.join(k + ' = ?' for k in f)} WHERE id = ?", (*f.values(), pid))
        queries.bump_attendance_rev(app.db)
    return app.db.one("SELECT * FROM passes WHERE id = ?", (pid,))


@api("POST", r"/api/print-requests/(\d+)/complete")
def complete_print_request(app, q, body, pid):
    printing.dequeue(app.db, pid)
    return {"ok": True}


@api("POST", r"/api/print-requests/(\d+)/print")
def start_print_request(app, q, body, pid):
    pass_id = int(pid)
    need(pass_id in printing.queue(app.db), "이미 처리했거나 없는 인쇄 요청입니다", 404)
    need(app.db.one("SELECT id FROM passes WHERE id = ?", (pass_id,)), "없는 발급 기록입니다", 404)
    try:
        started = printing.start_silent_pass(app.config, pass_id)
    except printing.PrintError as e:
        printing.dequeue(app.db, pass_id)   # 실패한 요청이 화면을 열 때마다 다시 시도되지 않게
        raise ApiError(503, str(e)) from e
    return {"ok": True, "started": started}


# ---- 결석계 ----
def absence_fields(body, partial=False):
    out = {}
    required = ("student_name", "start_date", "end_date", "absence_type", "reason")
    for key in required:
        if key in body or not partial:
            if key == "student_name":
                out[key] = text_field(body.get(key), "학생 이름", 20, True)
            elif key in ("start_date", "end_date"):
                out[key] = check_date(body.get(key), "결석 날짜")
            elif key == "absence_type":
                need(body.get(key) in absence.TYPES, "결석 종류를 고르세요")
                out[key] = body[key]
            else:
                out[key] = text_field(body.get(key), "결석 사유", 500, True)
    if "student_number" in body:
        n = body["student_number"]
        need(n is None or (isinstance(n, int) and not isinstance(n, bool) and 0 <= n < 1000), "번호가 잘못되었습니다")
        out["student_number"] = n
    elif not partial:
        out["student_number"] = None
    for key, name, limit in (("guardian_name", "보호자 이름", 40), ("note", "비고", 200)):
        if key in body or not partial:
            out[key] = text_field(body.get(key), name, limit)
    if "start_date" in out and "end_date" in out:
        need(out["end_date"] >= out["start_date"], "끝 날짜가 시작 날짜보다 빠릅니다")
        need((date.fromisoformat(out["end_date"]) - date.fromisoformat(out["start_date"])).days <= 366,
             "결석 기간은 1년 이내로 입력하세요")
    return out


@api("GET", "/api/absences")
def list_absences(app, q, body):
    if q.get("date"):
        day = check_date(q["date"], "결석 날짜")
        rows = app.db.query("SELECT * FROM absences WHERE start_date <= ? AND end_date >= ? ORDER BY id DESC",
                            (day, day))
    elif q.get("month"):   # 그 달에 하루라도 걸치는 결석계 (전달에서 이어진 것 포함)
        first, last = month_range(q["month"])
        rows = app.db.query("SELECT * FROM absences WHERE start_date <= ? AND end_date >= ? "
                            "ORDER BY start_date DESC, id DESC", (last, first))
    else:
        rows = app.db.query("SELECT * FROM absences ORDER BY start_date DESC, id DESC LIMIT 200")
    return [absence.record(app.db, row, app.config["grade"]) for row in rows]


@api("GET", "/api/attendance/month")
def attendance_month(app, q, body):
    month = q.get("month") or date.today().strftime("%Y-%m")
    need(isinstance(month, str) and re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month),
         "월 형식이 잘못되었습니다 (예: 2026-10)")
    year, month_number = map(int, month.split("-"))
    try:
        month_start = date(year, month_number, 1)
        next_month = date(year + 1, 1, 1) if month_number == 12 else date(year, month_number + 1, 1)
    except ValueError:
        raise ApiError(400, "월 형식이 잘못되었습니다 (예: 2026-10)")
    month_end = next_month - timedelta(days=1)
    return register.month_report(app.db, month_start, month_end, app.config["grade"])


@api("GET", "/api/attendance/check")
def attendance_check(app, q, body):
    """이 PC 의 실제 자료로 월별 통계·목록·출석부가 서로 맞는지 점검 (읽기만, 이름 없이, 0.6.30)."""
    first, last = month_range(q.get("month") or date.today().strftime("%Y-%m"))
    return attcheck.audit(app.db, date.fromisoformat(first), date.fromisoformat(last), app.config["grade"])


@api("POST", "/api/attendance/check/fix")
def attendance_check_fix(app, q, body):
    """자료 점검의 [정리하기] (화면에서 확인한 뒤). 지금은 '결석인 날에 남은 출석부 기록'만."""
    need(body.get("fix") == "absent_marks", "고칠 수 없는 항목입니다")
    first, last = month_range(body.get("month") or "")
    return {"removed": attcheck.fix_absent_marks(app.db, date.fromisoformat(first), date.fromisoformat(last),
                                                 app.config["grade"])}


@api("POST", "/api/absences")
def create_absence(app, q, body):
    fields = {**absence_fields(body), "status": "done"}   # 양식으로 종류·사유를 채워 저장 = 작성 완료
    saved = absence.save(app.db, fields)
    register.absorb_drafts(app.db, saved, app.config["grade"])   # 출석부에서 체크한 같은 날 초안은 이 결석계로 (0.6.22)
    queries.bump_attendance_rev(app.db)
    return absence.record(app.db, saved, app.config["grade"])


@api("DELETE", r"/api/absences/(\d+)")
def delete_absence(app, q, body, absence_id):
    """결석계 지우기 (화면에서 확인한 뒤). 결석계가 출석부 결석의 원천이라 출석부 체크도 함께 풀림."""
    row = app.db.one("SELECT serial FROM absences WHERE id = ?", (absence_id,))
    need(row, "없는 결석계입니다", 404)
    app.db.execute("DELETE FROM absences WHERE id = ?", (absence_id,))
    queries.bump_attendance_rev(app.db)
    app.db.log(f"결석계 삭제 {row['serial']}")
    return {"ok": True}


@api("POST", r"/api/absences/(\d+)/printed")
def absence_printed(app, q, body, absence_id):
    need(app.db.one("SELECT id FROM absences WHERE id = ?", (absence_id,)), "없는 결석계입니다", 404)
    app.db.execute("UPDATE absences SET printed_at = ? WHERE id = ?", (now_str(), absence_id))
    queries.bump_attendance_rev(app.db)
    return absence.record(app.db, app.db.one("SELECT * FROM absences WHERE id = ?", (absence_id,)),
                          app.config["grade"])


# ---- 출석부 (0.5.95) ----
@api("GET", "/api/attendance/register")
def attendance_register(app, q, body):
    first, last = month_range(q.get("month") or date.today().strftime("%Y-%m"))
    return register.month_register(app.db, date.fromisoformat(first), date.fromisoformat(last), app.config["grade"])


@api("POST", "/api/attendance/register")
def attendance_register_set(app, q, body):
    """칸 하나 바꾸기: kind = absent / late / early / result / clear. 작성 완료 결석계를 바꾸면 409 (확인 후 force)."""
    name = text_field(body.get("student_name"), "학생 이름", 20, True)
    number = body.get("student_number")
    need(number is None or (isinstance(number, int) and not isinstance(number, bool) and 0 <= number < 1000),
         "번호가 잘못되었습니다")
    day = date.fromisoformat(check_date(body.get("date")))
    kind = body.get("kind")
    kind_type = body.get("type") or "미정"
    force = body.get("force") is True
    grade = app.config["grade"]
    try:
        if kind == "absent":
            register.mark_absent(app.db, number, name, day, kind_type, grade, force)
        elif kind in register.MARK_KINDS:
            register.set_mark(app.db, number, name, day, kind, kind_type,
                              text_field(body.get("periods"), "교시", 20), text_field(body.get("note"), "메모", 200),
                              grade, force)
        elif kind == "clear":
            need(body.get("only") in (None, "absent", *register.MARK_KINDS), "지울 종류가 잘못되었습니다")
            register.clear_day(app.db, number, name, day, body.get("only"), grade, force)
        else:
            raise ApiError(400, "출결 종류가 잘못되었습니다")
    except register.NeedConfirm as e:
        raise ApiError(409, str(e)) from e
    except (register.RegisterError, absence.AbsenceError) as e:
        raise ApiError(400, str(e)) from e
    return {"ok": True}

@api("POST", "/api/absences/preview")
def preview_absence(app, q, body):
    start = check_date(body.get("start_date"), "결석 시작일")
    end = check_date(body.get("end_date"), "결석 종료일")
    need((date.fromisoformat(end) - date.fromisoformat(start)).days <= 366, "결석 기간은 1년 이내로 입력하세요")
    try:
        return {"dates": absence.school_dates(app.db, date.fromisoformat(start), date.fromisoformat(end),
                                               app.config["grade"])}
    except absence.AbsenceError as e:
        raise ApiError(400, str(e)) from e


@api("PATCH", r"/api/absences/(\d+)")
def update_absence(app, q, body, absence_id):
    fields = absence_fields(body, partial=True)
    need(app.db.one("SELECT id FROM absences WHERE id = ?", (absence_id,)), "없는 결석계입니다", 404)
    if fields:
        row = app.db.one("SELECT * FROM absences WHERE id = ?", (absence_id,))
        start = fields.get("start_date", row["start_date"])
        end = fields.get("end_date", row["end_date"])
        need(end >= start, "끝 날짜가 시작 날짜보다 빠릅니다")
        need((date.fromisoformat(end) - date.fromisoformat(start)).days <= 366, "결석 기간은 1년 이내로 입력하세요")
        app.db.execute(f"UPDATE absences SET {', '.join(k + ' = ?' for k in fields)} WHERE id = ?",
                       (*fields.values(), absence_id))
        row = app.db.one("SELECT absence_type, reason FROM absences WHERE id = ?", (absence_id,))
        if row["absence_type"] in absence.TYPES and (row["reason"] or "").strip():   # 초안을 채워 저장 = 작성 완료
            app.db.execute("UPDATE absences SET status = 'done' WHERE id = ?", (absence_id,))
        saved = app.db.one("SELECT * FROM absences WHERE id = ?", (absence_id,))
        if register.is_locked(saved):
            register.absorb_drafts(app.db, saved, app.config["grade"])
        queries.bump_attendance_rev(app.db)
    return absence.record(app.db, app.db.one("SELECT * FROM absences WHERE id = ?", (absence_id,)),
                          app.config["grade"])


# ---- 수신함 ----
@api("POST", "/api/analyze")
def analyze_text(app, q, body):
    text = text_field(body.get("text"), "내용", 200000, True)
    return extract.analyze(text, ref=date.today())


@api("POST", "/api/items")
def create_item(app, q, body):
    text = text_field(body.get("text"), "내용", 200000, True)
    source = body.get("source") or "paste"
    need(source in ("paste", *SOURCES), "출처가 잘못되었습니다")
    title = text_field(body.get("title"), "제목", 200) or None
    res = add_text_item(app.db, source, text, title=title)
    need(res, "같은 내용이 이미 수신함에 있습니다", 409)
    app.db.log(f"직접 입력: 일정 {res['events']}건")
    return app.db.item(res["id"])


def body_preview(head, title, limit=70):
    """목록에 보일 원문 첫머리: 제목과 같은 첫 줄은 건너뛰고 공백을 줄여 한 줄로."""
    lines = [ln.strip() for ln in (head or "").splitlines() if ln.strip()]
    if lines and title and lines[0].replace(" ", "") == (title or "").replace(" ", ""):
        lines = lines[1:]
    return " ".join(" ".join(lines).split())[:limit]


ITEM_LIST_SQL = """
SELECT i.id, i.source, i.title, i.received_at, i.category, i.status, i.registered, i.ai_summary,
       substr(i.body, 1, 300) AS body_head,
       (SELECT MIN(e.date) FROM events e WHERE e.item_id = i.id AND e.kind = 'deadline' AND e.done = 0
          AND e.date >= ?) AS next_deadline,
       (SELECT COUNT(*) FROM events e WHERE e.item_id = i.id) AS event_count
FROM items i WHERE 1 = 1
"""


@api("GET", "/api/items")
def list_items(app, q, body):
    sql, args = ITEM_LIST_SQL, [date.today().isoformat()]
    if q.get("source"):
        sql += " AND i.source = ?"
        args.append(q["source"])
    else:   # 0.6.34 '받은 자료 전체'에는 내가 보낸 쪽지를 섞지 않음 ('쿨메신저 보냄'을 누르면 보임)
        sql += " AND i.source != 'cool_sent'"
    status = q.get("status") or "active"
    if status == "active":
        sql += " AND i.status IN ('new', 'read')"
    elif status != "all":
        sql += " AND i.status = ?"
        args.append(status)
    sql += " ORDER BY i.received_at DESC, i.id DESC LIMIT 300"
    rows = app.db.query(sql, args)
    show_ai = bool(app.config["ai_enabled"])
    for r in rows:   # 목록에는 AI 가 만든 '한 줄 요약'만 (전체 요약은 항목을 열면), 없으면 원문 첫머리
        summary = r.pop("ai_summary")
        r["ai_line"] = ai.summary_line(summary) if show_ai else ""
        r["preview"] = body_preview(r.pop("body_head"), r["title"])
    return rows


@api("POST", "/api/items/mark-read")
def mark_items_read(app, q, body):
    """화면에 보이던 안 읽은 항목만 읽음으로 (그 사이 새로 도착한 자료·일정 등록·업무 완료는 그대로)."""
    ids = body.get("ids")
    need(isinstance(ids, list) and 0 < len(ids) <= 300 and all(isinstance(i, int) and not isinstance(i, bool) for i in ids),
         "읽음으로 바꿀 항목이 잘못되었습니다")
    with app.db.lock:
        marks = ",".join("?" * len(ids))
        n = app.db.one(f"SELECT COUNT(*) AS n FROM items WHERE status = 'new' AND id IN ({marks})", ids)["n"]
        app.db.execute(f"UPDATE items SET status = 'read' WHERE status = 'new' AND id IN ({marks})", ids)
    return {"marked": n}


@api("GET", r"/api/items/(\d+)")
def get_item(app, q, body, item_id):
    it = app.db.item(int(item_id))
    need(it, "없는 항목입니다", 404)
    if it["status"] == "new":
        app.db.execute("UPDATE items SET status = 'read' WHERE id = ?", (it["id"],))
        it["status"] = "read"
    # 인터넷 사진은 주소 그대로, 나머지(쪽지 안 그림·PC 파일)는 /images/n 으로 받게 (큰 그림을 목록에 싣지 않음)
    it["images"] = [{"n": n, "url": s if s.lower().startswith(("http://", "https://")) else None}
                    for n, s in enumerate(it.get("images") or [])]
    # 일정 후보 자세히: 날짜가 나온 원문 줄과 앞뒤 줄
    try:
        ref = datetime.strptime(it["received_at"][:10], "%Y-%m-%d").date()
    except (TypeError, ValueError):
        ref = date.today()
    for e in it.get("events") or []:
        e["context"] = extract.event_context(it.get("body") or "", e["date"], ref)
    it["ai"] = ai.item_ai(app.db, it, app.item_ai)
    for k in ("ai_summary", "ai_summary_hash", "ai_summary_at", "ai_summary_model"):
        it.pop(k, None)
    p = _item_file(app, it)
    it["file"] = {"name": p.name, "ext": p.suffix.lower(), "pdf": p.suffix.lower() == ".pdf",
                  "preview": p.suffix.lower() == ".pdf" or (os.name == "nt" and p.suffix.lower() in preview.EXTENSIONS),
                  "can_open": hasattr(os, "startfile")} if p else None
    # 0.6.36 받은 첨부가 업무 폴더 어디로 갔는지
    from . import attachfile
    root = app.config["folderdoc_folder"]
    it["attach_files"] = [{**r, "where": attachfile.where_text(r, root), "exists": Path(r["path"]).exists()}
                          for r in attachfile.for_item(app.db, it["id"])]
    return it


@api("POST", r"/api/attach-files/(\d+)/open")
def open_attach_folder(app, q, body, rec_id):
    """분류된 첨부가 있는 폴더를 탐색기로 열고 그 파일을 골라 둠 (윈도우)."""
    from . import attachfile
    attachfile.ensure_schema(app.db)
    r = app.db.one("SELECT path FROM attach_files WHERE id = ?", (int(rec_id),))
    need(r, "기록이 없습니다", 404)
    p = Path(r["path"])
    need(p.exists(), "파일이 그 자리에 없습니다 (옮겼거나 지웠을 수 있음)", 404)
    need(os.name == "nt", "폴더 열기는 윈도우에서만 됩니다")
    import subprocess
    subprocess.Popen(["explorer", "/select,", str(p)])   # noqa: S603 S607 — 기록된 첨부 경로만
    return {"ok": True}


@api("POST", r"/api/items/(\d+)/ai-summary")
def item_ai_summary(app, q, body, item_id):
    """이 항목만 AI 로 요약 (뒤에서 만들고 화면은 상태를 다시 물어봄). 원문이 안 바뀌었으면 저장해 둔 것을 씀."""
    need(app.db.one("SELECT id FROM items WHERE id = ?", (item_id,)), "없는 항목입니다", 404)
    need(app.config["ai_enabled"], "⚙ 설정에서 AI 요약을 먼저 켜세요")
    try:
        ai.check_local(app.config["ai_base"])
        started = app.item_ai.start(int(item_id), force=body.get("force") is True)
    except ai.AIError as e:
        raise ApiError(400, str(e))
    return {"started": started}


def _item_file(app, it):
    return item_file(app.config, it.get("file_path"))


@api("GET", r"/api/items/(\d+)/file")
def item_original_pdf(app, q, body, item_id):
    """원본 PDF (원문 창에서 원래 양식 그대로 보기)."""
    it = app.db.one("SELECT file_path FROM items WHERE id = ?", (item_id,))
    need(it, "없는 항목입니다", 404)
    p = _item_file(app, it)
    need(p and p.suffix.lower() == ".pdf", "원본 PDF 파일을 찾을 수 없습니다 (폴더에서 옮겼거나 지워짐)", 404)
    need(p.stat().st_size <= 50 * 1024 * 1024, "파일이 너무 큽니다", 413)
    return 200, p.read_bytes(), "application/pdf", {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}


@api("POST", r"/api/items/(\d+)/preview")
def item_preview(app, q, body, item_id):
    it = app.db.one("SELECT file_path FROM items WHERE id = ?", (item_id,))
    need(it, "없는 항목입니다", 404)
    p = _item_file(app, it)
    need(p, "원본 파일을 찾을 수 없습니다 (폴더에서 옮겼거나 지워짐)", 404)
    try:
        data = preview.pdf_bytes(p)
    except preview.PreviewError as e:
        raise ApiError(400, str(e)) from e
    return 200, data, "application/pdf", {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}


@api("POST", r"/api/items/(\d+)/open")
def open_item_file(app, q, body, item_id):
    """원본 파일을 이 PC 의 기본 프로그램(한글·PDF 보기)으로 엶 (윈도우)."""
    it = app.db.one("SELECT file_path FROM items WHERE id = ?", (item_id,))
    need(it, "없는 항목입니다", 404)
    p = _item_file(app, it)
    need(p, "원본 파일을 찾을 수 없습니다 (폴더에서 옮겼거나 지워짐)", 404)
    need(hasattr(os, "startfile"), "파일 열기는 윈도우에서만 됩니다")
    os.startfile(str(p))  # noqa: S606 — 수집 폴더 안의 그 항목 파일만
    return {"ok": True}


def _image_roots(app):
    """PC 파일 사진을 읽어도 되는 폴더: 쿨메신저 폴더, 쪽지 파일(.udb)이 있는 폴더, 받은 파일 폴더."""
    roots = [coolmsg.memo_dir().parent]
    try:
        udb = coolmsg.resolve(app.config["coolmessenger_name"], app.config["coolmessenger_path"])
        roots += [udb.parent, udb.parent.parent]
    except coolmsg.CoolError:
        udb = None
    if app.config["coolmessenger_folder"]:
        roots.append(Path(app.config["coolmessenger_folder"]))
    return udb, roots


def _is_network_path(src):
    """다른 PC 의 공유 폴더를 가리키는 경로인지 (역슬래시 두 개로 시작, file://PC이름/…, file:////PC이름/…)."""
    s = (src or "").strip().replace("/", "\\")
    if s.lower().startswith("file:"):
        n = len(s[5:]) - len(s[5:].lstrip("\\"))
        return n == 2 or n >= 4   # file://PC/… · file:////PC/… (file:///C:/… 는 이 PC)
    return s.startswith("\\\\")


def _local_image(app, src):
    """사진 주소 → 읽어도 되는 PC 파일 (허용한 폴더 안의 그림 파일만), 없으면 None."""
    udb, roots = _image_roots(app)
    if _is_network_path(src):
        return None   # 0.6.29 보안: 다른 PC 의 공유 폴더(\\PC\공유)는 열지 않음 (열려고만 해도 윈도우가 로그인 정보를 넘길 수 있음)
    if src.lower().startswith("file:"):
        cands = [Path(url2pathname(urlparse(src).path))]
    elif os.path.isabs(src) or re.match(r"^[A-Za-z]:[\\/]", src):
        cands = [Path(src)]
    else:  # 이름만 있으면 쪽지 파일 옆에서 찾음
        rel = src.replace("\\", "/").lstrip("/")
        cands = [r / rel for r in roots] + ([udb.with_suffix("") / rel] if udb else [])
    allowed = [os.path.normcase(str(r.resolve())) for r in roots if str(r)]
    for c in cands:
        try:
            p = c.resolve()
        except OSError:
            continue
        name = os.path.normcase(str(p))
        if (p.suffix.lower() in coolmsg.IMAGE_EXTS and p.is_file()
                and any(name.startswith(a.rstrip("\\/") + os.sep) for a in allowed)):
            return p
    return None


WEB_IMAGE_MAX = 10 * 1024 * 1024   # 인터넷 주소 사진 하나의 최대 크기 (텔레그램 사진 한도)


def _is_loopback(host):
    """인터넷이 아닌 곳을 가리키는 주소인지: 이 PC 자신(127.0.0.1 등, 업무 데스크·LM Studio)과
    0.6.29 부터 학교 안 네트워크(192.168.·10.·172.16~31. 공유기·프린터 같은 장비)·특수 주소도.
    쪽지를 보낸 사람이 그림 주소로 학교 안 장비를 대신 읽게 만들지 못하게."""
    host = (host or "").strip("[]").lower()
    if not host or host == "localhost" or host.endswith(".localhost"):
        return True
    try:
        infos = socket.getaddrinfo(host, None)
    except (OSError, UnicodeError):
        return False   # 이름을 못 찾으면 어차피 내려받기가 실패함
    for info in infos:
        try:
            ip = ipaddress.ip_address(info[4][0].split("%", 1)[0])
        except ValueError:
            continue
        if getattr(ip, "ipv4_mapped", None):
            ip = ip.ipv4_mapped
        if not ip.is_global or ip.is_multicast:   # 사설·링크로컬·예약·이 PC 자신 등 인터넷 주소가 아닌 것
            return True
    return False


class _SafeRedirect(urllib.request.HTTPRedirectHandler):
    """다른 주소로 넘겨도 인터넷 주소(이 PC 자신이 아닌 곳)일 때만 따라감."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        u = urlparse(newurl)
        if u.scheme not in ("http", "https") or _is_loopback(u.hostname):
            return None
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _open_web_image(src, timeout=15):
    """인터넷 주소에서 그림 하나를 내려받아 (바이트, 종류). 그림이 아니거나 너무 크면 None."""
    opener = urllib.request.build_opener(_SafeRedirect())
    req = urllib.request.Request(src, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0) TeacherDesk"})
    with opener.open(req, timeout=timeout) as r:
        ctype = r.headers.get_content_type()
        data = r.read(WEB_IMAGE_MAX + 1)
    if not ctype.startswith("image/"):   # 종류를 안 알려 주면 파일 이름으로 짐작
        guess = mimetypes.guess_type(urlparse(src).path)[0] or ""
        if ctype not in ("application/octet-stream", "binary/octet-stream") or not guess.startswith("image/"):
            return None
        ctype = guess
    if not data or len(data) > WEB_IMAGE_MAX:
        return None
    return data, ctype


def fetch_web_image(src):
    """인터넷 주소 사진을 이 PC 가 내려받음 (0.6.2, 선생님 요청: 쿨메신저 사진을 텔레그램으로 함께).
    화면이 같은 주소를 직접 불러오는 것과 같은 범위. 이 PC 자신을 가리키는 주소는 읽지 않음."""
    u = urlparse(src)
    if u.scheme not in ("http", "https") or _is_loopback(u.hostname):
        return None
    try:
        return _open_web_image(src)
    except (urllib.error.URLError, OSError, ValueError):
        return None


def read_item_image(app, src):
    """쿨메신저 사진 하나의 (바이트, 종류), 못 읽으면 None. 텔레그램으로 보낼 때 씀.
    쪽지 안 그림(data:), 허용한 폴더 안의 PC 파일, 인터넷 주소(이 PC 가 내려받음, 0.6.2)."""
    if src.lower().startswith(("http://", "https://")):
        return fetch_web_image(src)
    m = re.match(r"^data:(image/(?:png|jpeg|gif|bmp|webp));base64,(.+)$", src, re.S)
    if m:
        try:
            data = base64.b64decode(m.group(2), validate=True)
        except (binascii.Error, ValueError):
            return None
        return (data, m.group(1)) if data else None
    p = _local_image(app, src)
    if not p or p.stat().st_size > 30 * 1024 * 1024:
        return None
    return p.read_bytes(), mimetypes.guess_type(p.name)[0] or "application/octet-stream"


@api("GET", r"/api/items/(\d+)/images/(\d+)")
def item_image(app, q, body, item_id, n):
    """쿨메신저 사진 하나 (쪽지 안에 든 그림, PC 파일). 인터넷 주소 사진은 화면이 직접 불러옴."""
    it = app.db.one("SELECT images FROM items WHERE id = ?", (item_id,))
    need(it, "없는 항목입니다", 404)
    srcs = json.loads(it["images"] or "[]")
    n = int(n)
    need(0 <= n < len(srcs), "없는 사진입니다", 404)
    src = srcs[n]
    head = {"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff"}
    m = re.match(r"^data:(image/(?:png|jpeg|gif|bmp|webp));base64,(.+)$", src, re.S)
    if m:
        try:
            return 200, base64.b64decode(m.group(2)), m.group(1), head
        except (binascii.Error, ValueError):
            raise ApiError(404, "사진을 읽을 수 없습니다")
    p = _local_image(app, src)
    need(p, "사진 파일을 찾을 수 없습니다 (쿨메신저 폴더 밖이거나 지워짐)", 404)
    need(p.stat().st_size <= 30 * 1024 * 1024, "사진이 너무 큽니다", 413)
    ctype = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
    return 200, p.read_bytes(), ctype, head


@api("PATCH", r"/api/items/(\d+)")
def update_item(app, q, body, item_id):
    need(app.db.one("SELECT id FROM items WHERE id = ?", (item_id,)), "없는 항목입니다", 404)
    f = {}
    if "status" in body:
        need(body["status"] in ("new", "read", "done", "archived"), "상태가 잘못되었습니다")
        f["status"] = body["status"]
    if "title" in body:
        f["title"] = text_field(body["title"], "제목", 200, True)
    if "category" in body:
        need(body["category"] in CATEGORIES, "분류가 잘못되었습니다")
        f["category"] = body["category"]
    if "registered" in body:
        need(isinstance(body["registered"], bool), "일정 등록 값이 잘못되었습니다")
        f["registered"] = int(body["registered"])
    if f:
        app.db.execute(f"UPDATE items SET {', '.join(k + ' = ?' for k in f)} WHERE id = ?", (*f.values(), item_id))
    return app.db.item(int(item_id))


@api("DELETE", r"/api/items/(\d+)")
def delete_item(app, q, body, item_id):
    app.db.execute("DELETE FROM items WHERE id = ?", (item_id,))
    # 같은 파일을 다시 수집하지 않도록 files_seen 은 남겨 둠
    return {"ok": True}


@api("POST", "/api/items/delete")
def delete_items(app, q, body):
    """수신함 목록에서 골라서 한꺼번에 지우기 (일정 후보도 함께 지워짐, 같은 파일을 다시 수집하지는 않음)."""
    ids = body.get("ids")
    need(isinstance(ids, list) and ids and len(ids) <= 500 and all(isinstance(i, int) and not isinstance(i, bool) for i in ids),
         "지울 항목 번호가 잘못되었습니다")
    marks = ",".join("?" * len(ids))
    n = app.db.one(f"SELECT COUNT(*) AS n FROM items WHERE id IN ({marks})", ids)["n"]
    app.db.execute(f"DELETE FROM items WHERE id IN ({marks})", ids)
    app.db.log(f"수신함 항목 {n}건을 지웠습니다")
    return {"deleted": n}


# ---- 일정 ----
def event_fields(body, partial=False):
    f = {}
    if "date" in body or not partial:
        f["date"] = check_date(body.get("date"))
    if "end_date" in body:
        f["end_date"] = check_date(body["end_date"], "끝 날짜") if body["end_date"] else None
    if "time" in body:
        f["time"] = check_time(body["time"])
    if "kind" in body or not partial:
        need(body.get("kind", "event") in ("deadline", "event"), "종류가 잘못되었습니다")
        f["kind"] = body.get("kind", "event")
    if "category" in body or not partial:
        cat = body.get("category") or "참고"
        need(cat in CATEGORIES, "분류가 잘못되었습니다")
        f["category"] = cat
    if "text" in body or not partial:
        f["text"] = text_field(body.get("text"), "내용", 300, True)
    if "done" in body:
        f["done"] = 1 if body["done"] else 0
    if f.get("end_date") and f.get("date"):
        need(f["end_date"] >= f["date"], "끝 날짜가 시작보다 빠릅니다")
    return f


@api("GET", "/api/events")
def list_events(app, q, body):
    start = date.fromisoformat(check_date(q.get("from"), "시작 날짜"))
    end = date.fromisoformat(check_date(q.get("to"), "끝 날짜"))
    need((end - start).days <= 400, "기간이 너무 깁니다")
    return queries.events_between(app.db, start, end)


@api("POST", "/api/events")
def create_event(app, q, body):
    f = event_fields(body)
    if body.get("item_id") is not None:
        need(app.db.one("SELECT id FROM items WHERE id = ?", (body["item_id"],)), "없는 항목입니다", 404)
        f["item_id"] = body["item_id"]
        # 일정을 직접 더하면 그 항목은 등록한 것으로 (더한 일정이 달력에 보이게)
        app.db.execute("UPDATE items SET registered = 1 WHERE id = ?", (body["item_id"],))
    ev = queries.insert_event(app.db, f)
    app.gcal.poke()
    return ev


@api("PATCH", r"/api/events/(\d+)")
def update_event(app, q, body, eid):
    need(app.db.one("SELECT id FROM events WHERE id = ?", (eid,)), "없는 일정입니다", 404)
    f = event_fields(body, partial=True)
    note = text_field(body.get("note"), "고친 이유", 200)
    school = schoolcal.is_school_event(app.db, eid)   # 학사일정이면 고친 것을 기록하고 다시 가져와도 유지
    if f:
        app.db.execute(f"UPDATE events SET {', '.join(k + ' = ?' for k in f)} WHERE id = ?", (*f.values(), eid))
        app.gcal.poke()
    after = app.db.one("SELECT * FROM events WHERE id = ?", (eid,))
    if school and any(school[k] != after[k] for k in schoolcal.EDIT_FIELDS):
        schoolcal.remember_edit(app.db, school, after, note)
        app.db.log("학사일정 한 줄을 고쳤습니다")
    return after


@api("DELETE", r"/api/events/(\d+)")
def delete_event(app, q, body, eid):
    school = schoolcal.is_school_event(app.db, eid)
    if school:   # 학사일정을 지우면 기록에 남기고, 다시 가져와도 지운 대로
        schoolcal.remember_edit(app.db, school, None, text_field(q.get("note"), "지운 이유", 200))
        app.db.log("학사일정 한 줄을 지웠습니다")
    with app.db.lock:   # 일정 삭제·텔레그램 취소 목록 정리·변경 번호 올리기를 한 번에 (텔레그램 [방금 등록 취소] 와 엇갈리지 않게)
        app.db.execute("DELETE FROM events WHERE id = ?", (eid,))
        queries.forget_added_event(app.db, int(eid))
        queries.bump_events_rev(app.db)
    app.gcal.poke()
    return {"ok": True}


# ---- 학사일정 ----
def school_year_of(body):
    y = body.get("school_year")
    need(isinstance(y, int) and 2000 <= y <= 2100, "학년도가 잘못되었습니다")
    return y


@api("POST", "/api/schoolcal/preview")
def schoolcal_preview(app, q, body):
    """파일(base64) 또는 붙여넣은 글 → 미리보기 일정 (저장하지 않음)."""
    year = school_year_of(body)
    try:
        if body.get("text") is not None:
            return schoolcal.parse(year, text=text_field(body["text"], "내용", 500000, True))
        name = text_field(body.get("filename"), "파일 이름", 200, True)
        try:
            data = base64.b64decode(body.get("data") or "", validate=True)
        except (binascii.Error, ValueError):
            raise ApiError(400, "파일을 읽을 수 없습니다")
        need(data, "빈 파일입니다")
        return schoolcal.parse(year, filename=name, data=data)
    except schoolcal.CalError as e:
        raise ApiError(400, str(e))


@api("GET", "/api/neis/schools")
def neis_schools(app, q, body):
    name = text_field(q.get("q"), "학교 이름", 50, True)
    try:
        return neis.search_schools(name, app.config["neis_key"], app.config["neis_api_base"])
    except neis.NeisError as e:
        raise ApiError(502, str(e))


@api("POST", "/api/schoolcal/neis")
def schoolcal_neis(app, q, body):
    year = school_year_of(body)
    sch = app.config["neis_school"] or {}
    need(sch.get("atpt") and sch.get("code"), "먼저 학교를 찾아 고르세요")
    try:
        return neis.schedule(sch["atpt"], sch["code"], year, app.config["neis_key"], app.config["neis_api_base"])
    except neis.NeisError as e:
        raise ApiError(502, str(e))


@api("POST", "/api/schoolcal/save")
def schoolcal_save(app, q, body):
    year = school_year_of(body)
    evs = body.get("events")
    need(isinstance(evs, list) and 0 < len(evs) <= 2000, "넣을 일정을 고르세요")
    clean = []
    for e in evs:
        need(isinstance(e, dict), "일정 형식이 잘못되었습니다")
        f = event_fields({**e, "kind": "event"})
        f.setdefault("end_date", None)
        f.setdefault("time", None)
        clean.append(f)
    origin = text_field(body.get("origin"), "출처", 120) or "직접 입력"
    res = schoolcal.save(app.db, year, clean, origin, replace=bool(body.get("replace", True)))
    app.db.log(f"{year}학년도 학사일정 {res['count']}건 가져옴" + (" (이전 것 바꿈)" if res["replaced"] else ""))
    return res


@api("GET", "/api/schoolcal/edits")
def schoolcal_edits(app, q, body):
    """학사일정 고친 기록 (최근 것 먼저)."""
    return schoolcal.edit_log(app.db)


@api("GET", "/api/calendar.ics")
def calendar_ics(app, q, body):
    today = date.today()
    evs = queries.events_between(app.db, today - timedelta(days=30), today + timedelta(days=365))
    return (200, to_ics(evs).encode("utf-8"), "text/calendar; charset=utf-8",
            {"Content-Disposition": 'attachment; filename="teacher-desk.ics"', "Cache-Control": "no-store"})


# ---- 선생님 구글 캘린더 (0.5.91) ----
def gcal_state(app):
    cfg, g = app.config, app.gcal
    return {
        "import_on": bool(cfg["gcal_import"]), "ical_set": bool(cfg["gcal_ical_url"]),
        "push_on": bool(cfg["gcal_push"]), "push_set": bool(cfg["gcal_push_url"]), "key_set": bool(cfg["gcal_push_key"]),
        "types": g.types(), "type_labels": gcal.TYPES, "mask": bool(cfg["gcal_mask"]),
        "status": g.status(), "pending": g.pending() if cfg["gcal_push"] else None,
    }


@api("GET", "/api/gcal")
def gcal_get(app, q, body):
    return gcal_state(app)


@api("POST", "/api/gcal")
def gcal_action(app, q, body):
    """script: 새 비밀 키로 스크립트 만들기 · check: 연결 확인 · import: 지금 가져오기 · push: 지금 보내기 ·
    clear_ical / clear_push: 주소 지우기 (올린 기록은 남겨 다시 연결해도 겹치지 않게)."""
    action = body.get("action")
    need(action in ("script", "check", "import", "push", "clear_ical", "clear_push"), "동작이 잘못되었습니다")
    g = app.gcal
    out = {}
    try:
        if action == "script":
            out["script"] = gcal.script_text(g.new_key())
            app.db.log("구글 캘린더: 스크립트용 비밀 키를 새로 만듦")
        elif action == "check":
            res = {}
            if app.config["gcal_ical_url"]:
                try:
                    res["import"] = {"ok": True, **g.import_now()} if app.config["gcal_import"] else {"ok": None}
                except gcal.GcalError as e:
                    res["import"] = {"ok": False, "error": str(e)}
            if app.config["gcal_push_url"] and app.config["gcal_push_key"]:
                try:
                    res["push"] = {"ok": True, **g.ping()}
                except gcal.GcalError as e:
                    res["push"] = {"ok": False, "error": str(e)}
            need(res, "먼저 구글 캘린더 주소를 넣으세요")
            out["check"] = res
        elif action == "import":
            out["result"] = g.import_now()
        elif action == "push":
            out["result"] = g.push_now()
        elif action == "clear_ical":
            app.config.set_value("gcal_ical_url", "")
            g.clear_import()
        else:
            app.config.set_value("gcal_push_url", "")
    except gcal.GcalError as e:
        raise ApiError(502, str(e))
    return {**gcal_state(app), **out}


@api("GET", "/api/gcal/events")
def gcal_events(app, q, body):
    start = date.fromisoformat(check_date(q.get("from"), "시작 날짜"))
    end = date.fromisoformat(check_date(q.get("to"), "끝 날짜"))
    need((end - start).days <= 400, "기간이 너무 깁니다")
    return app.gcal.events_between(start, end)


@api("GET", "/api/holidays")
def list_holidays(app, q, body):
    start = date.fromisoformat(check_date(q.get("from"), "시작 날짜"))
    end = date.fromisoformat(check_date(q.get("to"), "끝 날짜"))
    need(end >= start, "끝 날짜가 시작 날짜보다 빠릅니다")
    need((end - start).days <= 400, "조회 기간은 400일 이내여야 합니다")
    return holidays.holidays_between(start, end)


# ---- 학급 경영 (desk/classroom.py 의 기능을 등록) ----
def _class_route(fn):
    def handler(app, q, body, *groups):
        try:
            if getattr(fn, "with_config", False):   # AI 요약처럼 설정이 필요한 것
                return fn(app.db, app.config, q, body, *groups)
            return fn(app.db, q, body, *groups)
        except classroom.ClassError as e:
            raise ApiError(400, str(e))
    return handler


for _m, _p, _fn in classroom.ROUTES + classvote.ROUTES + classrecords.ROUTES + calllog.ROUTES:   # 투표는 classvote.py
    api(_m, _p)(_class_route(_fn))


# ---- 대시보드·검색·수집 ----
@api("GET", "/api/today")
def get_today(app, q, body):
    s = queries.today_summary(app.db)
    s["lessons"] = queries.day_lessons(app.db, app.config, date.today())
    # 마지막으로 닫은 이후 받은 자료 (AI 가 꺼져 있어도 보이게, 규칙만)
    v = visits.info(app.db)
    rows = app.db.query(
        "SELECT id, source, title, category, received_at, ai_summary FROM items "
        "WHERE source IN ('cool', 'edufine', 'paste') AND status != 'archived' AND received_at >= ? "
        "ORDER BY received_at DESC LIMIT 40", (v["since"],))
    show_ai = bool(app.config["ai_enabled"])
    for r in rows:
        summary = r.pop("ai_summary")
        r["ai_line"] = ai.summary_line(summary) if show_ai else ""
    s["since_visit"] = {**v, "items": rows}
    s["classroom"] = classroom.brief(app.db)   # 오늘 당번·이번 주 청소 (화면에만)
    return s


@api("GET", "/api/week")
def get_week(app, q, body):
    """주간 계획(읽기 전용): start 가 든 주의 월요일부터 days(7|14)일."""
    start = date.fromisoformat(check_date(q.get("start") or date.today().isoformat(), "시작 날짜"))
    need(q.get("days", "7") in ("7", "14"), "기간은 7일 또는 14일이어야 합니다")
    return weekplan.week_plan(app.db, start, int(q.get("days", "7")))


# ---- 꼭 할 일 (브리핑) ----
def todo_fields(body, partial=False):
    f = {}
    if "text" in body or not partial:
        f["text"] = text_field(body.get("text"), "할 일", 300, True)
    if "date" in body:
        f["date"] = check_date(body["date"]) if body["date"] else None
    if "time" in body:
        f["time"] = check_time(body["time"], "시각") if body["time"] else None
    return f


@api("GET", "/api/todos")
def todo_list(app, q, body):
    return queries.todos(app.db)


@api("POST", "/api/todos")
def todo_add(app, q, body):
    """다른 칸(AI 요약 줄·일정·받은 자료)에서 옮겨 오거나 직접 씀. 같은 일정·자료가 이미 있으면 그것을 돌려줌."""
    f = todo_fields(body)
    for k in ("item_id", "event_id"):
        v = body.get(k)
        need(v is None or isinstance(v, int), "할 일 내용이 잘못되었습니다")
        f[k] = v
    if f["item_id"] is not None and not app.db.one("SELECT id FROM items WHERE id = ?", (f["item_id"],)):
        f["item_id"] = None
    origin = body.get("origin") or "manual"
    need(origin in ("ai", "event", "item", "manual"), "할 일 출처가 잘못되었습니다")
    f["origin"] = origin
    key = body.get("hide_key")
    need(key is None or (isinstance(key, str) and len(key) <= 400), "할 일 내용이 잘못되었습니다")
    f["hide_key"] = key
    for k in ("event_id", "item_id") if origin in ("event", "item") else ():
        if f[k] is not None:
            same = app.db.one(f"SELECT * FROM todos WHERE {k} = ? AND done = 0", (f[k],))
            if same:
                return same
    f["created_at"] = now_str()
    f["sort"] = (app.db.one("SELECT MAX(sort) AS m FROM todos")["m"] or 0) + 1   # 새 것은 맨 아래
    tid = app.db.execute(f"INSERT INTO todos({', '.join(f)}) VALUES({', '.join('?' * len(f))})", tuple(f.values()))
    if key:
        ai.set_hidden(app.db, key, True)   # AI 요약에서 옮겨 온 줄은 원래 칸에서 숨김
    return app.db.one("SELECT * FROM todos WHERE id = ?", (tid,))


@api("PUT", "/api/todos/order")
def todo_order(app, q, body):
    """끌어서 바꾼 순서: ids 를 위에서부터 (빠진 것은 그 뒤에 원래 순서대로)."""
    ids = body.get("ids")
    need(isinstance(ids, list) and len(ids) <= 500 and all(isinstance(i, int) for i in ids), "순서가 잘못되었습니다")
    rest = [r["id"] for r in app.db.query("SELECT id FROM todos ORDER BY sort IS NULL, sort, id") if r["id"] not in ids]
    for n, tid in enumerate(list(dict.fromkeys(ids)) + rest):
        app.db.execute("UPDATE todos SET sort = ? WHERE id = ?", (n, tid))
    return queries.todos(app.db)


@api("PATCH", r"/api/todos/(\d+)")
def todo_update(app, q, body, tid):
    need(app.db.one("SELECT id FROM todos WHERE id = ?", (tid,)), "없는 할 일입니다", 404)
    f = todo_fields(body, partial=True)
    if "done" in body:
        need(isinstance(body["done"], bool), "끝냄 값이 잘못되었습니다")
        f["done"] = int(body["done"])
        f["done_at"] = now_str() if body["done"] else None
    if f:
        app.db.execute(f"UPDATE todos SET {', '.join(k + ' = ?' for k in f)} WHERE id = ?", (*f.values(), tid))
    return app.db.one("SELECT * FROM todos WHERE id = ?", (tid,))


@api("DELETE", r"/api/todos/(\d+)")
def todo_delete(app, q, body, tid):
    """지우면 AI 요약에서 옮겨 온 줄은 원래 칸으로 되돌아감."""
    t = app.db.one("SELECT * FROM todos WHERE id = ?", (tid,))
    need(t, "없는 할 일입니다", 404)
    app.db.execute("DELETE FROM todos WHERE id = ?", (tid,))
    if t["hide_key"]:
        ai.set_hidden(app.db, t["hide_key"], False)
    return {"ok": True}


# ---- 할 일 메모 (로컬에만, 시각·고침·지우기) ----
@api("POST", r"/api/todos/(\d+)/notes")
def todo_note_add(app, q, body, tid):
    need(app.db.one("SELECT id FROM todos WHERE id = ?", (tid,)), "없는 할 일입니다", 404)
    text = text_field(body.get("text"), "메모", 1000, True)
    nid = app.db.execute("INSERT INTO todo_notes(todo_id, text, created_at) VALUES(?, ?, ?)", (tid, text, now_str()))
    return app.db.one("SELECT * FROM todo_notes WHERE id = ?", (nid,))


@api("PATCH", r"/api/todo-notes/(\d+)")
def todo_note_edit(app, q, body, nid):
    need(app.db.one("SELECT id FROM todo_notes WHERE id = ?", (nid,)), "없는 메모입니다", 404)
    text = text_field(body.get("text"), "메모", 1000, True)
    app.db.execute("UPDATE todo_notes SET text = ?, updated_at = ? WHERE id = ?", (text, now_str(), nid))
    return app.db.one("SELECT * FROM todo_notes WHERE id = ?", (nid,))


@api("DELETE", r"/api/todo-notes/(\d+)")
def todo_note_delete(app, q, body, nid):
    need(app.db.one("SELECT id FROM todo_notes WHERE id = ?", (nid,)), "없는 메모입니다", 404)
    app.db.execute("DELETE FROM todo_notes WHERE id = ?", (nid,))
    return {"ok": True}


# ---- 내 시간표·수업 교체 ----
def _tt(app):
    tt = app.db.get_meta("timetable")
    need(tt, "시간표를 먼저 불러오세요 (시간표 → 시간표 엑셀 불러오기)", 404)
    return tt


def _tid(tt, value):
    need(isinstance(value, int) or (isinstance(value, str) and value.isdigit()), "선생님을 고르세요")
    tid = int(value)
    need(0 <= tid < len(tt["teachers"]), "없는 선생님입니다", 404)
    return tid


@api("POST", "/api/timetable")
def timetable_import(app, q, body):
    """학교 시간표 엑셀(base64) 읽어 저장. 교체 기록은 새 시간표와 맞지 않을 수 있어 비움."""
    name = text_field(body.get("filename"), "파일 이름", 200, True)
    try:
        data = base64.b64decode(body.get("data") or "", validate=True)
    except (binascii.Error, ValueError):
        raise ApiError(400, "파일을 읽을 수 없습니다")
    need(data, "빈 파일입니다")
    words = body.get("lock_words")
    if words is not None:
        need(isinstance(words, list) and all(isinstance(w, str) for w in words) and len(words) <= 30, "잠글 과목 이름이 잘못되었습니다")
        words = [w.strip()[:20] for w in words if w.strip()]
    try:
        tt, sheets = timetable.parse_file(data, text_field(body.get("sheet"), "시트", 100) or None, words)
    except timetable.TimetableError as e:
        raise ApiError(400, str(e))
    tt.update(file=name, sheets=sheets, at=now_str(), lock_words=words if words is not None else timetable.LOCK_WORDS)
    app.db.set_meta("timetable", tt)
    for sw in app.db.get_meta("timetable_swaps") or []:
        for eid in sw.get("event_ids") or []:
            app.db.execute("DELETE FROM events WHERE id = ?", (eid,))
    app.db.set_meta("timetable_swaps", [])
    me = timetable.find_teacher(tt, app.config["teacher_name"])
    if me is not None:
        app.db.set_meta("timetable_me", me)
    else:
        app.db.set_meta("timetable_me", None)
    lessons = sum(len(t["lessons"]) for t in tt["teachers"])
    locked = sum(1 for t in tt["teachers"] for l in t["lessons"].values() if l["locked"])
    app.db.log(f"시간표 불러옴: 교사 {len(tt['teachers'])}명, 수업 {lessons}개 (잠금 {locked}개)")
    return timetable_get(app, q, {})


def teacher_brief(t):
    """시간표 화면의 선생님 찾기용: 이름·부서·수업 수·가르치는 과목·맡은 반 (0.5.60)."""
    lessons = t["lessons"].values()
    return {"id": t["id"], "name": t["name"], "dept": t["dept"], "count": len(t["lessons"]),
            "subjects": sorted({l["subj"] for l in lessons if l.get("subj")})[:8],
            "classes": sorted({l["cls"] for l in lessons if l.get("cls")})[:20]}


@api("GET", "/api/timetable")
def timetable_get(app, q, body):
    tt = app.db.get_meta("timetable")
    if not tt:
        return {"loaded": False}
    return {
        "loaded": True, "file": tt.get("file"), "sheet": tt.get("sheet"), "sheets": tt.get("sheets") or [], "at": tt.get("at"),
        "days": tt["days"], "slots": tt["slots"], "lock_words": tt.get("lock_words") or [],
        "teachers": [teacher_brief(t) for t in tt["teachers"]],
        "classes": timetable.class_list(tt), "default_class": _default_class(app, tt),
        "me": app.db.get_meta("timetable_me"),
        "swaps": app.db.get_meta("timetable_swaps") or [],
        "periods": app.db.get_meta("timetable_periods"), "default_periods": bell.DEFAULT_PERIODS,
        "bell": app.db.get_meta("timetable_bell") or {"enabled": False, "lead": 5},
        "lessons": sum(len(t["lessons"]) for t in tt["teachers"]),
        "locked": sum(1 for t in tt["teachers"] for l in t["lessons"].values() if l["locked"]),
    }


@api("DELETE", "/api/timetable")
def timetable_delete(app, q, body):
    for sw in app.db.get_meta("timetable_swaps") or []:
        for eid in sw.get("event_ids") or []:
            app.db.execute("DELETE FROM events WHERE id = ?", (eid,))
    for k in ("timetable", "timetable_swaps", "timetable_me"):
        app.db.set_meta(k, None)
    return {"ok": True}


@api("PUT", "/api/timetable/periods")
def timetable_periods(app, q, body):
    """교시별 시작·끝 시각과 수업 시작 알림 (텔레그램)."""
    tt = _tt(app)
    periods = body.get("periods")
    need(isinstance(periods, dict) and len(periods) <= 12, "교시 시간이 잘못되었습니다")
    clean = {}
    for p, t in periods.items():
        need(str(p).isdigit() and 1 <= int(p) <= 12 and isinstance(t, dict), "교시 시간이 잘못되었습니다")
        start, end = check_time(t.get("start"), f"{p}교시 시작"), check_time(t.get("end"), f"{p}교시 끝")
        if not start:
            continue
        need(not end or start < end, f"{p}교시 끝 시각이 시작보다 빠릅니다")
        clean[str(int(p))] = {"start": start, "end": end}
    b = body.get("bell") or {}
    need(isinstance(b, dict) and isinstance(b.get("enabled", False), bool) and b.get("lead", 0) in bell.LEADS,
         "수업 알림 설정이 잘못되었습니다")
    need(not b.get("enabled") or clean, "수업 알림을 켜려면 교시 시간을 넣으세요")
    app.db.set_meta("timetable_periods", clean or None)
    app.db.set_meta("timetable_bell", {"enabled": bool(b.get("enabled")), "lead": b.get("lead", 0)})
    app.db.log(f"교시 시간 {len(clean)}개 저장, 수업 알림 {'켬' if b.get('enabled') else '끔'}")
    return timetable_get(app, q, {})


@api("PUT", "/api/timetable/me")
def timetable_me(app, q, body):
    tt = _tt(app)
    app.db.set_meta("timetable_me", _tid(tt, body.get("teacher")))
    return {"ok": True}


@api("GET", "/api/timetable/week")
def timetable_week(app, q, body):
    """한 선생님의 그 주 시간표 (교체 반영) + 날마다 학사일정·막힌 까닭."""
    tt = _tt(app)
    tid = _tid(tt, q.get("teacher", ""))
    mon = timetable.monday(date.fromisoformat(check_date(q.get("date") or date.today().isoformat())))
    swaps = app.db.get_meta("timetable_swaps") or []
    cur = timetable.week_state(tt, mon, swaps)[tid]
    evs = queries.school_day_events(app.db, mon, mon + timedelta(days=6))
    today = date.today()
    days = []
    for i, name in enumerate(tt["days"]):
        d = mon + timedelta(days=i)
        days.append({"date": d.isoformat(), "name": name, "events": evs.get(d.isoformat(), []),
                     "block": timetable.block_reason(evs, d, None, today) if d >= today else None, "past": d < today})
    grid = {}
    for k, l in cur.items():
        d = mon + timedelta(days=int(k.split("-")[0]))
        grid[k] = {**l, "block": timetable.block_reason(evs, d, timetable.grade_of(l["cls"]), today)}
    return {"monday": mon.isoformat(), "days": days, "grid": grid, "teacher": tid}


def _default_class(app, tt):
    return timetable.find_class(tt, f"{app.config['grade']}-{app.config['class_no']}")


def _timetable_view_week(app, tt, q, grade=None):
    mon = timetable.monday(date.fromisoformat(check_date(q.get("week") or date.today().isoformat())))
    evs = queries.school_day_events(app.db, mon, mon + timedelta(days=4))
    days = []
    for i in range(5):
        d = mon + timedelta(days=i)
        note = (timetable.day_note(evs, d, grade) if grade is not None
                else timetable._school_note(tt, evs, d))
        days.append({"date": d.isoformat(), "name": timetable.DAYNAMES[i],
                     "events": evs.get(d.isoformat(), []), "note": note, "past": d < date.today()})
    return mon, evs, {"monday": mon.isoformat(), "days": days,
                      "slots": [s for s in tt["slots"] if 0 <= s["d"] < 5],
                      "periods": app.db.get_meta("timetable_periods"), "default_periods": bell.DEFAULT_PERIODS}


@api("GET", "/api/timetable/class")
def timetable_class(app, q, body):
    tt = _tt(app)
    classes = timetable.class_list(tt)
    default = _default_class(app, tt)
    cls = timetable.find_class(tt, q["cls"]) if q.get("cls") else default or next(iter(classes), None)
    need(cls is not None, "시간표에 없는 학급입니다", 404)
    mon, _, result = _timetable_view_week(app, tt, q, timetable.grade_of(cls))
    return {**result, "cls": cls, "classes": classes, "default_class": default,
            "week": timetable.class_week(tt, cls, mon, app.db.get_meta("timetable_swaps") or [])}


@api("GET", "/api/timetable/free")
def timetable_free(app, q, body):
    tt = _tt(app)
    raw = (q.get("tids") or "").strip()
    values = [value.strip() for value in raw.split(",")] if raw else []
    need(all(value.isascii() and value.isdigit() and len(value) <= 10 for value in values),
         "선생님 번호가 잘못되었습니다")
    tids = list(dict.fromkeys(int(value) for value in values))
    known = {t["id"] for t in tt["teachers"]}
    need(all(tid in known for tid in tids), "시간표에 없는 선생님입니다")
    mon, evs, result = _timetable_view_week(app, tt, q)
    slots = timetable.common_free(tt, tids, mon, app.db.get_meta("timetable_swaps") or [], evs)
    return {**result, "tids": tids,
            "teachers": [teacher_brief(t) for t in tt["teachers"] if t["id"] in tids],
            "slots": slots,
            "ranked": [{k: r[k] for k in ("date", "day", "period", "free", "busy", "busy_lessons", "free_n", "total", "note")}
                       for r in timetable.rank_free(slots)]}


@api("GET", "/api/timetable/candidates")
def timetable_candidates(app, q, body):
    tt = _tt(app)
    tid = _tid(tt, q.get("teacher", ""))
    key = q.get("key") or ""
    need(any(s["key"] == key for s in tt["slots"]), "교시가 잘못되었습니다")
    when = date.fromisoformat(check_date(q.get("date")))
    need(when.weekday() == int(key.split("-")[0]), "고른 날짜의 요일이 그 수업의 요일과 다릅니다")
    mon = timetable.monday(when)
    evs = queries.school_day_events(app.db, mon, mon + timedelta(days=6))
    try:
        cands = timetable.find_candidates(tt, tid, key, when, app.db.get_meta("timetable_swaps") or [], evs,
                                          two_step=q.get("two", "1") != "0")
    except timetable.TimetableError as e:
        raise ApiError(400, str(e))
    me = tt["teachers"][tid]["name"]
    for c in cands:
        c["request"] = timetable.request_text(c, me)
    return {"candidates": cands}


@api("POST", "/api/timetable/swaps")
def timetable_swap_add(app, q, body):
    """고른 후보를 교체로 기록: 그 주의 시간표·오늘 내 수업에 반영하고, 내 수업이 옮겨진 날은 달력에 적음."""
    tt = _tt(app)
    moves = body.get("moves")
    need(isinstance(moves, list) and 2 <= len(moves) <= 4, "교체 내용이 잘못되었습니다")
    swaps = app.db.get_meta("timetable_swaps") or []
    keys = {s["key"] for s in tt["slots"]}
    clean = []
    for m in moves:
        need(isinstance(m, dict) and m.get("from") in keys and m.get("to") in keys, "교체 내용이 잘못되었습니다")
        tid = _tid(tt, m.get("tid"))
        fd, td = check_date(m.get("from_date")), check_date(m.get("to_date"))
        mon = timetable.monday(date.fromisoformat(fd))
        need(timetable.monday(date.fromisoformat(td)) == mon, "교체는 같은 주 안에서만 됩니다")
        cur = timetable.week_state(tt, mon, swaps)[tid]
        need((cur.get(m["from"]) or {}).get("id") == m.get("lesson"), "시간표가 바뀌어 이 교체를 적용할 수 없습니다. 후보를 다시 찾아 주세요")
        l = cur[m["from"]]
        clean.append({"tid": tid, "name": tt["teachers"][tid]["name"], "cls": l["cls"], "subj": l["subj"], "lesson": l["id"],
                      "from": m["from"], "to": m["to"], "from_date": fd, "to_date": td,
                      "from_label": timetable.slot_label(tt, m["from"], mon), "to_label": timetable.slot_label(tt, m["to"], mon)})
    me = app.db.get_meta("timetable_me")
    event_ids = []
    for m in clean:
        if m["tid"] != me:
            continue
        text = f"시간표 교체: {m['to_label'][m['to_label'].index(')') + 2:]} {m['cls']} {m['subj']} (원래 {m['from_label']})"
        event_ids.append(app.db.execute(
            "INSERT INTO events(item_id, date, kind, category, text) VALUES(NULL, ?, 'event', '수업·평가', ?)",
            (m["to_date"], text[:160])))
    sw = {"id": secrets.token_hex(4), "at": now_str(), "moves": clean, "event_ids": event_ids}
    app.db.set_meta("timetable_swaps", (swaps + [sw])[-200:])
    app.db.log(f"시간표 교체 기록: {clean[0]['from_label']} → {clean[0]['to_label']} ({len({m['tid'] for m in clean})}명)")
    return sw


@api("DELETE", r"/api/timetable/swaps/([0-9a-f]+)")
def timetable_swap_delete(app, q, body, sid):
    swaps = app.db.get_meta("timetable_swaps") or []
    sw = next((x for x in swaps if x["id"] == sid), None)
    need(sw, "없는 교체 기록입니다", 404)
    for eid in sw.get("event_ids") or []:
        app.db.execute("DELETE FROM events WHERE id = ?", (eid,))
    app.db.set_meta("timetable_swaps", [x for x in swaps if x["id"] != sid])
    return {"ok": True}


@api("GET", "/api/ai/weekly")
def ai_weekly_get(app, q, body):
    return {**app.ai_job.state(), "auto_window": aiclass.window(app.db, app.config)}


@api("GET", "/api/ai/auto-window")
def ai_auto_window(app, q, body):
    """자동 요약을 지금 돌려도 되는지 (내 수업 시간) · 설정 화면의 '다음 자동 요약' 표시."""
    return {**aiclass.window(app.db, app.config), "queue": app.item_ai.summary(), "pending": app.item_ai.pending()}


@api("POST", "/api/ai/weekly")
def ai_weekly_run(app, q, body):
    """요약 시작 (이미 하는 중이면 그대로). 결과는 GET 으로 확인."""
    need(app.config["ai_enabled"], "⚙ 설정에서 AI 요약을 먼저 켜세요")
    try:
        ai.check_local(app.config["ai_base"])
    except ai.AIError as e:
        raise ApiError(400, str(e))
    kind = "new" if body.get("kind") == "new" else "full"
    # 범위: visit(마지막으로 닫은 이후, 기본) / week(지난 1주일)
    since = visits.since(app.db) if body.get("range", "visit") == "visit" else None
    win = aiclass.window(app.db, app.config)
    if body.get("auto") is True and not win["allowed"]:   # 브리핑을 열 때 저절로: 수업 시간이 아니면 시작하지 않음
        return {**app.ai_job.state(), "auto_window": win}
    app.ai_job.start(kind, since=since)
    return {**app.ai_job.state(), "auto_window": win}


@api("POST", "/api/ai/hidden")
def ai_hidden(app, q, body):
    """요약 줄 지우기·되돌리기."""
    key = text_field(body.get("key"), "지울 줄", 400, True)
    return {"hidden": ai.set_hidden(app.db, key, body.get("hide", True) is not False)}


@api("POST", "/api/ai/check")
def ai_check(app, q, body):
    base = text_field(body.get("base"), "AI 주소", 200) or app.config["ai_base"]
    try:
        return ai.check(base, app.db)
    except ai.AIError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/ai/models")
def ai_models(app, q, body):
    """AI 모델 목록: local 은 이 PC 의 LM Studio, 그 밖은 외부 API (누를 때만, 질문·자료는 보내지 않음)."""
    provider = text_field(body.get("provider"), "AI 사용 방식", 20) or "local"
    try:
        if provider == "local":
            base = text_field(body.get("base"), "AI 주소", 200) or app.config["ai_base"]
            return {"models": ai.models(base), "current": app.config["ai_model"]}
        key = text_field(body.get("key"), "API 키", 512)
        return {"models": providers.list_models(app.config, provider, key),
                "current": app.config[f"ai_{provider}_model"] if provider in providers.EXTERNAL | providers.CLI else ""}
    except ai.AIError as e:
        raise ApiError(400, str(e)) from e


# 0.6.26 CLI AI [연결] 단추: 상태 → 설치(뒤에서) → 로그인 창 → 시험 질문
CLI_JOB = cliconnect.Job()


def cli_provider(body):
    provider = text_field(body.get("provider"), "CLI", 20, True)
    need(provider in providers.CLI, "모르는 CLI 입니다")
    return provider


@api("GET", "/api/cli/status")
def cli_status(app, q, body):
    return {"tools": cliconnect.status(), "job": CLI_JOB.snapshot(),
            "work": app.config["ai_work_provider"], "general": app.config["ai_provider"]}


@api("POST", "/api/cli/install")
def cli_install(app, q, body):
    try:
        return {"job": CLI_JOB.start(cli_provider(body))}
    except ai.AIError as e:
        raise ApiError(400, str(e)) from e


@api("POST", "/api/cli/login")
def cli_login(app, q, body):
    try:
        return cliconnect.open_login(cli_provider(body))
    except ai.AIError as e:
        raise ApiError(400, str(e)) from e


@api("POST", "/api/cli/verify")
def cli_verify(app, q, body):
    provider = cli_provider(body)
    try:
        return cliconnect.verify(provider, app.config[f"ai_{provider}_model"])
    except ai.AIError as e:
        raise ApiError(400, str(e)) from e


@api("POST", "/api/ai/question")
def ai_question(app, q, body):
    provider = text_field(body.get("provider"), "AI 사용 방식", 20, True)
    question = text_field(body.get("question"), "일반 질문", providers.MAX_QUESTION, True)
    # 0.6.38 채팅창의 일반 질문도 앞 대화(일반 질문끼리만, 화면·업무 폴더를 보낸 대화는 화면이 빼고 보냄)를 이어서
    history = [t for t in (body.get("history") or []) if isinstance(t, dict)][-4:] if isinstance(body.get("history"), list) else []
    lines = []
    for t in history:
        qq, aa = (t.get("q") or "") if isinstance(t.get("q"), str) else "", (t.get("a") or "") if isinstance(t.get("a"), str) else ""
        lines += [f"나: {qq[:400]}" if qq else "", f"AI: {aa[:400]}" if aa else ""]
    lines = [x for x in lines if x]
    if lines and provider != "local":
        # 리뷰 반영: 앞 대화를 붙이면 복사한 쪽지·공문이 '자료 복사' 검사를 빠져나갈 수 있음 → 합치기 전에 하나씩 검사
        try:
            for piece in [question] + [x.split(": ", 1)[1] for x in lines]:
                providers.check_public(app.db, app.config, piece)
        except ai.AIError as e:
            raise ApiError(400, str(e)) from e
    if lines:
        question = ("[앞 대화]\n" + "\n".join(lines) + "\n\n[이번 질문]\n" + question)[-providers.MAX_QUESTION:]
    try:
        text = providers.ask(app.db, app.config, question, provider=provider, confirmed=body.get("confirmed"))
    except ai.AIError as e:
        raise ApiError(400, str(e)) from e
    return {"text": text, "provider": provider}


_AI_CHAT_LOCK = threading.Lock()


@api("POST", "/api/ai/chat")
def ai_chat(app, q, body):
    """오른쪽 AI 채팅창의 '지금 화면 같이 보내기' (0.6.33): 업무자료 AI 로만, 학생 이름 가림, 저장 안 함."""
    from . import sidechat
    question = text_field(body.get("question"), "질문", sidechat.MAX_QUESTION, True)
    screen = body.get("screen") if isinstance(body.get("screen"), str) else ""
    view = body.get("view") if isinstance(body.get("view"), str) else ""
    history = body.get("history") if isinstance(body.get("history"), list) else []
    need(len(screen) <= 50000 and len(history) <= 20, "보낼 화면 글이 너무 깁니다.")
    need(_AI_CHAT_LOCK.acquire(blocking=False), "앞의 AI 답을 아직 만드는 중입니다. 끝나면 다시 보내 주세요.", 409)
    try:
        text, model, paths = sidechat.ask(app.db, app.config, question, screen, view, history,
                                          use_folder=body.get("folder") is True)   # 0.6.37 업무 폴더도 참고
    except ai.AIError as e:
        raise ApiError(400, str(e)) from e
    finally:
        _AI_CHAT_LOCK.release()
    return {"text": text, "model": model, "sources": [{"path": p, "name": Path(p).name} for p in paths]}


# ---------------- AI 채팅창에서 앱 기능 실행 (0.6.38) ----------------
_COOL_PICKS = None
_CHAT_BOT = None


def _cool_picks():
    global _COOL_PICKS
    if _COOL_PICKS is None:
        from . import chatact
        _COOL_PICKS = chatact.CoolPicks()
    return _COOL_PICKS


def _chat_bot(app):
    """텔레그램 읽기 명령의 글(시간표·오늘 업무)을 그대로 쓰려고. 텔레그램이 꺼져 있어도 글 만들기만은 됨."""
    global _CHAT_BOT
    if app.bot:
        return app.bot
    if _CHAT_BOT is None or _CHAT_BOT.db is not app.db:
        from . import telegram
        _CHAT_BOT = telegram.Bot(app.db, app.config)
    return _CHAT_BOT


@api("POST", "/api/ai/chat/plan")
def ai_chat_plan(app, q, body):
    """채팅창 글이 일 시키기('○○에게 쪽지 보내 줘'·'내일 협의회 일정 넣어 줘')면 미리 채운 카드, 읽기 명령이면 바로 답.
    AI 없이 규칙으로, 아무것도 바꾸지 않음 (실행은 카드의 단추 → 원래 화면과 같은 API)."""
    from . import chatact
    question = text_field(body.get("question"), "질문", 2000, True)
    item = None
    if body.get("item_id") is not None:
        need(isinstance(body["item_id"], int), "항목 번호가 잘못되었습니다")
        item = app.db.one("SELECT id, source, title, body FROM items WHERE id = ?", (body["item_id"],))
    plan = chatact.plan(app.db, app.config, question, item=item)
    if plan:
        return {"match": True, "plan": plan, "cool_ready": os.name == "nt"}
    try:
        answer = chatact.quick_answer(app.db, app.config, question, _chat_bot(app))
    except Exception as e:   # 읽기 명령 글을 못 만들어도 채팅은 AI 로
        applog.exception("server", "채팅 읽기 명령", e)
        answer = None
    if answer:
        return {"match": True, "answer": answer}
    return {"match": False}


@api("POST", "/api/cool/people")
def cool_people(app, q, body):
    """쿨메신저 조직도에서 받는 사람 찾기 (누르지 않음, 읽기만). 찾은 사람은 서버가 맡아 두고 화면에는 번호만."""
    from . import coolsend
    name = text_field(body.get("name"), "받는 사람", 30, True)
    need(os.name == "nt", "쿨메신저 쪽지 보내기는 학교 PC(윈도우)에서만 됩니다")
    try:
        people = coolsend.find_people(name)
    except coolsend.SendError as e:
        raise ApiError(400, str(e)) from e
    except Exception as e:   # 창 읽기 실패는 종류만
        applog.exception("server", "쿨메신저 조직도 읽기 실패", e)
        raise ApiError(400, "쿨메신저 조직도를 읽지 못했습니다. 쿨메신저가 켜져 있는지 확인해 주세요.") from e
    if not people:
        return {"token": None, "people": []}
    people = people[:8]
    return {"token": _cool_picks().put(people), "people": [{"name": p["name"], "dept": p["dept"]} for p in people]}


@api("POST", "/api/cool/send")
def cool_send(app, q, body):
    """채팅창 카드의 [📨 보내기]: 선생님이 확인한 받는 사람·제목·내용으로 한 통. 같은 카드로 두 번 보내지 않음."""
    from . import coolsend
    title = text_field(body.get("title"), "제목", coolsend.TITLE_LIMIT)
    text = text_field(body.get("body"), "내용", coolsend.BODY_LIMIT, True)
    token = body.get("token")
    person, got = _cool_picks().take(token, body.get("person"))
    need(person, "받는 사람 확인이 오래되었거나 이미 보냈습니다. [받는 사람 찾기]를 다시 눌러 주세요.", 409)
    try:
        sent = coolsend.send(person, title, text, log=app.db.log, via="AI 채팅창")
    except (coolsend.Locked, coolsend.Away, coolsend.Busy) as e:   # 아무것도 누르지 않았음 → 다시 누를 수 있게
        _cool_picks().give_back(token, got)
        raise ApiError(409, f"{e} (아무것도 보내지 않았습니다. 잠시 뒤 다시 눌러 주세요.)") from e
    except coolsend.SendError as e:
        raise ApiError(400, str(e) + ("\n쓰던 쪽지 창은 PC 에 열어 두었습니다. 보내지는 않았습니다." if e.left_open else "")) from e
    return {"text": sent}


@api("GET", "/api/ai/chat/log")
def ai_chat_log(app, q, body):
    """저장한 대화 (0.6.38): conv 를 주면 그 대화, 아니면 최근 대화 목록과 마지막 대화."""
    from . import sidechat
    convs = sidechat.conversations(app.db)
    conv = q.get("conv") or (convs[0]["conv"] if convs else "")
    need(len(conv) <= 40, "대화 번호가 잘못되었습니다")
    return {"save": bool(app.config["ai_chat_save"]), "convs": convs, "conv": conv,
            "turns": sidechat.turns_of(app.db, conv) if conv else []}


@api("POST", "/api/ai/chat/log")
def ai_chat_log_add(app, q, body):
    from . import sidechat
    if not app.config["ai_chat_save"]:
        return {"saved": False}
    conv = text_field(body.get("conv"), "대화 번호", 40, True)
    need(re.fullmatch(r"[A-Za-z0-9_-]{4,40}", conv), "대화 번호가 잘못되었습니다")
    kind = body.get("kind") if body.get("kind") in ("ai", "act", "find", "answer") else "ai"
    sidechat.save_turn(app.db, conv, text_field(body.get("q"), "질문", 4000), text_field(body.get("a"), "답", 20000),
                       body.get("screen") is True, text_field(body.get("note"), "메모", 300), kind)
    return {"saved": True}


@api("DELETE", "/api/ai/chat/log")
def ai_chat_log_clear(app, q, body):
    from . import sidechat
    conv = q.get("conv") or None
    need(conv is None or len(conv) <= 40, "대화 번호가 잘못되었습니다")
    sidechat.clear_log(app.db, conv)
    app.db.log("AI 채팅 기록 지움" + ("" if conv else " (모두)"))
    return {"ok": True}


_AI_SEARCH_LOCK = threading.Lock()


@api("POST", "/api/ai/search")
def ai_search(app, q, body):
    """화면의 'AI 로 찾기' (0.6.20): 텔레그램 AI 검색과 같은 길(assist.answer, 이 PC 의 LM Studio 만, 학생 이름 가림)."""
    from . import assist
    question = text_field(body.get("q"), "찾을 내용", 300, True)
    need(app.config["ai_enabled"], "AI 가 꺼져 있습니다. 설정 → AI 에서 LM Studio 를 켜면 쓸 수 있습니다.")
    need(_AI_SEARCH_LOCK.acquire(blocking=False), "앞의 AI 찾기가 아직 끝나지 않았습니다. 끝나면 다시 눌러 주세요.", 409)
    try:
        text, ids, _cited = assist.answer(app.db, app.config, question)
    except ai.AIError as e:
        raise ApiError(400, f"AI 답을 만들지 못했습니다: {e}") from e
    finally:
        _AI_SEARCH_LOCK.release()
    items = []
    for n, iid in enumerate(ids, 1):
        row = app.db.one("SELECT id, title, source FROM items WHERE id = ?", (iid,))
        if row:
            items.append({"n": n, "id": row["id"], "title": row["title"], "source": row["source"]})
    return {"text": text, "items": items}


@api("POST", "/api/ai/setup/spec")
def ai_setup_spec(app, q, body):
    try:
        return localai.hardware(app.config.data_dir)
    except localai.SetupError as e:
        raise ApiError(400, str(e)) from e


@api("POST", "/api/ai/setup/batch")
def ai_setup_batch(app, q, body):
    model = text_field(body.get("model"), "모델", 40, True)
    port = body.get("port", 1234)
    try:
        localai.validate_port(port)
        need(port != app.config["port"], "AI 포트와 업무 데스크 포트는 달라야 합니다.")
        data = localai.setup_batch(model, port)
    except localai.SetupError as e:
        raise ApiError(400, str(e)) from e
    return 200, data, "application/octet-stream", {
        "Content-Disposition": 'attachment; filename="setup-local-ai.bat"', "Cache-Control": "no-store"}


@api("POST", "/api/ai/setup/apply")
def ai_setup_apply(app, q, body):
    model = text_field(body.get("model"), "모델", 40, True)
    try:
        return localai.apply(app.config, model, body.get("port", 1234))
    except (localai.SetupError, ai.AIError, ValueError) as e:
        raise ApiError(400, str(e)) from e


@api("GET", "/api/search")
def get_search(app, q, body):
    return queries.search(app.db, text_field(q.get("q"), "검색어", 100))


@api("POST", "/api/collect")
def post_collect(app, q, body):
    stats = app.collector.run("manual")
    need(not stats.get("busy"), "이미 수집 중입니다", 409)
    return stats


@api("GET", "/api/diagnose")
def get_diagnose(app, q, body):
    source = q.get("source")
    need(source in SOURCES, "진단할 폴더를 고르세요")
    # 화면 칸에 적은 경로를 바로 확인 (저장하기 전에도), 없으면 저장된 설정
    folder = (q.get("folder") or "").strip().strip('"') or app.config[SOURCES[source]]
    need(folder, "폴더 경로를 먼저 입력하세요")
    saved = app.config[SOURCES[source]]
    res = diagnose(folder)
    same = lambda a, b: os.path.normcase(os.path.abspath(a)) == os.path.normcase(os.path.abspath(b))  # noqa: E731
    res["saved"] = bool(saved) and same(folder, saved)
    return res


@api("GET", "/api/cool")
def get_cool(app, q, body):
    """이 PC 에서 찾은 쿨메신저 이름들 (Memo 폴더의 *.udb)."""
    return {"dir": str(coolmsg.memo_dir()), "names": coolmsg.candidates(), "name": app.config["coolmessenger_name"],
            "path": app.config["coolmessenger_path"]}


@api("POST", "/api/cool/check")
def post_cool_check(app, q, body):
    name = text_field(body.get("name"), "쿨메신저 이름", 60)
    path = text_field(body.get("path"), "쿨메신저 파일 경로", 400)
    try:
        target = coolmsg.resolve(name, path)
        return coolmsg.check(target, me=cool_me(name, target))
    except coolmsg.CoolError as e:
        raise ApiError(400, str(e))


PICK_PURPOSES = {
    # 용도: (종류, 창 제목, 파일 거르개, 처음 열 곳)
    "cool": ("file", "쿨메신저 쪽지 파일(.udb) 고르기", "쿨메신저 쪽지 (*.udb)|*.udb|모든 파일 (*.*)|*.*",
             lambda: str(coolmsg.memo_dir())),
    "coolfolder": ("folder", "쿨메신저 받은 파일 폴더 고르기", "", lambda: ""),
    "edufine": ("folder", "에듀파인 공문 저장 폴더 고르기", "", lambda: ""),
    "folderdoc": ("folder", "문서 작성에 쓸 업무 폴더 고르기", "", lambda: ""),
}


@api("POST", "/api/pick")
def post_pick(app, q, body):
    """윈도우 찾아보기 창을 띄워 고른 경로를 돌려줌 (취소하면 빈 값)."""
    need(body.get("purpose") in PICK_PURPOSES, "무엇을 고를지 알 수 없습니다")
    kind, title, filt, initial = PICK_PURPOSES[body["purpose"]]
    try:
        return {"path": picker.pick(kind, title, initial(), filt)}
    except picker.PickerError as e:
        raise ApiError(400, str(e))



# ---- 문서 작성: 폴더 색인 → 관련 파일 찾기 → 문서·서식 채우기 (0.6.0) ----
FORM_META = folderdoc.FORM_META
ITEM_EXTRA_CHARS = 6000   # 공문 한 건을 참고자료로 보낼 때 (요약 + 본문 앞부분)


def _folderdoc_dir(app):
    return Path(app.config.data_dir) / "documents"


def _form_file(app):
    meta = app.db.get_meta(FORM_META)
    if not meta:
        return None, None
    p = _folderdoc_dir(app) / "forms" / ("current" + Path(meta["name"]).suffix.lower())
    return (meta, p) if p.is_file() else (None, None)


@api("GET", "/api/folderdoc")
def get_folderdoc(app, q, body):
    meta, _ = _form_file(app)
    return {"folder": app.config["folderdoc_folder"], "ai_enabled": bool(app.config["ai_enabled"]),
            "index": folderdoc.counts(app.db), "job": app.folderdoc.status(), "form": meta,
            "outputs": folderdoc.list_outputs(_folderdoc_dir(app))}


@api("POST", "/api/folderdoc/index")
def post_folderdoc_index(app, q, body):
    """[색인 만들기]를 눌렀을 때만 (자동으로 돌지 않음)."""
    try:
        app.folderdoc.start_index(with_ai=bool(body.get("ai")), resummarize=bool(body.get("resummarize")))
    except (folderdoc.FolderDocError, ai.AIError) as e:
        raise ApiError(400, str(e))
    return {"ok": True}


@api("POST", "/api/folderdoc/stop")
def post_folderdoc_stop(app, q, body):
    app.folderdoc.stop()
    return {"ok": True}


def fileorg_moved(db, config, root, pairs):
    """파일 정리로 옮긴 파일의 경로를 수집 기록·문서 작성 색인에서도 바꿈 (옮긴 파일을 다시 읽지 않게)."""
    from .collect import move_seen_path
    full = [(Path(root) / a, Path(root) / b) for a, b in pairs]
    folderdoc.move_paths(db, config["folderdoc_folder"], full)
    for key in ("edufine_folder", "coolmessenger_folder"):
        if not config[key]:
            continue
        base = Path(config[key])
        rb = base.resolve()
        for a, b in full:
            try:
                ra, rbb = a.resolve().relative_to(rb), b.resolve().relative_to(rb)
            except ValueError:
                continue
            move_seen_path(db, str(base / ra), str(base / rbb))


def _plan_view(plan):
    if not plan:
        return None
    return {**{k: plan[k] for k in ("id", "folder", "mode_name", "kept", "limit", "groups", "recursive")},
            "count": len(plan["moves"]), "moves": plan["moves"][:300], "max": plan.get("max", fileorg.MAX_MOVES),
            "recent": plan.get("recent", 0), "unsure": plan.get("unsure", 0), "ai_calls": plan.get("ai_calls", 0)}


@api("GET", "/api/fileorg")
def get_fileorg(app, q, body):
    return {"folder": app.config["folderdoc_folder"], "rules": app.fileorg.rules() or "",
            "example": fileorg.EXAMPLE_RULES, "modes": fileorg.MODES, "history": app.fileorg.history(),
            "ai": app.fileorg.ai_settings(), "ai_job": app.fileorg.ai_status(),
            "plan": _plan_view(app.fileorg.plan), "weekly": bool(app.config["fileorg_weekly"]),
            "ai_enabled": bool(app.config["ai_enabled"]),
            "limits": {"moves": fileorg.AI_MAX_MOVES, "calls": fileorg.AI_MAX_CALLS, "recent_days": fileorg.RECENT_DAYS}}


@api("POST", "/api/fileorg/preview")
def post_fileorg_preview(app, q, body):
    mode = body.get("mode", "")
    try:
        if mode == "ai":   # 0.6.35 AI 분류: 폴더 목록을 저장하고 뒤에서 미리보기 (끝나면 GET /api/fileorg 의 plan)
            app.fileorg.set_ai_settings(body.get("folders"), body.get("by_year"))
            app.fileorg.start_ai_preview(body.get("folder") or None, bool(body.get("recursive")))
            return {"started": True}
        plan = app.fileorg.preview(mode, body.get("folder") or None, bool(body.get("recursive")), body.get("rules"))
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))
    except (folderdoc.FolderDocError, ai.AIError) as e:
        raise ApiError(400, str(e))
    return _plan_view(plan)


@api("POST", "/api/fileorg/apply")
def post_fileorg_apply(app, q, body):
    try:
        return app.fileorg.apply(str(body.get("id", "")))
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/fileorg/undo")
def post_fileorg_undo(app, q, body):
    try:
        return app.fileorg.undo(body.get("id") or None)
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


@api("GET", "/api/folderdoc/search")
def get_folderdoc_search(app, q, body):
    task = text_field(q.get("q"), "작업 내용", 300)
    return folderdoc.search(app.db, task, limit=10, detail=True)   # 0.6.35 분류·서식 후보도


# ---------------- 🏷 파일 탐색기 (0.6.37): 태그로 업무 폴더 파일 찾기 ----------------
@api("GET", "/api/filetags")
def get_filetags(app, q, body):
    """태그 목록. 색인 중이 아니면 바뀐 파일만 자동 태그를 맞춤 (파일을 새로 열지 않음)."""
    from . import filetags
    filetags.ensure_schema(app.db)
    if not app.folderdoc.busy():
        filetags.retag(app.db)
    folder = app.config["folderdoc_folder"]
    other = folder and app.db.one("SELECT 1 FROM folder_files WHERE folder != ? LIMIT 1", (folderdoc.index_key(folder),))
    return {"folder": folder, "ai_enabled": bool(app.config["ai_enabled"]), "index": folderdoc.counts(app.db),
            "job": app.folderdoc.status(), "tags": filetags.tag_list(app.db), "folder_changed": bool(other),
            "can_open": hasattr(os, "startfile")}


@api("GET", "/api/filetags/files")
def get_filetags_files(app, q, body):
    from . import filetags
    tags = [t for t in (q.get("tags") or "").split("\n") if t.strip()][:8]
    return filetags.files(app.db, tags, text_field(q.get("q"), "찾을 말", 100) or "",
                          folder=text_field(q.get("folder"), "폴더", 500) or "",
                          include=text_field(q.get("include"), "파일", 500) or "")


@api("GET", "/api/filetags/folders")
def get_filetags_folders(app, q, body):
    """파일 탐색기 왼쪽 폴더 나무 (0.6.41): 색인된 파일 경로로만."""
    from . import filetags
    return filetags.folder_tree(app.db)


@api("GET", "/api/filetags/file")
def get_filetags_file(app, q, body):
    from . import filetags
    try:
        return filetags.detail(app.db, text_field(q.get("path"), "파일", 500, required=True))
    except filetags.TagError as e:
        raise ApiError(404, str(e))


@api("POST", "/api/filetags/tag")
def post_filetags_tag(app, q, body):
    from . import filetags
    try:
        tag = filetags.add_tag(app.db, text_field(body.get("path"), "파일", 500, required=True),
                               text_field(body.get("tag"), "태그", 40, required=True))
    except filetags.TagError as e:
        raise ApiError(400, str(e))
    return {"ok": True, "tag": tag}


@api("POST", "/api/filetags/untag")
def delete_filetags_tag(app, q, body):
    from . import filetags
    ok = filetags.remove_tag(app.db, text_field(body.get("path"), "파일", 500, required=True),
                             text_field(body.get("tag"), "태그", 40, required=True))
    need(ok, "그 태그가 없습니다", 404)
    return {"ok": True}


@api("POST", "/api/filetags/find")
def post_filetags_find(app, q, body):
    """AI 채팅창의 '○○ 양식 찾아줘' (0.6.37): 파일 찾기 말이면 AI 없이 색인·태그로 찾아 목록. 아니면 {'match': False}."""
    from . import filetags
    question = text_field(body.get("question"), "질문", 2000, True)
    if not filetags.is_find(question):
        return {"match": False}
    r = filetags.find(app.db, question)
    return {"match": True, **r, "indexed": folderdoc.counts(app.db)["files"], "can_open": hasattr(os, "startfile")}


@api("POST", "/api/filetags/open")
def post_filetags_open(app, q, body):
    """[열기]: 기본 프로그램으로 / [폴더에서 보기]: 탐색기에서 그 파일을 골라 둠 (윈도우, 색인에 있는 업무 폴더 파일만)."""
    from . import filetags
    try:
        p = filetags.file_path(app.db, app.config["folderdoc_folder"],
                               text_field(body.get("path"), "파일", 500, required=True))
    except filetags.TagError as e:
        raise ApiError(400, str(e))
    need(os.name == "nt", "파일 열기는 윈도우에서만 됩니다")
    if body.get("select"):
        import subprocess
        subprocess.Popen(["explorer", "/select,", str(p)])   # noqa: S603 S607 — 색인된 업무 폴더 파일만
    else:
        os.startfile(str(p))  # noqa: S606 — 색인된 업무 폴더 파일만
    return {"ok": True}


@api("POST", "/api/folderdoc/form-from-file")
def post_folderdoc_form_from_file(app, q, body):
    """색인된 업무 폴더 파일(예: 작년 회의록)을 서식으로 (0.6.35). 색인에 있는 경로만, 10MB 까지."""
    rel = text_field(body.get("path"), "파일", 500, required=True)
    base = app.config["folderdoc_folder"]
    need(base, "업무 폴더를 먼저 고르세요")
    need(app.db.one("SELECT path FROM folder_files WHERE path = ? AND folder = ?", (rel, folderdoc.index_key(base))),
         "색인에 없는 파일입니다 (업무 폴더를 바꿨으면 [색인 만들기]를 다시 누르세요)", 404)
    root = Path(base).resolve()
    p = (root / rel).resolve()
    need(root in p.parents and p.is_file(), "파일을 찾을 수 없습니다", 404)
    need(p.stat().st_size <= 10 * 1024 * 1024, "서식 파일이 너무 큽니다 (10MB 초과)")
    return post_folderdoc_form(app, q, {"name": p.name, "data": base64.b64encode(p.read_bytes()).decode()})


@api("POST", "/api/folderdoc/form")
def post_folderdoc_form(app, q, body):
    """서식 파일 올리기 (base64). 채울 칸과 미리보기 그림이 있는지 돌려줌."""
    from . import formfill
    name = text_field(body.get("name"), "파일 이름", 200, required=True)
    try:
        data = base64.b64decode(body.get("data") or "", validate=True)
    except (binascii.Error, ValueError):
        raise ApiError(400, "서식 파일을 읽을 수 없습니다")
    try:
        form = formfill.Form(name, data)
        fields = form.fields()
    except formfill.FormError as e:
        raise ApiError(400, str(e))
    d = _folderdoc_dir(app) / "forms"
    d.mkdir(parents=True, exist_ok=True)
    for old in d.glob("current.*"):
        old.unlink()
    (d / ("current" + form.ext)).write_bytes(data)
    meta = {"name": Path(name).name, "kind": form.kind, "fields": fields, "preview": bool(form.preview_png())}
    app.db.set_meta(FORM_META, meta)
    return meta


@api("DELETE", "/api/folderdoc/form")
def delete_folderdoc_form(app, q, body):
    for old in (_folderdoc_dir(app) / "forms").glob("current.*"):
        old.unlink()
    app.db.set_meta(FORM_META, None)
    return {"ok": True}


@api("GET", "/api/folderdoc/form/preview")
def get_folderdoc_form_preview(app, q, body):
    from . import formfill
    meta, p = _form_file(app)
    need(meta, "올린 서식이 없습니다", 404)
    png = formfill.Form(meta["name"], p.read_bytes()).preview_png()
    need(png, "이 서식에는 미리보기 그림이 없습니다", 404)
    return (200, png, "image/png", {"Cache-Control": "no-store"})


@api("POST", "/api/folderdoc/draft")
def post_folderdoc_draft(app, q, body):
    task = text_field(body.get("task"), "작업 내용", 300, required=True)
    paths = body.get("files") or []
    extras = []
    if body.get("item_id"):   # 0.6.35 수신함 공문의 [보고서 초안]: 그 공문의 요약·본문을 참고자료로
        need(str(body["item_id"]).isdigit(), "공문 번호가 잘못되었습니다")
        it = app.db.one("SELECT title, body, ai_summary FROM items WHERE id = ?", (int(body["item_id"]),))
        need(it, "공문을 찾을 수 없습니다", 404)
        text = "\n".join(x for x in (it["ai_summary"] or "", it["body"] or "") if x)
        extras.append({"name": f"공문 {it['title'] or ''}"[:40], "text": text[:ITEM_EXTRA_CHARS]})
    need(isinstance(paths, list) and all(isinstance(x, str) for x in paths) and len(paths) <= 8
         and (paths or extras), "참고할 파일을 1~8개 고르세요")
    form = None
    if body.get("use_form"):
        meta, p = _form_file(app)
        need(meta, "올린 서식이 없습니다")
        form = (meta["name"], p.read_bytes())
    fmt = body.get("format") if body.get("format") in ("docx", "hwpx") else "docx"
    try:
        app.folderdoc.start_draft(task, paths, form, fmt, extras=extras)
    except (folderdoc.FolderDocError, ai.AIError) as e:
        raise ApiError(400, str(e))
    return {"ok": True}


@api("GET", "/api/folderdoc/output")
def get_folderdoc_output(app, q, body):
    try:
        p = folderdoc.output_path(_folderdoc_dir(app), q.get("name", ""))
    except folderdoc.FolderDocError as e:
        raise ApiError(404, str(e))
    ctype = {".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
             ".hwpx": "application/hwp+zip", ".hwp": "application/x-hwp"}[p.suffix.lower()]
    from urllib.parse import quote
    return (200, p.read_bytes(), ctype, {"Cache-Control": "no-store",
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(p.name)}"})


@api("POST", "/api/telegram")
def post_telegram(app, q, body):
    need(app.bot, "텔레그램이 꺼져 있습니다")
    action = body.get("action")
    if action == "renew":
        app.bot.pair_code(renew=True)
    elif action == "unpair":
        app.bot.unpair()
        app.db.log("텔레그램 연결 해제")
    elif action == "test":
        need(app.bot.chat_id, "먼저 텔레그램을 연결하세요")
        try:
            app.bot.send("🔔 업무 데스크 시험 알림입니다.")
        except Exception as e:
            raise ApiError(502, f"보내기 실패: {e}")
    else:
        raise ApiError(400, "알 수 없는 동작")
    return {"ok": True, "pair_code": app.bot.pair_code(), "linked": bool(app.bot.chat_id)}


@api("GET", "/api/update")
def update_state(app, q, body):
    need(app.update_checker, "업데이트 기능을 사용할 수 없습니다", 503)
    return app.update_checker.state()


@api("POST", "/api/update/check")
def update_check(app, q, body):
    """지금 새 배포가 있는지 확인 (실패하면 error 에 이유)."""
    need(app.update_checker, "업데이트 기능을 사용할 수 없습니다", 503)
    return app.update_checker.check()


@api("POST", "/api/update/apply")
def update_apply(app, q, body):
    return apply_update(app, body.get("force") is True)


def apply_update(app, force=False, via="화면"):
    """새 버전으로 바꾸기: 업데이트 창을 띄우고 업무 데스크를 끔 (창이 파일을 바꾼 뒤 다시 켬). 화면·텔레그램 공용."""
    need(app.update_checker and app.shutdown is not None, "업데이트 기능을 사용할 수 없습니다", 503)
    st = app.update_checker.state()
    need(st["portable"], "윈도우용 설치본에서만 업데이트할 수 있습니다 (개발용 폴더는 git 으로 받으세요)", 400)
    need(st["available"], "새 버전이 없습니다. 먼저 [새 버전 확인] 을 누르세요", 400)
    busy = []
    if not app.collector.lock.acquire(blocking=False):
        busy.append("자료 수집")
    else:
        app.collector.lock.release()
    if app.ai_job.running:
        busy.append("AI 요약")
    need(not busy or force,
         f"{' · '.join(busy)} 중입니다. 끝난 뒤 다시 누르거나, 중단해도 되면 다시 확인하세요", 409)
    try:
        updater.start_update(APP_DIR, open_browser=False)   # 열려 있는 화면이 다시 켜지면 스스로 새로 고침하므로 새 창을 열지 않음
    except OSError as e:
        raise ApiError(500, f"업데이트 창을 열지 못했습니다 ({e.strerror or type(e).__name__})") from e
    app.db.log(f"{via}에서 업데이트 시작: {st['current']} → {st['latest']}")
    import threading
    threading.Thread(target=app.shutdown, daemon=True).start()
    return {"ok": True, "from": st["current"], "to": st["latest"]}


# ---- 학교 공통 설정 파일 (0.5.92, desk/schoolshare.py): 다른 선생님께 나눠 줄 때 ----
@api("GET", "/api/share")
def share_status(app, q, body):
    return schoolshare.status(app.db, app.config)


def share_parts(body, name="parts"):
    v = body.get(name) or []
    need(isinstance(v, list) and all(p in schoolshare.PARTS for p in v), "항목이 잘못되었습니다")
    return v


@api("POST", "/api/share/export")
def share_export(app, q, body):
    try:
        data = schoolshare.build(app.db, app.config, share_parts(body))
    except schoolshare.ShareError as e:
        raise ApiError(400, str(e))
    app.db.log("학교 공통 설정 내보냄: " + ", ".join(schoolshare.PART_LABELS[k] for k in data["parts"]))
    return {"filename": schoolshare.filename(app.config), "data": data}


@api("POST", "/api/share/preview")
def share_preview(app, q, body):
    try:
        return schoolshare.preview(app.db, app.config, body.get("text"))
    except schoolshare.ShareError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/share/apply")
def share_apply(app, q, body):
    try:
        res = schoolshare.apply(app.db, app.config, body.get("text"), share_parts(body), share_parts(body, "overwrite"))
    except schoolshare.ShareError as e:
        raise ApiError(400, str(e))
    except ValueError as e:   # 설정 검사(학교 정보)
        raise ApiError(400, str(e))
    if "schoolcal" in res["applied"]:
        queries.bump_events_rev(app.db)   # 달력 화면이 새로 그리게
    return {**res, "settings": app.config.public(), "status": schoolshare.status(app.db, app.config)}


# ---- 여러 PC 이어 쓰기·구글 드라이브 (0.5.96, desk/cloudsync.py) ----
# 읽기 전용·충돌 중에도 되는 요청: 드라이브 설정 자체, 화면 열림 신호, 설정(이 PC 의 config), 업데이트·종료
CLOUD_OPEN = ("/api/cloud", "/api/ui", "/api/settings", "/api/update", "/api/shutdown", "/api/pick")


def cloud_block_message(app):
    st = app.cloud.status()
    if st["mode"] == "conflict":
        return "드라이브 자료와 이 PC 자료 중 어느 것을 쓸지 먼저 고르세요 (⚙ 설정 → 드라이브)"
    if st["mode"] == "starting":
        return "드라이브에서 최신 자료를 확인하는 중입니다. 잠시 뒤 다시 하세요"
    holder = (st.get("holder") or {}).get("pc_name") or "다른 PC"
    return f"{holder} 에서 쓰는 중이라 이 PC 는 읽기 전용입니다. ⚙ 설정 → 드라이브에서 [이 PC 에서 쓰기]를 누르면 바꿀 수 있습니다"


def html_escape(text):
    return str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


@api("GET", "/api/cloud")
def cloud_get(app, q, body):
    return app.cloud.status()


@api("POST", "/api/cloud")
def cloud_action(app, q, body):
    """login · logout · client(json | client_id+client_secret) · check · newkey · key · sync · takeover ·
    resolve(choice=drive|local) · backups · backup · restore(name)."""
    action = body.get("action")
    need(action in ("login", "logout", "client", "check", "newkey", "key", "sync", "takeover", "resolve", "backups", "backup", "restore"),
         "동작이 잘못되었습니다")
    c = app.cloud
    try:
        if action == "login":
            need(gdrive.client_id(app.config), "구글 로그인 정보(클라이언트 ID)가 없습니다. 설정 → 드라이브 → 고급에서 넣으세요")
            c.login = gdrive.Login(app.config, app.config["port"])
            return {**c.status(), "url": c.login.url()}
        if action == "client":
            # 준비 도우미: 구글 콘솔에서 받은 JSON 파일(또는 붙여 넣은 두 값)을 검사해 저장 → 화면이 바로 로그인 창을 엶
            raw = body.get("json")
            need(raw is None or (isinstance(raw, str) and len(raw) <= 20000), "파일이 너무 큽니다")
            try:
                cid, secret = gdrive.parse_client(raw or "", body.get("client_id", ""), body.get("client_secret", ""))
            except ValueError as e:
                raise ApiError(400, str(e))
            changed = cid != app.config["gdrive_client_id"]
            app.config.set_value("gdrive_client_id", cid)
            app.config.set_value("gdrive_client_secret", secret)
            c.drive._access = None                         # 새 클라이언트로 토큰을 다시 받게 함
            if changed and app.config["gdrive_token"]:
                app.config.set_value("gdrive_token", "")   # 다른 클라이언트의 토큰은 쓸 수 없음 → 다시 로그인
                app.config.set_value("gdrive_enabled", False)
                c.tick()
            app.db.log("드라이브: 구글 로그인 클라이언트 저장")
            return c.status()
        if action == "check":
            # 로그인 뒤 연결 시험: 숨은 앱 폴더 목록을 한 번 읽어 봄 (Drive API 꺼짐·권한 문제를 바로 알려 줌)
            need(app.config["gdrive_token"], "먼저 [구글로 로그인]을 하세요")
            return {**c.status(), "check": {"ok": True, "files": len(c.drive.files())}}
        if action == "logout":
            c.drive.revoke()
            app.config.set_value("gdrive_token", "")
            app.config.set_value("gdrive_enabled", False)
            c.tick()
            app.db.log("드라이브: 로그아웃 (이 PC 동기화 끔)")
        elif action == "newkey":
            return {**c.status(), "key": cloudcrypt.new_recovery_key()}
        elif action == "key":
            c.set_key(text_field(body.get("passphrase"), "복구 키", 300, True))
            app.db.log("드라이브: 복구 키 저장")
        elif action == "sync":
            c.sync_now()
        elif action == "takeover":
            c.take_over()
            app.db.log("드라이브: 이 PC 에서 쓰기로 가져옴")
        elif action == "backups":
            need(c.mode in ("ok", "readonly"), "드라이브에 연결된 뒤에 백업 목록을 볼 수 있습니다")
            return {**c.status(), "backups": c.backups()}
        elif action == "backup":
            name = c.backup_now()
            app.db.log(f"드라이브: 지금 백업 ({name[7:17]})")
        elif action == "restore":
            name = text_field(body.get("name"), "백업", 80, True)
            c.restore(name)
            app.db.log(f"드라이브: 백업 {name[7:17]} 으로 되살림")
        elif action == "resolve":
            need(body.get("choice") in ("drive", "local"), "고를 것이 잘못되었습니다")
            c.resolve(body["choice"])
            app.db.log("드라이브: " + ("드라이브 자료로 바꿈" if body["choice"] == "drive" else "이 PC 자료를 드라이브에 올림"))
    except gdrive.DriveError as e:
        raise ApiError(502 if e.offline else 400, str(e))
    except cloudcrypt.CryptError as e:
        raise ApiError(400, str(e))
    return c.status()


@api("POST", "/api/shutdown")
def shutdown_app(app, q, body):
    need(app.shutdown is not None, "프로그램 종료 기능을 사용할 수 없습니다", 503)
    import threading
    threading.Thread(target=app.shutdown, daemon=True).start()
    return {"ok": True}


def serve(app, open_browser=True):
    port = app.config["port"]
    httpd = ThreadingHTTPServer(("127.0.0.1", port), make_handler(app))
    url = f"http://127.0.0.1:{port}/"
    print(f"업무 데스크가 켜졌습니다: {url}")
    print("브라우저를 닫아도 계속 실행됩니다. 완전히 끄려면 설정의 '프로그램 종료'를 누르세요.")
    if open_browser:
        window_mod.open_ui(port, app.config.data_dir, app.config["app_window"])
    return httpd
