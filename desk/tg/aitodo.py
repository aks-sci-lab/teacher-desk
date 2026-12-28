"""텔레그램 '오늘'·'할 일'에 AI 요약이 찾은 할 일도 (12-10 가상 교사 점검 부장 편 고-5, 정할 것 마).

웹 브리핑의 할 일은 AI 요약(ai_weekly, 서버에 저장)에서 화면이 뽑아 보여 주는데 텔레그램은 직접 넣은 할 일만 봐서
'꼭 할 일이 없습니다' 라고 답했음 → 같은 요약을 서버에서 읽어 두 곳이 같은 목록을 보게 함. 지운(숨긴) 줄은 빼고,
날짜가 있으면 7일 안 것만(웹 '7일 안' 칸과 같음).
"""

import re
from datetime import date, timedelta

from .. import ai, aicarry

P_MD = re.compile(r"(\d{1,2})\s*[/.월]\s*(\d{1,2})")
P_TIME = re.compile(r"(\d{1,2}):(\d{2})")


def _day(when, today):
    days = list(P_MD.finditer(when or ""))   # '12/7(월)~12/16(수)' 는 끝나는 날 (12-28 점검 B6: 첫날이 지나면 '지남' 으로 나왔음)
    m = days[-1] if len(days) > 1 and "~" in when[days[0].end():days[-1].start()] else days[0] if days else None
    if not m:
        return None, ""
    d = ai.md_date(int(m.group(1)), int(m.group(2)), today)   # 해 붙이기는 AI 요약과 같은 한 곳 (2월 29일도 멈추지 않음)
    if not d:
        return None, ""
    t = P_TIME.search(when[m.end():])
    return d, f"{int(t.group(1)):02d}:{t.group(2)}" if t else ""


def ai_todos(db, today=None):
    """[{date: 'YYYY-MM-DD'|None, time, text}] — AI 요약의 '할 일' 줄 (날짜 순, 날짜 없는 것은 뒤)."""
    today = today or date.today()
    res = db.get_meta("ai_weekly") or {}
    hidden = aicarry.gone_keys(db, today)   # 지운 줄·끝낸 자료의 줄
    texts = [u.get("text", "") for u in (res.get("updates") or [])] + ([res["text"]] if res.get("text") else [])
    out, seen = [], set()
    week = today + timedelta(days=7)
    mine = set()   # 할 일로 옮긴 AI 줄(hide_key)·같은 글의 내 할 일은 한 번만
    for t in db.query("SELECT text, hide_key FROM todos"):
        mine.add(re.sub(r"\s+", "", t["text"] or ""))
        hidden.add(t["hide_key"] or "")
    for text in texts:
        for kind, when, what, _ in ai.parse_summary(text):
            key = re.sub(r"\s+", "", f"{kind}|{when}|{what}")
            if kind != "todo" or key in hidden or key in seen or re.sub(r"\s+", "", what) in mine:
                continue
            seen.add(key)
            d, tm = _day(when, today)
            if d and d > week:
                continue
            out.append({"date": d.isoformat() if d else None, "time": tm, "text": what})
    out.sort(key=lambda r: r["date"] or "9999")
    return out
