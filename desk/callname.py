"""성을 빼고 부른 학생 알아보기: '가온이 결석계 써 줘' → 담임 명단의 '김가온' (2026-12-27 진짜 AI 시험에서 나온 고장).

- 결석계·조퇴증처럼 학생을 정해야 하는 말이 글에 있을 때만 봄. '하늘'·'하나'처럼 흔한 낱말이기도 한 이름은 그 말과 같은 토막에 있을 때만
  ('가을 소풍 일정 넣고 …'의 '가을'을 학생으로 보지 않게). '가온 선생님'은 학생이 아님.
- 같은 이름이 여럿이면 짐작하지 않고 모두 돌려줌 → 카드에서 선생님이 고름.
이름은 이 PC 안에서만 견줌(밖으로 나가는 글은 지금처럼 ai.ask 가 가림).
"""

import re

from .privacynames import COMMON, NOT_NAMES, SURNAMES, _given

P_ORDER = re.compile(r"결석|병결|인정결|공결|기타결|무단|조퇴|외출|지각")
P_CUT = re.compile(r"[.!?~,\n]|(?<![다라자냐])고(?![가-힣])|(?:다음|뒤|후)(?:에)?(?=\s)|(?:줘요?|주세요)(?=\s)")
_JOSA = r"(?:이(?:가|는|를|도|의|랑|한테|에게|네|만)|이|가|은|는|을|를|도|의|랑|이랑|한테|에게)?"
_NOT_STUDENT = r"(?!\s*(?:선생|쌤|샘|교사|부장|교감|교장))"


def _pieces(text):
    """이어 주는 말에서 자른 토막들 (시작, 끝)."""
    at = 0
    for m in P_CUT.finditer(text):
        yield at, m.end()
        at = m.end()
    yield at, len(text)


def find(text, students, alone=False):
    """→ [(시작, 끝, 부른 이름, [학생…])]. alone: 이름 칸처럼 이름만 적은 글(결석·조퇴 같은 말이 없어도 봄)."""
    text = text or ""
    if not alone and not P_ORDER.search(text):
        return []
    who = {}
    for s in students:
        g = _given(s["name"] or "")
        if len(g) >= 2 and s["name"] not in text:
            who.setdefault(g, []).append(s)
    if not who:
        return []
    rx = re.compile(rf"(?<![가-힣])(?:([가-힣])\s)?({'|'.join(sorted(map(re.escape, who), key=len, reverse=True))}){_JOSA}(?![가-힣]){_NOT_STUDENT}")
    out = []
    for a, b in _pieces(text):
        near = alone or P_ORDER.search(text[a:b])
        for m in rx.finditer(text, a, b):
            g, sur = m.group(2), m.group(1)
            if not near and (g in COMMON or g in NOT_NAMES):
                continue
            hit = who[g]
            if sur and sur in SURNAMES and any(s["name"][0] == sur for s in hit):   # '김 가온'
                hit = [s for s in hit if s["name"][0] == sur]
                out.append((m.start(1), m.end(2), g, hit))
            else:
                out.append((m.start(2), m.end(2), g, hit))
    return out


def expand(text, students):
    """누구인지 하나로 정해지는 이름은 성까지 채운 글로. → (글, {여럿인 이름: [학생…]})"""
    many, out = {}, text or ""
    for a, b, g, hit in reversed(find(text, students)):
        if len(hit) == 1:
            out = out[:a] + hit[0]["name"] + out[b:]
        else:
            many[g] = hit
    return out, many


def choices(text, students, alone=False):
    """고르게 할 학생들 [{number, name}] — 같은 이름이 여럿일 때만, 아니면 []."""
    hits = [hit for *_, hit in find(text, students, alone)]
    if not hits:   # 성까지 같은 학생이 둘인 반
        full = [s for s in students if len(s["name"] or "") >= 2 and s["name"] in (text or "")]
        hits = [full] if len(full) > 1 and len({s["name"] for s in full}) == 1 else []
    return [{"number": s["number"], "name": s["name"]} for s in hits[0]] if len(hits) == 1 and len(hits[0]) > 1 else []


def ask_which(found):
    """'가온 학생이 둘 이상이에요' 알림."""
    return f"같은 이름의 학생이 {len(found)}명이에요. 누구인지 골라 주세요."
