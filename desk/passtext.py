"""조퇴·외출 말 알아듣기 (텔레그램·AI 채팅 같이 씀): '7번 조퇴 1시 반'·'이하늘 외출 2시~3시'·'내일 3번 조퇴 13:30'.

12-24 점검: '이하늘 조퇴 1시' 의 1을 번호로 읽어 1번 학생이 되고, '내일 3번 조퇴' 가 말없이 오늘로 나왔음 →
- 시각에 붙은 숫자(시·:·분)는 번호가 아님. 이름이 있으면 명단에서 번호를 찾음.
- 날짜를 말했으면 그 날짜로. 번호와 이름이 다르거나 지난 날·여러 날이면 problem 으로 알려 증을 만들지 않게.
"""

import re
from datetime import date

from . import extract

P_KIND = re.compile(r"(조퇴|외출)")
P_NUMBER_FIRST = re.compile(r"(?<!\d)(\d{1,3})\s*번(?!\s*째)\D{0,8}?(?:조퇴|외출)")
P_NUMBER_AFTER = re.compile(r"(?:조퇴|외출)\S*\s*(\d{1,3})(?!\d|\s*(?::|시|분|교시|학년|반|명|건|회|월|일|/|-))\s*번?")
P_CLOCK = re.compile(r"(?<!\d)(\d{1,2})\s*(?::\s*(\d{2})|시(?!간)(?:\s*(\d{1,2})\s*분|\s*(\d{2})(?!\s*[\d:시])|\s*(반))?)")
P_HHMM = re.compile(r"(?<!\d)([01]\d|2[0-3])([0-5]\d)(?!\d)")
P_PAST = re.compile(r"어제|그저께|엊그제")
# 이름만 적은 말에서 이것들을 빼고 남는 말이 있으면 증을 만들라는 뜻이 아님 ('이하늘 조퇴 기록')
P_FILLER = re.compile(r"\d\s*학년(?:\s*\d{1,2}\s*반)?|\d{1,2}\s*반(?![가-힣])|조퇴|외출|증|학생|오전|오후|신청|발급|처리|부터|까지|"
                      r"(?:끊어|써|해|만들어|부탁)\s*(?:줘요?|주세요|드려요|합니다|해요?)?|했?어?요|합니다|할게요?|[은는이가을를에요]|[~\-.,!()]")


def _times(text):
    out = []
    for h, colon, minute, bare, half in P_CLOCK.findall(text):
        h, mi = int(h), 30 if half else int(colon or minute or bare or 0)
        if h > 23 or mi > 59:
            continue
        if h < 8 and "오전" not in text:
            h += 12   # 학교 시간: '1시 30분' 은 오후
        out.append(f"{h:02d}:{mi:02d}")
    if not out:
        out = [f"{h}:{mi}" for h, mi in P_HHMM.findall(text)]   # '3번 조퇴 1330'
    return out[:2]


def _label(d):
    return f"{d.month}/{d.day}({extract.WEEKDAYS[d.weekday()]})"


def read(text, students=(), today=None):
    """→ {kind: 'early'|'out', number, times: ['13:30', …], day: date|None(오늘), problem: 알릴 말|''} 또는 None(조퇴·외출 시키는 말이 아님).
    students 를 안 주면 번호로 적은 말만 알아들음."""
    text = text or ""
    today = today or date.today()
    if not P_KIND.search(text):
        return None
    dates, rest = extract.find_dates(text, today), text
    for start, end, *_ in sorted(dates, reverse=True):
        rest = rest[:start] + " " + rest[end:]
    rest = re.sub(r"\s+", " ", rest).strip()
    kind = "early" if P_KIND.search(rest or text).group(1) == "조퇴" else "out"
    bare = re.sub(r"\s+", " ", P_CLOCK.sub(" ", rest))   # 시각의 숫자는 번호가 아님
    m = P_NUMBER_FIRST.search(bare) or P_NUMBER_AFTER.search(bare)
    number = int(m.group(1)) if m else None
    named = [s for s in students if len(s["name"] or "") >= 2 and s["name"] in rest]
    longest = max((len(s["name"]) for s in named), default=0)
    named = [s for s in named if len(s["name"]) == longest]
    problem = ""
    if number is None:
        if not named:
            return None
        left = P_FILLER.sub(" ", bare.replace(named[0]["name"], " "))
        if re.search(r"[가-힣A-Za-z0-9?？]", left):
            return None
        number = named[0]["number"]
        if len(named) > 1:
            problem = f"명단에 {named[0]['name']} 학생이 {len(named)}명입니다. 번호로 보내 주세요."
    elif named and number not in [s["number"] for s in named]:
        problem = f"번호({number}번)와 이름({named[0]['name']} {named[0]['number']}번)이 다릅니다. 확인하고 하나만 적어 주세요."
    days = [d for _, _, d, _ in dates]
    if len(set(days)) > 1 or any(end for *_, end in dates):
        problem = problem or "조퇴·외출은 하루씩만 됩니다. 날짜를 하나만 적어 주세요."
    elif days and days[0] < today:
        problem = problem or f"{_label(days[0])}은 지난 날입니다. 지난 기록은 앱의 출결에서 넣어 주세요."
    elif P_PAST.search(rest):
        problem = problem or "지난 날은 여기서 만들지 않습니다. 앱의 출결에서 넣어 주세요."
    return {"kind": kind, "number": number, "times": _times(rest),
            "day": days[0] if days and days[0] != today else None, "problem": problem}
