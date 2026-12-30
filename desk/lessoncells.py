"""한글·PDF 표에서 복사했는데 칸마다 줄이 나뉘어 온 글을 수업마다 묶기 (진도표 [차시 넣기], lessonpaste.py 가 부름).

'12.31 / 목 / 09:00-12:30 / 1~4(4H) / 단원 / 내용' 이 한 줄씩 오면 날짜 같은 줄까지 차시가 되어 버린다(2026-12-30).
날짜·요일·시각처럼 차시가 아닌 줄이 **서로 다른 두 가지 넘게 되풀이될 때만** 표로 보고 묶고, 아니면 손으로 쓴 글로 보아 그대로 둔다.
"""

import re

_DAY = r"(?:\s*\(?[월화수목금토일]\)?)?"
_DATE = rf"(?:\d{{1,4}}\s*[./-]\s*\d{{1,2}}(?:\s*[./-]\s*\d{{1,2}})?\.?|\d{{1,2}}\s*월\s*\d{{1,2}}\s*일?){_DAY}"
_TO = r"\s*[~∼～–—-]\s*"
_CLOCK = r"\d{1,2}\s*:\s*\d{2}"
KINDS = [(k, re.compile(p, re.I)) for k, p in (
    ("날짜", rf"{_DATE}(?:{_TO}(?:{_DATE}|\d{{1,2}}\s*일?{_DAY}))?"),
    ("요일", r"\(?[월화수목금토일]\)?(?:요일)?"),
    ("시각", rf"{_CLOCK}(?:{_TO}{_CLOCK})?"),
    ("주", rf"(?:제\s*)?\d{{1,2}}(?:{_TO}\d{{1,2}})?\s*주(?:차|간)?"),
    ("월", r"\d{1,2}\s*월"),
    ("차시", rf"\d+{_TO}\d+(?:\s*차시)?|(?:\d+(?:{_TO}\d+)?\s*(?:차시)?\s*)?\(\s*\d+\s*(?:H|시간|차시)\s*\)|\d+\s*(?:H|차시|교시|시간)"),
    ("번호", r"\d+"),
)]
_TEST = re.compile(r"(?:.{0,12}\s)?(?:수행|지필|정기|중간|기말)?\s*(?:평가|고사)(?:\s*\(?\d+(?:차|회)?\)?)?")


def kind(line):
    return next((k for k, p in KINDS if p.fullmatch(line)), None)


def join(parts):
    """한 칸에서 줄만 바뀐 글 → 한 줄. 쉼표 뒤나 괄호 앞은 이어진 말이라 그냥 띄움."""
    out = ""
    for p in parts:
        out += (" " if out.endswith((",", "·", "(", "/")) or p.startswith("(") else " / ") + p if out else p
    return out


def _drop_heads(lines, is_head):
    """세 줄 넘게 이어진 머리 글(날짜·요일·단원…)을 뺌 → (남은 줄, 머리 글)."""
    out, heads, i = [], [], 0
    while i < len(lines):
        j = i
        while j < len(lines) and is_head(lines[j]) and not kind(lines[j]):
            j += 1
        if j - i >= 3:
            if not heads:
                out.clear()          # 머리줄 위의 '2026학년도 진도 계획' 같은 제목
            heads = heads or lines[i:j]
            i = j
        else:
            out.append(lines[i])
            i += 1
    return out, heads


def group(lines, is_head, is_unit_head, unit_of):
    """칸마다 나뉜 줄들 → [(단원, 내용)]. 단원 "" 은 '앞과 같음'. 표로 보이지 않으면 None."""
    body, heads = _drop_heads(lines, is_head)
    kinds = [kind(v) for v in body]
    if not body or not kinds[0]:
        return None
    run = next((i for i, k in enumerate(kinds) if not k), len(kinds))
    count = {k: kinds.count(k) for k in kinds[:run]}
    if sum(n >= 2 for n in count.values()) < 2:
        return None
    start = max(count, key=count.get)     # 수업마다 한 번씩 나오는 칸(같으면 앞 칸)
    recs = []
    for v, k in zip(body, kinds):
        if k == start:
            recs.append([])
        elif not k and recs:
            recs[-1].append(v)
    recs = [r for r in recs if r]
    marked = sum(unit_of(r[0]) is not None for r in recs) * 2 > len(recs)
    if not recs or any(unit_of(v) for r in recs for v in r[1:]):
        return None                       # 단원이 뒤 칸에 있는 표는 짐작하지 않음
    has_unit = any(map(is_unit_head, heads)) if heads else marked or sum(len(r) > 1 for r in recs) * 2 > len(recs)
    out = []
    for r in recs:
        if unit_of(r[0]) or (len(r) == 1 and has_unit and _TEST.fullmatch(r[0])):
            out.append((unit_of(r[0]) or r[0], join(r[1:])))
        elif has_unit and len(r) > 1 and not marked:
            out.append((r[0], join(r[1:])))
        else:
            out.append(("", join(r)))
    return out


def drop_marks(lines):
    """묶지 못한 글에서 날짜·요일·시각 줄만 뺌. 두 가지 넘게 되풀이될 때만(원소 '금' 한 줄 같은 것을 지키려고)."""
    kinds = [kind(v) for v in lines]
    if sum(kinds.count(k) >= 2 for k in set(kinds) - {None}) < 2:
        return lines
    return [v for v, k in zip(lines, kinds) if not k]
