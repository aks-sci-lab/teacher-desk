"""글 속 기간의 끝 날짜 (extract.find_dates 가 씀): '11/2 ~ 7일'·'12월 15일부터 17일까지'·'12/14~12/16'·'내일부터 금요일까지'.

12-24 점검: '부터 … 까지' 와 빗금 날짜의 끝이 말없이 빠져 결석계가 하루만 써졌음 → 한 곳에서 붙임.
"""

import re
from datetime import date, timedelta

_DOW = r"(?:\s*\(\s*[월화수목금토일](?:요일)?\s*\))?"
_END = (r"(?:(20\d{2})\s*(?:[.\-/]|년)\s*(\d{1,2})\s*(?:[.\-/]|월)\s*(\d{1,2})\s*(?:일|\.)?|"
        r"(\d{1,2})\s*(?:월|\.)\s*(\d{1,2})\s*(?:일|\.)?|(\d{1,2})\s*(?:일(?!간|\s*동안)|\.))" + _DOW)
# "~ 7일", "~ 7.(토)", "~ 11. 7.(토)", "~ 11월 7일", "~ 2026. 11. 7."
P_TILDE_END = re.compile(r"\s*(?:부터\s*)?[~∼～\-–]\s*" + _END)
P_FROM_END = re.compile(r"\s*(?:부터|에서)\s*" + _END + r"(?=[^\d]{0,12}까지|\s*\d{1,2}(?::\d{2}|\s*시)[^\d]{0,6}까지)")
# '2026. 11. 2.(월) 8:30~11. 13.(금)' 처럼 시작 날짜와 '~' 사이의 시각
P_TIME_GAP = re.compile(r"\s*(?:오전|오후)?\s*\d{1,2}(?::\d{2}|\s*시(?:\s*\d{1,2}\s*분|\s*반)?)")
P_TILDE = re.compile(r"\s*(?:부터\s*)?[~∼～\-–]\s*")
P_FROM = re.compile(r"\s*(?:부터|에서)\s*")
P_UNTIL = re.compile(r"\s*(?:(?:오전|오후)?\s*\d{1,2}(?::\d{2}|\s*시(?:\s*반)?)\s*)?까지")
P_BARE_WEEKDAY = re.compile(r"[월화수목금토일]요일$")


def _day(y, m, d):
    try:
        return date(int(y), int(m), int(d))
    except ValueError:
        return None


def _number_end(start, m):
    """맞은 글의 끝 날짜. 해·달이 없으면 시작 날짜에서 이어 셈."""
    if m.group(1):
        return _day(*m.group(1, 2, 3))
    if m.group(4):
        end = _day(start.year, m.group(4), m.group(5))
        return _day(start.year + 1, m.group(4), m.group(5)) if end and end < start else end
    end = _day(start.year, start.month, m.group(6))
    if end and end < start:  # 11.28 ~ 3일 → 다음 달
        nm = start.replace(day=1) + timedelta(days=32)
        end = _day(nm.year, nm.month, m.group(6))
    return end


# 달 없이 적은 '18일까지'·'18일(금)' (12-28). '연가 3일까지 가능'·'최대 5일까지' 는 며칠 동안이고, '지난달 25일' 은 지난 날
P_DAY_ONLY = re.compile(r"(?<![\d가-힣./~∼～\-–])(\d{1,2})\s*일(?:\s*\(\s*([월화수목금토일])(?:요일)?\s*\)|"
                        r"(?=\s*(?:(?:오전|오후)?\s*\d{1,2}(?::\d{2}|\s*시(?:\s*\d{1,2}\s*분|\s*반)?)\s*)?까지(?!\s*(?:만\s*)?(?:가능|쓸|쓰실|사용|연장|허용|인정))))")
P_NOT_DAY = re.compile(r"(?:박|최대|최장|총|연속|지난\s*달|전월|매월|매달|다음\s*달|휴가|연가|병가|공가|출장|결석)(?:은|는|을|를)?\s*$")


def day_only(text, ref):
    """[(match, 날짜)]. 요일이 적혔으면 요일이 맞는 달(이번 달·다음 달), 없으면 가장 가까운 앞날. 막 지난 날(사흘 안)은 지난 일을 말한 것이라 뺌."""
    out = []
    after = ref.replace(day=1) + timedelta(days=32)
    for m in P_DAY_ONLY.finditer(text):
        if P_NOT_DAY.search(text, max(0, m.start() - 12), m.start()):
            continue
        near = [d for d in (_day(ref.year, ref.month, m[1]), _day(after.year, after.month, m[1])) if d]
        if m[2]:
            day = next((d for d in near if "월화수목금토일"[d.weekday()] == m[2]), None)
        else:
            day = next((d for d in near if (ref - d).days <= 3), None)
            day = None if day and day < ref else day
        if day:
            out.append((m, day))
    return out


P_JOIN = re.compile(r"[\s,(（\[]*(?:(?:즉|곧)\s*)?")
P_CLOSE = re.compile(r"\s*[)）\]]")


def join_same_day(text, picked):
    """바로 이어 적은 같은 날을 하나로 (12-28): '12월 18일 금요일까지'·'이번 주 금요일(12/18)까지'·'내일 12월 16일까지'.
    나누어 두면 앞 날짜는 일정, 뒤 날짜는 마감으로 달력에 두 줄이 들어감. 사이에 다른 말이 있으면('12/18 회의 후 12/18까지') 그대로 둘."""
    i = 0
    while i + 1 < len(picked):
        a, b = picked[i], picked[i + 1]
        bare = P_BARE_WEEKDAY.fullmatch(text[b[0]:b[1]])   # 날짜 뒤 요일은 그 날짜의 요일 ('12월 25일 금요일' 은 이번 주 금요일이 아님)
        bare = bare or P_BARE_WEEKDAY.fullmatch(text[a[0]:a[1]])
        if not P_JOIN.fullmatch(text[a[1]:b[0]]) or not (a[2] == b[2] or (bare and a[2].weekday() == b[2].weekday())):
            i += 1
            continue
        if P_BARE_WEEKDAY.fullmatch(text[a[0]:a[1]]):   # '금요일(12/25)까지' 는 적힌 날짜로
            a[2] = b[2]
        a[1] = b[1]
        inside = text[a[0]:a[1]]
        close = P_CLOSE.match(text, a[1])
        if close and len(re.findall(r"[(（\[]", inside)) > len(re.findall(r"[)）\]]", inside)):
            a[1] = close.end()   # 괄호를 열었으면 닫는 괄호까지
        del picked[i + 1]


def attach_ends(text, picked):
    """picked: [[시작 자리, 끝 자리, date, end_date]] (앞에서부터, 안 겹침). 기간이면 끝 날짜와 끝 자리를 고침."""
    for i, f in enumerate(picked):
        gap = P_TIME_GAP.match(text, f[1])
        spots = [f[1]] + ([gap.end()] if gap else [])
        found = None
        for at in spots:
            m = P_TILDE_END.match(text, at) or P_FROM_END.match(text, at)
            if m:
                found = (_number_end(f[2], m), m.end())
                break
        if not found and i + 1 < len(picked):          # 뒤 날짜를 따로 찾은 것: 빗금 날짜·'내일부터 금요일까지'
            g = picked[i + 1]
            for at in spots:
                tilde, since = P_TILDE.match(text, at), P_FROM.match(text, at)
                if (tilde and tilde.end() == g[0]) or (since and since.end() == g[0] and P_UNTIL.match(text, g[1])):
                    end = g[2]
                    if end < f[2] and P_BARE_WEEKDAY.search(text[g[0]:g[1]]):   # 화요일에 말한 '월요일부터 수요일까지'
                        end += timedelta(days=7)
                    found = (end, g[1])
                    break
        if found and found[0] and found[0] > f[2] and (found[0] - f[2]).days <= 366:
            f[3], f[1] = found
