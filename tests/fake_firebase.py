"""시험용 가짜 Firebase(0.6.137): 이메일 로그인 + Firestore REST 의 문서 읽기·목록·commit(쓰기·지우기·서버 시각·없을 때만 만들기).
보안 규칙은 흉내 내지 않는다(규칙은 tests/eval-rules.test.mjs 가 진짜 에뮬레이터로 시험)."""

import json
import threading
import urllib.parse
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from desk.evalcloud import dec

# 학생 AI 는 API 방식일 때만(desk/studentai_mode.py): 시험 설정에 섞어 씀(가짜 키, 밖으로 안 나감)
API_ON = {"ai_enabled": True, "ai_work_provider": "gemini", "ai_gemini_key": "FAKE", "ai_gemini_model": "gemini-fake"}
PROJECT = "td-eval-test"


class FakeFirebase:
    def __init__(self):
        self.users = {}          # 이메일 → {"pw", "uid", "refresh"}
        self.docs = {}           # 'evals/x/seats/AAAAAA' → {필드: Firestore 값}
        self.fail = None         # None · "not_allowed"(이메일 로그인 꺼짐) · "no_config"(Authentication 시작 전) · "500"
        self.strange = None      # 받은 길(문자열)을 보고 True 면 200 인데 웹 쪽을 돌려줌(학교 망 차단·로그인 안내 흉내)
        self.page_size = 300     # 목록 쪽 크기(시험에서 작게 줘 쪽 넘김을 확인)
        self.calls = []
        self.queries = 0         # runQuery 부른 수
        self.rev = {}            # 문서마다 바뀐 횟수(updateTime 흉내)
        self.lock = threading.Lock()
        fake = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _send(self, code, body):
                raw = json.dumps(body).encode()
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def _err(self, code, message, status=""):
                self._send(code, {"error": {"code": code, "message": message, "status": status}})

            def handle_any(self, method):
                url = urllib.parse.urlparse(self.path)
                q = dict(urllib.parse.parse_qsl(url.query))
                n = int(self.headers.get("Content-Length") or 0)
                raw = self.rfile.read(n) if n else b""
                fake.calls.append((method, url.path))
                if fake.strange and fake.strange(url.path):
                    page = "<html>로그인이 필요합니다</html>".encode()
                    self.send_response(200)
                    self.send_header("Content-Length", str(len(page)))
                    self.end_headers()
                    return self.wfile.write(page)
                with fake.lock:
                    return self._route(method, url.path, q, raw)

            def _route(self, method, path, q, raw):
                if path.startswith("/idt/v1/accounts:"):
                    if fake.fail == "not_allowed":
                        return self._err(400, "OPERATION_NOT_ALLOWED")
                    if fake.fail == "no_config":
                        return self._err(400, "CONFIGURATION_NOT_FOUND")
                    body = json.loads(raw or b"{}")
                    email, pw = body.get("email"), body.get("password")
                    if path.endswith("signUp"):
                        if email in fake.users:
                            return self._err(400, "EMAIL_EXISTS")
                        fake.users[email] = {"pw": pw, "uid": f"uid{len(fake.users) + 1}", "refresh": f"RT{len(fake.users) + 1}"}
                    else:
                        u = fake.users.get(email)
                        if not u:
                            return self._err(400, "EMAIL_NOT_FOUND")
                        if u["pw"] != pw:
                            return self._err(400, "INVALID_LOGIN_CREDENTIALS")
                    u = fake.users[email]
                    return self._send(200, {"idToken": f"ID-{u['uid']}", "refreshToken": u["refresh"], "localId": u["uid"], "expiresIn": "3600"})
                if path == "/tok/v1/token":
                    form = dict(urllib.parse.parse_qsl(raw.decode()))
                    for u in fake.users.values():
                        if u["refresh"] == form.get("refresh_token"):
                            return self._send(200, {"id_token": f"ID-{u['uid']}", "refresh_token": u["refresh"], "user_id": u["uid"], "expires_in": "3600"})
                    return self._err(400, "INVALID_REFRESH_TOKEN")
                if path.startswith("/fs/v1/"):
                    if fake.fail == "500":
                        return self._err(500, "boom", "INTERNAL")
                    if not (self.headers.get("Authorization") or "").startswith("Bearer ID-"):
                        return self._err(401, "no token", "UNAUTHENTICATED")
                    return self._fs(method, path[len("/fs/v1/"):], q, raw)
                return self._err(404, "no route")

            def _fs(self, method, rel, q, raw):
                prefix = f"projects/{PROJECT}/databases/(default)/documents"
                if rel == prefix + ":commit" and method == "POST":
                    writes = json.loads(raw)["writes"]
                    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
                    staged, touched = dict(fake.docs), []
                    for w in writes:
                        if "delete" in w:
                            staged.pop(w["delete"][len(prefix) + 1:], None)
                            continue
                        u = w["update"]
                        key = u["name"][len(prefix) + 1:]
                        if w.get("currentDocument", {}).get("exists") is False and key in staged:
                            return self._err(409, "already exists", "ALREADY_EXISTS")
                        fields = dict(u.get("fields", {}))
                        cur = w.get("currentDocument", {})
                        if cur.get("exists") is True and key not in staged:
                            return self._err(404, "no document", "NOT_FOUND")
                        if "updateTime" in cur and (key not in staged or cur["updateTime"] != fake.ut(key)):
                            return self._err(400, "stale", "FAILED_PRECONDITION")
                        if "updateMask" in w and key in staged:
                            merged = dict(staged[key])
                            merged.update({k: fields[k] for k in w["updateMask"]["fieldPaths"] if k in fields})
                            fields = merged
                        elif "updateMask" in w:
                            fields = {k: fields[k] for k in w["updateMask"]["fieldPaths"] if k in fields}
                        for t in w.get("updateTransforms", []):
                            if "increment" in t:
                                old = int(fields.get(t["fieldPath"], {}).get("integerValue", 0))
                                fields[t["fieldPath"]] = {"integerValue": str(old + int(t["increment"]["integerValue"]))}
                            else:
                                fields[t["fieldPath"]] = {"timestampValue": now}
                        staged[key] = fields
                        touched.append(key)
                    fake.docs.clear()
                    fake.docs.update(staged)
                    for k in touched:
                        fake.rev[k] = fake.rev.get(k, 0) + 1
                    return self._send(200, {"commitTime": now, "writeResults": [{} for _ in writes]})
                if rel == prefix + ":batchGet" and method == "POST":      # 문서 읽기 + 서버 시각(학생 페이지 fs.js getTimed)
                    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
                    rows = []
                    for name in json.loads(raw)["documents"]:
                        doc = fake.docs.get(name[len(prefix) + 1:])
                        rows.append({"readTime": now, **({"found": {"name": name, "fields": doc, "updateTime": now}} if doc is not None else {"missing": name})})
                    return self._send(200, rows)
                if rel.endswith(":runQuery") and method == "POST" and rel.startswith(prefix):
                    # 바로 아래 컬렉션에서 fieldFilter 하나(EQUAL — desk/evalcloud.py query, GREATER_THAN_OR_EQUAL 시각 —
                    # desk/coursecloud.py 바뀐 자리만) 또는 조건 없음
                    parent = rel[len(prefix):-len(":runQuery")].strip("/")
                    sq = json.loads(raw)["structuredQuery"]
                    col = sq["from"][0]["collectionId"]
                    ff = (sq.get("where") or {}).get("fieldFilter")
                    base = f"{parent}/{col}" if parent else col
                    depth = len(base.split("/")) + 1
                    fake.queries += 1

                    def ok(doc):
                        if not ff:
                            return True
                        got = doc.get(ff["field"]["fieldPath"])
                        if ff["op"] == "EQUAL":
                            return got == ff["value"]
                        if ff["op"] == "GREATER_THAN_OR_EQUAL" and got and "timestampValue" in got:
                            return dec(got) >= dec(ff["value"])
                        return False
                    hits = [k for k in sorted(fake.docs) if k.startswith(base + "/") and len(k.split("/")) == depth
                            and ok(fake.docs[k])][:sq.get("limit", 1000)]
                    rows = [{"document": {"name": f"{prefix}/{k}", "fields": fake.docs[k], "updateTime": fake.ut(k)}, "readTime": "x"} for k in hits]
                    return self._send(200, rows or [{"readTime": "x"}])
                if not rel.startswith(prefix + "/") or method != "GET":
                    return self._err(404, "no route")
                key = rel[len(prefix) + 1:]
                if len(key.split("/")) % 2 == 0:      # 문서
                    if key not in fake.docs:
                        return self._err(404, "not found", "NOT_FOUND")
                    return self._send(200, {"name": f"{prefix}/{key}", "fields": fake.docs[key], "updateTime": "2026-12-05T00:00:00Z"})
                depth = len(key.split("/")) + 1        # 컬렉션: 바로 아래 문서만
                names = sorted(k for k in fake.docs if k.startswith(key + "/") and len(k.split("/")) == depth)
                start = int(q.get("pageToken") or 0)
                size = min(int(q.get("pageSize") or 300), fake.page_size)
                page = names[start:start + size]
                out = {"documents": [{"name": f"{prefix}/{k}", "fields": fake.docs[k]} for k in page]}
                if start + size < len(names):
                    out["nextPageToken"] = str(start + size)
                return self._send(200, out)

            def do_GET(self):
                self.handle_any("GET")

            def do_POST(self):
                self.handle_any("POST")

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()

    def ut(self, key):
        """문서가 바뀔 때마다 달라지는 updateTime(시각 모양만 흉내)."""
        return f"2026-12-05T00:00:{self.rev.get(key, 0):02d}Z"

    def config_values(self):
        b = f"http://127.0.0.1:{self.port}"
        return {"evalcloud_project": PROJECT, "evalcloud_api_key": "KEY", "evalcloud_auth_base": b + "/idt/v1",
                "evalcloud_token_base": b + "/tok/v1", "evalcloud_fs_base": b + "/fs/v1"}

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()
