"""비슷한 파일 가운데 최신을 먼저 (선생님 2026-12-22 "참고는 비슷한 파일중 가장 최신을 우선 추천").

파일을 추천하는 곳(평가계획서 후보·파일 올리기 추천·쪽지 관련 자료·문서 작성 참고 찾기·여러 판 묶기)이 함께 씀.
- 닮은 정도(점수 순)가 먼저. 같은 묶음(이름에서 학년도·학기·판 표시를 떼면 같은 문서)이 차지한 자리 안에서만 최신부터 다시 놓음
  → 관련 없는 최신 파일이 위로 올라오지 않음.
- 최신: 이름에 적힌 학년도(없으면 받은 학년도) → 이름에 적힌 학기 → 고친 날(하루 단위). 그날이 같을 때만 '최종·제출·수정'을 봄.
- 이름만 있고 내용이 이 PC 에 없는 파일(Synology 껍데기 등)은 맨 뒤로.
"""

import re
from pathlib import Path, PurePosixPath

NAME_YEAR = re.compile(r"(20\d\d)\s*학년도")
NAME_TERM = re.compile(r"([12])\s*학기")
FORM_END = re.compile(r"(양식|서식)$")
VERSION_WORDS = (("최종", 3), ("제출", 2), ("수정", 1))
OPEN_CHECKS = 12          # 이름만 있는 파일로 의심될 때 실제로 열어 보는 수


def _name(path):
    return PurePosixPath(str(path).replace("\\", "/")).name


def name_year(path, other=None):
    """이름에 적힌 학년도 (폴더·고친 날로 짐작한 other 보다 믿음)."""
    m = NAME_YEAR.search(_name(path))
    return int(m.group(1)) if m else other


def key(path, year=None, mtime=None):
    """클수록 최신."""
    name = _name(path)
    term = NAME_TERM.search(name)
    mark = max((n for w, n in VERSION_WORDS if w in name), default=0)
    return (name_year(path, year) or 0, int(term.group(1)) if term else 0, int((mtime or 0) // 86400), mark, mtime or 0)


def family(path, keep_year=False, keep_term=False):
    """해마다·학기마다 새로 만드는 같은 문서의 묶음 이름. 이름이 너무 짧게 남으면 묶지 않음(None)."""
    from .filegroup import version_key
    stem = version_key(path)[:-len(PurePosixPath(_name(path)).suffix) or None]
    left = re.sub(r"[1-2]학기", "", re.sub(r"20\d\d(학년도)?", "", stem))
    if len(left) < 3:
        return None
    term = NAME_TERM.search(_name(path)) if keep_term else None
    return (left, name_year(path) if keep_year else None, term and term.group(1))


def _join_forms(spots, names):
    """'○○ 평가서 양식'(작년)과 '○○ 평가서(배부용)'(올해)처럼 '양식' 이 붙고 안 붙은 묶음을 하나로.
    이름에 적힌 해가 모두 있고 겹치지 않을 때만 — 같은 해의 빈 양식과 채운 문서는 다른 문서."""
    for fam in [f for f in spots if FORM_END.search(f[0])]:
        plain = (FORM_END.sub("", fam[0]), *fam[1:])
        if plain not in spots or len(plain[0]) < 3:
            continue
        a, b = ({name_year(names[i]) for i in spots[f]} for f in (fam, plain))
        if None not in a | b and not a & b:
            spots[plain] = sorted(spots[plain] + spots.pop(fam))


def order(items, path, year, mtime, keep_year=False, text="", fixed=lambda x: False):
    """점수 순 목록 → 같은 묶음끼리만 자리를 바꿔 최신부터.
    keep_year: 해를 정해서 찾는 중이면(작년 시수표, '2025학년도 …') 다른 해끼리는 바꾸지 않음.
    text: 찾을 말 — 학기가 적혀 있으면('2학기 회의록') 다른 학기끼리도 안 바꿈. fixed: 자리를 지킬 것(전에 고른 파일)."""
    spots, keep_term = {}, bool(NAME_TERM.search(text or ""))
    for i, x in enumerate(items):
        fam = None if fixed(x) else family(path(x), keep_year, keep_term)
        if fam:
            spots.setdefault((fam, year(x)) if keep_year else fam, []).append(i)
    if not keep_year:
        _join_forms(spots, [path(x) for x in items])
    out = list(items)
    for at in spots.values():
        if len(at) > 1:
            best = sorted((items[i] for i in at), key=lambda x: key(path(x), year(x), mtime(x)), reverse=True)
            for i, x in zip(at, best):
                out[i] = x
    return out


def asks_year(text, this_year):
    """'2025학년도'·'작년'·'2027 편성안' 처럼 해를 정해서 찾는 말인지."""
    from . import foldersearch
    t = text or ""
    return bool(foldersearch.HAKNYEON.search(t)) or foldersearch.target_year(t, this_year) not in (this_year, None)


def no_content(path, error, checks):
    """이름만 있고 내용이 이 PC 에 없는 파일인지. 의심될 때(색인이 못 열었거나 동기화 파일)만 첫 글자를 읽어 봄.
    checks: [남은 횟수] — 다 쓰면 색인 기록을 믿음."""
    from .collect import cloud_only
    failed = (error or "").startswith("열지 못함")
    path = Path(path)
    try:
        if not failed and not cloud_only(path.stat()):
            return False
    except OSError:
        return failed
    if checks[0] <= 0:
        return True
    checks[0] -= 1
    try:
        with path.open("rb") as f:
            f.read(1)
        return False
    except OSError:
        return True
