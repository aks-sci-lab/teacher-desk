"""엑셀에서 복사한 표 글(탭으로 나뉜 줄) 다듬기.

엑셀은 칸 안에 줄 바꿈이나 큰따옴표가 있으면 그 칸을 큰따옴표로 감싸고, 안의 큰따옴표는 두 개로 적어 준다.
줄마다 그대로 나누면 한 줄이 둘로 쪼개지고 따옴표가 남으므로, 나누기 전에 그 칸만 한 줄로 편다."""

import re

_QUOTED = re.compile(r'(?:(?<=[\t\n])|\A)"((?:[^"]|"")*)"(?=[\t\n]|\Z)')


def one_line_cells(text):
    """따옴표로 감싼 칸을 한 줄 글로. 엑셀이 감싼 것이 아니면(안에 줄 바꿈도 겹따옴표도 없음) 그대로 둔다."""
    def flat(m):
        inner = m.group(1)
        if "\n" not in inner and '""' not in inner:
            return m.group(0)
        return re.sub(r"\s*\n\s*", " ", inner).replace('""', '"').strip()
    return _QUOTED.sub(flat, str(text or "").replace("\r\n", "\n").replace("\r", "\n"))
