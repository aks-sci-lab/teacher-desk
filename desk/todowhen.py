"""직접 쓴 할 일에서 마감 말 알아듣기 (12-15 전체 점검 어색 6: '가정통신문 나눠주기 내일까지' 가 마감 없이 들어가던 것).

글 끝(또는 앞)의 '오늘까지·내일까지·모레까지·금요일까지·다음 주 월요일까지·12/17까지·12월 17일까지·25일까지·내일 3시까지' 를 날짜로 바꾸고 그 말은 글에서 뺌.
'까지' 가 붙은 말만 마감으로 봄('내일 회의 자료' 처럼 그냥 '내일' 은 그대로 둠). 날짜를 알아듣지 못하면 글을 그대로 둠.
"""

import re
from datetime import date, timedelta

DAYS = "월화수목금토일"
_DOW = r"(?:\s*\(\s*[월화수목금토일](?:요일)?\s*\))?"   # '18일(금)까지'·'12/18(금)까지' (12-28)
_DUE = re.compile(
    r"(?:^|\s)(?P<w>(?:오늘|내일|모레)|(?:(?P<next>다음\s*주|담주|차주|이번\s*주)\s*)?(?P<wd>[월화수목금토일])요일|"
    r"(?P<m>\d{1,2})\s*(?:/|월\s*)(?P<d>\d{1,2})\s*일?" + _DOW + r"|(?P<only>\d{1,2})\s*일" + _DOW + r")"
    r"(?P<at>\s*(?:(?:오전|오후|낮|저녁)\s*)?\d{1,2}(?::\d{2}|\s*시(?:\s*(?:\d{1,2}\s*분|반))?)|\s*(?:오전|오후|점심|퇴근\s*전))?"
    r"\s*까지(?=\s|$|[.,!])")


def next_day(d, today):
    """날만 적은 '25일' → 오늘부터 가장 가까운 25일 (이번 달, 지났으면 다음 달). 없는 날이면 None."""
    for y, mo in ((today.year, today.month), (today.year + today.month // 12, today.month % 12 + 1)):
        try:
            cand = date(y, mo, d)
        except ValueError:
            continue
        if cand >= today:
            return cand
    return None


def split_due(text, today=None):
    """→ (남은 글, 'YYYY-MM-DD' 또는 None)."""
    today = today or date.today()
    t = str(text or "")
    m = _DUE.search(t)
    if not m:
        return t, None
    day = None
    w = m.group("w")
    if w in ("오늘", "내일", "모레"):
        day = today + timedelta(days=("오늘", "내일", "모레").index(w))
    elif m.group("wd"):
        gap = (DAYS.index(m.group("wd")) - today.weekday()) % 7
        nxt = m.group("next") or ""
        if nxt:
            week = 0 if nxt.startswith("이번") else 7   # '이번 주 월요일' 은 지났어도 이번 주
            day = today + timedelta(days=week - today.weekday() + DAYS.index(m.group("wd")))
        else:
            day = today + timedelta(days=gap)
    elif m.group("only"):   # '25일까지' = 이번 달, 지났으면 다음 달
        day = next_day(int(m.group("only")), today)
    else:
        mo, d = int(m.group("m")), int(m.group("d"))
        for y in (today.year, today.year + 1):   # 지난 날이면 다음 해(12월에 '1/5까지')
            try:
                cand = date(y, mo, d)
            except ValueError:
                return t, None
            if cand >= today - timedelta(days=7):
                day = cand
                break
    if not day:
        return t, None
    at = f"{m.group('at').strip()}까지" if m.group("at") else ""   # 시각은 글에 남김 ('내일 3시까지' → 내일, '… 3시까지')
    rest = f"{t[:m.start()]} {at} {t[m.end():]}".strip()
    rest = re.sub(r"\s{2,}", " ", rest).strip(" ,.")
    return (rest or t), day.isoformat()
