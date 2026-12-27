"""AI 채팅에 붙이는 '앱이 모은 마감·할 일' (12-28 진짜 AI 시험: '이번 주에 내가 내야 하는 것' 을 물으면 낱말이 맞는 자료 하나만 보고 '1건' 이라고 단정함).

'내야 하는 것·마감·할 일' 을 두루 묻는 말이면 그 기간의
- 받은 자료에서 찾은 마감(달력에 안 넣은 후보도)·따로 넣은 마감, - 꼭 할 일(아직 안 끝낸 것), - 브리핑 AI 요약의 할 일
을 한 목록으로 보낸다. 끝냈거나 보관한 자료·숨긴 줄은 뺀다. AI 를 더 부르지 않고 이 PC 의 desk.db 에서만 모음.
"""

import re
from datetime import date, timedelta

from . import ai, aicarry, assist, datelines, extract

MAX_ROWS = 30
TEXT_CHARS = 160
P_WHAT = re.compile(r"내야|제출|마감|기한|할\s*일|해야|챙겨|챙길|급한|밀린|보내야|신청할|회신할")
P_WIDE = re.compile(r"이번\s*[주달]|금주|다음\s*주|차주|오늘|내일|모레|요즘|남은|남았|모두|전부|목록|정리|뭐|뭘|무엇|무슨|어떤|몇\s*[개건가]|있어|있나|있니|있지|것들|순으로")


def asked(question):
    return bool(P_WHAT.search(question or "") and P_WIDE.search(question or ""))


def _day(iso):
    d = date.fromisoformat(iso[:10])
    return f"{d.month}/{d.day}({ai.WEEKDAYS[d.weekday()]})"


def _said(text, body, received_at, day):
    """마감 내용. 줄바꿈 없이 길게 쓴 쪽지는 첫머리만으로는 무엇을 내는지 모르므로 그 날짜 둘레 글로."""
    if len(text) <= 100 or not body:
        return text
    d = date.fromisoformat(day)
    for s, e, last in datelines.spots(body, datelines.ref_of(received_at), d):
        if last == d:
            a, b = datelines._window(body, s, e, prev=False)
            return ("…" if a else "") + body[a:b].strip()
    return text


P_WEEK = re.compile(r"(이번\s*주|금주|다음\s*주|차주)\s*(?:까지|안에?|안으로|중에?|중으로|내로|내에)(?![가-힣])")
P_ASK = re.compile(r"주세요|주시|주십시오|바랍니다|부탁|제출|회신")


def week_asks(db, start, end):
    """'이번 주 안에 알려 주세요' 처럼 날짜 없이 주로만 말한 부탁 — 그 주 금요일까지로 (aicarry.pin 과 같은 셈, 주말에 받았으면 받은 날)."""
    out = []
    for it in db.query("SELECT id, title, body, received_at FROM items WHERE source IN ('cool', 'edufine', 'paste') AND status NOT IN ('archived', 'done') "
                       "AND received_at >= ? AND (body LIKE '%주%안%' OR body LIKE '%주%까지%' OR body LIKE '%주%중%' OR body LIKE '%주%내%')",
                       ((start - timedelta(days=14)).isoformat(),)):
        got = datelines.ref_of(it["received_at"])
        for said in re.split(r"(?<=[.!?])\s+|\n+", extract.split_reply(it["body"] or "")[0]):
            m = P_WEEK.search(said)
            if not m or not P_ASK.search(said):
                continue
            friday = got - timedelta(days=got.weekday()) + timedelta(days=4 + 7 * (m.group(1)[0] in "다차"))
            day = max(friday, got)
            if start <= day <= end:
                out.append({"day": day.isoformat(), "time": "", "text": f"{said.strip()} ('{(it['title'] or '')[:40]}')", "item": it["id"]})
            break
    return out


def rows(db, start, end, today):
    """[{day, time, text, item}] — day 가 '' 이면 날짜 없는 할 일. 마감이 이른 것부터."""
    late = (today - timedelta(days=7)).isoformat() if start <= today else start.isoformat()   # 지난 한 주 안에 못 끝낸 것도
    out = []
    for e in db.query("SELECT e.date, e.end_date, e.time, e.text, e.item_id, e.source, e.picked, i.registered, i.body, i.received_at FROM events e "
                      "LEFT JOIN items i ON i.id = e.item_id WHERE e.kind = 'deadline' AND e.done = 0 "
                      "AND COALESCE(e.end_date, e.date) BETWEEN ? AND ? AND (i.status IS NULL OR i.status NOT IN ('archived', 'done')) "
                      "ORDER BY e.source IS NOT NULL, e.id", (late, end.isoformat())):
        day = e["end_date"] or e["date"]
        if day < today.isoformat() and not (e["item_id"] is None or e["registered"] or e["picked"]):
            continue                                       # 지난 후보는 선생님이 달력에 넣은 것만 '밀린 일' 로 봄
        text = _said(e["text"] or "", e["body"], e["received_at"], day)
        if any(r["item"] and r["item"] == e["item_id"] and r["day"] == day for r in out):
            continue
        out.append({"day": day, "time": e["time"] or "", "text": text, "item": e["item_id"]})
    out += [w for w in week_asks(db, start, end) if not any(r["item"] == w["item"] and r["day"] == w["day"] for r in out)]
    for t in db.query("SELECT text, date, item_id FROM todos WHERE done = 0 ORDER BY sort IS NULL, sort, id"):
        day = (t["date"] or "")[:10]
        if day and not late <= day <= end.isoformat():
            continue
        if not any(r["day"] == day and aicarry.alike(r["text"], t["text"]) for r in out):
            out.append({"day": day, "time": "", "text": t["text"], "item": t["item_id"]})
    week, hidden = db.get_meta("ai_weekly") or {}, set(db.get_meta("ai_hidden", []))
    for block in [*(week.get("updates") or []), week]:
        for r in aicarry.rows_of(block, today):
            day = r["date"].isoformat() if r["date"] else ""
            if r["kind"] != "todo" or r["key"] in hidden or aicarry._finished(db, r) or (day and not start.isoformat() <= day <= end.isoformat()):
                continue
            if any(x["day"] == day and (x["item"] in r["items"] or aicarry.alike(x["text"], r["what"])) for x in out):
                continue
            out.append({"day": day, "time": "", "text": r["what"], "item": r["items"][0] if r["items"] else None})
    out.sort(key=lambda r: (not r["day"], r["day"], r["time"] or "99"))
    return out[:MAX_ROWS]


def context(db, question, today=None, items=()):
    """→ (붙일 글, 목록에 나온 받은 자료 [items 에 없던 것만]). 묻는 말이 아니면 ('', []).
    자료 번호는 받은 자료 칸(chatinbox.context)의 번호에 이어서 매김."""
    if not asked(question):
        return "", []
    today = today or date.today()
    start, end = assist.period(question, today)
    got = rows(db, start, end, today)
    ids, more = [it["id"] for it in items], []
    lines = []
    for r in got:
        mark = ""
        if r["item"]:
            if r["item"] not in ids:
                it = db.one("SELECT id, source, title, body, received_at FROM items WHERE id = ?", (r["item"],))
                if it:
                    ids.append(it["id"])
                    more.append(dict(it))
            if r["item"] in ids:
                mark = f" [받은 자료 {ids.index(r['item']) + 1}]"
        when = _day(r["day"]) + (f" {r['time'][:5]}" if r["time"] else "") + (" (지남)" if r["day"] < today.isoformat() else "") if r["day"] else "날짜 없음"
        text = " ".join(r["text"].split())
        lines.append(f"- {when} · {text[:TEXT_CHARS]}{'…' if len(text) > TEXT_CHARS else ''}{mark}")
    head = f"기간: {_day(start.isoformat())}~{_day(end.isoformat())}"
    return head + "\n" + ("\n".join(lines) or "- 앱이 찾아 둔 마감·할 일이 없음"), more
