"""같은 폴더에 있는 '복사본' 파일 하나로 줄이기 (실제 업무 점검 12-09).

윈도우·크롬·쿨메신저가 같은 파일을 또 받으면 '회의록 (2).hwpx'·'회의록 - 복사본.hwpx' 처럼
이름만 다른 사본이 같은 폴더에 생김. 문서 작성 참고 파일·채팅 '답에 쓴 파일' 에서는
같은 것이 두 번 골라져 자리만 차지하므로 하나만 남김.

'최종'·'수정'·날짜·v2 같은 판 표시는 내용이 다를 수 있어 그대로 둠(정리 도우미의 '여러 판' 몫).
"""
import re

_TAIL = re.compile(r"(?:\s*\(\d{1,2}\)|\s*\[\d{1,2}\]|(?:\s+|\s*[-_]\s*)(?:복사본|사본|copy))+$", re.I)   # '등사본' 같은 낱말은 안 뗌
_HEAD = re.compile(r"^(?:복사본|사본|copy\s*of)\s*[-_]?\s*", re.I)


def copy_key(path):
    """'업무/회의록 (2).hwpx' → '업무/회의록.hwpx' (폴더·확장자는 그대로, 큰·작은 글자 무시)."""
    p = str(path).replace("\\", "/")
    folder, _, name = p.rpartition("/")
    stem, dot, ext = name.rpartition(".")
    if not dot:
        stem, ext = name, ""
    base = _TAIL.sub("", _HEAD.sub("", stem)).strip() or stem
    return f"{folder}/{base}.{ext}".lower()


def is_copy(path):
    p = str(path).replace("\\", "/").rpartition("/")[2]
    stem = p.rpartition(".")[0] or p
    return bool(_TAIL.search(stem) or _HEAD.match(stem))


def one_copy(items, path=lambda x: x):
    """점수 순 목록에서 사본은 하나만: 같은 묶음의 첫 자리에 사본 표시가 없는 이름을 둠(없으면 첫 것)."""
    seen, out = {}, []
    for it in items:
        k = copy_key(path(it))
        if k not in seen:
            seen[k] = len(out)
            out.append(it)
        elif is_copy(path(out[seen[k]])) and not is_copy(path(it)):
            out[seen[k]] = it   # 원래 이름 파일이 뒤에 있으면 그것을 남김(자리는 앞 것)
    return out
