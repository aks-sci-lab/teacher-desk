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
from urllib.parse import parse_qs, unquote, urlparse
from urllib.request import url2pathname

import base64
import binascii
import ipaddress
import socket
import urllib.error
import urllib.request

from . import VERSION, applog, itemdone, webhost, aiclass, evalcloud, examgate, attcheck, cliconnect, fileorg, folderdoc, register, cloudcrypt, cloudsync, gdrive, schoolshare, gcal, calllog, classhome, classrecords, classroom, classvote, visits, neisfill, pumui as pumui_mod, capture as capture_mod, extlink, updater, window as window_mod, absence, ai, bell, coolmsg, extract, holidays, localai, neis, picker, printing, preview, providers, queries, schoolcal, timetable, weekplan
from .collect import SOURCES, add_text_item, cool_me, diagnose, item_file
from .config import APP_DIR, folder_on, folder_off_text, tidy_on
from .db import now_str
from .ics import to_ics
from .scheduler import next_slot

mimetypes.add_type("text/javascript", ".mjs")   # 0.6.120 pdf.js (윈도우 레지스트리가 모를 수 있음)
mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("font/woff2", ".woff2")   # 0.6.42 ZIP 안 글꼴 (윈도우 Python 은 모르는 확장자)
mimetypes.add_type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx")
WEB_DIR = APP_DIR / "web"
# 저장소에서는 teacher-desk/pass, 윈도우용 ZIP 에서는 TeacherDesk/pass (teacher-desk 옆)
PASS_DIR = APP_DIR / "pass" if (APP_DIR / "pass").is_dir() else APP_DIR.parent / "pass"
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
CATEGORIES = set(extract.CATEGORIES)
MAX_BODY = 20 * 1024 * 1024  # 학사일정 파일 올리기(base64) 때문에 넉넉히
RAW_MAX = 200 * 1024 * 1024   # 0.6.60 파일 그대로 받는 요청(한글 편집기 저장) 한도
RAW_PATHS = {"/api/hwpedit/save", "/api/xlsxedit/open", "/api/ai/chat/extract", "/api/ai/chat/read-page", "/api/messenger/upload", "/api/evalwb/from-doc", "/api/mydata/restore"}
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
        self.ui = window_mod.UiTracker()
        self.handoff = window_mod.Handoff()   # 웹 게시 H4: PC 화면 → 웹 화면 저장값 한 번 넘겨주기   # 지금 열려 있는 화면들 (전용 창 하나만 쓰게)
        self.watcher = None
        self.shutdown = None
        self.update_checker = None   # desk.py 가 켬 (시험에서는 없음)
        self.ai_job = ai.Job(db, config)   # AI 요약은 뒤에서 하나씩
        # 항목별 AI 요약 대기열: 새 항목은 자동으로, 눌렀거나 연 항목은 맨 앞으로 (브리핑 요약이 도는 중이면 기다림)
        # 0.5.98: 선생님이 누르지 않은 자동 요약은 내 수업 시간에만 (aiclass)
        self.item_ai = ai.ItemJob(db, config, busy=lambda: self.ai_job.running,
                                  gate=lambda: aiclass.allowed(db, config))
        self.gcal = gcal.Sync(db, config)   # 선생님 구글 캘린더와 일정 공유 (desk.py 가 뒤에서 켬)
        self.evalcloud = evalcloud.EvalCloud(db, config)   # 0.6.137 수행평가 클라우드(평가용 Firebase)
        from . import studentai
        self.studentai = studentai.Answerer(db, config, self.evalcloud)   # 0.6.155 학생 AI 질문에 데스크 AI 가 답함(desk.py 가 켬)
        from . import coursecloud
        self.coursecloud = coursecloud.CourseCloud(self.evalcloud, config)   # 교육과정 C2 웹 수강신청(같은 Firebase)
        self.studentai.course = self.coursecloud   # 하루 한 번 지울 때 마감 30일 지난 수강신청도
        from . import lessonboard
        self.lessonboard = lessonboard.BoardSync(db, self.evalcloud)   # 수업 진도표 R3 전자칠판(링크를 만들었을 때만 2분마다)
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
        # F2(12-08): 정하는 법(tidy.Decider)이 쿨메신저 받은 파일 폴더를 '들어오는 자리'로 알고 배우지 않게
        self.fileorg.download_dir = self.attach_filer.download_dir
        # 0.6.43 새 파일 자동 정리: 업무 폴더 맨 위(+ 고른 하위 폴더)의 새 파일을 1분 안에 (desk.py 가 켬)
        from . import tidy
        # F1(12-08): 쿨메신저 받은 파일 폴더가 업무 폴더 안이면 그 폴더도 감시 (첨부 자동 분류가 거기서 멈춰 있었음)
        self.auto_tidy = tidy.AutoTidy(db, config, self.fileorg, ask_factory=self.folderdoc.ask_factory,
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

        def send_bytes(self, status, body, ctype, extra=None):
            self.sent_status = status
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Content-Type-Options", "nosniff")
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.send_cors()   # 파일로 주는 자료(/api/…)도 웹 화면이 읽을 수 있게
            self.end_headers()
            self.wfile.write(body)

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
            need(0 < length <= RAW_MAX, "보낸 파일이 비었거나 너무 큽니다", 413)
            try:
                meta = json.loads(unquote(self.headers.get("X-Desk-Meta") or "{}"))
            except json.JSONDecodeError:
                raise ApiError(400, "X-Desk-Meta 가 JSON 이 아닙니다")
            need(isinstance(meta, dict), "X-Desk-Meta 는 JSON 객체여야 합니다")
            raw = self.rfile.read(length)
            need(len(raw) == length, "파일을 끝까지 받지 못했습니다")
            meta[RAW_KEY] = raw
            return meta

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
            if path == "/capture/structure" and method == "POST":   # 확장 '자동 기록': 화면 구조(값 없음) → data/structures
                try:
                    return self.send_json(200, extlink.save_structure(app, self.read_json()))
                except ValueError as e:
                    raise ApiError(400, str(e))
            if path == "/capture/pumui" and method == "GET":   # 에듀파인 품의 넣기(E3): 지금 품의 읽기
                return self.send_json(200, pumui_mod.capture_view(app.db))
            if path == "/capture/pumui/done" and method == "POST":   # 넣기를 마친 기록(지문)
                try:
                    return self.send_json(200, pumui_mod.mark_inserted(app.db, self.read_json().get("fp")))
                except ValueError as e:
                    raise ApiError(409, str(e))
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
                    what = "위치 확인(연습)" if job["result"].get("dry_run") else "채움"
                    app.db.log(f"나이스 채우기 결과: {job['title']} · {job['result']['filled']}칸 {what}"
                               + (f" · 못 찾음 {len(job['result']['missing'])}칸" if job['result']['missing'] else "")
                               + (f" · {job['result']['error']}" if job['result']['error'] else ""))
                    return self.send_json(200, {"ok": True})
            except neisfill.FillError as e:
                raise ApiError(400, str(e))
            raise ApiError(405, "허용되지 않은 요청")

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
                is_capture = url.path in ("/capture", "/capture/ping", "/capture/form", "/capture/fill", "/capture/fill/result", "/capture/structure",
                                           "/capture/pumui", "/capture/pumui/done")
                self.guard(capture=is_capture, web=url.path.startswith("/api/"))
                if is_capture:
                    return self.capture(method, url.path)
                if url.path == webhost.HELLO_PATH and method == "GET":
                    return self.send_json(200, webhost.hello(port))   # 웹 게시 H1: 토큰 없이 '도우미 있음·판'만
                if url.path == webhost.OPEN_PATH and method == "GET":
                    return self.open_web(url)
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
                    body = self.read_body(url.path) if method in ("POST", "PUT", "PATCH") else {}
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
                self.send_json(e.status, {**e.extra, "error": e.message})
            except (ConnectionAbortedError, BrokenPipeError, ConnectionResetError) as e:
                # 답을 쓰기 전에 브라우저(확장 프로그램) 탭이 닫힘: 오류가 아니므로 한 줄만 남기고 조용히 끝냄
                applog.event("server", f"연결이 먼저 끊김 {log_path(urlparse(self.path).path)}", "info", error=type(e).__name__)
            except Exception as e:  # 예상 못 한 오류도 화면에 알림
                applog.exception("server", f"서버 오류 {log_path(urlparse(self.path).path)}", e)
                app.db.log(f"서버 오류: {type(e).__name__}: {e}", "error")
                try:
                    self.send_json(500, {"error": f"서버 오류: {type(e).__name__}"})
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
            ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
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
                data = data.replace(b"__DESK_TOKEN__", app.token.encode("ascii"))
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
    inbox = queries.inbox_counts(db)
    return {
        "version": VERSION,
        "settings": cfg.public(),
        "today": date.today().isoformat(),
        "next_collect": next_slot(now, cfg["collect_times"]),
        "last_run": db.one("SELECT * FROM runs WHERE finished_at IS NOT NULL ORDER BY id DESC LIMIT 1"),
        "counts": {
            # 12-09 규칙 11: 받은 자료 숫자 = 안 읽은 것 + 할 일 남은 것 (띠·상태 줄·브리핑·텔레그램이 같은 수)
            "new_items": inbox["total"],
            "inbox": inbox,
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
    if {"tidy_use", "folder_use", "folderdoc_folder"} & set(body):
        try:
            app.auto_tidy.sync()   # 0.6.43 새 파일 자동 정리: 켜면 그때 있던 파일을 바로 적어 둠, 끄면 지움 (F4 자료 정리·업무 폴더 쓰기)
        except Exception as e:
            app.db.log(f"새 파일 자동 정리 준비 오류: {type(e).__name__}", "warn")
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
    app.config.set_value("capture_auto", action != "disable")
    if action == "disable":
        app.config.set_value("capture_key", "")
        app.db.log("브라우저 단축키 연결을 껐습니다")
    elif action == "renew" or not app.config["capture_key"]:
        app.config.set_value("capture_key", capture_mod.new_key())
        app.db.log("브라우저 단축키 연결 키를 만들었습니다")
    extlink.sync(app)   # 확장 폴더의 연결 파일도 맞춤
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


@api("POST", "/api/ui/handoff")
def ui_handoff_put(app, q, body):
    """웹 게시 H4: PC 화면이 자기 브라우저 저장값(칸 크기·보기 방식)을 웹 화면에 한 번 넘겨줌 (메모리에만, 10분)."""
    return {"count": app.handoff.put(body.get("items"))}


@api("GET", "/api/ui/handoff")
def ui_handoff_take(app, q, body):
    return {"items": app.handoff.take()}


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
        return app.neis.request(str(body.get("form_id") or ""), body.get("values"), dry_run=bool(body.get("dry_run")))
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


P_DOC_HEAD_LINE = re.compile(r"^(?:수\s*신|\(?경\s*유\)?|제\s*목)(?:\s|$|[:：(])")


def body_preview(head, title, limit=70, who=None):
    """목록에 보일 원문 첫머리: 제목과 같은 첫 줄은 건너뛰고 공백을 줄여 한 줄로.
    공문 머리(기관 이름 줄·'수신 …'·'(경유)'·'제목 …')는 보낸 사람·제목 줄에 이미 있으므로 건너뜀 (0.6.52)."""
    lines = [ln.strip() for ln in (head or "").splitlines() if ln.strip()]
    if lines and title and lines[0].replace(" ", "") == (title or "").replace(" ", ""):
        lines = lines[1:]
    org = (who or {}).get("name") if (who or {}).get("role") == "from" else None
    while lines and ((org and lines[0] == org) or P_DOC_HEAD_LINE.match(lines[0])):
        lines = lines[1:]
    return " ".join(" ".join(lines).split())[:limit]


ITEM_LIST_SQL = """
SELECT i.id, i.source, i.title, i.received_at, i.category, i.status, i.registered, i.ai_summary,
       substr(i.body, 1, 300) AS body_head, substr(i.body, -400) AS body_tail, i.file_path,
       (SELECT MIN(e.date) FROM events e WHERE e.item_id = i.id AND e.kind = 'deadline' AND e.done = 0
          AND e.date >= ?) AS next_deadline,
       (SELECT COUNT(*) FROM events e WHERE e.item_id = i.id) AS event_count,
       (SELECT COUNT(*) FROM todos t WHERE t.item_id = i.id AND t.done = 0) AS todo_left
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
    if q.get("memo"):   # 0.6.134 💬 메신저: 쿨메신저 쪽지 기록(.udb#번호)에서 온 것만 — 받은 파일 폴더의 첨부 파일은 쪽지가 아님
        sql += " AND (i.file_path IS NULL OR LOWER(i.file_path) LIKE '%.udb#%')"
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
        summary = r["ai_summary"]
        r["ai_line"] = ai.summary_line(summary) if show_ai else ""
        head, tail = r.pop("body_head"), r.pop("body_tail")
        # 0.6.52 보낸 사람(보낸 쪽지는 받는 사람)을 목록 맨 위 줄에 크게
        r["who"] = extract.sender_info(r["source"], head, r.pop("file_path"), tail=tail)
        r["preview"] = body_preview(extract.strip_who_line(head), r["title"], who=r["who"])
    if q.get("memo"):   # 0.6.134 💬 메신저 '답장할 쪽지' (replyneed.py)
        from . import replyneed
        replyneed.mark_rows(app.db, rows)
    for r in rows:
        r.pop("ai_summary", None)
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
        app.db.execute(f"UPDATE items SET status = 'read', read_at = ? WHERE status = 'new' AND id IN ({marks})", [now_str(), *ids])
    return {"marked": n}


@api("GET", r"/api/items/(\d+)")
def get_item(app, q, body, item_id):
    it = app.db.item(int(item_id))
    need(it, "없는 항목입니다", 404)
    if it["status"] == "new":
        app.db.execute("UPDATE items SET status = 'read', read_at = ? WHERE id = ?", (now_str(), it["id"]))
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
    it["who"] = extract.sender_info(it["source"], it.get("body") or "", it.get("file_path"))
    for k in ("ai_summary", "ai_summary_hash", "ai_summary_at", "ai_summary_model"):
        it.pop(k, None)
    p = _item_file(app, it)
    it["file"] = {"name": p.name, "ext": p.suffix.lower(), "pdf": p.suffix.lower() == ".pdf",
                  "preview": p.suffix.lower() == ".pdf" or (os.name == "nt" and p.suffix.lower() in preview.EXTENSIONS),
                  "can_open": hasattr(os, "startfile")} if p else None
    # 0.6.36 받은 첨부가 업무 폴더 어디로 갔는지
    from . import attachfile, tidyplace
    root = app.config["folderdoc_folder"]
    recs = [{**r, "where": attachfile.where_text(r, root), "exists": Path(r["path"]).exists()} for r in attachfile.for_item(app.db, it["id"])]
    if root and recs:
        # 업무 폴더 안 쿨메신저 받은 파일 폴더에 있는 첨부는 '정리됨(✓ 📁 그 폴더)'이 아니라 아직 저장 전 → 화면이 저장 칩을 보여 줌
        inc = tidyplace.incoming_dirs(root, getattr(getattr(app, "fileorg", None), "download_dir", None))
        for r in recs:
            d = r["where"].rsplit("/", 1)[0] if "/" in r["where"] and not Path(r["where"]).is_absolute() else ""
            r["incoming"] = bool(d) and tidyplace.is_incoming(d, inc)
    it["attach_files"] = recs
    # 0.6.134 쿨메신저 쪽지(쪽지 기록 .udb#번호)는 자세히 페이지 대신 💬 메신저에서 보여 줌, 첨부는 이름 그대로
    it["memo"] = is_cool_memo(it)
    it["attach_names"] = coolmsg.files_in_text(it.get("body")) if it["memo"] else []
    return it


def is_cool_memo(it):
    """쿨메신저 쪽지 기록에서 온 받은·보낸 쪽지인지 (받은 파일 폴더에서 읽은 첨부 파일·직접 넣은 글은 아님)."""
    return it.get("source") in ("cool", "cool_sent") and ".udb#" in (it.get("file_path") or "").lower()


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
    need(app.config["ai_enabled"], ai.OFF_MSG)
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
    # 12-09 규칙 4·5: 끝냄은 이어진 할 일·마감까지, 숨기기(예전 보관)도 되돌리기 표를 같이 돌려줌 (desk/itemdone.py)
    done = None
    if f.get("status") in ("done", "archived"):
        done = itemdone.finish if f.pop("status") == "done" else itemdone.hide
    if f:
        app.db.execute(f"UPDATE items SET {', '.join(k + ' = ?' for k in f)} WHERE id = ?", (*f.values(), item_id))
    r = done(app.db, int(item_id)) if done else None
    it = app.db.item(int(item_id))
    if r:   # 'todos' 는 자료 안 칸 이름과 겹칠 수 있어 done_ 을 붙여 돌려줌
        it.update(undo=r["undo"], done_todos=r.get("todos", 0), done_deadlines=r.get("deadlines", 0))
    return it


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


for _m, _p, _fn in classroom.ROUTES + classvote.ROUTES + classrecords.ROUTES + calllog.ROUTES + classhome.ROUTES:   # 투표는 classvote.py
    api(_m, _p)(_class_route(_fn))


# ---- 검색·수집·쿨메신저 진단·파일 고르기 ----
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


@api("GET", "/api/cool/power")
def get_cool_power(app, q, body):
    """쿨메신저 자동 켜기·끄기 상태 (0.6.108): 찾은 실행 파일 위치·마지막으로 한 일. 아무것도 켜거나 끄지 않음."""
    from . import coolpower
    return coolpower.status(app.config, db=app.db)


@api("POST", "/api/cool/power/today")
def post_cool_power_today(app, q, body):
    """[오늘만 켜기·끄기] (0.6.108): 학교 쉬는 날이어도 오늘 하루는 정한 시각대로. on=false 면 되돌림."""
    from . import coolpower
    on = body.get("on", True)
    if not isinstance(on, bool):
        raise ApiError(400, "켬/끔이어야 합니다")
    coolpower.CoolPower(app.config, log=app.db.log).force_today(on)
    return coolpower.status(app.config, db=app.db)


@api("POST", "/api/cool/power/test")
def post_cool_power_test(app, q, body):
    """[지금 켜 보기]·[지금 꺼 보기] (0.6.108): 정한 시각과 같은 방법으로 한 번. 오늘 한 것으로 치지 않음."""
    from . import coolpower
    action = body.get("action")
    if action not in ("start", "stop"):
        raise ApiError(400, "켜기·끄기 중 하나를 고르세요")
    if os.name != "nt":
        raise ApiError(400, "윈도우 PC 에서만 할 수 있습니다")
    power = coolpower.CoolPower(app.config, busy=lambda: coolpower.queue_busy(app.bot), log=app.db.log)
    return {"message": power.run_now(action)}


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
    except updater.updsig.SignatureError as e:   # 0.6.158: 서명이 안 맞는 배포는 설치하지 않음
        raise ApiError(502, f"{e}. 안전을 위해 업데이트하지 않았습니다") from e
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
CLOUD_OPEN = ("/api/cloud", "/api/ui", "/api/settings", "/api/update", "/api/whatsnew", "/api/shutdown", "/api/pick")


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
    extlink.sync(app)   # 확장 자동 연결(키·desk-link.json)
    url = f"http://127.0.0.1:{port}/"
    print(f"업무 데스크가 켜졌습니다: {url}")
    print("브라우저를 닫아도 계속 실행됩니다. 완전히 끄려면 설정의 '프로그램 종료'를 누르세요.")
    if open_browser:
        window_mod.open_ui(port, app.config.data_dir, app.config["app_window"], app.config["ui_web"])
    return httpd


# 기능별 API (0.6.41): 위의 도우미를 다 만든 뒤에 불러야 서로 불러 쓸 수 있음
from .api import whatsnew as _api_whatsnew, ai as _api_ai, aichat as _api_aichat, attendance as _api_attendance, evalcloud as _api_evalcloud, evalseats as _api_evalseats, evalwb as _api_evalwb, selfeval as _api_selfeval, files as _api_files, hwpedit as _api_hwpedit, messenger as _api_messenger, mydata as _api_mydata, school as _api_school, timetable as _api_timetable, today as _api_today, uploadpick as _api_uploadpick, msgrelated as _api_msgrelated, docsource as _api_docsource, msgdates as _api_msgdates, xlsxedit as _api_xlsxedit, itemraw as _api_itemraw, curriculum as _api_curriculum, tidyhist as _api_tidyhist, coursecloud as _api_coursecloud, tidywait as _api_tidywait, lessons as _api_lessons, pumui as _api_pumui  # noqa: E402,F401
from .api.files import fileorg_moved  # noqa: E402,F401  (위에서 씀)

from .api import asks as _api_asks  # noqa: E402,F401  선생님께 여쭐 것(2026-12-09)
from .api import evalrun as _api_evalrun  # noqa: E402,F401  반별 평가 시행 날짜(2026-12-09)
