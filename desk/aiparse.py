"""AI 요약 글(ai.py 가 받은 답) 읽기: 줄 나누기·날짜 해 붙이기·자료 분류와 일정 후보 맞추기. ai.py 가 이름을 그대로 다시 내보냄."""

import re
from datetime import date

from . import extract

# ---------------------------------------------------------------- 요약으로 분류하기
# 요약 줄 '- 10/30(금) · 할 일 [3, 7]' 을 읽어, 그 자료(메시지·공문)의 분류와 일정 후보를 고침.
# AI 에게 따로 묻지 않으므로 시간이 더 들지 않음. 달력에 넣은(체크한) 항목은 건드리지 않음.
P_HEAD = re.compile(r"^#{1,4}\s*(.+)")
P_ROW = re.compile(r"^[-*•·]\s*(.+)$")
P_REFS = re.compile(r"\[(\d+(?:\s*[,，]\s*\d+)*)\]")
P_MD = re.compile(r"(\d{1,2})\s*[/.월]\s*(\d{1,2})")


def parse_summary(text):
    """요약 글 → [(칸, 날짜 글, 내용, [자료 번호])]. 칸: todo / event / note."""
    rows, kind = [], None
    for raw in text.splitlines():
        line = raw.replace("**", "").strip()
        head = P_HEAD.match(line)
        if head:
            h = head.group(1)
            kind = "todo" if re.search(r"할\s*일|마감", h) else "event" if re.search(r"행사|회의|일정", h) else "note"
            continue
        m = P_ROW.match(line)
        if not m or not kind:
            continue
        body = m.group(1)
        refs = [int(n) for g in P_REFS.findall(body) for n in re.split(r"[,，]", g)]
        body = P_REFS.sub("", body).strip()
        when, _, what = body.partition(" · ")
        if not what:
            when, what = "", body
        if re.fullmatch(r"(해당\s*(?:사항)?\s*)?없음\.?", what):   # '- 없음' 은 줄이 아님 (12-28 점검 TG2: 할 일 한 건으로 셌음)
            continue
        rows.append((kind, when.strip(), what.strip(), refs))
    return rows


def md_date(month, day, today, ahead=None):
    """'월/일'만 적힌 날짜에 해를 붙임 (AI 요약 줄·텔레그램 할 일이 같이 씀). 올해 날짜가 180일 넘게 지났으면 다음 해
    (12월에 받은 '1/5'), ahead 일보다 멀면 지난해. 그 해에 없는 날(13월, 평년의 2월 29일)은 None — 날짜를 지어내지
    않는다. 전에는 2월 29일의 해를 바꿔 붙이다 오류(ValueError)가 나 그 글의 처리가 통째로 멈췄음."""
    def on(year):
        try:
            return date(year, month, day)
        except ValueError:
            return None
    near = on(today.year) or (date(today.year, 2, 28) if (month, day) == (2, 29) else None)   # 해를 고를 때만 쓰는 가늠 날짜
    if not near:
        return None
    if (near - today).days < -180:
        return on(today.year + 1)
    if ahead and (near - today).days > ahead:
        return on(today.year - 1)
    return on(today.year)


def row_date(when, today):
    m = P_MD.search(when)
    return md_date(int(m.group(1)), int(m.group(2)), today, ahead=185) if m else None


def apply_summary(db, text, ids, today=None):
    """요약에 나온 날짜·칸으로 자료의 분류와 일정 후보를 맞춤 → {'added', 'changed', 'items'}."""
    today = today or date.today()
    added = changed = 0
    touched = set()
    for kind, when, what, refs in parse_summary(text):
        if kind == "note":
            continue
        d = row_date(when, today)
        ev_kind = "deadline" if kind == "todo" else "event"
        category = "제출·마감" if kind == "todo" else (extract.classify_line(what, False) or "행사")
        for n in refs:
            if not (1 <= n <= len(ids)):
                continue
            item = db.one("SELECT id, registered FROM items WHERE id = ?", (ids[n - 1],))
            if not item or item["registered"]:
                continue   # 달력에 넣은 항목은 선생님이 확인한 것이므로 그대로
            if item["id"] not in touched:
                db.execute("UPDATE items SET category = ? WHERE id = ?", (category, item["id"]))
                touched.add(item["id"])
            if not d:
                continue
            t = extract.find_time(when + " " + what)
            same = db.one("SELECT id, kind, time, picked FROM events WHERE item_id = ? AND date = ? ORDER BY picked DESC, id LIMIT 1",
                          (item["id"], d.isoformat()))
            if same and same["picked"]:
                continue   # 선생님이 골라 넣은 날짜는 그대로 (2026-12-25)
            if same:
                # 마감은 일정으로 낮추지 않음 (같은 일이 '할 일'과 '행사'에 함께 나오기도 함)
                to_deadline = ev_kind == "deadline" and same["kind"] != "deadline"
                if to_deadline:
                    db.execute("UPDATE events SET kind = 'deadline', category = ?, time = COALESCE(time, ?) WHERE id = ?",
                               (category, t, same["id"]))
                    changed += 1
                elif t and not same["time"]:
                    db.execute("UPDATE events SET time = ? WHERE id = ?", (t, same["id"]))
                    changed += 1
            else:
                db.execute("INSERT INTO events(item_id, date, time, kind, category, text, source) "
                           "VALUES(?, ?, ?, ?, ?, ?, 'ai')", (item["id"], d.isoformat(), t, ev_kind, category, what[:160]))
                added += 1
    return {"added": added, "changed": changed, "items": len(touched)}
