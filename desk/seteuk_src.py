"""세특 한 번에 쓰기의 '더한 자료' (2026-12-16, desk/seteuk.py 가 근거로 읽음, 표 eval_seteuk_src).

1. 자기 평가서 웹앱(pass/self, 평가용 Firebase 의 selfs): 데스크 '평가 클라우드'와 같은 선생님 계정이라 데스크가 바로 불러옴.
   학생 문서(selfs/{서식}/subs) 하나 = 반·번호·이름·두 영역(ar1·ar2)·글 9칸(a12~a15·a22~a25·소감 a0).
   칸 이름은 pass/self/js/core.js 의 ITEMS·FEEL 과 같아야 함(저장 모양의 일부라 바뀌지 않음).
2. 표 파일(엑셀 .xlsx·CSV): 한 줄 = 한 학생. 학번(10315) 또는 반·번호 칸으로 학생을 찾고, 이름·시각 같은 칸을 뺀 나머지 칸을
   '칸 이름: 글'로 근거에 씀. 같은 학생 줄이 여럿이면(자기 평가서 웹앱 '엑셀로 내려받기'는 영역마다 한 줄) 합침.
글은 이 PC desk.db 에만. 클라우드에서는 읽기만 하고 지우거나 고치지 않음.
"""

import csv
import io
import json
import re
from datetime import datetime

from . import evalplan, evalrun, xlsx
from .seteuk_who import name_key

MAX_ROWS = 2000
MAX_BYTES = 5_000_000
SELF_ITEMS = ((2, "새로 알게 된 내용"), (3, "발전시킨 나의 능력"), (4, "협업 경험"), (5, "의미 있었던 경험"))
SELF_FEEL = ("a0", "한 학기 수업 소감")
# 근거로 쓰지 않는 칸(학생 찾기·시각·기록용)
SKIP_HEAD = re.compile(r"^(학번|반|번호|이름|성명|학년|타임스탬프|timestamp|제출 ?시각|이메일|email|다 ?냄|마지막 ?저장|"
                       r"같은 번호로 쓴 횟수|붙여넣기 ?막힘)$", re.I)


class SrcError(Exception):
    pass


def _now():
    return datetime.now().isoformat(timespec="seconds")


def _merge(rows):
    """같은 (반, 번호, 이름) 줄을 합치고, 같은 '칸: 글'은 한 번만. 이름이 다르면 따로 둠(누구 글인지는 seteuk_who 가 봄)."""
    out = {}
    for r in rows:
        k = (r["cls"], r["no"], name_key(r.get("name")))
        o = out.setdefault(k, {"cls": r["cls"], "no": r["no"], "name": r.get("name") or "", "lines": []})
        o["name"] = o["name"] or r.get("name") or ""
        for ln in r["lines"]:
            if ln not in o["lines"]:
                o["lines"].append(ln)
    return [o for o in out.values() if o["lines"]]


def _store(db, sid, year, term, kind, ref, title, rows):
    if not rows:
        raise SrcError("학생 줄을 하나도 찾지 못했어요. 학번 칸(10315)이나 반·번호 칸이 있는지 봐 주세요.")
    evalplan.get_subject(db, sid)
    data = json.dumps(rows, ensure_ascii=False)
    old = db.one("SELECT id FROM eval_seteuk_src WHERE subject_id = ? AND year = ? AND term = ? AND kind = ? AND ref = ?",
                 (sid, year, term, kind, ref))
    if old:
        db.execute("UPDATE eval_seteuk_src SET title = ?, rows = ?, updated_at = ? WHERE id = ?", (title, data, _now(), old["id"]))
        return old["id"]
    return db.execute("INSERT INTO eval_seteuk_src (subject_id, year, term, kind, ref, title, rows, updated_at) "
                      "VALUES (?,?,?,?,?,?,?,?)", (sid, year, term, kind, ref, title, data, _now()))


def delete(db, sid, src_id):
    r = db.one("SELECT id FROM eval_seteuk_src WHERE id = ? AND subject_id = ?", (src_id, sid))
    if not r:
        raise SrcError("없는 자료예요.")
    db.execute("DELETE FROM eval_seteuk_src WHERE id = ?", (src_id,))


# ---------------------------------------------------------------- 표 파일
def _cell(v):
    if isinstance(v, float):
        return f"{v:g}"
    return str(v if v is not None else "").strip()


def _table(name, data):
    low = name.lower()
    if low.endswith(".xlsx"):
        try:
            sheets = xlsx.read(data)
        except (xlsx.XlsxError, ValueError, KeyError) as e:
            raise SrcError(f"엑셀 파일을 읽지 못했어요: {e}") from e
        if not sheets:
            raise SrcError("엑셀 파일에 시트가 없어요.")
        return [[_cell(v) for v in r] for r in sheets[0]["rows"]]
    if low.endswith(".csv") or low.endswith(".txt"):
        for enc in ("utf-8-sig", "cp949"):
            try:
                text = data.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        else:
            raise SrcError("CSV 글자를 읽지 못했어요(UTF-8·CP949 가 아님).")
        # 우리가 내보낸 CSV 는 수식 막기로 = + - @ 앞에 ' 를 붙임(web/js/csv.js) → 읽을 때 뗌
        return [[re.sub(r"^'(?=\s*[=+\-@])", "", c.strip()) for c in r] for r in csv.reader(io.StringIO(text))]
    raise SrcError("엑셀(.xlsx)이나 CSV 파일만 넣을 수 있어요. 예전 엑셀(.xls)은 .xlsx 로 다시 저장해 주세요.")


def parse_table(name, data, grade=None):
    """표 → [{cls, no, name, lines: [[칸 이름, 글]]}] (같은 학생 줄은 합침)."""
    if len(data) > MAX_BYTES:
        raise SrcError("파일이 너무 커요(5MB 까지).")
    rows = [r for r in _table(name, data) if any(c for c in r)][:MAX_ROWS + 1]
    hi = next((i for i, r in enumerate(rows[:10]) if any(re.fullmatch(r"학번|번호|반", c) for c in r)), None)
    if hi is None:
        raise SrcError("첫 줄들에서 '학번'이나 '반'·'번호' 칸을 찾지 못했어요.")
    head = rows[hi]
    col = lambda pat: next((j for j, h in enumerate(head) if re.fullmatch(pat, h)), -1)   # noqa: E731
    c_sid, c_cls, c_no, c_name = col(r"학번"), col(r"반|학급"), col(r"번호|번"), col(r"이름|성명")
    out = []
    for r in rows[hi + 1:]:
        r = r + [""] * (len(head) - len(r))
        cls, no = "", 0
        sid = re.sub(r"\D", "", r[c_sid]) if c_sid >= 0 else ""
        if re.fullmatch(r"[1-3]\d{4}", sid):
            cls, no = f"{sid[0]}-{int(sid[1:3])}", int(sid[3:])
        if c_cls >= 0 and r[c_cls]:
            cls = evalrun.norm_class(r[c_cls], grade) or cls
        if c_no >= 0 and re.sub(r"\D", "", r[c_no]):
            no = int(re.sub(r"\D", "", r[c_no])[-2:])
        if not cls or not no:
            continue
        lines = [[h, r[j]] for j, h in enumerate(head) if h and j not in (c_sid, c_cls, c_no, c_name)
                 and not SKIP_HEAD.fullmatch(h.strip()) and str(r[j]).strip()]
        out.append({"cls": cls, "no": no, "name": r[c_name] if c_name >= 0 else "", "lines": lines})
    return _merge(out)


def add_file(db, sid, year, term, name, data):
    sub = evalplan.get_subject(db, sid)
    name = str(name or "표").strip()[:120]
    rows = parse_table(name, data, evalrun.grade_of(sub["grade"]))
    title = re.sub(r"\.(xlsx|csv|txt)$", "", name, flags=re.I)
    return _store(db, sid, int(year), int(term), "file", name, title, rows), len(rows)


# ---------------------------------------------------------------- 자기 평가서 웹앱
def self_rows(subs, grade=None):
    """selfs/{서식}/subs 문서들 → 근거 줄. 같은 반·번호·이름 문서가 여럿이면 다 낸 것·글이 많은 것 하나(이름이 다르면 따로)."""
    best = {}
    for s in subs:
        cls = evalrun.norm_class(s.get("cls"), grade)
        try:
            no = int(s.get("no") or 0)
        except (TypeError, ValueError):
            no = 0
        a = s.get("a") if isinstance(s.get("a"), dict) else {}
        lines = []
        for i in (1, 2):
            ar = str(s.get(f"ar{i}") or "").strip()
            for k, nm in SELF_ITEMS:
                t = str(a.get(f"a{i}{k}") or "").strip()
                if t:
                    lines.append([f"{ar} · {nm}" if ar else nm, t])
        feel = str(a.get(SELF_FEEL[0]) or "").strip()
        if feel:
            lines.append([SELF_FEEL[1], feel])
        if not cls or not no or not lines:
            continue
        score = (1 if s.get("fin") else 0, sum(len(t) for _, t in lines))
        k = (cls, no, name_key(s.get("name")))
        if k not in best or score > best[k][0]:
            best[k] = (score, {"cls": cls, "no": no, "name": str(s.get("name") or ""), "lines": lines})
    return [v for _, v in best.values()]


def self_forms(cloud):
    """선생님 계정의 자기 평가서 서식 목록(새것 먼저)."""
    if not cloud.connected():
        raise SrcError("평가 클라우드에 아직 연결하지 않았어요. ⚙ 설정 → 학생 태블릿 평가에서 연결해 주세요.")
    forms = cloud.list("selfs")
    out = [{"id": f["id"], "title": str(f.get("title") or "자기 평가서"), "classes": f.get("classes") or [],
            "status": f.get("status") or "", "at": str(f.get("createdAt") or "")} for f in forms]
    return sorted(out, key=lambda f: f["at"], reverse=True)


def add_selfweb(db, cloud, sid, year, term, fid):
    if not re.fullmatch(r"[A-Za-z0-9]{8,40}", str(fid or "")):
        raise SrcError("자기 평가서 번호가 맞지 않아요.")
    sub = evalplan.get_subject(db, sid)
    if not cloud.connected():
        raise SrcError("평가 클라우드에 아직 연결하지 않았어요. ⚙ 설정 → 학생 태블릿 평가에서 연결해 주세요.")
    form = cloud.get(f"selfs/{fid}")
    if not form:
        raise SrcError("그 자기 평가서를 클라우드에서 찾지 못했어요.")
    rows = self_rows(cloud.list(f"selfs/{fid}/subs"), evalrun.grade_of(sub["grade"]))
    return _store(db, sid, int(year), int(term), "selfweb", fid, str(form.get("title") or "자기 평가서"), rows), len(rows)


def refresh(db, cloud, sid, src_id):
    """불러온 자기 평가서 다시 불러오기(새로 낸 학생·고친 글)."""
    r = db.one("SELECT * FROM eval_seteuk_src WHERE id = ? AND subject_id = ?", (src_id, sid))
    if not r:
        raise SrcError("없는 자료예요.")
    if r["kind"] != "selfweb":
        raise SrcError("표 파일은 파일을 다시 넣어 주세요(같은 이름이면 바뀜).")
    return add_selfweb(db, cloud, sid, r["year"], r["term"], r["ref"])
