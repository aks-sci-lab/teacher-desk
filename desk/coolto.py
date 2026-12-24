"""여러 분께 보내는 쪽지의 받는 사람 (AI 채팅창): '서마루, 박노을 선생님께'·'서마루 선생님과 박노을 선생님께'.

12-24 점검: 마지막 한 분만 잡히고 나머지가 말없이 빠졌음 → 이어 적은 이름을 모두 찾고, 조직도에 없는 분이 있으면 알려 보내지 않게.
"""

import re
from itertools import product

from . import coolsend

MAX_NAMES = 30
MAX_CHOICES = 8
_TITLE = r"(?:선생님|선생|쌤|샘|부장님|부장|교감님|교감|교장님|교장|님)?"
P_BEFORE = re.compile(r"(?<![가-힣])([가-힣]{2,4}?)\s*" + _TITLE + r"\s*(?:(?:에게|께|한테)\s*)?(,|，|、|·|및|그리고|하고|이랑|랑|와|과)\s*$")
P_AFTER = re.compile(r"\s*(?:,|，|、|·|및|그리고|하고|와|과)?\s*([가-힣]{2,4}?)\s*" + _TITLE + r"\s*(?:에게|께|한테)(?![가-힣])")
SUBJECTS = {"수학", "과학", "체육", "미술", "음악", "한문", "행정", "생물", "화학", "물리", "역사", "일반", "공통", "정보", "특수", "가정", "기술"}


def _final(word):
    """받침이 있는지 ('김가온과'·'서마루와' 처럼 앞말에 맞는 조사만 이어 적은 이름으로 봄)."""
    return (ord(word[-1]) - 0xAC00) % 28 != 0


def expand(text, m):
    """받는 사람 하나를 찾은 결과 m 의 앞뒤로 이어 적은 이름까지 → ([이름들], 시작 자리, 끝 자리)."""
    names, start, end = [m.group(1)], m.start(), m.end()
    while len(names) < MAX_NAMES:
        b = P_BEFORE.search(text[:start])
        if not b:
            break
        name, joint = b.group(1), b.group(2)
        said = text[b.start():b.start(2)].strip()      # '서마루 선생님' + '과' 처럼 바로 앞말에 맞는 조사인지
        if joint in "와과" and (said in SUBJECTS or _final(said) != (joint == "과")):
            break                                      # '행정과 박노을 선생님께' 의 '과' 는 부서 이름
        names.insert(0, name)
        start = b.start()
    while len(names) < MAX_NAMES:
        a = P_AFTER.match(text, end)
        if not a:
            break
        names.append(a.group(1))
        end = a.end()
    return list(dict.fromkeys(names)), start, end


def split(text):
    return [n for n in dict.fromkeys(x.strip() for x in re.split(r"[,，、·;]", text or "")) if n]


def find(text, finder=None):
    """'서마루, 박노을' → 고를 줄들. 한 분이면 조직도의 같은 이름들, 여러 분이면 [사람 목록](한 통)들 — 같은 이름이 있으면 경우마다 한 줄."""
    finder = finder or coolsend.find_people
    names = split(text)
    if len(names) < 2:
        return finder(names[0] if names else "")
    found = [finder(n) for n in names]
    lost = [n for n, f in zip(names, found) if not f]
    if lost:
        raise coolsend.SendError("조직도에서 찾지 못한 분이 있습니다: " + ", ".join(lost) + ". 이름을 고친 뒤 다시 찾아 주세요.")
    count = 1
    for f in found:
        count *= len(f)
    if count > MAX_CHOICES:
        raise coolsend.SendError("이름이 같은 분이 많아 여기서는 고를 수 없습니다. 왼쪽 메신저의 조직도에서 골라 보내 주세요.")
    return [list(c) for c in product(*found)]


def show(entry, group=False):
    """화면에 보일 한 줄 (사람 정보의 조직도 줄은 보내지 않음)."""
    if not isinstance(entry, list):
        return {"name": entry["name"], "dept": entry["dept"]}
    if group:
        return {"name": f"{entry[0]['dept']} 전체 {len(entry)}명", "dept": "나 빼고", "names": [p["name"] for p in entry]}
    return {"name": f"{len(entry)}명 한 통", "dept": ", ".join(f"{p['name']}({p['dept'] or '부서 없음'})" for p in entry)}
