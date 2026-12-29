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
- M3-1(2026-12-09) 저장 주소: /store/tx(넣기·지우기 한 거래)·/store/read(읽기)·/store/blob(그림 하나). 같은 암호·Host·Origin 검사,
  채점 자료 표(exam_kv)·그림 폴더(data/exam-img)만 다룸(desk/examstore.py). 조퇴·상담·쪽지 같은 다른 자료에는 닿지 않음.
- 데스크 화면(127.0.0.1:<데스크 포트>, 웹 게시 뒤에는 공식 웹 주소 화면도) 안에서만 iframe 으로 띄울 수 있습니다(frame-ancestors).
- M4-1(2026-12-10) 태블릿 답 넘기기: /tablet/pack(평가 하나의 꾸러미)·/tablet/img(답 그림 하나)·/tablet/busy(수업 중인지)는
  읽기만 합니다(desk/evaltake.py, 같은 암호·Host·Origin 검사). 채점 앱이 '자동 채점'(X-Grade-Auto: 1)으로 보낸 AI 요청은
  학생 AI 칸이 있는 평가가 열려 있는 동안 503 '수업 중'으로 돌려보냅니다 — 수업 중 학생 질문과 채점 CLI 가 겹치지 않게.
  선생님이 직접 누른 채점은 지금처럼 받습니다.
"""

import hmac
import json
import mimetypes
import re
import secrets
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from . import examstore, rosteryears, seteuk_text, webhost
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


def desk_roster(db, config, year=None):
    """업무 데스크의 전체 명렬 → 채점 앱 명렬 모양 {rows:[{id,g,ban,no,name,y}]}. year 는 연 평가의 학년도(없으면 지금 명렬).
    그 학년 명렬이 없으면 우리 반 명단으로 대신함(desk/rosteryears.py)."""
    return {"rows": rosteryears.exam_rows(db, config, year)}


def save_desk_roster(db, config, data_dir, body):
    """채점 앱에서 올리거나 지운 명렬: {rows, year, ok?} → {saved} | {ask:[학년]}, {clear: 학년, year?} → {saved: []}. 모양이 틀리면 ValueError."""
    year = body.get("year")
    if year is not None and not (type(year) is int and 2000 <= year <= 2100):
        raise ValueError("학년도를 알 수 없습니다.")
    if "clear" in body:
        if type(body["clear"]) is not int:
            raise ValueError("학년을 알 수 없습니다.")
        rosteryears.clear(db, data_dir, body["clear"], year)
        return {"saved": []}
    rows = body.get("rows")
    if not isinstance(rows, list) or not 0 < len(rows) <= 5000 or not all(isinstance(r, dict) and type(r.get("g")) is int for r in rows):
        raise ValueError("명렬 모양이 잘못되었습니다.")
    num = lambda v: v if type(v) is int else None   # noqa: E731
    rows = [{"id": str(r.get("id") or "")[:10], "g": r["g"], "ban": num(r.get("ban")), "no": num(r.get("no")), "name": str(r.get("name") or "").strip()[:30]}
            for r in rows]
    odd = [] if body.get("ok") is True else rosteryears.suspicious(db, config, rows, year)
    return {"ask": odd} if odd else {"saved": rosteryears.save(db, data_dir, rows, year)}


def desk_subjects(db, year, term):
    """업무 데스크 [평가]에 넣어 둔 그 학기 과목 → 채점 앱 새 평가 창의 과목 후보 {rows:[{name, grade}]} (학년은 1~3 글자, 모르면 빈칸)."""
    from . import evalterm
    try:
        rows = evalterm.subjects_in(db, year, term)
    except (evalterm.TermError, ValueError):
        return {"rows": []}
    grade = lambda v: (re.findall(r"[1-3]", str(v or "")) + [""])[0]   # noqa: E731
    return {"rows": [{"name": s["name"], "grade": grade(s["grade"])} for s in rows]}


def make_handler(desk_port, config=None, token=None, db=None, data_dir=None):
    """config·token 이 없으면 화면 파일만 줌(AI 주소는 꺼짐). db·data_dir 까지 주면 채점 자료 저장 주소(/store/*)도 엶."""
    port = exam_port(desk_port)
    allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
    allowed_origins = {f"http://{h}" for h in allowed_hosts}
    csp = exam_csp(desk_port)
    ai_on = config is not None and bool(token)
    store_on = ai_on and db is not None and data_dir is not None
    inject = ("<script>window.EVALAI_DESKTOP=" + json.dumps(
        {"token": token, "base": f"http://127.0.0.1:{port}/v1", "ver": "desk", "store": store_on,
         "seteuk": {"tone": seteuk_text.TONE, "plain": seteuk_text.NO_MEMO, "shrink": seteuk_text.shrink("{text}", "{limit}")}}) + "</script>").encode() if ai_on else b""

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
                                                    "codex": bool(cliai.find("codex_cli")),
                                                    "agy": bool(cliai.find("agy_cli"))}})
            if path == "/v1/models":   # M2: 채점 앱의 CLI 설치·로그인·따로 업데이트 길은 없앰 — AI 는 데스크 설정 하나
                if not self.authed():
                    return
                from . import examai
                try:
                    ids = examai.models(config)
                except examai.ExamAIError as e:
                    return self.send_json(e.status, {"error": {"message": str(e)}})
                return self.send_json(200, {"object": "list", "data": [{"id": m, "object": "model", "owned_by": "teacher-desk"} for m in ids]})
            if path == "/store/blob" and store_on:   # 그림 하나(바이트 그대로)
                if not self.authed():
                    return
                qs = parse_qs(urlparse(self.path).query)
                try:
                    got = examstore.get(db, data_dir, *(qs.get(k, [""])[0] for k in ("db", "store", "key")))
                except examstore.StoreError as e:
                    return self.error_json(e.status, str(e))
                if not got or got[0] != "blob":
                    return self.error_json(404, "없는 그림입니다")
                return self.send(200, got[1], got[2] or "application/octet-stream", {"Cache-Control": "no-store"})
            if path in ("/desk/roster", "/desk/subjects", "/desk/exams") and store_on:   # 데스크 전체 명렬(학년도에 맞는 것)·이번 학기 과목 — 이 PC 안에서만
                if self.headers.get("Origin") not in (None, *allowed_origins):
                    return self.fail(403, "허용되지 않은 요청")
                if not self.authed():
                    return
                qs = parse_qs(urlparse(self.path).query)
                if path == "/desk/subjects":
                    return self.send_json(200, desk_subjects(db, *((qs.get(k) or [""])[0] for k in ("year", "term"))))
                if path == "/desk/exams":   # [문항 출제] 창: 계획서의 지필 시험, plan 을 주면 그 계획서 파일의 성취기준
                    from . import evalmake
                    one = lambda k: int(v) if (v := (qs.get(k) or [""])[0]).isdigit() and len(v) < 10 else None   # noqa: E731
                    return self.send_json(200, evalmake.stds(db, data_dir, one("plan")) if one("plan") else evalmake.exams(db, one("year"), one("term"), one("area")))
                y = (qs.get("year") or [""])[0]
                return self.send_json(200, desk_roster(db, config, int(y) if re.fullmatch(r"20\d\d", y) else None))
            if path.startswith("/tablet/") and store_on:   # M4-1 태블릿 답 꾸러미(읽기만)
                return self.tablet(path)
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
            if not ai_on or not (path.startswith("/v1/") or (store_on and path in ("/store/tx", "/store/read", "/desk/roster"))):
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
            if path.startswith("/store/"):
                return self.store(path, raw)
            if path == "/desk/roster":
                return self.roster(raw)
            if path != "/v1/chat/completions":
                return self.error_json(404, "없는 주소입니다")
            try:
                body = json.loads(raw.decode("utf-8"))
                if not isinstance(body, dict):
                    raise ValueError
            except (UnicodeDecodeError, ValueError):
                return self.error_json(400, "요청 모양이 잘못되었습니다.")
            if store_on and self.headers.get("X-Grade-Auto") == "1":   # 자동 채점은 수업이 끝난 뒤에
                from . import evaltake
                b = evaltake.busy(db)
                if b["open"]:
                    return self.send(503, json.dumps({"error": {"message": "학생 평가가 열려 있어 평가가 끝난 뒤 채점해요.",
                                                                "type": "class_in_session"}, "busy": b}, ensure_ascii=False).encode("utf-8"),
                                     "application/json; charset=utf-8", {"Cache-Control": "no-store", "Retry-After": str(b["retry"])})
            from . import examai
            info = {}   # AI 가 알려 준 멈춘 까닭·쓴 토큰 (채점 앱의 '잘림 다시 시도'·비용 상한이 이것을 봄)
            try:
                text = examai.chat(config, body, info)
            except examai.ExamAIError as e:
                return self.error_json(e.status, str(e))
            except Exception as e:   # noqa: BLE001 — 예상 못 한 오류도 채점 앱이 읽을 수 있는 모양으로
                return self.error_json(500, f"데스크에서 AI 요청을 처리하지 못했습니다({type(e).__name__}).")
            self.send_json(200, {"id": "desk-" + secrets.token_hex(6), "object": "chat.completion",
                                 "model": body.get("model"),
                                 "choices": [{"index": 0, "finish_reason": info.get("finish") or "stop",
                                              "message": {"role": "assistant", "content": text}}],
                                 **({"usage": info["usage"]} if info.get("usage") else {})})

        def tablet(self, path):
            """태블릿 답 꾸러미 주소(M4-1). 읽기만 — 평가 클라우드에도 채점 자료에도 쓰지 않음."""
            origin = self.headers.get("Origin")
            if origin is not None and origin not in allowed_origins:
                return self.fail(403, "허용되지 않은 요청")
            if not self.authed():
                return
            from . import evaltake
            qs = parse_qs(urlparse(self.path).query)
            arg = lambda k: (qs.get(k) or [""])[0]   # noqa: E731
            try:
                if path == "/tablet/busy":
                    return self.send_json(200, evaltake.busy(db))
                if path == "/tablet/pack":
                    return self.send_json(200, evaltake.pack(db, arg("draft")))
                if path == "/tablet/img":
                    raw, mime = evaltake.image(db, arg("draft"), arg("eval"), arg("code"), arg("key"))
                    return self.send(200, raw, mime, {"Cache-Control": "no-store"})
            except evaltake.TakeError as e:
                return self.send_json(e.status, {"error": {"message": str(e), "type": "desk_error", "code": e.code}})
            except Exception as e:   # noqa: BLE001 — 앱이 읽을 수 있는 모양으로
                return self.error_json(500, f"태블릿 답을 묶지 못했습니다({type(e).__name__}). 잠시 뒤 다시 하세요.")
            return self.error_json(404, "없는 주소입니다")

        def roster(self, raw):
            """명렬 올리기·지우기. 학년 하나만 바꾸고 앞 명렬은 지난 명렬로 둠(다른 창에서 올린 새 명렬을 덮지 않게 통째로 쓰지 않음)."""
            try:
                body = json.loads(raw.decode("utf-8"))
                if not isinstance(body, dict):
                    raise ValueError("요청 모양이 잘못되었습니다.")
                return self.send_json(200, save_desk_roster(db, config, data_dir, body))
            except (UnicodeDecodeError, json.JSONDecodeError):
                return self.error_json(400, "요청 모양이 잘못되었습니다.")
            except ValueError as e:
                return self.error_json(400, str(e))
            except Exception as e:   # noqa: BLE001 — 앱이 읽을 수 있는 모양으로
                return self.error_json(500, f"명렬을 저장하지 못했습니다({type(e).__name__}). 잠시 뒤 다시 하세요.")

        def store(self, path, raw):
            """채점 자료 저장 주소(M3-1). 한 요청 = 한 거래."""
            try:
                body = json.loads(raw.decode("utf-8"))
                if not isinstance(body, dict):
                    raise ValueError
            except (UnicodeDecodeError, ValueError):
                return self.error_json(400, "요청 모양이 잘못되었습니다.")
            dbn, st = body.get("db"), body.get("store")
            try:
                if path == "/store/tx":
                    return self.send_json(200, examstore.apply(db, data_dir, dbn, st, body.get("ops")))
                op = body.get("op")
                if op == "get":
                    got = examstore.get(db, data_dir, dbn, st, body.get("key"))
                    if got and got[0] == "blob":
                        return self.send_json(200, {"found": True, "blob": True, "type": got[2], "size": len(got[1])})
                    return self.send_json(200, {"found": bool(got), "value": got[1] if got else None})
                if op == "all":
                    return self.send_json(200, {"values": examstore.get_all(db, dbn, st)})
                if op == "keys":
                    return self.send_json(200, {"keys": examstore.keys(db, dbn, st)})
                return self.error_json(400, "알 수 없는 읽기입니다.")
            except examstore.StoreError as e:
                return self.error_json(e.status, str(e))
            except Exception as e:   # noqa: BLE001 — 앱이 읽을 수 있는 모양으로
                return self.error_json(500, f"채점 자료를 저장하지 못했습니다({type(e).__name__}). 잠시 뒤 다시 하세요.")

        def do_PUT(self):
            self.fail(405, "허용되지 않은 요청")

        do_PATCH = do_DELETE = do_OPTIONS = do_PUT

    return Handler


def start(desk_port, log=print, config=None, db=None):
    """뒤에서 두 번째 문을 엶. 포트를 못 쓰면 None(채점 화면만 안 열리고 데스크는 그대로).
    config 를 주면 AI 연결 주소도 엶(암호는 켤 때마다 새로)."""
    if not (EXAM_DIR / "index.html").is_file():
        return None
    try:
        httpd = ThreadingHTTPServer(("127.0.0.1", exam_port(desk_port)), make_handler(
            desk_port, config, secrets.token_urlsafe(32) if config is not None else None,
            db=db, data_dir=config.data_dir if (config is not None and db is not None) else None))
    except OSError:
        log(f"수행평가 채점 화면용 {exam_port(desk_port)}번 포트를 쓸 수 없어 채점 화면을 열지 않습니다.")
        return None
    if db is not None and config is not None:
        try:   # 지운 채점 그림 7일 지난 것 비우기·남은 파일 정리
            examstore.sweep(db, config.data_dir)
        except OSError as e:
            log(f"채점 그림 폴더 정리를 건너뜀({type(e).__name__})")
    threading.Thread(target=httpd.serve_forever, name="exam-gate", daemon=True).start()
    return httpd
