"""여러 분께 보내는 쪽지의 받는 사람 (AI 채팅창): '서마루, 박노을 선생님께'·'서마루 선생님과 박노을 선생님께'.

12-24 점검: 마지막 한 분만 잡히고 나머지가 말없이 빠졌음 → 이어 적은 이름을 모두 찾음.
주소록에서 찾기·같은 이름 고르기는 화면의 쓰기 칸이 함 (web/js/views/msgwho.js, 2026-12-25).
"""

import re

MAX_NAMES = 30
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
