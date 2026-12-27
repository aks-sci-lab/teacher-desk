"""일정 말에서 끝나는 시각·되풀이 알아듣기, 되풀이 일정·겹치는 일정 넣기 (12-28 점검 A30·A31·A32).

- '2시부터 4시까지' 는 마감이 아니라 일정: 시작 시각만 시각 칸에, 끝나는 시각은 내용 끝에 '(~16:00)'.
- '매주·격주·매일' 은 바로 넣지 않고 카드의 '언제까지 되풀이' 칸으로 여쭘. 넣을 때 공휴일(매일이면 주말도)은 건너뜀.
- 같은 날짜·시각·이름이 이미 달력에 있으면 넣지 않음 (화면이 same_ok: false 로 물을 때만).
"""

import re
from datetime import timedelta

from . import extract, holidays, queries

_AMPM = r"(?:(?:오전|오후|낮|저녁|밤|아침)\s*)?"
_CLOCK = _AMPM + r"\d{1,2}\s*(?:시(?!간)(?:\s*(?:\d{1,2}\s*분|반))?|:\s*\d{2})"
P_RANGE = re.compile(rf"(?P<a>{_CLOCK}|{_AMPM}\d{{1,2}}(?=\s*[~∼～\-–]))\s*(?:부터|에서|[~∼～\-–])\s*(?P<b>{_CLOCK})\s*(?:까지)?")
P_REPEAT = [(14, "격주", re.compile(r"격주(?:로|에|마다)?|(?:2|두|이)\s*주(?:에\s*한\s*번|마다)")),
            (7, "매주", re.compile(r"매주(?:마다)?|(?<![가-힣\d])주마다|일주일마다|(?<=요일)\s*마다")),
            (1, "매일", re.compile(r"매일(?:마다)?|날마다"))]
P_OTHER = re.compile(r"매월|매달|달마다|매년|해마다")
MOST = 120   # 한 번에 넣는 되풀이 일정 수 한도


def clock_range(text):
    """'내일 2시부터 4시까지 연수' → ('내일 2시 연수', '16:00'). 없으면 (text, '')."""
    m = P_RANGE.search(text)
    if not m or re.search(r"\d\s*[/월]\s*$", text[:m.start()]):
        return text, ""
    a = m["a"] if re.search(r"시|:", m["a"]) else m["a"].strip() + "시"
    start, end = extract.find_time(a), extract.find_time(m["b"])
    if not start or not end:
        return text, ""
    if end <= start:   # '오후 2시부터 4시' · '10시~12시' 는 그대로, '11시부터 1시' 는 find_time 이 13시로
        h = int(end[:2]) + 12
        if h > 23 or f"{h:02d}{end[2:]}" <= start:
            return text, ""
        end = f"{h:02d}{end[2:]}"
    return f"{text[:m.start()]}{a} {text[m.end():]}", end


def repeat(text, today):
    """'매주 월요일 3시 동아리' → (되풀이 말을 뺀 글, {'days': 7, 'name': '매주', 'until': ''} 또는 None, 못 하는 되풀이 말)."""
    for days, name, rx in P_REPEAT:
        m = rx.search(text)
        if not m:
            continue
        text = text[:m.start()] + " " + text[m.end():]
        until = ""
        found = extract.find_dates(text, today)
        for s, e, d, end in found:
            tail = re.match(r"\s*까지", text[e:])
            if tail and not end:
                until, text = d.isoformat(), text[:s] + " " + text[e + tail.end():]
                break
        return text, {"days": days, "name": name, "until": until}, ""
    m = P_OTHER.search(text)
    return (text[:m.start()] + " " + text[m.end():], None, m.group(0)) if m else (text, None, "")


def days_of(start, every, until):
    """되풀이할 날짜들. 첫날은 늘 넣고, 그 뒤 공휴일(매일이면 주말도)은 건너뜀 → (날짜들, 건너뛴 수)."""
    out, skipped, d = [start], 0, start + timedelta(days=every)
    while d <= until:
        if holidays.holiday_name(d) or (every == 1 and d.weekday() >= 5):
            skipped += 1
        else:
            out.append(d)
        d += timedelta(days=every)
    return out, skipped


def same(db, f):
    """달력에 이미 있는 같은 날짜·끝 날짜·시각·이름의 일정 (없으면 None)."""
    key = "".join((f.get("text") or "").split())
    rows = db.query(f"SELECT {queries.EVENT_COLS} FROM events e LEFT JOIN items i ON i.id = e.item_id WHERE e.date = ? "
                    f"AND e.time IS ? AND e.end_date IS ? AND (i.status IS NULL OR i.status != 'archived') AND {queries.REGISTERED}",
                    (f["date"], f.get("time"), f.get("end_date")))
    return next((r for r in rows if "".join((r["text"] or "").split()) == key), None)
