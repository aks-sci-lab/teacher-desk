"""전해 달라는 말을 쪽지 말씨로 (12-28 점검): '참석한다고 전해 줘' → '참석합니다.', '자료 보내 달라고' → '자료 보내 주세요.'.

끝말 하나만 고침. 바꿀 줄 모르는 끝말은 그대로 두고, 보내기 전에 선생님이 칸에서 고칠 수 있음.
"""

import re

_N, _L, _B = 4, 8, 17   # 받침 번호: ㄴ·ㄹ·ㅂ


def _with_final(ch, final):
    base = ord(ch) - 0xAC00
    return chr(0xAC00 + base - base % 28 + final)


def _statement(stem):
    """'참석한' → '참석합니다', '늦는'·'좋' → '늦습니다'·'좋습니다', '아프' → '아픕니다'."""
    last = stem[-1]
    if not "가" <= last <= "힣":
        return None
    final = (ord(last) - 0xAC00) % 28
    if last == "는" and len(stem) > 1 and (ord(stem[-2]) - 0xAC00) % 28:   # 먹는다·늦는다
        return stem[:-1] + "습니다"
    if final in (0, _N, _L):   # 간다 → 갑니다, 아프다 → 아픕니다, 길다 → 깁니다
        return stem[:-1] + _with_final(last, _B) + "니다"
    return stem + "습니다"


def polite(text):
    """전할 말의 '…다고·…라고' 를 '…습니다.'·'… 주세요.' 로. 그런 끝말이 아니면 None."""
    m = re.fullmatch(r"(.*?)(다|라)고", (text or "").strip(), re.S)
    if not m or not m[1].strip():
        return None
    stem, end = m[1], m[2]
    if end == "다" and stem.endswith("니"):   # 이미 '참석합니다'
        return f"{stem}다."
    if end == "다":
        return (_statement(stem) or stem + "다") + "."
    for tail, new in (("달", "주세요"), ("하", "해 주세요"), ("오", "와 주세요"), ("이", "입니다")):   # 보내 달라고·제출하라고·오라고·회의이라고
        if stem.endswith(tail):
            return stem[:-1] + new + "."
    return stem + ("라." if stem[-1] in "가내주보쓰키치리두서기마" else "입니다.")   # '가라고' 는 그대로, '회의라고' → '회의입니다.'
