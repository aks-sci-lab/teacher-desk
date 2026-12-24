"""교육과정 웹 수강신청 클라우드 (교육과정 C2-1, 2026-12-08): 수강신청 서버를 Supabase 에서 평가 클라우드와 같은 Firebase 로.

설계·검토: https://claude.ai/artifact/9VH2xrnZkgK9oJ6CD24Yxr (검토 보고 https://claude.ai/artifact/QWc2GYx1m8AYKegW7YN8dn)
- 선생님 쪽 일은 모두 여기(데스크 서버)가 평가 클라우드 연결(desk/evalcloud.py 의 선생님 계정·REST 도우미)로 한다.
  교육과정 창(web/curriculum)은 데스크 API 만 부르고 브라우저에는 클라우드 열쇠가 없다.
- 클라우드에는 학년·반·번호와 고른 과목만 올라간다. **학생 이름·학번은 올리지도, 이 파일이 받지도 않는다.**
  이름은 교육과정 창(브라우저 저장소의 명렬)이 학년·반·번호로 붙인다.
- 학생은 학생 페이지(pass/course/, C2-2)에서 익명 로그인 + 8글자 코드로 자기 자리 하나만 고친다. 규칙은 desk/evalcloud.rules 의 courses 부분.
- 받은 결과 원본은 data/course-results/{신청}.json 에 먼저 남기고, 그 뒤에만 클라우드에서 지운다(마감 30일 뒤 저절로).
"""

import json
import re
import secrets
import string
import threading
import time
from pathlib import Path

from .evalcloud import CODE_ALPHABET, EvalCloudError, SERVER, Ts, dec_fields, enc, iso, make_write

FOLDER = "course-results"
CODE_LEN = 8                  # 31자 8글자 ≈ 8,500억 가지(설계 '코드와 막기')
MAX_SEATS = 1000
MAX_COURSES = 200             # 학년 하나의 과목 수
MAX_GROUPS = 100
MAX_SEL = 40                  # 규칙과 같음
PURGE_DAYS = 30               # 마감 30일 뒤 클라우드에서 지움(결과는 PC 파일에 남김)
OVERLAP_MS = 5000             # '바뀐 자리만 읽기'를 서버 시각 기준 몇 초 겹쳐 읽어 경계에서 빠지지 않게
ID_RE = re.compile(r"^[a-z0-9]{20}$")
CODE_RE = re.compile(rf"^[{CODE_ALPHABET}]{{{CODE_LEN}}}$")
GROUP_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,40}$")   # 교육과정 창 그룹 번호는 UUID(36자)
SEAT_KEYS = {"grade", "classroom", "number"}   # 자리에 받는 칸(이름·학번은 받지 않음)
now_ms = lambda: int(time.time() * 1000)   # noqa: E731  시험에서 바꿔 끼움


def new_course_id():
    return "".join(secrets.choice(string.ascii_lowercase + string.digits) for _ in range(20))


def new_codes(count, taken=()):
    taken, out = set(taken), []
    while len(out) < count:
        c = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LEN))
        if c not in taken:
            taken.add(c)
            out.append(c)
    return out


def _err(msg):
    return EvalCloudError(msg, "bad")


def _text(v, what, lo=1, hi=60):
    if not isinstance(v, str) or not lo <= len(v.strip()) <= hi:
        raise _err(f"{what}은(는) {lo}~{hi}자로 써 주세요.")
    return v.strip()


def _int(v, what, lo, hi):
    try:
        n = int(str(v).strip())
    except (TypeError, ValueError):
        raise _err(f"{what}은(는) 숫자여야 해요.")
    if not lo <= n <= hi:
        raise _err(f"{what}은(는) {lo}~{hi} 사이여야 해요.")
    return n


def clean_setup(setup):
    """교육과정 창이 보낸 수강신청 설정을 검사해 클라우드에 올릴 모양으로. 이름·학번 칸이 있으면 거절."""
    if not isinstance(setup, dict):
        raise _err("수강신청 설정이 없어요.")
    title = _text(setup.get("title"), "수강신청 이름", 1, 80)
    year = str(setup.get("year", "")).strip()
    if not re.fullmatch(r"20\d{2}", year):
        raise _err("학년도는 네 자리 숫자(예: 2027)로 써 주세요.")
    rnd = _int(setup.get("round", 1), "차수", 1, 9)
    subjects_in = setup.get("subjects")
    if not isinstance(subjects_in, dict) or not subjects_in:
        raise _err("학년별 과목 목록이 없어요.")
    subjects = {}
    for grade, courses in subjects_in.items():
        g = str(grade)
        if g not in ("1", "2", "3"):
            raise _err("학년은 1~3 이에요.")
        if not isinstance(courses, list) or not 1 <= len(courses) <= MAX_COURSES:
            raise _err(f"{g}학년 과목은 1~{MAX_COURSES}개여야 해요.")
        names = [_text(c, "과목 이름") for c in courses]
        if len(set(names)) != len(names):
            raise _err(f"{g}학년 과목 이름이 겹쳐요.")
        subjects[g] = names
    groups = []
    for gr in setup.get("groups") or []:
        if not isinstance(gr, dict):
            raise _err("선택 그룹 모양이 맞지 않아요.")
        g = str(gr.get("grade", ""))
        if g not in subjects:
            raise _err("선택 그룹의 학년에 과목 목록이 없어요.")
        gid = str(gr.get("id", ""))
        if not GROUP_ID_RE.fullmatch(gid):
            raise _err("선택 그룹 번호 모양이 맞지 않아요.")
        courses = gr.get("courses")
        if not isinstance(courses, list) or not courses or any(c not in subjects[g] for c in courses):
            raise _err(f"'{gr.get('name', '')}' 그룹 과목이 {g}학년 과목 목록에 없어요.")
        semester = str(gr.get("semester") or "")
        if semester not in ("", "0", "1", "2"):
            raise _err("그룹 학기는 1·2 또는 0·비움(학기 미정)이에요.")
        row = {"id": gid, "name": _text(gr.get("name"), "그룹 이름"), "grade": g, "semester": semester,
               "courses": list(courses), "count": _int(gr.get("count"), "고를 과목 수", 0, len(courses))}
        if gr.get("checks") is not None:
            row["checks"] = clean_checks(gr["checks"])
        groups.append(row)
    if len(groups) > MAX_GROUPS or len({g["id"] for g in groups}) != len(groups):
        raise _err(f"선택 그룹은 {MAX_GROUPS}개까지, 번호는 서로 달라야 해요.")
    seats = clean_seats(setup.get("seats"), subjects)
    days = _int(setup.get("days", 7), "열어 둘 날 수", 1, 60)
    courses = clean_courses(setup.get("courses"), subjects)
    local = setup.get("local")
    if local is not None and (not isinstance(local, dict) or len(json.dumps(local, ensure_ascii=False)) > 2_000_000):
        raise _err("이 PC 에 남길 편제 정보 모양이 맞지 않아요.")
    if local is not None and json.dumps(local, ensure_ascii=False).find('"name"') >= 0 and _has_student_rows(local):
        raise _err("이 PC 에 남길 편제 정보에 학생 명단을 넣지 않아요.")
    return {"local": local or {}, "title": title, "year": year, "round": rnd, "subjects": subjects, "groups": groups, "seats": seats, "days": days,
            "courses": courses}


def next_title(title, rnd):
    """다음 차수 이름: 'N차'가 적힌 이름은 새 차수로 바꾸고, 없으면 뒤에 붙인다(선생님이 지은 나머지 글은 그대로)."""
    marks = list(re.finditer(r"(?<!\d)(\d{1,2})(?=\s*차(?!시|원|량))", title))
    same = [m for m in marks if int(m.group(1)) == rnd - 1]
    mark = same[-1] if same else marks[0] if len(marks) == 1 else None      # 예전 판이 만든 2차는 이름이 '1차'인 채일 수 있음
    made = f"{title[:mark.start()]}{rnd}{title[mark.end():]}" if mark else f"{title} {rnd}차"
    return made if len(made) <= 80 else title


def _has_student_rows(v):
    """학생 명단 모양(반·번호·이름이 같이 있는 칸)이 섞였나 — 편제 정보는 과목만."""
    if isinstance(v, dict):
        if {"classroom", "number", "name"} <= set(v):
            return True
        return any(_has_student_rows(x) for x in v.values())
    if isinstance(v, list):
        return any(_has_student_rows(x) for x in v)
    return False


COURSE_TEXT = ("label", "area", "groupSubject", "family")


def clean_courses(courses, subjects):
    """학생 화면이 쓸 과목 정보(학점·학기·표시 이름·교과(군)·국영수·위계). 없으면 이름만으로 보여 줌.
    교육과정 창의 getGroupedApplicationSubjects + courseCheckAttachToSetup 이 만든 값에서 필요한 칸만 받는다."""
    if courses is None:
        return {}
    if not isinstance(courses, dict):
        raise _err("과목 정보 모양이 맞지 않아요.")
    out = {}
    for grade, rows in courses.items():
        g = str(grade)
        if g not in subjects or not isinstance(rows, list) or len(rows) > MAX_COURSES:
            raise _err(f"{g}학년 과목 정보가 과목 목록과 맞지 않아요.")
        clean = []
        for c in rows:
            if not isinstance(c, dict) or c.get("subject") not in subjects[g]:
                raise _err(f"{g}학년 과목 정보에 목록에 없는 과목이 있어요.")
            row = {"subject": c["subject"]}
            if c.get("credit") is not None:
                try:
                    credit = float(c["credit"])
                except (TypeError, ValueError):
                    raise _err(f"{c['subject']} 학점은 숫자여야 해요.")
                if not 0 <= credit <= 30:
                    raise _err(f"{c['subject']} 학점이 너무 커요.")
                row["credit"] = int(credit) if credit == int(credit) else credit
            sem = str(c.get("semester") or "")
            if sem not in ("", "0", "1", "2"):
                raise _err(f"{c['subject']} 학기는 1·2·0(미정)이에요.")
            row["semester"] = sem
            for k in COURSE_TEXT:
                if c.get(k):
                    row[k] = _text(str(c[k]), k, 1, 80)
            if c.get("core") is not None:
                row["core"] = bool(c["core"])
            req = c.get("requires") or []
            if not isinstance(req, list) or len(req) > 10:
                raise _err(f"{c['subject']} 위계 정보 모양이 맞지 않아요.")
            reqs = []
            for r in req:
                if not isinstance(r, dict):
                    raise _err(f"{c['subject']} 위계 정보 모양이 맞지 않아요.")
                opts = r.get("options") or []
                if not isinstance(opts, list) or len(opts) > 20 or any(not isinstance(o, str) or len(o) > 80 for o in opts):
                    raise _err(f"{c['subject']} 위계 정보 모양이 맞지 않아요.")
                item = {"name": _text(str(r.get("name", "")), "위계 과목", 1, 80), "options": list(opts)}
                if str(r.get("designatedSemester") or "") in ("1", "2"):
                    item["designatedSemester"] = str(r["designatedSemester"])
                if r.get("prior"):
                    item["prior"] = "elective"
                reqs.append(item)
            if reqs:
                row["requires"] = reqs
            clean.append(row)
        out[g] = clean
    return out


def clean_checks(checks):
    """그룹에 실린 이수 점검 정보(course-checks.js courseCheckEventPayload 의 checks) — 모양만 보고 그대로. 이름 없음."""
    if not isinstance(checks, dict) or len(json.dumps(checks, ensure_ascii=False)) > 8000:
        raise _err("이수 점검 정보가 너무 크거나 모양이 맞지 않아요.")
    return json.loads(json.dumps(checks))


def clean_seats(seats, subjects):
    if not isinstance(seats, list) or not 1 <= len(seats) <= MAX_SEATS:
        raise _err(f"학생 자리는 1~{MAX_SEATS}개여야 해요.")
    out, seen = [], set()
    for s in seats:
        if not isinstance(s, dict):
            raise _err("학생 자리 모양이 맞지 않아요.")
        extra = set(s) - SEAT_KEYS
        if extra:
            # 이름·학번이 실수로 따라오면 통째로 거절(클라우드에 이름을 올리지 않는 약속을 서버에서도 지킴)
            raise _err("학생 자리에는 학년·반·번호만 보내요(이름·학번은 보내지 않아요).")
        g = str(s.get("grade", ""))
        if g not in subjects:
            raise _err(f"{g}학년 과목 목록이 없어요.")
        row = {"grade": g, "classroom": _int(s.get("classroom"), "반", 1, 99), "number": _int(s.get("number"), "번호", 1, 99)}
        key = (row["grade"], row["classroom"], row["number"])
        if key in seen:
            raise _err(f"{g}학년 {row['classroom']}반 {row['number']}번이 두 번 있어요.")
        seen.add(key)
        out.append(row)
    return out


def seat_doc(seat, sel=(), keep=(), can_change=True, submitted=0):
    return {"grade": seat["grade"], "classroom": seat["classroom"], "number": seat["number"], "uid": "",
            "sel": list(sel), "prev": [], "n": 0, "by": "", "keep": list(keep), "canChange": bool(can_change),
            "updatedAt": SERVER, "submittedAt": Ts(submitted) if submitted else None}


def check_groups(groups, grade, sel):
    """그룹마다 정확히 N과목인지(규칙이 못 보는 것) — 어긋난 그룹 이름 목록."""
    bad = []
    for g in groups:
        if g["grade"] == grade and len(set(g["courses"]) & set(sel)) != g["count"]:
            bad.append(g["name"])
    return bad


class CourseCloud:
    def __init__(self, cloud, config):
        self.cloud, self.config = cloud, config      # cloud = EvalCloud(같은 Firebase·선생님 계정)
        self._lock = threading.RLock()

    # ---- 이 PC 기록(data/course-results) ----
    def folder(self):
        return Path(self.config.data_dir) / FOLDER

    def _path(self, cid):
        if not isinstance(cid, str) or not ID_RE.fullmatch(cid):
            raise _err("수강신청 번호 모양이 맞지 않아요.")
        return self.folder() / f"{cid}.json"

    def _load(self, cid):
        p = self._path(cid)
        if not p.is_file():
            raise EvalCloudError("이 PC 에 만든 기록이 없는 수강신청이에요.", "notfound")
        return json.loads(p.read_text(encoding="utf-8"))

    def _save(self, rec):
        p = self._path(rec["id"])
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_name(p.name + ".tmp")
        tmp.write_text(json.dumps(rec, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(p)

    def _records(self):
        d = self.folder()
        if not d.is_dir():
            return []
        out = []
        for p in sorted(d.glob("*.json")):
            if ID_RE.fullmatch(p.stem):
                try:
                    out.append(json.loads(p.read_text(encoding="utf-8")))
                except (OSError, ValueError):
                    continue
        return out

    def _rel(self, cid, code=None):
        return f"courses/{cid}" + (f"/seats/{code}" if code else "")

    def _name(self, rel):
        return self.cloud._name(rel)

    def student_url(self, cid, code=""):
        """학생 링크(# 뒤에만 프로젝트·공개 키·신청·코드 — 서버로 가지 않음)."""
        c = self.config
        frag = f"p={c['evalcloud_project']}&k={c['evalcloud_api_key']}&e={cid}" + (f"&c={code}" if code else "")
        return c["pass_page_url"].rstrip("/") + "/course/#" + frag

    # ---- 규칙 판 ----
    def rules_ok(self):
        """게시된 규칙이 최신인가(합친 규칙 판 하나로 봄, desk/evalcloud.py rules_ok). 모르면 오류를 그대로 올림."""
        ok = self.cloud.rules_ok()
        if ok is None:
            raise EvalCloudError("규칙 판을 확인하지 못했어요(인터넷 연결 확인).", "offline")
        return ok

    # ---- 만들기·열기·닫기 ----
    def create(self, setup, status="draft"):
        s = clean_setup(setup)
        if status not in ("draft", "open"):
            raise _err("처음 상태는 준비 중·열림 중 하나예요.")
        cid = new_course_id()
        codes = new_codes(len(s["seats"]))
        closes = now_ms() + s["days"] * 86400_000
        meta = {"v": 1, "title": s["title"], "year": s["year"], "round": s["round"], "status": status,
                "closesAt": Ts(closes), "subjects": s["subjects"], "groups": s["groups"], "courses": s["courses"]}
        writes = [make_write(self._name(self._rel(cid)), meta, create=True)]
        writes += [make_write(self._name(self._rel(cid, c)), seat_doc(seat), create=True) for c, seat in zip(codes, s["seats"])]
        self.cloud.commit(writes)
        rec = {"id": cid, "title": s["title"], "year": s["year"], "round": s["round"], "status": status, "closes_at": closes,
               "created_at": now_ms(), "subjects": s["subjects"], "groups": s["groups"], "courses": s["courses"], "local": s["local"],
               "seats": {c: {**seat, "sel": [], "prev": [], "n": 0, "by": "", "entered": False, "updated_at": 0, "submitted_at": 0,
                             "keep": [], "can_change": True}
                         for c, seat in zip(codes, s["seats"])},
               "since": 0, "pulled_at": 0, "deleted": False, "reads": 0}
        with self._lock:
            self._save(rec)
        return self.summary(cid, with_codes=True)

    def set_status(self, cid, status, days=None):
        rec = self._load(cid)
        if rec.get("deleted"):
            raise _err("클라우드에서 지운 수강신청이에요.")
        if status not in ("open", "closed", "draft"):
            raise _err("상태는 열림·마감·준비 중 하나예요.")
        data = {"status": status}
        if status == "open" and days is not None:
            rec["closes_at"] = now_ms() + _int(days, "열어 둘 날 수", 1, 60) * 86400_000
            data["closesAt"] = Ts(rec["closes_at"])
        if status == "closed":
            rec["closes_at"] = min(rec["closes_at"], now_ms())
        self.cloud.commit([make_write(self._name(self._rel(cid)), data, merge=True)])
        rec["status"] = status
        with self._lock:
            self._save(rec)
        return self.summary(cid)

    # ---- 결과 받아 오기 ----
    def _query_changed(self, cid, since_ms):
        q = {"structuredQuery": {"from": [{"collectionId": "seats"}], "limit": MAX_SEATS}}
        if since_ms:
            q["structuredQuery"]["where"] = {"fieldFilter": {"field": {"fieldPath": "updatedAt"}, "op": "GREATER_THAN_OR_EQUAL",
                                                            "value": enc(Ts(max(0, since_ms - OVERLAP_MS)))}}
        rows = self.cloud._fs("POST", f"{self.cloud._root()}/{self._rel(cid)}:runQuery", q) or []
        return [{"id": r["document"]["name"].rsplit("/", 1)[-1], **dec_fields(r["document"].get("fields"))} for r in rows if "document" in r]

    def pull(self, cid, full=False):
        """바뀐 자리만(full 이면 전부) 받아 이 PC 파일에 합침. 받은 결과에는 이름이 없다."""
        rec = self._load(cid)
        if rec.get("deleted"):
            return self.summary(cid)
        rows = self._query_changed(cid, 0 if full else rec.get("since", 0))
        newest = rec.get("since", 0)
        changed = 0
        for s in rows:
            code = s["id"]
            if code not in rec["seats"]:
                continue
            old = rec["seats"][code]
            upd = int(s.get("updatedAt") or 0)
            newest = max(newest, upd)
            new = {**old, "sel": s.get("sel") or [], "prev": s.get("prev") or [], "n": int(s.get("n") or 0), "by": s.get("by") or "",
                   "entered": bool(s.get("uid")), "updated_at": upd, "submitted_at": int(s.get("submittedAt") or 0),
                   "keep": s.get("keep") or [], "can_change": s.get("canChange", True) is not False}
            if new != old:
                changed += 1
            rec["seats"][code] = new
        rec["since"] = newest
        rec["pulled_at"] = now_ms()
        rec["reads"] = rec.get("reads", 0) + max(1, len(rows))
        with self._lock:
            self._save(rec)
        out = self.summary(cid)
        out.update(read=len(rows), changed=changed)
        return out

    def results(self, cid):
        """교육과정 창이 이름을 붙여 차수로 가져갈 결과(학년·반·번호·고른 과목·그룹 검사)."""
        rec = self._load(cid)
        rows = []
        for code, s in sorted(rec["seats"].items(), key=lambda kv: (kv[1]["grade"], kv[1]["classroom"], kv[1]["number"])):
            bad = check_groups(rec["groups"], s["grade"], s["sel"]) if s["submitted_at"] else []
            rows.append({"code": code, "grade": s["grade"], "classroom": s["classroom"], "number": s["number"], "sel": s["sel"],
                         "prev": s["prev"], "n": s["n"], "by": s["by"], "entered": s["entered"], "submitted": bool(s["submitted_at"]),
                         "submitted_at": iso(s["submitted_at"]), "updated_at": iso(s["updated_at"]), "check": bad,
                         "keep": s.get("keep", []), "can_change": s.get("can_change", True)})
        return {**self.summary(cid), "groups": rec["groups"], "subjects": rec["subjects"], "courses": rec.get("courses") or {}, "local": rec.get("local") or {}, "rows": rows}

    def summary(self, cid, with_codes=False):
        rec = self._load(cid)
        seats = rec["seats"].values()
        out = {"id": cid, "title": rec["title"], "year": rec["year"], "round": rec["round"], "status": rec["status"],
               "closes_at": iso(rec["closes_at"]), "created_at": iso(rec["created_at"]), "pulled_at": iso(rec["pulled_at"]),
               "deleted": rec.get("deleted", False), "seats": len(rec["seats"]),
               "entered": sum(1 for s in seats if s["entered"]), "submitted": sum(1 for s in seats if s["submitted_at"]),
               "url": self.student_url(cid), "prev_id": rec.get("prev_id", ""),
               "grades": sorted({s["grade"] for s in rec["seats"].values()}), "subjects": rec["subjects"], "cancelled": rec.get("cancelled", []), "mode": rec.get("mode", "")}
        if with_codes:
            out["codes"] = [{"code": c, "grade": s["grade"], "classroom": s["classroom"], "number": s["number"],
                             "url": self.student_url(cid, c)}
                            for c, s in sorted(rec["seats"].items(), key=lambda kv: (kv[1]["grade"], kv[1]["classroom"], kv[1]["number"]))
                            if s.get("can_change", True)]
        return out

    def list_courses(self):
        return [self.summary(r["id"]) for r in sorted(self._records(), key=lambda r: -r.get("created_at", 0))]

    # ---- 한 자리 다루기 ----
    def _seat(self, rec, code):
        code = (code or "").strip().upper()
        if not CODE_RE.fullmatch(code) or code not in rec["seats"]:
            raise _err("그 코드는 이 수강신청에 없어요.")
        if rec.get("deleted"):
            raise _err("클라우드에서 지운 수강신청이에요.")
        return code

    def release(self, cid, code):
        """다른 기기로 풀기: 자리 주인(기기)만 비움. 고른 과목은 그대로."""
        rec = self._load(cid)
        code = self._seat(rec, code)
        self.cloud.commit([make_write(self._name(self._rel(cid, code)), {"uid": "", "updatedAt": SERVER}, merge=True)])
        rec["seats"][code]["entered"] = False
        with self._lock:
            self._save(rec)
        return {"ok": True}

    def reissue(self, cid, code):
        """코드 다시 주기: 새 코드 자리에 고른 과목을 옮기고 옛 자리는 지움."""
        rec = self._load(cid)
        code = self._seat(rec, code)
        self.pull(cid)
        rec = self._load(cid)
        old = rec["seats"][code]
        new = new_codes(1, rec["seats"].keys())[0]
        doc = seat_doc(old, old["sel"], old.get("keep", []), old.get("can_change", True), old["submitted_at"])
        doc.update(prev=old["prev"], n=old["n"], by=old["by"])
        self.cloud.commit([make_write(self._name(self._rel(cid, new)), doc, create=True),
                           {"delete": self._name(self._rel(cid, code))}])
        rec["seats"][new] = {**old, "entered": False}
        del rec["seats"][code]
        with self._lock:
            self._save(rec)
        s = rec["seats"][new]
        return {"code": new, "grade": s["grade"], "classroom": s["classroom"], "number": s["number"], "url": self.student_url(cid, new)}

    def teacher_select(self, cid, code, sel):
        """교사가 대신 고르기(바꾼 사람 = 교사로 남김)."""
        rec = self._load(cid)
        code = self._seat(rec, code)
        s = rec["seats"][code]
        if not isinstance(sel, list) or len(sel) > MAX_SEL or len(set(sel)) != len(sel) or any(c not in rec["subjects"][s["grade"]] for c in sel):
            raise _err(f"{s['grade']}학년 과목 목록 안에서, 겹치지 않게 {MAX_SEL}개까지 골라 주세요.")
        self.pull(cid)
        rec = self._load(cid)
        s = rec["seats"][code]
        data = {"sel": list(sel), "prev": s["sel"], "n": s["n"] + 1, "by": "teacher", "updatedAt": SERVER}
        if not s["submitted_at"]:
            data["submittedAt"] = SERVER
        self.cloud.commit([make_write(self._name(self._rel(cid, code)), data, merge=True)])
        return self.pull(cid)

    # ---- 다음 차수 ----
    def next_round(self, cid, cancelled, days=7, mode="affected"):
        """폐강 과목(cancelled)을 고른 학생(과 아직 안 낸 학생)만 다시 고르는 새 신청. 폐강 안 된 과목은 keep 으로 잠겨 못 바꿈(규칙 hasAll).
        cancelled 는 학년별 {"2": [과목]} 또는 과목 목록(모든 학년에서 뺌). 이 신청의 과목 목록에 없는 것(다른 학년·앞 차수에서 이미 뺀 과목)은 뺀다.
        새 코드는 바꿀 수 있는 학생 것만 돌려줌(그 쪽지만 인쇄).
        mode="all"(전체 학생 재선택): 모두 다시 고름 — 폐강 안 된 과목은 미리 골라 두되 잠그지 않음."""
        if mode not in ("affected", "all"):
            raise _err("다시 고를 학생은 '폐강 과목 고른 학생만' 또는 '전체' 중 하나예요.")
        self.pull(cid, full=True)
        rec = self._load(cid)
        asked = cancelled if isinstance(cancelled, dict) else {g: cancelled or [] for g in rec["subjects"]}
        gone = {g: {c for c in cs if c in (asked.get(g) or [])} for g, cs in rec["subjects"].items()}
        if not any(gone.values()):
            raise _err("이 신청의 과목 가운데 폐강으로 정한 것이 없어요. 4단계 집계에서 폐강할 과목을 먼저 정해 주세요.")
        if any(not set(cs) - gone[g] for g, cs in rec["subjects"].items()):
            raise _err("한 학년의 과목이 모두 폐강이라 다시 고를 과목이 없어요. 4단계 집계를 확인해 주세요.")
        title = next_title(rec["title"], rec["round"] + 1)
        subjects = {g: [c for c in cs if c not in gone[g]] for g, cs in rec["subjects"].items()}
        groups = [{**g, "courses": [c for c in g["courses"] if c not in gone[g["grade"]]]} for g in rec["groups"]]
        groups = [{**g, "count": min(g["count"], len(g["courses"]))} for g in groups if g["courses"]]
        courses = {g: [c for c in cs if c["subject"] not in gone.get(g, ())] for g, cs in (rec.get("courses") or {}).items()}
        nid = new_course_id()
        seats = sorted(rec["seats"].values(), key=lambda s: (s["grade"], s["classroom"], s["number"]))
        codes = new_codes(len(seats))
        closes = now_ms() + _int(days, "열어 둘 날 수", 1, 60) * 86400_000
        meta = {"v": 1, "title": title, "year": rec["year"], "round": rec["round"] + 1, "status": "open",
                "closesAt": Ts(closes), "subjects": subjects, "groups": groups, "courses": courses}
        writes = [make_write(self._name(self._rel(nid)), meta, create=True)]
        new_seats = {}
        for code, s in zip(codes, seats):
            kept = [c for c in s["sel"] if c not in gone[s["grade"]]]
            can = mode == "all" or len(kept) < len(s["sel"]) or not s["submitted_at"]   # 폐강 과목을 골랐거나 아직 안 낸 학생만
            keep = [] if mode == "all" else kept
            writes.append(make_write(self._name(self._rel(nid, code)), seat_doc(s, kept, keep, can, 0 if can else s["submitted_at"]), create=True))
            new_seats[code] = {"grade": s["grade"], "classroom": s["classroom"], "number": s["number"], "sel": kept, "prev": [], "n": 0,
                               "by": "", "entered": False, "updated_at": 0, "submitted_at": 0 if can else s["submitted_at"],
                               "keep": keep, "can_change": can}
        self.cloud.commit(writes)
        nrec = {"id": nid, "title": title, "year": rec["year"], "round": rec["round"] + 1, "status": "open", "closes_at": closes,
                "created_at": now_ms(), "subjects": subjects, "groups": groups, "courses": courses, "local": rec.get("local") or {}, "seats": new_seats, "since": 0, "pulled_at": 0,
                "deleted": False, "reads": 0, "prev_id": cid, "cancelled": sorted(set().union(*gone.values())), "mode": mode}
        with self._lock:
            self._save(nrec)
        return self.summary(nid, with_codes=True)

    # ---- 지우기 ----
    def delete_cloud(self, cid):
        """결과 원본을 PC 파일에 먼저 남긴 뒤(전부 다시 받음) 클라우드 자리·신청을 지운다. PC 파일은 그대로."""
        rec = self._load(cid)
        if rec.get("deleted"):
            return {"deleted": 0}
        self.pull(cid, full=True)              # 파일에 최신 결과를 남김(실패하면 여기서 멈추고 아무것도 안 지움)
        rec = self._load(cid)
        names = [self._name(self._rel(cid, s["id"])) for s in self.cloud.list(self._rel(cid) + "/seats")]
        names.append(self._name(self._rel(cid)))
        self.cloud.commit([{"delete": n} for n in names])
        rec["deleted"] = True
        rec["deleted_at"] = now_ms()
        rec["status"] = "closed"
        with self._lock:
            self._save(rec)
        return {"deleted": len(names)}

    def purge_old(self, days=PURGE_DAYS):
        """마감 days 일 뒤에도 클라우드에 남은 수강신청을 지움(결과는 파일에 먼저). → 지운 수강신청 수"""
        cutoff = now_ms() - days * 86400_000
        n = 0
        for r in self._records():
            if not r.get("deleted") and r.get("closes_at", 0) < cutoff:
                self.delete_cloud(r["id"])
                n += 1
        return n

    def usage_estimate(self, cid):
        """오늘 쓴 양 '추정'(학생 기기 몫은 바꾼 횟수로 어림, 진짜 수는 Firebase 콘솔). 설계 '하루 무료 한도'."""
        rec = self._load(cid)
        changes = sum(s["n"] for s in rec["seats"].values())
        entered = sum(1 for s in rec["seats"].values() if s["entered"])
        return {"reads": entered * 4 + changes * 2 + rec.get("reads", 0), "writes": len(rec["seats"]) + entered + changes,
                "note": "추정이에요. 진짜 수는 Firebase 콘솔 → 사용량에서 볼 수 있어요."}
