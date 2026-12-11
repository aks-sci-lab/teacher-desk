"""옛 엑셀(.xls, BIFF8) 쓰기 — 표 하나짜리 작은 파일만.

에듀파인 품의등록 품목 [파일] 올리기는 에듀파인이 내려 주는 '품목내역통합.xls'(옛 엑셀) 양식을 받는다
(선생님 12-10 "엑셀 양식이 달라"). 표준 라이브러리만 쓰므로 필요한 기록만 직접 쓴다:
- 통 파일(CFB) 안에 'Workbook' 흐름 하나. 4096 바이트보다 작으면 0 으로 채워 작은 흐름 표(mini stream)를 쓰지 않음.
- 글자는 LABEL(유니코드), 숫자는 NUMBER. 글꼴·모양은 기본 하나, 칸 너비만.
읽는 쪽 시험은 tests/test_xlswrite.py (LibreOffice 가 있으면 그것으로도 열어 봄).
"""
import struct

_END = 0xFFFFFFFE      # 사슬 끝
_FREE = 0xFFFFFFFF
_FATSECT = 0xFFFFFFFD


def _rec(rid, data=b""):
    return struct.pack("<HH", rid, len(data)) + data


def _ustr16(s):
    """BIFF8 글자: 길이 2바이트 + 표시 1바이트(1 = UTF-16) + 글자."""
    return struct.pack("<HB", len(s), 1) + s.encode("utf-16-le")


def _ustr8(s):
    return struct.pack("<BB", len(s), 1) + s.encode("utf-16-le")


def _font():
    # 높이 10pt(200), 굵기 400, 문자 집합 129(한글), 이름 '맑은 고딕'
    return _rec(0x0031, struct.pack("<HHHHHBBBB", 200, 0, 0x7FFF, 400, 0, 0, 0, 129, 0) + _ustr8("맑은 고딕"))


def _xf(style):
    flags = 0xFFF5 if style else 0x0001          # 모양 XF(부모 없음) / 칸 XF(부모 0)
    used = 0xF4 if style else 0x00
    return _rec(0x00E0, struct.pack("<HHHBBBBIIH", 0, 0, flags, 0x20, 0, 0, used, 0, 0, 0x20C0))


def _sheet(rows, widths):
    """시트 흐름(BOF~EOF). rows = [[값…]…], 글자는 str, 숫자는 int/float, 빈칸은 '' 또는 None."""
    nrows = len(rows)
    ncols = max((len(r) for r in rows), default=0)
    out = [_rec(0x0809, struct.pack("<HHHHII", 0x0600, 0x0010, 0x0DBB, 0x07CC, 0, 6))]
    out.append(_rec(0x0055, struct.pack("<H", 8)))                       # 기본 칸 너비
    for c, w in enumerate(widths):
        out.append(_rec(0x007D, struct.pack("<HHHHHH", c, c, int(w), 15, 0, 0)))
    out.append(_rec(0x0200, struct.pack("<IIHHH", 0, nrows, 0, ncols, 0)))
    for r, row in enumerate(rows):
        for c, v in enumerate(row):
            if v is None or v == "":
                continue
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                out.append(_rec(0x0204, struct.pack("<HHH", r, c, 15) + _ustr16(str(v)[:255])))
            else:
                out.append(_rec(0x0203, struct.pack("<HHHd", r, c, 15, float(v))))
    out.append(_rec(0x023E, struct.pack("<HHHHHHHHH", 0x06B6, 0, 0, 0x40, 0, 0, 0, 0, 0)))   # 18 바이트(20 이면 에듀파인·POI 가 못 읽음, 12-11)
    out.append(_rec(0x000A))
    return b"".join(out)


def workbook_stream(sheet_name, rows, widths):
    head = [
        _rec(0x0809, struct.pack("<HHHHII", 0x0600, 0x0005, 0x0DBB, 0x07CC, 0, 6)),
        _rec(0x0042, struct.pack("<H", 0x04B0)),                         # 글자 코드 UTF-16
        _rec(0x003D, struct.pack("<HHHHHHHHH", 0x0168, 0x001E, 0x3FCF, 0x2A4E, 0x0038, 0, 0, 1, 0x0258)),
        _rec(0x0022, struct.pack("<H", 0)),                              # 1900 날짜
    ]
    head += [_font() for _ in range(4)]
    head += [_xf(True) for _ in range(15)] + [_xf(False)]
    head.append(_rec(0x0293, struct.pack("<HBB", 0x8000, 0, 0xFF)))      # 'Normal' 모양
    bound_at = sum(len(x) for x in head)
    name = _ustr8(sheet_name)
    tail = [_rec(0x000A)]
    globals_len = bound_at + 4 + 6 + len(name) + sum(len(x) for x in tail)
    head.append(_rec(0x0085, struct.pack("<IBB", globals_len, 0, 0) + name))
    return b"".join(head + tail) + _sheet(rows, widths)


def cfb(stream, name="Workbook"):
    """흐름 하나를 담은 통 파일(512 바이트 섹터, 판 3). 4096 바이트보다 작으면 엑셀·에듀파인처럼 작은 흐름(64 바이트 칸)에 담음
    (12-11: 0 으로 채워 4096 을 넘기던 것 → 흐름 끝에 빈 기록이 붙어 에듀파인이 시트를 못 읽음)."""
    small = len(stream) < 4096
    if small:
        mini = stream + b"\0" * (-len(stream) % 64)
        n_mini = len(mini) // 64
        data = mini + b"\0" * (-len(mini) % 512)          # 작은 흐름 그릇(루트가 가짐)
        n_minifat = -(-n_mini // 128)
    else:
        data = stream + b"\0" * (-len(stream) % 512)
        n_mini = n_minifat = 0
    n_data = len(data) // 512
    n_fat = 1
    while n_fat * 128 < n_fat + 1 + n_minifat + n_data:
        n_fat += 1
    if n_fat > 109:
        raise ValueError("파일이 너무 커요")
    dir_sect = n_fat
    minifat_at = n_fat + 1
    first = minifat_at + n_minifat
    chain = lambda start, n: [start + i + 1 for i in range(n - 1)] + [_END]  # noqa: E731
    fat = [_FATSECT] * n_fat + [_END] + (chain(minifat_at, n_minifat) if n_minifat else []) + chain(first, n_data)
    fat += [_FREE] * (n_fat * 128 - len(fat))

    def entry(nm, typ, child, start, size):
        enc = (nm + "\0").encode("utf-16-le") if nm else b""
        return (enc.ljust(64, b"\0") + struct.pack("<HBBIII", len(enc), typ, 1, _FREE, _FREE, child)
                + b"\0" * 16 + struct.pack("<I", 0) + b"\0" * 16 + struct.pack("<IIi", start, size, 0))
    if small:
        dirs = entry("Root Entry", 5, 1, first, len(data)) + entry(name, 2, _FREE, 0, len(stream))
        minifat = chain(0, n_mini) + [_FREE] * (n_minifat * 128 - n_mini)
        minifat_b = struct.pack(f"<{len(minifat)}I", *minifat)
    else:
        dirs = entry("Root Entry", 5, 1, _END, 0) + entry(name, 2, _FREE, first, len(data))
        minifat_b = b""
    dirs += (b"\0" * 64 + struct.pack("<HBBIII", 0, 0, 0, _FREE, _FREE, _FREE) + b"\0" * 48) * 2
    difat = list(range(n_fat)) + [_FREE] * (109 - n_fat)
    header = (bytes.fromhex("D0CF11E0A1B11AE1") + b"\0" * 16
              + struct.pack("<HHHHH", 0x3E, 3, 0xFFFE, 9, 6) + b"\0" * 6
              + struct.pack("<IIIIIIIII", 0, n_fat, dir_sect, 0, 4096, minifat_at if small else _END, n_minifat, _END, 0)
              + struct.pack("<109I", *difat))
    return header + struct.pack(f"<{len(fat)}I", *fat) + dirs + minifat_b + data


def write(sheet_name, rows, widths):
    """옛 엑셀(.xls) 바이트. widths 는 칸 너비(1/256 글자 단위, 예: 3600)."""
    return cfb(workbook_stream(sheet_name, rows, widths))
