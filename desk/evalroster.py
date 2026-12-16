"""평가·설문 반 이름 한 양식('1-1')과 데스크 명렬로 반 채우기 (2026-12-16 선생님 "양식이 안맞는거 같아", "명렬이 있는데 왜 명렬은 참고 안해?").

- 반 이름: 브리핑·나이스·시행 날짜가 쓰는 evalrun.norm_class 모양 하나로('1학년 1반'·'1-1'·'101' → '1-1').
  같은 반이 두 번 생기지 않게 더하기·이름 바꾸기에서 맞추고, 이미 겹친 반은 tidy 로 정리(답이 없으면 저절로 지움).
- 명렬: 이 PC 에 있는 것만 씀 — 채점 앱에 올린 학년 명렬(exam_kv 'ROSTER', 학번·반·번호·이름)과 데스크 우리 반 명단.
  이름은 이 PC 의 eval_seat.label 에만 붙고 클라우드에는 올라가지 않음(evalseats.set_roster).
"""

import json
import re

from . import evalrun

ROSTER_WHERE = "dbn = 'essay-grader' AND store = 'k' AND key = 'ROSTER' AND kind = 'json'"


def norm(name):
    """반 이름 하나를 한 양식으로('1학년 3반' → '1-3'). 선택 과목 반(물리A)·학년 모르는 '3반' 은 그대로."""
    return evalrun.norm_class(name) or re.sub(r"\s+", " ", str(name or "")).strip()


def _digits(v):
    try:
        return int(re.sub(r"\D", "", str(v or "")) or 0)
    except ValueError:
        return 0


def desk_rows(db, config):
    """이 PC 의 명렬 줄 [{g, ban, no, name}] — 학교 전체 명렬(채점 앱 학년 명렬과 같은 자리) 하나.
    그 학년 명렬을 아직 안 올렸으면 우리 반 명단으로 대신함."""
    out, seen = [], set()
    try:
        row = db.one(f"SELECT value FROM exam_kv WHERE {ROSTER_WHERE}")
        data = json.loads(row["value"] or "[]") if row else []
    except Exception:   # 옛 DB 에 표가 없거나 글이 깨졌으면 우리 반 명단만
        data = []
    for r in data if isinstance(data, list) else []:
        if not isinstance(r, dict) or not str(r.get("name") or "").strip():
            continue
        g, ban, no = _digits(r.get("g")), _digits(r.get("ban")), _digits(r.get("no"))
        sid = str(r.get("id") or "")
        if len(sid) == 5 and sid.isdigit():   # 학번 5자리(학년·반 2·번호 2)만 있는 줄
            g, ban, no = g or int(sid[0]), ban or int(sid[1:3]), no or int(sid[3:])
        if g and ban and (g, ban, no) not in seen:
            seen.add((g, ban, no))
            out.append({"g": g, "ban": ban, "no": no or None, "name": str(r["name"]).strip()[:30]})
    g, ban = _digits(config.get("grade")), _digits(config.get("class_no"))
    if 1 <= g <= 3 and ban and not any(r["g"] == g for r in out):   # 그 학년 전체 명렬을 올렸으면 그것 하나만
        out += [{"g": g, "ban": ban, "no": r["number"], "name": r["name"]}
                for r in db.query("SELECT number, name FROM students ORDER BY number") if str(r["name"] or "").strip()]
    return out


def for_class(db, config, name):
    """반 이름('1-3')에 맞는 명렬 [{no, name}] (번호 차례). 이 PC 에 없으면 []."""
    m = re.fullmatch(r"([1-3])-(\d{1,2})", norm(name))
    if not m:
        return []
    g, ban = int(m.group(1)), int(m.group(2))
    rows = [r for r in desk_rows(db, config) if r["g"] == g and r["ban"] == ban]
    rows.sort(key=lambda r: (r["no"] is None, r["no"] or 0))
    return [{"no": r["no"], "name": r["name"]} for r in rows]


def plan_tidy(classes, labels):
    """겹친 반 정리 계획. classes = selfeval.classes 결과, labels = {eval_id: 명렬 짝 수}.
    → {"rename": [(eval_id, 새 이름)], "drop": [eval_id(아무도 안 쓴 겹친 반)], "left": [겹치지만 답이 있어 둔 반 이름]}"""
    used = lambda c: c["status"] == "open" or c["entered"] or c["submitted"]   # noqa: E731
    groups = {}
    for i, c in enumerate(classes):
        if c["name"]:
            groups.setdefault(norm(c["name"]), []).append((i, c))
    rename, drop, left = [], [], []
    for key, grp in groups.items():
        # 남길 반: 학생이 쓴 반 → 명렬이 있는 반 → 지금 보는 반 → 먼저 만든 반
        keep = sorted(grp, key=lambda ic: (not used(ic[1]), -labels.get(ic[1]["eval_id"], 0), not ic[1]["current"], ic[0]))
        for _, c in keep[1:]:
            if used(c):
                left.append(key)
            else:
                drop.append(c["eval_id"])
        for _, c in keep:
            if c["eval_id"] not in drop and c["name"] != key:
                rename.append((c["eval_id"], key))
    return {"rename": rename, "drop": drop, "left": sorted(set(left))}


# ---------------------------------------------------------------- 전체 명렬 한 곳(2026-12-16 선생님 "반별 명렬으로 올리는게 아니라 전체 명렬에서 읽어 오는것으로")
# 전체 명렬 = 채점 앱의 학년 명렬(exam_kv 'ROSTER'). 평가 진행 화면에서 한 번 올리면 채점 앱도 같이 씀(학년 단위로 바꿈).
_HEAD = {"이름", "성명", "학생", "학번", "학년", "반", "번호", "번", "학생명"}
_NAME = re.compile(r"[가-힣A-Za-z][가-힣A-Za-z ]{0,19}")


def parse_whole(rows, grade=None):
    """표(줄마다 칸 목록) → [{id, g, ban, no, name}]. 한 줄에 '학번(5자리) 이름' 또는 '학년 반 번호 이름'
    또는 '반 번호 이름'(학년은 grade). 머리 줄·빈 줄은 건너뜀."""
    out, seen = [], set()
    for row in rows:
        cells = [re.sub(r"\s+", " ", str(c if c is not None else "")).strip() for c in row]
        cells = [c[:-2] if re.fullmatch(r"\d+\.0", c) else c for c in cells]   # 엑셀 숫자 1.0
        name = next((c for c in cells if _NAME.fullmatch(c) and c not in _HEAD), "")
        if not name:
            continue
        nums = [int(c) for c in cells if re.fullmatch(r"\d{1,5}", c)]
        sid = next((n for n in nums if 10101 <= n <= 39999), None)
        if sid:
            g, ban, no = sid // 10000, sid // 100 % 100, sid % 100
        elif len(nums) >= 3:
            g, ban, no = nums[:3]
        elif len(nums) == 2 and grade:
            g, (ban, no) = int(grade), nums
        else:
            continue
        if not (1 <= g <= 3 and 1 <= ban <= 99 and 1 <= no <= 99) or (g, ban, no) in seen:
            continue
        seen.add((g, ban, no))
        out.append({"id": f"{g}{ban:02d}{no:02d}", "g": g, "ban": ban, "no": no, "name": name[:30]})
    return out


def text_rows(text):
    """붙여 넣은 글 → 줄마다 칸(탭·쉼표·두 칸 이상 빈칸, 없으면 빈칸 하나)."""
    out = []
    for line in str(text or "").splitlines():
        parts = re.split(r"\t|,|\s{2,}", line.strip())
        out.append(parts if len(parts) > 1 else line.split())
    return out


def save_whole(db, data_dir, rows):
    """올린 학년만 바꾸고 다른 학년은 그대로 둠(채점 앱과 같은 규칙). → 저장한 학년 목록"""
    from . import examstore
    grades = sorted({r["g"] for r in rows})
    try:
        row = db.one(f"SELECT value FROM exam_kv WHERE {ROSTER_WHERE}")
        old = json.loads(row["value"] or "[]") if row else []
    except Exception:
        old = []
    keep = [r for r in old if isinstance(r, dict) and _digits(r.get("g")) not in grades] if isinstance(old, list) else []
    merged = sorted(keep + rows, key=lambda r: (_digits(r.get("g")), _digits(r.get("ban")), _digits(r.get("no"))))
    examstore.apply(db, data_dir, "essay-grader", "k", [{"op": "put", "key": "ROSTER", "value": merged}])
    return grades


def summary(db, config):
    """전체 명렬에 있는 학년·반·학생 수 → {total, grades: {'1': {students, classes}}}"""
    g = {}
    for r in desk_rows(db, config):
        x = g.setdefault(str(r["g"]), {"students": 0, "classes": set()})
        x["students"] += 1
        x["classes"].add(r["ban"])
    return {"total": sum(x["students"] for x in g.values()),
            "grades": {k: {"students": v["students"], "classes": len(v["classes"])} for k, v in sorted(g.items())}}


def migrate(db, config, data_dir):
    """처음 한 번: 데스크 우리 반 명단을 전체 명렬로 옮김(그 반이 전체 명렬에 아직 없을 때만). 채점 앱 학년 명렬은 이미 같은 자리.
    → 옮긴 학생 수"""
    if db.get_meta("roster_whole_migrated"):
        return 0
    g, ban = _digits(config.get("grade")), _digits(config.get("class_no"))
    moved = 0
    try:
        row = db.one(f"SELECT value FROM exam_kv WHERE {ROSTER_WHERE}")
        old = json.loads(row["value"] or "[]") if row else []
    except Exception:
        old = []
    have = any(isinstance(r, dict) and _digits(r.get("g")) == g and _digits(r.get("ban")) == ban for r in old or [])
    if 1 <= g <= 3 and ban and not have:
        rows = [{"id": f"{g}{ban:02d}{int(r['number']):02d}", "g": g, "ban": ban, "no": int(r["number"]), "name": str(r["name"]).strip()[:30]}
                for r in db.query("SELECT number, name FROM students ORDER BY number")
                if str(r["name"] or "").strip() and 1 <= int(r["number"] or 0) <= 99]
        if rows:
            from . import examstore
            merged = [r for r in (old if isinstance(old, list) else []) if isinstance(r, dict)] + rows
            examstore.apply(db, data_dir, "essay-grader", "k", [{"op": "put", "key": "ROSTER", "value": merged}])
            moved = len(rows)
    db.set_meta("roster_whole_migrated", "1")
    return moved
