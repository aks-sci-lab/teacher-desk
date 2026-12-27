"""가린 이름을 되돌릴 때 토씨 맞추기: AI 는 '[학생2]는' 이라고 쓰므로 그대로 바꾸면 '이하늘는' 이 됨 (12-28 진짜 AI 시험)."""

import re

PAIRS = {"은": "는", "이": "가", "을": "를", "과": "와"}      # 받침 있을 때 → 없을 때
_BY = {**{k: (k, v) for k, v in PAIRS.items()}, **{v: (k, v) for k, v in PAIRS.items()}}
TAIL = r"(?:(은|는|이|가|을|를|과|와)(?![가-힣]))?"           # 토씨 한 글자로 끝날 때만 ('이라고'·'가정' 은 그대로)


def join(name, josa):
    """이름 + 토씨. 이름이 한글로 끝나지 않으면 토씨는 그대로."""
    if not josa:
        return name
    last = ord(name[-1]) - 0xAC00 if name else -1
    if not 0 <= last < 11172:
        return name + josa
    return name + _BY[josa][0 if last % 28 else 1]
