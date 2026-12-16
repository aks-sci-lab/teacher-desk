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
    """이 PC 의 명렬 줄 [{g, ban, no, name}] — 채점 앱 학년 명렬 먼저, 없는 반은 우리 반 명단."""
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
    if 1 <= g <= 3 and ban and not any(r["g"] == g and r["ban"] == ban for r in out):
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
