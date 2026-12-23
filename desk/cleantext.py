"""문서에 넣을 글에서 '눈에 안 보이는 글자' 거르기 (2026-12-24 점검: 붙여 넣은 글이 섞인 문서가 한컴에서 안 열림).

워드·엑셀·웹에서 복사한 글에는 부드러운 줄바꿈(U+000B) 같은 제어 글자가 섞여 옵니다. 화면에는 안 보이지만
- hwpx·docx·xlsx 는 XML 에 못 쓰는 글자라 파일이 통째로 안 열리고,
- hwp 는 '표·그림 자리표'로 읽혀 뒤 글 7자를 먹고 파일이 깨집니다(화면 쪽 거르기는 web/js/hwp/cleantext.js).
XML 을 글로 만드는 곳은 xml.sax.saxutils 대신 이 파일의 escape 를 씁니다(tests/test_cleantext.py 가 지킴).
"""
import re
import struct
import zlib
from xml.sax.saxutils import escape as _escape

from . import docs, safezip
from .cfb import CFBError, CompoundFile

SOFT = re.compile("[\x0b\x0c\x85\u2028\u2029]")
_BAD = re.compile("[\x00-\x08\x0e-\x1f\x7f-\x84\x86-\x9f\ud800-\udfff\ufffe\uffff]")


def clean(text):
    """줄바꿈 뜻인 글자는 \\n 으로, 나머지 못 쓰는 글자는 지움. 탭·줄바꿈은 그대로."""
    return _BAD.sub("", SOFT.sub("\n", str(text)))


def escape(text, entities=None):
    """XML 에 넣을 글: 못 쓰는 글자를 거른 뒤 & < > 를 바꿈."""
    return _escape(clean(text), entities or {})


def lines(text):
    """AI 초안 글 → 줄들. 표 줄(| … |) 안의 부드러운 줄바꿈은 칸이 안 쪼개지게 띄어쓰기로."""
    out = []
    for raw in re.split(r"\r\n|\r|\n", str(text or "")):
        out += clean(SOFT.sub(" ", raw) if raw.lstrip().startswith("|") else raw).split("\n")
    return out


def _records(raw):
    pos, n = 0, len(raw)
    while pos + 4 <= n:
        h = struct.unpack_from("<I", raw, pos)[0]
        pos += 4
        size = h >> 20
        if size == 0xFFF:
            if pos + 4 > n:
                return
            size = struct.unpack_from("<I", raw, pos)[0]
            pos += 4
        yield h & 0x3FF, raw[pos:pos + size]
        pos += size


def _para_ok(body):
    """문단 글자: 8글자짜리 제어 묶음은 처음과 끝에 같은 번호가 와야 함(한글 문서 형식 5.0)."""
    n = len(body) // 2
    w = struct.unpack_from(f"<{n}H", body)
    i = 0
    while i < n:
        if w[i] in docs._WIDE_CONTROLS:
            if i + 7 >= n or w[i + 7] != w[i]:
                return False
            i += 8
        else:
            i += 1
    return True


def hwp_broken(data):
    """저장할 hwp 에서 글자 묶음이 깨진 문단 수 — 0 이 아니면 한컴에서 안 열릴 수 있음. 못 읽는 파일(암호·배포용)은 0."""
    try:
        cf = CompoundFile(data)
        props = struct.unpack_from("<I", cf.read("FileHeader"), 36)[0]
        if props & 6:
            return 0
        n = 0
        for p in cf.list_streams():
            if p.startswith("BodyText/Section"):
                raw = cf.read(p)
                raw = safezip.inflate(raw) if props & 1 else raw
                n += sum(1 for tag, body in _records(raw) if tag == docs.HWPTAG_PARA_TEXT and not _para_ok(body))
        return n
    except (CFBError, ValueError, KeyError, struct.error, zlib.error):
        return 0
