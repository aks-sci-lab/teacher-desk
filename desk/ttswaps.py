"""시간표를 새로 불러올 때 적어 둔 수업 교체를 새 시간표로 옮기기 (2026-12-24).

예전에는 시간표 엑셀을 다시 올리면 교체 기록과 달력의 교체 일정을 말없이 모두 지웠습니다. 이제 **아무것도 지우지 않습니다**.
- 바꾼 수업이 새 시간표에도 원래 자리에 있고 옮겨 갈 칸이 비어 있으면: 선생님·수업 번호만 새 시간표 것으로 바꿔 그대로 씀
- 안 맞으면: 기록과 달력 일정은 남기고 'off' 에 까닭을 적음(`timetable.week_state` 가 시간표에 넣지 않음).
  앞으로의 교체면 화면이 목록을 보여 주고 지울지 고르게 함. 맞는 시간표를 다시 올리면 되살아남

선생님·수업 번호는 엑셀을 읽을 때마다 새로 매기므로 이름과 원래 자리(base)·반·과목으로 찾습니다.
시간표 엑셀 불러오기(api/timetable.py)와 학교 공통 설정 불러오기(schoolshare.py)가 함께 씁니다.
"""

import json
import re
from datetime import date

from . import timetable


def bases(tt):
    """수업 번호 → 엑셀에 적힌 원래 자리('요일-교시')."""
    return {l["id"]: key for t in (tt or {}).get("teachers") or [] for key, l in t["lessons"].items()}


def _same(a, b):
    squash = lambda v: re.sub(r"\s+", "", str(v or ""))
    return squash(a) == squash(b)


def _fit(tt, sw, before):
    """교체 하나를 새 시간표 번호로. (옮긴 moves, 안 맞는 까닭) — before: 앞서 맞은 교체들(이어서 바꾼 것 확인용)."""
    slots = {s["key"] for s in tt["slots"]}
    moves = []
    for m in sw["moves"]:
        what = f"{m['cls']} {m['subj']}".strip()
        same = [t for t in tt["teachers"] if _same(t["name"], m["name"])]
        if not same:
            return None, f"새 시간표에 {m['name']} 선생님이 없어요"
        base = m.get("base")
        hit = next((t for t in same if base in t["lessons"] and _same(t["lessons"][base]["cls"], m["cls"])
                    and _same(t["lessons"][base]["subj"], m["subj"])), None)
        if not hit:
            where = timetable.slot_label({"days": timetable.DAYNAMES}, base) if base else "원래 자리"
            return None, f"새 시간표에는 {m['name']} 선생님의 {where} {what} 수업이 없어요"
        if m["from"] not in slots or m["to"] not in slots:
            return None, "새 시간표에 그 교시가 없어요"
        moves.append({**m, "tid": hit["id"], "lesson": hit["lessons"][base]["id"]})
    cur = timetable.week_state(tt, timetable.monday(date.fromisoformat(moves[0]["from_date"])), before)
    for m in moves:
        if (cur[m["tid"]].get(m["from"]) or {}).get("id") != m["lesson"]:
            return None, "먼저 한 다른 교체와 이어지지 않아요"
    for m in moves:
        cur[m["tid"]].pop(m["from"])
    for m in moves:
        busy = cur[m["tid"]].get(m["to"])
        if busy:
            return None, f"{m['name']} 선생님은 새 시간표에서 {m['to_label']}에 {busy['cls']} {busy['subj']} 수업이 있어요"
        cur[m["tid"]][m["to"]] = {"cls": m["cls"], "subj": m["subj"]}
    return moves, ""


def carry(old, new, swaps, today=None):
    """옛 시간표의 교체 기록 → 새 시간표에 맞춘 기록(수는 그대로)과 앞으로의 교체 요약 {kept, off: [...]}."""
    today = (today or date.today()).isoformat()
    base = bases(old)
    out, fit, kept, off = [], [], 0, []
    for sw in swaps:
        # 이미 안 맞던 기록의 번호는 더 옛 시간표 것이라 적어 둔 원래 자리(base)만 믿음
        moves = [{**m, "base": m.get("base") or (None if sw.get("off") else base.get(m["lesson"]))} for m in sw["moves"]]
        sw = {**{k: v for k, v in sw.items() if k != "off"}, "moves": moves}
        ahead = any(max(m["from_date"], m["to_date"]) >= today for m in moves)
        new_moves, why = _fit(new, sw, fit)
        if new_moves:
            sw["moves"] = new_moves
            fit.append(sw)
            kept += ahead
        else:
            sw["off"] = why
            if ahead:
                m = moves[0]
                off.append({"id": sw["id"], "from": m["from_label"], "to": m["to_label"], "what": f"{m['cls']} {m['subj']}".strip(),
                            "names": list(dict.fromkeys(x["name"] for x in moves)), "why": why})
        out.append(sw)
    return out, {"kept": kept, "off": off}


def _find_me(old, me, tt, name):
    """'나': 시간표에서 직접 고른 선생님이 새 시간표에도 있으면 그대로, 없으면 설정의 담임 이름으로."""
    teachers = (old or {}).get("teachers") or []
    if isinstance(me, int) and 0 <= me < len(teachers):
        mine = teachers[me]
        same = [t for t in tt["teachers"] if _same(t["name"], mine["name"])]
        if same:
            return next((t["id"] for t in same if _same(t.get("dept"), mine.get("dept"))), same[0]["id"])
    return timetable.find_teacher(tt, name)


def replace(db, config, tt):
    """새 시간표 저장 + 교체 기록 옮기기 + '나' 찾기. 돌려주는 값: 앞으로의 교체 요약(carry)."""
    old = db.get_meta("timetable")
    swaps, check = carry(old, tt, db.get_meta("timetable_swaps") or [])
    values = {"timetable": tt, "timetable_swaps": swaps,
              "timetable_me": _find_me(old, db.get_meta("timetable_me"), tt, config["teacher_name"])}
    with db.lock, db.conn:   # 셋을 한꺼번에: 중간에 꺼져도 새 번호와 옛 시간표가 섞이지 않게
        for key, value in values.items():
            db.conn.execute("INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                            (key, json.dumps(value, ensure_ascii=False)))
    return check
