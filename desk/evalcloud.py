"""수행평가 클라우드 (0.6.137, D2): 평가용 Firebase(Firestore)에 평가를 올리고 학생 답을 받아 오는 선생님 쪽.

- 학생 쪽은 pass/eval/js/cloud/ (익명 로그인, 인증코드로 자리 잡기, 바뀐 것이 있을 때만 2분마다 저장·마감 5분 전부터 30초). 규칙은 desk/evalcloud.rules, 설명은 docs/EVAL-CLOUD-SETUP.md.
- 클라우드에는 문항·인증코드·답만 올라갑니다. 인증코드 ↔ 학생 이름(label)은 이 PC 의 data/desk.db 에만 둡니다.
- 선생님 계정은 이메일/비밀번호 로그인 하나. 비밀번호는 저장하지 않고, 로그인 유지 열쇠(config.json)로 새 출입증을 받습니다.
- 표준 라이브러리(urllib)만 씁니다. 주소는 설정의 evalcloud_*_base 로 바꿀 수 있어 시험은 가짜 서버로 합니다.
- 무료 요금제 한도(하루 읽기 5만·쓰기 2만, 문서 1MiB, 사진 저장소·자동 삭제 없음)에 맞춰: 바뀐 자리만 읽고, 오래된 평가는 직접 지웁니다.
"""

import json
import math
import re
import secrets
import string
import threading
import time
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path

from . import evalgone, evalhelp, studentai, studentai_mode
from .cloudhttp import STRANGE, EvalCloudError, part, request, rows

RULES_FILE = Path(__file__).with_name("evalcloud.rules")
RULES_MARK_RE = re.compile(r"^// 규칙 판: ([a-z0-9]+)\s*$", re.M)


def rules_mark():
    """합친 규칙 파일 맨 위 '규칙 판' 이름(v1 …). 모든 기능이 _rules/<이 이름> 하나로 게시된 규칙이 최신인지 본다."""
    m = RULES_MARK_RE.search(RULES_FILE.read_text(encoding="utf-8"))
    if not m:
        raise RuntimeError("desk/evalcloud.rules 에 '// 규칙 판:' 줄이 없습니다")
    return m.group(1)


CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"   # 0·O·1·I·L 처럼 헷갈리는 글자는 뺌
MAX_SEATS = 120
MAX_SHEET = 900_000
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,30}$")
KINDS = ("info", "lines", "choice", "scale", "table", "sort", "photo", "draw", "ai", "submit")
ANSWER_KINDS = ("lines", "choice", "scale", "table", "sort", "photo", "draw", "ai")   # pass/eval/js/sheet.js 와 같음
KIND_ALIAS = {"box": "draw"}
PURGE_DAYS = 183   # 무료 요금제는 자동 삭제가 없어 데스크가 지움


# ---- Firestore 값 ↔ 파이썬 값 (pass/eval/js/cloud/fs.js 와 같은 규칙) ----
class Server:
    """쓸 때 서버 시각(REQUEST_TIME)으로 채울 칸."""


SERVER = Server()


class Ts(int):
    """시각 값(밀리초)."""


class Inc(int):
    """서버에 있는 수에 이만큼 더하기(읽고 덮어쓰면 그 사이 늘어난 수가 지워짐)."""


def enc(v):
    if v is None:
        return {"nullValue": None}
    if isinstance(v, bool):
        return {"booleanValue": v}
    if isinstance(v, Ts):
        return {"timestampValue": datetime.fromtimestamp(int(v) / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"}
    if isinstance(v, int):
        return {"integerValue": str(v)}
    if isinstance(v, float):
        return {"doubleValue": v}
    if isinstance(v, str):
        return {"stringValue": v}
    if isinstance(v, (list, tuple)):
        return {"arrayValue": {"values": [enc(x) for x in v]}}
    if isinstance(v, dict):
        return {"mapValue": {"fields": {k: enc(x) for k, x in v.items()}}}
    raise TypeError(f"클라우드에 올릴 수 없는 값: {type(v).__name__}")


def dec(v):
    if not isinstance(v, dict):
        return None
    if "stringValue" in v:
        return v["stringValue"]
    if "integerValue" in v:
        return int(v["integerValue"])
    if "doubleValue" in v:
        return v["doubleValue"]
    if "booleanValue" in v:
        return v["booleanValue"]
    if "timestampValue" in v:
        t = v["timestampValue"].replace("Z", "+00:00")
        m = re.match(r"^(.*?)(\.\d+)?(\+.*)$", t)   # 소수 초는 6자리까지만 받는 파이썬에 맞춤
        base, frac, tz = m.groups() if m else (t, None, "")
        frac = (frac or ".0")[:7].ljust(7, "0")
        return int(datetime.fromisoformat(base + frac + tz).timestamp() * 1000)
    if "arrayValue" in v:
        return [dec(x) for x in v["arrayValue"].get("values", [])]
    if "mapValue" in v:
        return dec_fields(v["mapValue"].get("fields", {}))
    return None


def dec_fields(fields):
    return {k: dec(x) for k, x in (fields or {}).items()}


def iso(ms):
    """밀리초 → 'YYYY-MM-DD HH:MM:SS'(이 PC 시각). 없으면 ''."""
    if not ms:
        return ""
    return datetime.fromtimestamp(ms / 1000).strftime("%Y-%m-%d %H:%M:%S")


# ---- 문항 JSON 검사: 학생 페이지(pass/eval/js/sheet.js)가 읽는 방식과 같게 번호·한도를 뽑음 ----
def _num(v, default, lo, hi):
    """자바스크립트 num(): Number(v) 가 숫자면 반올림해 lo~hi 로, 아니면 default."""
    if v is None:
        n = 0.0
    elif isinstance(v, bool):
        n = float(v)
    elif isinstance(v, (int, float)):
        n = float(v)
    elif isinstance(v, str):
        s = v.strip()
        try:
            n = float(s) if s else 0.0
        except ValueError:
            return default
    else:
        return default
    if math.isnan(n) or math.isinf(n):
        return default
    return int(min(hi, max(lo, math.floor(n + 0.5))))


def analyze_sheet(sheet):
    """문항 JSON → (번호를 모두 채운 사본, 답 문서 이름 목록 ids, 학생 AI 한도 ai). 틀리면 EvalCloudError(쉬운 말).
    ai = {n 평가 전체 질문 횟수, qMin, qMax, items 켜진 AI 칸 번호들} — desk/studentai.py, 켜진 AI 칸이 없으면 None."""
    if not isinstance(sheet, dict) or sheet.get("v") != 1:
        raise EvalCloudError("평가 문항 모양이 맞지 않아요(v:1 이어야 해요).")
    pages = sheet.get("pages")
    if not isinstance(pages, list) or not pages:
        raise EvalCloudError("평가에 문항이 없어요.")
    out = json.loads(json.dumps(sheet))   # 깊은 사본
    seen, ids, ai_ids = set(), [], []
    auto = 1
    for p in out["pages"]:
        for a in (p.get("acts") if isinstance(p, dict) and isinstance(p.get("acts"), list) else []):
            for it in (a.get("items") if isinstance(a, dict) and isinstance(a.get("items"), list) else []):
                if not isinstance(it, dict):
                    raise EvalCloudError("문항 모양이 맞지 않아요.")
                raw = it.get("id")
                iid = "" if raw is None else str(raw)
                iid = iid or f"q{auto}"
                auto += 1
                while iid in seen:
                    iid += "_"
                seen.add(iid)
                if not ID_RE.match(iid) or re.search(r"-p\d+$", iid):
                    raise EvalCloudError(f"문항 번호 '{iid[:20]}' 는 쓸 수 없어요. 영문·숫자·밑줄·하이픈 30자 이내로, '-p숫자'로 끝나지 않게 해 주세요.")
                it["id"] = iid
                kind = KIND_ALIAS.get(it.get("kind"), it.get("kind"))
                if kind not in KINDS:
                    kind = "info"
                if kind == "ai" and it.get("off") is True:
                    continue   # 꺼 둔 AI 칸은 학생 화면에 나오지 않음
                if kind in ANSWER_KINDS:
                    ids.append(iid)
                if kind == "photo":
                    ids.extend(f"{iid}-p{i}" for i in range(_num(it.get("max"), 1, 1, 6)))
                elif kind == "ai":
                    ai_ids.append(iid)
    return out, ids, studentai.cloud_limits(out, ai_ids)


def new_eval_id():
    return "".join(secrets.choice(string.ascii_lowercase + string.digits) for _ in range(20))


def new_codes(count, taken=()):
    taken, out = set(taken), []
    while len(out) < count:
        c = "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
        if c not in taken:
            taken.add(c)
            out.append(c)
    return out


def seat_fields():
    return {"uid": "", "status": "new", "done": 0, "total": 0, "submittedAt": None, "savedAt": None, "claimedAt": None,
            "updatedAt": SERVER, "trace": {"away": 0, "awayMs": 0, "pa": 0, "big": 0}}


def make_write(name, data, merge=False, create=False, when=None):
    """when: 읽었을 때의 updateTime — 그 뒤 바뀌었으면 묶음 전체가 안 써짐(오류 stale). True 면 문서가 있을 때만."""
    fields, transforms = {}, []
    for k, v in data.items():
        if v is SERVER:
            transforms.append({"fieldPath": k, "setToServerValue": "REQUEST_TIME"})
        elif isinstance(v, Inc):
            transforms.append({"fieldPath": k, "increment": enc(int(v))})
        else:
            fields[k] = enc(v)
    w = {"update": {"name": name, "fields": fields}}
    if merge:
        w["updateMask"] = {"fieldPaths": list(fields)}
    if transforms:
        w["updateTransforms"] = transforms
    if create:
        w["currentDocument"] = {"exists": False}
    elif when:
        w["currentDocument"] = {"exists": True} if when is True else {"updateTime": when}
    return w


class EvalCloud:
    def __init__(self, db, config):
        self.db, self.config = db, config
        self._lock = threading.RLock()
        self._tok = None   # (idToken, 만료 시각)

    # ---- 주소·보내기 ----
    def _base(self, key):
        return self.config[key].rstrip("/")

    def _root(self):
        return f"projects/{self.config['evalcloud_project']}/databases/(default)/documents"

    def _http(self, method, url, body=None, token=None, form=False):
        return request(method, url, body, token, form)   # 자료(JSON)가 아닌 답은 오류로 멈춤(cloudhttp.py)

    # ---- 선생님 계정 ----
    def connected(self):
        return bool(self.config["evalcloud_token"] and self.config["evalcloud_uid"])

    def status(self):
        c = self.config
        return {
            "connected": self.connected(), "email": c["evalcloud_email"], "uid": c["evalcloud_uid"] if self.connected() else "",
            "project": c["evalcloud_project"],
            "console": f"https://console.firebase.google.com/project/{c['evalcloud_project']}",
        }

    def sign_in(self, email, password, create=False):
        """이메일·비밀번호로 로그인(create 면 계정 만들기). 성공하면 로그인 유지 열쇠만 저장."""
        email = (email or "").strip()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email) or len(email) > 120:
            raise EvalCloudError("이메일 모양이 맞지 않아요.")
        if not isinstance(password, str) or len(password) < 6 or len(password) > 200:
            raise EvalCloudError("비밀번호는 6자 이상이어야 해요.")
        key = urllib.parse.quote(self.config["evalcloud_api_key"])
        url = f"{self._base('evalcloud_auth_base')}/accounts:{'signUp' if create else 'signInWithPassword'}?key={key}"
        r = self._http("POST", url, {"email": email, "password": password, "returnSecureToken": True})
        with self._lock:
            self._tok = (r["idToken"], time.time() + int(r.get("expiresIn", 3600)) - 60)
            self.config.set_value("evalcloud_email", email)
            self.config.set_value("evalcloud_uid", r["localId"])
            self.config.set_value("evalcloud_token", r["refreshToken"])
        return self.status()

    def sign_out(self):
        with self._lock:
            self._tok = None
            for k in ("evalcloud_email", "evalcloud_uid", "evalcloud_token"):
                self.config.set_value(k, "")

    def _id_token(self, force=False):
        with self._lock:
            if not self.connected():
                raise EvalCloudError("평가 클라우드에 연결돼 있지 않아요. ⚙ 설정 → 학생 태블릿 평가에서 연결해 주세요.", "auth")
            if not force and self._tok and self._tok[1] > time.time():
                return self._tok[0]
            try:
                r = self._http("POST", f"{self._base('evalcloud_token_base')}/token?key={urllib.parse.quote(self.config['evalcloud_api_key'])}",
                               {"grant_type": "refresh_token", "refresh_token": self.config["evalcloud_token"]}, form=True)
            except EvalCloudError as e:
                if e.kind in ("auth", "bad", "notfound"):
                    raise EvalCloudError("선생님 계정 로그인이 끝났어요. ⚙ 설정 → 학생 태블릿 평가에서 다시 연결해 주세요.", "auth")
                raise
            self._tok = (r["id_token"], time.time() + int(r.get("expires_in", 3600)) - 60)
            if r.get("refresh_token") and r["refresh_token"] != self.config["evalcloud_token"]:
                self.config.set_value("evalcloud_token", r["refresh_token"])
            return self._tok[0]

    def rules_text(self):
        """콘솔에 붙여 넣을 보안 규칙(선생님 계정 번호가 들어감)."""
        if not self.connected():
            raise EvalCloudError("먼저 선생님 계정을 연결해 주세요(규칙에 계정 번호가 들어가요).", "auth")
        return RULES_FILE.read_text(encoding="utf-8").replace("__TEACHER_UID__", self.config["evalcloud_uid"])

    def rules_ok(self):
        """게시된 규칙이 이 데스크의 합친 규칙(같은 판 이상)인가. True·False, 인터넷이 끊기는 등 모르면 None.
        _rules/<판> 이 '없음'이면 새 규칙(읽기는 허락됨), '막힘'이면 옛 규칙 → [규칙 복사] 뒤 한 번 게시."""
        if not self.connected():
            return None
        try:
            self.get(f"_rules/{rules_mark()}")
        except EvalCloudError as e:
            return False if e.kind == "denied" else None
        return True

    # ---- Firestore ----
    def _fs(self, method, rel, body=None, retried=False):
        token = self._id_token()
        try:
            return self._http(method, f"{self._base('evalcloud_fs_base')}/{rel}", body, token=token)
        except EvalCloudError as e:
            if e.kind == "auth" and not retried:
                self._id_token(force=True)
                return self._fs(method, rel, body, True)
            raise

    def _name(self, rel):
        return f"{self._root()}/{rel}"

    def get(self, rel):
        try:
            d = part(self._fs("GET", f"{self._root()}/{rel}"), "name")
        except EvalCloudError as e:
            if e.kind == "notfound":
                return None
            raise
        return {"id": d["name"].rsplit("/", 1)[-1], **dec_fields(d.get("fields"))}

    def list(self, rel):
        out, page = [], ""
        for _ in range(100):
            q = "pageSize=300" + (f"&pageToken={urllib.parse.quote(page)}" if page else "")
            d = part(self._fs("GET", f"{self._root()}/{rel}?{q}"))
            if d and not ("documents" in d or "nextPageToken" in d):   # 빈 목록은 {} 하나
                raise EvalCloudError(STRANGE, "offline")
            out += [{"id": x["name"].rsplit("/", 1)[-1], **dec_fields(x.get("fields"))} for x in d.get("documents", [])]
            page = d.get("nextPageToken", "")
            if not page:
                break
        return out

    def query(self, parent_rel, collection, field, value, limit=100, op="EQUAL"):
        """parent_rel 아래 collection 에서 field == value(op 로 다른 견줌) 인 문서만(runQuery). 결과가 없어도 읽기 1번."""
        q = {"structuredQuery": {"from": [{"collectionId": collection}],
                                 "where": {"fieldFilter": {"field": {"fieldPath": field}, "op": op, "value": enc(value)}},
                                 "limit": limit}}
        docs = rows(self._fs("POST", f"{self._root()}/{parent_rel}:runQuery", q))
        return [{"id": d["name"].rsplit("/", 1)[-1], "_ut": d.get("updateTime"), **dec_fields(d.get("fields"))} for d in docs]

    def answer_question(self, eval_id, qid, st, text, rej="", back=False, when=None):
        """학생 AI 질문에 답을 닮(desk/studentai.py). st: answered · failed. rej 거절한 까닭 이름.
        back 이면 같은 묶음에서 그 자리 횟수(aiExtra)를 1 돌려줌 — when(읽었을 때 updateTime)이 있어 두 번 처리해도 한 번만 늘어남."""
        data = {"st": st, "a": text, "aAt": SERVER, **({"rej": rej} if rej else {}), **({"back": True} if back else {})}
        writes = [make_write(self._name(f"evals/{eval_id}/qs/{qid}"), data, merge=True, when=when)]
        if back:
            writes.append(make_write(self._name(f"evals/{eval_id}/seats/{qid.split('~')[0]}"), {"aiExtra": Inc(1), "updatedAt": SERVER}, merge=True, when=True))
        self.commit(writes)

    def commit(self, writes):
        for i in range(0, len(writes), 400):
            part(self._fs("POST", f"{self._root()}:commit", {"writes": writes[i:i + 400]}), "commitTime")

    # ---- 평가 올리기·열기·닫기 ----
    def student_url(self, eval_id):
        return self.config["pass_page_url"].rstrip("/") + "/eval/#" + eval_id

    def publish(self, title, sheet, count=0, codes=None, eval_id=None):
        """문항을 올리고(처음엔 draft: 학생이 못 들어옴) 자리(인증코드)를 만든다. 같은 eval_id 로 다시 올리면 문항만 바꾸고 자리는 늘리기만."""
        title = (title or "").strip()
        if not title or len(title) > 80:
            raise EvalCloudError("평가 이름을 1~80자로 써 주세요.")
        clean, ids, ai_limits = analyze_sheet(sheet)
        clean["title"] = clean.get("title") or title
        said = evalhelp.leak(self.db, clean)
        if said:
            raise EvalCloudError(said)
        sheet_json = json.dumps(clean, ensure_ascii=False, separators=(",", ":"))
        if len(sheet_json) > MAX_SHEET:
            raise EvalCloudError("문항 자료가 너무 커요(안내 그림을 줄여 주세요).")
        old = self.db.one("SELECT * FROM eval_cloud WHERE eval_id = ?", (eval_id,)) if eval_id else None
        if eval_id and not re.fullmatch(r"[a-z0-9]{20}", eval_id):
            raise EvalCloudError("평가 번호 모양이 맞지 않아요.")
        if old and old["status"] == "deleted":   # 예전 인증코드 자리는 클라우드에 없음 → 새 번호로 올려야 함
            raise EvalCloudError(evalgone.MSG, "notfound")
        eid = eval_id or new_eval_id()
        have = [r["code"] for r in self.db.query("SELECT code FROM eval_seat WHERE eval_id = ?", (eid,))]
        if codes is not None:
            codes = [str(c).strip().upper() for c in codes]
            if any(not re.fullmatch(r"[A-Z0-9]{4,16}", c) for c in codes) or len(set(codes)) != len(codes):
                raise EvalCloudError("인증코드는 영문 대문자·숫자 4~16자, 서로 달라야 해요.")
            new = [c for c in codes if c not in have]
        else:
            count = int(count or 0)
            if not 0 <= count <= MAX_SEATS:
                raise EvalCloudError(f"학생 수는 0~{MAX_SEATS}명이에요.")
            new = new_codes(count, have)
        if len(have) + len(new) > MAX_SEATS:
            raise EvalCloudError(f"한 평가에는 자리를 {MAX_SEATS}개까지 만들 수 있어요.")
        status = old["status"] if old and old["status"] in ("open", "closed") else "draft"
        closes = int(time.time() * 1000) + 7 * 86400_000
        if old and old["closes_at"]:
            closes = int(datetime.fromisoformat(old["closes_at"]).replace(tzinfo=timezone.utc).timestamp() * 1000)
        meta = {"v": 1, "title": title, "status": status, "closesAt": Ts(closes), "ids": ids, "ai": studentai_mode.limits(self.config, ai_limits)}
        writes = [make_write(self._name(f"evals/{eid}"), meta, merge=bool(old)),
                  make_write(self._name(f"evals/{eid}/pub/sheet"), {"json": sheet_json})]
        writes += [make_write(self._name(f"evals/{eid}/seats/{c}"), seat_fields(), create=True) for c in new]
        self.commit(writes)
        now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        with self.db.lock:
            self.db.execute(
                "INSERT INTO eval_cloud (eval_id, title, sheet, status, closes_at, created_at) VALUES (?,?,?,?,?,?) "
                "ON CONFLICT(eval_id) DO UPDATE SET title = excluded.title, sheet = excluded.sheet",
                (eid, title, sheet_json, status, datetime.fromtimestamp(closes / 1000, timezone.utc).strftime("%Y-%m-%d %H:%M:%S"), now))
            for c in new:
                self.db.execute("INSERT OR IGNORE INTO eval_seat (eval_id, code, status) VALUES (?,?, 'new')", (eid, c))
            self.db.conn.commit()
        return {"eval_id": eid, "url": self.student_url(eid), "new_codes": new, "codes": have + new}

    def set_status(self, eval_id, status, hours=None):
        """status: open(학생이 들어와 쓸 수 있음, hours 시간 뒤 저절로 마감) · closed · draft."""
        row = self._local(eval_id, live=True)
        if status not in ("open", "closed", "draft"):
            raise EvalCloudError("상태는 열림·닫힘·준비 중 중 하나예요.")
        data = {"status": status}
        closes = None
        if status == "open":
            hours = 3 if hours is None else hours
            if not isinstance(hours, (int, float)) or not 0.08 <= hours <= 24 * 30:
                raise EvalCloudError("열어 둘 시간은 5분부터 30일까지예요.")
            closes = int(time.time() * 1000 + hours * 3600_000)
            data["closesAt"] = Ts(closes)
            data.update(studentai_mode.open_fields(self.config, row["sheet"]))   # 학생 AI 는 API 방식일 때만
        self.commit([make_write(self._name(f"evals/{eval_id}"), data, merge=True)])
        with self.db.lock:
            self.db.execute("UPDATE eval_cloud SET status = ?, closes_at = COALESCE(?, closes_at) WHERE eval_id = ?",
                            (status, datetime.fromtimestamp(closes / 1000, timezone.utc).strftime("%Y-%m-%d %H:%M:%S") if closes else None, row["eval_id"]))
            self.db.conn.commit()
        return self.summary(eval_id)

    def release_seat(self, eval_id, code):
        """다른 기기로 바꿀 때: 자리를 비워 새 기기가 같은 코드로 들어와 쓰던 답을 이어 쓰게 함."""
        self._local(eval_id, live=True)
        code = (code or "").strip().upper()
        if not self.db.one("SELECT 1 FROM eval_seat WHERE eval_id = ? AND code = ?", (eval_id, code)):
            raise EvalCloudError("그 인증코드는 이 평가에 없어요.")
        self.commit([make_write(self._name(f"evals/{eval_id}/seats/{code}"), {"uid": ""}, merge=True)])
        with self.db.lock:
            self.db.execute("UPDATE eval_seat SET uid = '' WHERE eval_id = ? AND code = ?", (eval_id, code))
            self.db.conn.commit()

    def _local(self, eval_id, live=False):
        """live: 클라우드에 아직 있는 평가만 — 지운 평가에 쓰면 빈 문서가 새로 생김."""
        row = self.db.one("SELECT * FROM eval_cloud WHERE eval_id = ?", (eval_id,))
        if not row:
            raise EvalCloudError("이 PC 에 올린 기록이 없는 평가예요.", "notfound")
        if live and row["status"] == "deleted":
            raise EvalCloudError(evalgone.MSG, "notfound")
        return row

    # ---- 답 받아 오기 ----
    def pull(self, eval_id):
        """클라우드의 자리·답·AI 질문을 이 PC(desk.db)로. 바뀐 자리의 답만 읽어 무료 사용량을 아낌.
        받은 답이 그 자리의 '다 쓴 문항 수'(done)보다 적으면 덜 받은 것 → '받았음'으로 적지 않고, 나머지를 다 넣은 뒤 오류로 알림(지우기도 멈춤)."""
        self._local(eval_id, live=True)
        reads = 0
        seats = self.list(f"evals/{eval_id}/seats")
        reads += len(seats)
        changed = answers = short = 0
        if not self.db.get_meta("eval_pull_strict"):   # 12-28 전에는 못 받고도 '받았음'으로 적힌 자리가 있을 수 있음 → 모두 한 번 다시 받음
            self.db.execute("DELETE FROM eval_pulled")
            self.db.set_meta("eval_pull_strict", "1")
        # 견줄 것은 '답을 마지막으로 읽은 때'(eval_pulled) — eval_seat.saved_at 은 자리표 새로 고침이 먼저 바꿔 둠(2026-12-21 고침)
        olds = {r["code"]: r["saved_at"] or "" for r in self.db.query("SELECT code, saved_at FROM eval_pulled WHERE eval_id = ?", (eval_id,))}
        seat_sql = ("INSERT INTO eval_seat (eval_id, code, uid, status, done, total, submitted_at, saved_at, trace) VALUES (?,?,?,?,?,?,?,?,?) "
                    "ON CONFLICT(eval_id, code) DO UPDATE SET uid = excluded.uid, status = excluded.status, done = excluded.done, total = excluded.total, "
                    "submitted_at = excluded.submitted_at, saved_at = excluded.saved_at, trace = excluded.trace")
        same, later = [], []
        for s in seats:
            saved = iso(s.get("savedAt"))
            row = (eval_id, s["id"], s.get("uid") or "", s.get("status") or "new", int(s.get("done") or 0), int(s.get("total") or 0),
                   iso(s.get("submittedAt")), saved, json.dumps(s.get("trace") or {}, ensure_ascii=False))
            (later if s.get("savedAt") and saved != olds.get(s["id"], "") else same).append(row)
        with self.db.lock, self.db.conn:   # 답이 그대로인 자리는 한 번에 저장
            self.db.conn.executemany(seat_sql, same)
        from . import evalselfseat   # 공통 QR 설문: 학번·이름 지문으로 든 자리에 명렬 이름 붙이기(2026-12-16)
        evalselfseat.apply(self.db, self.config, eval_id, seats)
        for row in later:   # 답이 바뀐 자리: 답을 다 받은 뒤 자리·답을 함께 저장 (받다 끊기면 다음에 다시 받음)
            code = row[1]
            docs = self.list(f"evals/{eval_id}/seats/{code}/ans")
            reads += len(docs)
            changed += 1
            with self.db.lock, self.db.conn:
                self.db.conn.execute(seat_sql, row)
                self.db.conn.executemany(
                    "INSERT INTO eval_answer (eval_id, code, item, t, p, at) VALUES (?,?,?,?,?,?) "
                    "ON CONFLICT(eval_id, code, item) DO UPDATE SET t = excluded.t, p = excluded.p, at = excluded.at",
                    [(eval_id, code, d["id"], d.get("t"), d.get("p"), iso(d.get("at"))) for d in docs])
                if len(docs) >= row[4]:   # 학생 페이지는 다 쓴 문항마다 답 문서를 함께 저장하므로(session.js save) 이보다 적을 수 없음
                    self.db.conn.execute("INSERT INTO eval_pulled (eval_id, code, saved_at) VALUES (?,?,?) "
                                         "ON CONFLICT(eval_id, code) DO UPDATE SET saved_at = excluded.saved_at", (eval_id, code, row[7]))
                else:
                    short += 1
            answers += len(docs)
        qs = self.list(f"evals/{eval_id}/qs")
        reads += len(qs)
        with self.db.lock, self.db.conn:   # 질문은 한 번에 저장
            for d in qs:
                parts = d["id"].split("~")   # 코드~번호(번호는 평가 전체, 어느 AI 칸인지는 item 칸 — D5)
                if len(parts) != 2 or not parts[1].isdigit():
                    continue
                self.db.conn.execute(
                    "INSERT INTO eval_question (eval_id, code, item, n, text, at, ms, pa, big, st, answer, answered_at, rej, back) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) "
                    "ON CONFLICT(eval_id, code, item, n) DO UPDATE SET st = excluded.st, answer = excluded.answer, answered_at = excluded.answered_at, "
                    "rej = excluded.rej, back = excluded.back",
                    (eval_id, parts[0], str(d.get("item") or ""), int(parts[1]), d.get("text"), iso(d.get("at")), d.get("ms"), d.get("pa"), d.get("big"),
                     d.get("st"), d.get("a"), iso(d.get("aAt")), str(d.get("rej") or ""), int(d.get("back") is True)))
            if not short:
                self.db.conn.execute("UPDATE eval_cloud SET pulled_at = ? WHERE eval_id = ?", (datetime.now().strftime("%Y-%m-%d %H:%M:%S"), eval_id))
        if short:
            raise EvalCloudError(f"학생 {short}명의 답을 다 받지 못했어요. 인터넷을 확인한 뒤 다시 받아 주세요(받은 답은 이 PC 에 넣었어요).", "offline")
        out = self.summary(eval_id)
        stored = self.db.one("SELECT COUNT(DISTINCT code) AS n FROM eval_answer WHERE eval_id = ?", (eval_id,))["n"]
        out.update(reads=reads, changed_seats=changed, answers=answers, questions=len(qs), students_with_answers=stored)
        return out

    def summary(self, eval_id):
        row = self._local(eval_id)
        seats = self.db.query("SELECT status, uid FROM eval_seat WHERE eval_id = ?", (eval_id,))
        cls = self.db.one("SELECT name FROM eval_class WHERE eval_id = ?", (eval_id,))   # 반마다 같은 이름 평가가 하나씩 → 반 이름으로 가름
        return {
            "eval_id": eval_id, "title": row["title"], "class_name": cls["name"] if cls else "", "status": row["status"], "closes_at": row["closes_at"], "pulled_at": row["pulled_at"],
            "url": self.student_url(eval_id), "seats": len(seats),
            "entered": sum(1 for s in seats if s["uid"]), "submitted": sum(1 for s in seats if s["status"] == "submitted"),
        }

    def list_evals(self):
        return [self.summary(r["eval_id"]) for r in self.db.query("SELECT eval_id FROM eval_cloud WHERE status != 'deleted' ORDER BY created_at DESC")]

    # ---- 지우기 ----
    def delete_cloud(self, eval_id):
        """클라우드에서 이 평가의 모든 자료를 지움(이 PC 에 받아 온 답은 그대로). 되돌릴 수 없음."""
        self._local(eval_id)
        names = []
        for s in self.list(f"evals/{eval_id}/seats"):
            names += [self._name(f"evals/{eval_id}/seats/{s['id']}/ans/{d['id']}") for d in self.list(f"evals/{eval_id}/seats/{s['id']}/ans")]
            names.append(self._name(f"evals/{eval_id}/seats/{s['id']}"))
        for sub in ("qs", "members", "pub", "who"):   # who: 공통 QR 설문 명렬 맞춰 보기(이름 지문)
            names += [self._name(f"evals/{eval_id}/{sub}/{d['id']}") for d in self.list(f"evals/{eval_id}/{sub}")]
        names.append(self._name(f"evals/{eval_id}"))
        self.commit([{"delete": n} for n in names])
        with self.db.lock:
            self.db.execute("UPDATE eval_cloud SET status = 'deleted' WHERE eval_id = ?", (eval_id,))
            self.db.conn.commit()
        return {"deleted": len(names)}

    def purge_old(self, days=PURGE_DAYS):
        """마감한 지 days 일이 지난 평가를 클라우드에서 지움(무료 요금제는 자동 삭제가 없어서). → 지운 평가 수
        지우기 전에 답을 이 PC 로 한 번 더 받음(수강신청 쪽과 같게) — 받지 못한 평가는 지우지 않고 다음 날 다시."""
        n = failed = 0
        for eval_id in evalgone.old_ones(self.db, days):
            try:
                self.pull(eval_id)     # 마지막으로 받은 뒤 낸 답이 클라우드에만 있을 수 있음
                self.delete_cloud(eval_id)
            except EvalCloudError:
                failed += 1
                continue
            n += 1
        if failed:
            self.db.log(f"평가 클라우드: 마감한 지 오래된 평가 {failed}개는 지우지 못함(내일 다시 해 봄)")
        return n
