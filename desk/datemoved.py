"""날짜가 바뀌었다고 알리는 자료 ('[정정] 종업식 날짜가 바뀌었습니다 … 12. 31.(목) 10:00에') — 옛 날짜가 글에 없어 datecancel 이 못 찾는 것 (12-28 진짜 AI 재시험).

- found: 무엇이('종업식') 어느 날로 바뀌었는지.
- notes: 채팅에 먼저 온 자료를 붙일 때, 옛 날짜로 답하지 않게 알림 ('시상은 12/29 종업식 때' 처럼 그 행사에 맞춘 일도).
- keep_new_date: 정정 쪽지 하나 요약에서 AI 가 새 날짜를 빠뜨렸으면 '업무 내용' 끝에 붙임.
"""

import re
from datetime import date, timedelta

from . import ai, datelines, extract

DAYS = 60
P_FIX = re.compile(r"정정|바뀌|바뀝|바뀐|변경|옮(?:깁|겼|겨|기)|연기")
P_TOPIC = re.compile(r"([가-힣A-Za-z0-9]{2,20})(?:의)?\s*(?:날짜|일정|일시|일자|날)(?:와\s*(?:시각|시간|장소))?\s*(?:이|가|을|를|은|는)?\s*"
                     r"(?:[가-힣]+\s+)?(?:바뀌|바뀝|바뀐|변경|정정|옮|연기)")
STOP = {"안내한", "안내", "앞서", "다음", "이번", "관련", "행사", "업무", "제출", "기존", "해당", "전체"}


def _new_day(body, received_at):
    """바뀐 새 날 (date, 'HH:MM' 또는 None): '바뀌었다' 는 말 뒤에서 처음 나오는, 받은 날 이후의 날짜."""
    own = extract.split_reply(body or "")[0]
    m = P_FIX.search(own)
    if not m:
        return None
    ref = datelines.ref_of(received_at)
    days = sorted({e["date"] for e in extract.extract_events(own, ref)})     # 취소·미룬 옛 날짜는 이미 빠짐
    word = list(P_FIX.finditer(own))[-1] if P_TOPIC.search(own) is None else P_TOPIC.search(own)
    spots = [s for s in datelines.spots(own, ref, ref) if s[2].isoformat() in days]
    spot = next((s for s in spots if s[0] >= word.end()), None)
    if not spot:
        return None
    return spot[2], extract.find_time(own[spot[1]:spot[1] + 25])


def _say(day, time):
    return f"{day.month}/{day.day}({ai.WEEKDAYS[day.weekday()]})" + (f" {time}" if time else "")


def found(db, today=None):
    since = ((today or date.today()) - timedelta(days=DAYS)).isoformat()
    out = []
    for it in db.query("SELECT id, title, body, received_at FROM items WHERE source IN ('cool', 'edufine', 'paste') AND received_at >= ? "
                       "AND (body LIKE '%바뀌%' OR body LIKE '%바뀝%' OR body LIKE '%바뀐%' OR body LIKE '%변경%' OR body LIKE '%정정%' "
                       "OR body LIKE '%옮%' OR body LIKE '%연기%')", (since,)):
        m = P_TOPIC.search(extract.split_reply(it["body"] or "")[0])
        if not m or m.group(1) in STOP:
            continue
        new = _new_day(it["body"], it["received_at"])
        if new:
            out.append({"item": it["id"], "at": it["received_at"], "title": it["title"], "topic": m.group(1), "day": new[0], "time": new[1]})
    return out


def notes(items, moves):
    """{자료 번호: [알림 말]} — 그 자료가 먼저 왔고, 같은 행사 이름이 든 줄에 다른 날짜가 있을 때만."""
    out = {}
    for it in items:
        ref = datelines.ref_of(it.get("received_at"))
        for c in moves:
            if c["item"] == it["id"] or c["at"] < (it.get("received_at") or ""):
                continue
            days = {d for line in (it.get("body") or "").splitlines() if c["topic"] in line for _s, _e, d, _x in extract.find_dates(line, ref)}
            if days and c["day"] not in days:
                out.setdefault(it["id"], []).append(
                    f"※ '{c['topic']}' 날짜는 뒤에 온 자료에서 {_say(c['day'], c['time'])}(으)로 바뀜. 이 자료의 옛 날짜는 쓰지 말고, "
                    f"{c['topic']}에 맞춘 다른 일의 날짜는 바뀌었을 수 있으니 확인이 필요하다고 할 것")
    return out


def keep_new_date(text, it):
    """정정 쪽지 요약에 새 날짜가 없으면 '업무 내용' 줄 끝에 붙임. 날짜가 있거나 정정 쪽지가 아니면 그대로."""
    head = f"{it['title'] or ''}\n{it['body'] or ''}"
    if it["source"] != "cool" or not (P_TOPIC.search(head) or re.search(r"\[\s*(?:정정|변경)", head)):
        return text
    received = it.get("received_at")
    new = _new_day(it["body"], received)
    if not new or any(d == new[0] for line in text.splitlines() for _s, _e, d, _x in extract.find_dates(line, datelines.ref_of(received))):
        return text
    return re.sub(r"(?m)^(\W*업무\s*내용\W*[:：].*?)\s*$", lambda m: f"{m.group(1)} (바뀐 날: {_say(*new)})", text, count=1)
