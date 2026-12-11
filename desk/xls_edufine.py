"""에듀파인 품목 [파일] 올리기 양식(품목내역통합.xls)을 뼈대로 쓴 옛 엑셀 만들기.

12-11 학교 PC: 데스크가 처음부터 만든 .xls 를 올리면 에듀파인이 "읽을 시트가 없다"고 함. 원본 양식에 붙여 넣으면 들어감.
원본은 에듀파인 서버가 만든 파일(글자 묶음표 SST·줄 기록 ROW·작은 흐름). 그래서 원본의 Workbook 흐름을 그대로 두고
- 글자 묶음표(SST)만 새로 쓰고(줄마다 머리 5칸 + 물건 칸), 시트 위치(BOUNDSHEET)를 맞추고,
- 시트의 크기(DIMENSIONS)·줄(ROW)·칸(LABELSST/NUMBER)만 바꾼다. 위치표(INDEX·DBCELL)·EXTSST 는 뺀다(읽는 쪽이 안 씀).
TEMPLATE 은 원본 양식의 Workbook 흐름(개인정보 없음: 머리 글자·글꼴·모양뿐, 만든 곳 표시는 서버 이름 'jeus').
"""
import base64
import struct

from . import xlswrite

TEMPLATE = base64.b64decode(
    "CQgQAAAGBQDTEMwHQQAAAAYAAACSAOIAOABZWVsA////AKSkpQAAAAAA09TYAP//AAD/AP8AAP//AIAAAAAAgAAAAACAAICAAACA"
    "AIAAAICAAMDAwACAgIAAmZn/AJkzZgD//8wAzP//AGYAZgD/gIAAAGbMAMzM/wAAAIAA/wD/AP//AAAA//8AgACAAIAAAAAAgIAA"
    "AAD/AADM/wDM//8AzP/MAP//mQCZzP8A/5nMAMyZ/wD/zJkAM2b/ADPMzACZzAAA/8wAAP+ZAAD/ZgAAZmaZAJaWlgAAM2YAM5lm"
    "AAAzAAAzMwAAmTMAAJkzZgAzM5kAMzMzAOEAAgCwBMEAAgAAAOIAAABcAHAABAAAamV1cyAgICAgICAgICAgICAgICAgICAgICAg"
    "ICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAg"
    "ICAgICAgIEIAAgCwBGEBAgAAAD0BAgAAAJwAAgAOABkAAgAAABIAAgAAABMAAgAAAK8BAgAAALwBAgAAAD0AEgBoAQ4BXDq+IzgA"
    "AAAAAAEAWAJAAAIAAACNAAIAAAAiAAIAAAAOAAIAAQC3AQIAAADaAAIAAAAxABUAyAAAAP9/kAEAAAAAAAAFAEFyaWFsMQAVAMgA"
    "AAD/f5ABAAAAAAAABQBBcmlhbDEAFQDIAAAA/3+QAQAAAAAAAAUAQXJpYWwxABUAyAAAAP9/kAEAAAAAAAAFAEFyaWFsMQAVALQA"
    "AAAJALwCAAAAAAAABQBEb3R1bTEAFQC0AAAACQC8AgAAAAAAAAUARG90dW0xABUAtAAAAAsAkAEAAAAAAAAFAERvdHVtMQAVALQA"
    "AAALAJABAAAAAAAABQBEb3R1bTEAFQC0AAAACwCQAQAAAAAAAAUARG90dW0eBBoABQAVAAAiJCIjLCMjMF8pOygiJCIjLCMjMCke"
    "BB8ABgAaAAAiJCIjLCMjMF8pO1tSZWRdKCIkIiMsIyMwKR4EIAAHABsAACIkIiMsIyMwLjAwXyk7KCIkIiMsIyMwLjAwKR4EJQAI"
    "ACAAACIkIiMsIyMwLjAwXyk7W1JlZF0oIiQiIywjIzAuMDApHgQsACoAJwAAXygqICMsIyMwXyk7XygqICgjLCMjMCk7XygqICIt"
    "Il8pO18oQF8pHgQ1ACkAMAAAXygiJCIqICMsIyMwXyk7XygiJCIqICgjLCMjMCk7XygiJCIqICItIl8pO18oQF8pHgQ9ACwAOAAA"
    "XygiJCIqICMsIyMwLjAwXyk7XygiJCIqICgjLCMjMC4wMCk7XygiJCIqICItIj8/Xyk7XyhAXykeBDQAKwAvAABfKCogIywjIzAu"
    "MDBfKTtfKCogKCMsIyMwLjAwKTtfKCogIi0iPz9fKTtfKEBfKR4EDACkAAcAACMsIyMwXyDgABQAAAAAAPX/IAAAAAAAAAAAAAAA"
    "wCDgABQAAQAAAPX/IAAA9AAAAAAAAAAAwCDgABQAAQAAAPX/IAAA9AAAAAAAAAAAwCDgABQAAgAAAPX/IAAA9AAAAAAAAAAAwCDg"
    "ABQAAgAAAPX/IAAA9AAAAAAAAAAAwCDgABQAAAAAAPX/IAAA9AAAAAAAAAAAwCDgABQAAAAAAPX/IAAA9AAAAAAAAAAAwCDgABQA"
    "AAAAAPX/IAAA9AAAAAAAAAAAwCDgABQAAAAAAPX/IAAA9AAAAAAAAAAAwCDgABQAAAAAAPX/IAAA9AAAAAAAAAAAwCDgABQAAAAA"
    "APX/IAAA9AAAAAAAAAAAwCDgABQAAAAAAPX/IAAA9AAAAAAAAAAAwCDgABQAAAAAAPX/IAAA9AAAAAAAAAAAwCDgABQAAAAAAPX/"
    "IAAA9AAAAAAAAAAAwCDgABQAAAAAAPX/IAAA9AAAAAAAAAAAwCDgABQAAAAAAAEAIAAAAAAAAAAAAAAAwCDgABQAAQArAPX/IAAA"
    "+AAAAAAAAAAAwCDgABQAAQApAPX/IAAA+AAAAAAAAAAAwCDgABQAAQAsAPX/IAAA+AAAAAAAAAAAwCDgABQAAQAqAPX/IAAA+AAA"
    "AAAAAAAAwCDgABQAAQAJAPX/IAAA+AAAAAAAAAAAwCDgABQABQAAAAEAGgAAOBERCgUKBQAECCDgABQABgAAAAEAGgAAOBARCAUK"
    "BQAECCDgABQABwAAAAEAGgAAOBEQDAYIBgAECSDgABQACAAAAAEAGgAAOBAQCAYIBgAECSDgABQACQCkAAEAGwAAOBAQCAYIBgAE"
    "CSCTAgQAEIAD/5MCBAARgAb/kwIEABKABP+TAgQAE4AH/5MCBAAAgAD/kwIEABSABf9gAQIAAACFABAAyAcAAAAABAGI1Km6tLDt"
    "xYwABAABAAEA6wBaAA8AAPBSAAAAAAAG8BgAAAABBAAAAgAAAAEAAAABAAAAAQAAAAEAAAAzAAvwEgAAAL8ACAAIAIEBQQAACMAB"
    "QAAACEAAHvEQAAAADQAACAwAAAgXAAAI9wAAEK4BBAABAAEEFwAIAAEAAAAAAAAA/AAvAAUAAAAFAAAAAgABtLCpxgIAAdytqawC"
    "AAHosgTHAgABGMLJtwQAAQjGwcDosgCs/wAKAAgAjwcAAAwAAAAKAAAACQgQAAAGEAC7DcwHwQAAAAYAAAALAhQAAAAAAAAAAAAB"
    "AAAAAAAAAAYJAAANAAIAAQAMAAIAZAAPAAIAAQARAAIAAAAQAAgA/Knx0k1iUD9fAAIAAQAqAAIAAAArAAIAAACCAAIAAQCAAAgA"
    "AAAAAAAAAAAlAgQAAAD/AIEAAgDBBBQAAAAVAAAAgwACAAAAhAACAAAAoQAiAAEAZAABAAEAAQACACwBLAEAAAAAAADgPwAAAAAA"
    "AOA/AQBVAAIACAB9AAwAAAAEABAODwACAAIAAAIOAAAAAAABAAAAAAAFAAAACAIQAAAAAAAFAP8AAAAAAAABDwD9AAoAAAAAABUA"
    "AAAAAP0ACgAAAAEAFgABAAAA/QAKAAAAAgAWAAIAAAD9AAoAAAADABYAAwAAAP0ACgAAAAQAFgAEAAAA1wAGAFoAAAAAAOwAUAAP"
    "AALwSAAAABAACPAIAAAAAQAAAAAEAAAPAAPwMAAAAA8ABPAoAAAAAQAJ8BAAAAAAAAAAAAAAAP8DAAD/AAAAAgAK8AgAAAAABAAA"
    "BQAAAD4CEgC2BgAAAABAAAAAAAAAAAAAAAAdAA8AAwAAAAAAAAEAAAAAAAAACgAAAA=="
)
HEAD = ["내용", "규격", "단위", "수량", "예상단가"]
XF_HEAD = (0x15, 0x16, 0x16, 0x16, 0x16)   # 원본 머리 칸 모양
XF_CELL = 0x0F                              # 기본 칸 모양


def _records(data):
    out, pos = [], 0
    while pos + 4 <= len(data):
        rid, ln = struct.unpack_from("<HH", data, pos)
        out.append((rid, data[pos + 4:pos + 4 + ln]))
        pos += 4 + ln
    return out


def _rec(rid, body):
    return struct.pack("<HH", rid, len(body)) + body


def _sst(strings, total):
    """글자 묶음표. 한 기록은 8224 바이트까지라 넘치면 CONTINUE 로(글자 하나는 쪼개지 않음)."""
    recs, cur, first = [], struct.pack("<II", total, len(strings)), True
    for s in strings:
        wide = any(ord(ch) > 0xFF for ch in s)
        enc = struct.pack("<HB", len(s), 1 if wide else 0) + (s.encode("utf-16-le") if wide else s.encode("latin-1"))
        if len(cur) + len(enc) > 8224:
            recs.append(_rec(0x00FC if first else 0x003C, cur))
            cur, first = b"", False
        cur += enc
    recs.append(_rec(0x00FC if first else 0x003C, cur))
    return b"".join(recs)


def workbook(rows):
    """rows = [[내용, 규격, 단위, 수량, 예상단가], …] (머리 줄은 넣지 않음) → Workbook 흐름 바이트."""
    table = [HEAD] + [[str(r[0] or "")[:255], str(r[1] or "")[:255], str(r[2] or "")[:255], r[3], r[4]] for r in rows]
    strings, index, total = [], {}, 0
    cells = []
    for ri, row in enumerate(table):
        for ci, v in enumerate(row):
            xf = XF_HEAD[ci] if ri == 0 else XF_CELL
            if isinstance(v, str):
                if v == "":
                    continue
                if v not in index:
                    index[v] = len(strings)
                    strings.append(v)
                total += 1
                cells.append(_rec(0x00FD, struct.pack("<HHHI", ri, ci, xf, index[v])))
            else:
                cells.append(_rec(0x0203, struct.pack("<HHHd", ri, ci, xf, float(v or 0))))
    recs = _records(TEMPLATE)
    eofs = [i for i, (rid, _b) in enumerate(recs) if rid == 0x000A]
    glob, sheet = recs[:eofs[0] + 1], recs[eofs[0] + 1:eofs[1] + 1]
    # 통 흐름: SST 바꾸고 EXTSST 빼고, BOUNDSHEET 자리는 다 쓴 뒤에 맞춤
    gparts = []
    for rid, body in glob:
        if rid == 0x00FC:
            gparts.append(("raw", _sst(strings, total)))
        elif rid in (0x00FF, 0x003C):
            continue
        else:
            gparts.append((rid, body))
    # 시트 흐름
    rows_b = b"".join(_rec(0x0208, struct.pack("<HHHHHHI", ri, 0, 5, 0x00FF, 0, 0, 0x000F0100)) for ri in range(len(table)))
    sparts = []
    for rid, body in sheet:
        if rid in (0x020B, 0x00D7, 0x0208, 0x00FD, 0x0203, 0x0204, 0x027E, 0x0201):
            continue
        if rid == 0x0200:
            sparts.append(_rec(0x0200, struct.pack("<IIHHH", 0, len(table), 0, 5, 0)) + rows_b + b"".join(cells))
            continue
        sparts.append(_rec(rid, body))
    glen = sum(len(b) if k == "raw" else 4 + len(b) for k, b in gparts)
    # BOUNDSHEET(0x85) 첫 4바이트 = 시트 BOF 자리(= 통 흐름 길이, 길이는 바뀌지 않음)
    g = b"".join(b if k == "raw" else _rec(k, struct.pack("<I", glen) + b[4:] if k == 0x0085 else b) for k, b in gparts)
    return g + b"".join(sparts)


def write(rows):
    return xlswrite.cfb(workbook(rows))
