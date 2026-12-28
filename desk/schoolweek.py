"""학사일정 주간 달력표 읽기 (schoolcal 이 부름): 한 줄 = 한 주, 머리줄에 '주차 | 월 | 화 | 수 | 목 | 금 | 토 | 일'.

날짜 칸은 '2', 행사는 바로 옆 칸이거나 같은 칸('2\\n입학식')이거나 바로 아래 줄.
날짜 숫자를 하나씩 믿지 않고 **그 주의 월요일**을 찾아 요일로 날짜를 정함: 숫자가 가장 많이 맞고, 앞 주보다 뒤이며,
왼쪽 월 칸(3·4·…, '27.2' 도)의 달이 들어 있는 주. 그래서 숫자 하나를 잘못 친 파일도 읽고, '소계' 줄은 저절로 빠짐.
고른 학년도와 요일이 안 맞으면(작년 파일) 맞는 학년도를 알려 줌.
"""

import re
from datetime import date, timedelta

WEEKDAY = re.compile(r"^\(?([월화수목금토일])(?:요일)?\)?$")
MONTH_CELL = re.compile(r"^(?:(?:20)?\d\d\s*[.년]\s*)?(\d{1,2})\s*월?$")
DAY_CELL = re.compile(r"^(?:\d{1,2}\s*[./월]\s*)?(\d{1,2})\s*일?(?=\s|$)\s*(.*)$", re.S)
# 한 칸에 줄이 여럿일 때: 이 말로 끝난 줄 다음은 새 행사, 아니면 칸이 좁아 넘어간 같은 행사 ('인성주간 / 실천 행사')
LINE_END = re.compile(r"(\)|식|고사|평가|여행|휴일|휴업일|행사|방학|체험|학습|대회|총회)$")
SLASH = re.compile(r"(?<!\d)/|/(?!\d)")     # '학력평가/ 모의평가' 는 둘, '12/25 수업' 은 날짜
MIN_WEEKS = 4


def _groups(row, cell):
    """머리줄에서 [{칸 번호: 첫 칸에서 며칠 뒤}] — 1·2학기가 옆으로 나란하면 둘. 월~금이 다 있어야 함."""
    out, cur = [], {}
    for c, v in enumerate(row):
        m = WEEKDAY.match(cell(v))
        if not m:
            continue
        w = "월화수목금토일".index(m.group(1))
        if w in cur.values():
            out.append(cur)
            cur = {}
        cur[c] = w
    out.append(cur)
    good = []
    for g in out:
        if set(range(5)) <= set(g.values()):
            first = g[min(g)]
            good.append({c: (w - first) % 7 for c, w in g.items()} | {"first": first})
    return good


def _month(row, lo, first, cell):
    """요일 칸 왼쪽(lo~first-1)의 월 번호: '3월' 처럼 적힌 칸, 없으면 주차 바로 앞 칸의 숫자."""
    for c in range(lo, min(first, len(row))):
        v = cell(row[c])
        m = MONTH_CELL.match(v)
        if m and 1 <= int(m.group(1)) <= 12 and (v.endswith("월") or c == first - 2):
            return int(m.group(1))
    return None


def _titles(text, clean, skip):
    parts = []
    for line in (x.strip() for x in str(text).split("\n")):
        if line and parts and (line.startswith("(") or not LINE_END.search(parts[-1])):
            parts[-1] += " " + line
        elif line:
            parts.append(line)
    titles = [clean(t) for p in parts for t in SLASH.split(p)]
    return [t for t in titles if t and not skip(t)]


def _periods(text, find, clean):
    """'여름방학(7. 22.(수) ~ 8. 17.(월)) 27일간, 봄방학: 2.6.~3.1.' → 기간마다 앞에 적힌 이름."""
    out, at = [], 0
    for s, e, d, end in find(text):
        name = clean(re.split(r"[,)]", text[at:s])[-1].rstrip(" (:"))
        at = e
        if end and name:
            out.append((d, end, name))
    return out


def _read(rows, merges, year, cell, find, clean, skip):
    """→ (행사 [(시작, 끝|None, 이름)], 읽은 주 수)."""
    events, weeks, groups = [], 0, []
    wide = {(r1, c1): c2 for r1, c1, r2, c2 in merges if c2 > c1}
    for r, row in enumerate(rows):
        heads = _groups(row, cell)
        if heads:
            groups = [{"cols": {c: n for c, n in g.items() if c != "first"}, "first": g["first"],
                       "prev": None, "base": None, "month": None} for g in heads]
            continue
        noted = set()
        for i, g in enumerate(groups):
            cols = sorted(g["cols"])
            lo = max(groups[i - 1]["cols"]) + 1 if i else 0
            g["month"] = _month(row, lo, cols[0], cell) or g["month"]
            days, texts = {}, {}
            for k, c in enumerate(cols):
                v = cell(row[c]) if c < len(row) else ""
                m = DAY_CELL.match(v)
                day = int(m.group(1)) if m else 0
                if 1 <= day <= 31:
                    days[c] = day
                    v = m.group(2)
                stop = cols[k + 1] if k + 1 < len(cols) else c + (c - cols[k - 1])
                found = [(c, v)] + [(x, cell(row[x])) for x in range(c + 1, min(stop, len(row)))]
                texts[c] = [(x, t) for x, t in found if t.strip()]
            if days:
                g["base"] = _week_of(days, g, year)
                weeks += bool(g["base"])
                if not g["base"] and g["prev"] and any(texts.values()):   # 숫자가 많이 틀린 줄: 행사가 있으면 앞 주 다음 주로 봄
                    g["base"] = g["prev"] + timedelta(days=7)
                g["prev"] = g["base"] or g["prev"]
            for c, found in texts.items():
                for x, t in found:
                    spans = _periods(t.replace("\n", " "), find, clean)
                    if spans:
                        if t not in noted:
                            events += spans
                        noted.add(t)
                        continue
                    if not g["base"]:
                        continue
                    start = g["base"] + timedelta(days=g["cols"][c])
                    last = max((n for y, n in g["cols"].items() if x < y <= wide.get((r, x), x)), default=None)
                    end = g["base"] + timedelta(days=last) if last else None
                    events += [(start, end, title) for title in _titles(t, clean, skip)]
    return events, weeks


def _week_of(days, g, year):
    """날짜 숫자들에 맞는 주의 첫 칸 날짜. 반 넘게(적어도 둘) 맞아야 함."""
    day = date(year, 3, 1) - timedelta(days=6)
    day += timedelta(days=(g["first"] - day.weekday()) % 7)
    if g["prev"]:
        day = g["prev"] + timedelta(days=7)
    best = None
    while day < date(year + 1, 3, 1):
        hit = sum((day + timedelta(days=g["cols"][c])).day == n for c, n in days.items())
        if hit >= 2 and hit * 5 >= len(days) * 3:
            month_ok = g["month"] is None or g["month"] in {day.month, (day + timedelta(days=6)).month}
            if month_ok and (best is None or hit > best[0]):   # 같으면 앞의 주
                best = (hit, day)
        day += timedelta(days=7)
    return best and best[1]


def _join_days(events):
    """'중간고사' 가 월·화·수·목에 이어 적혀 있으면 기간 하나로."""
    out, open_ = [], {}
    for start, end, title in sorted(events, key=lambda e: e[0]):
        last = open_.get(title)
        if last and start <= (last[1] or last[0]) + timedelta(days=1):
            last[1] = max(end or start, last[1] or last[0])
            continue
        open_[title] = [start, end, title]
        out.append(open_[title])
    return out


def read(rows, merges, year, cell, find, clean, skip):
    """→ {"events": [(시작, 끝, 이름)]}, 요일이 다른 학년도와 맞으면 {"events": [], "year": 그 학년도}, 이 모양이 아니면 None.
    find(글, 학년도) = 글 속 날짜, cell·clean·skip 은 schoolcal 의 칸 글자·이름 다듬기·행사 아님."""
    if not any(_groups(r, cell) for r in rows):
        return None
    best = None
    for y in (year, year - 1, year + 1, year - 2, year + 2, year - 3, year + 3):   # 요일이 가장 많이 맞는 학년도 (같으면 고른 학년도)
        events, weeks = _read(rows, merges, y, cell, lambda t, y=y: find(t, y), clean, skip)
        if weeks >= MIN_WEEKS and (best is None or weeks > best[0]):
            best = (weeks, y, events)
    if not best:
        return None
    return {"events": _join_days(best[2])} if best[1] == year else {"events": [], "year": best[1]}
