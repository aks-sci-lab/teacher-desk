"""문서를 '읽기 좋은 모양'으로 읽기: 문단과 표(칸·합친 칸)를 나눠서 돌려줌 (0.6.x, 선생님 12-08
"첨부파일 미리 읽는 경우에도 서식을 만들어서 잘 읽히도록").

docs.read_document 는 글자만 한 줄씩 뽑아 표가 사라지고, 세로로 쓴 칸 글('회/의/내/용')이 한 글자씩 줄로 쪼개짐.
여기서는 화면에 보여 줄 때만 쓰는 모양을 만든다. 색인·AI·날짜 찾기에 쓰는 글(items.body)은 그대로 둔다.

돌려주는 모양 (blocks):
  {"t": "p", "x": "문단 글"}
  {"t": "tbl", "rows": [[{"x": "칸 글", "c": 합친 열 수, "r": 합친 행 수}, ...], ...]}

- .hwp  : 레코드를 따라가며 표(CTRL_HEADER 'tbl ')·칸(LIST_HEADER, 칸 주소는 8바이트 뒤)·칸 안 문단(같은 단계)을 모음.
- .hwpx : section*.xml 의 hp:tbl > hp:tr > hp:tc(hp:cellSpan) > hp:subList > hp:p.
- .odt  : table:table > table:table-row > table:table-cell(number-columns-spanned), 가려진 칸(covered-table-cell)은 뺌.
- 그 밖(pdf·xlsx·txt 등)은 None → 화면이 글자를 읽기 좋게 다듬어 보여 줌.
표 안의 표는 안쪽 표를 '칸 / 칸' 글로 풀어 바깥 칸에 넣음. 칸 안 한 글자씩 줄은 한 낱말로 합침(join_cell).
"""

import io
import re
import struct
import zipfile
import zlib
import xml.etree.ElementTree as ET
from pathlib import Path

from . import docs, safezip
from .cfb import CompoundFile, CFBError

SHAPED = (".hwp", ".hwpx", ".odt")
MAX_BLOCKS = 4000          # 아주 긴 문서는 앞부분만 (화면이 느려지지 않게)
MAX_CHARS = 200_000

HWPTAG_PARA_HEADER = 0x10 + 50
HWPTAG_PARA_TEXT = 0x10 + 51
HWPTAG_CTRL_HEADER = 0x10 + 55
HWPTAG_LIST_HEADER = 0x10 + 56
TBL = b" lbt"              # 'tbl ' 이 작은 끝(리틀 엔디언) 정수로 적혀 있어 거꾸로


def read_shape(path):
    """파일 → blocks (모양을 못 읽는 형식이면 None). 읽다 깨지면 docs.DocError."""
    path = Path(path)
    ext = path.suffix.lower()
    if ext not in SHAPED:
        return None
    with docs.mapped(path) as data:
        try:
            if ext == ".hwp":
                blocks = hwp_blocks(data)
            elif ext == ".hwpx":
                blocks = hwpx_blocks(data)
            else:
                blocks = odt_blocks(data)
        except docs.DocError:
            raise
        except Exception as e:   # zip·xml·압축 오류 종류가 많음 (docs.read_bytes 와 같은 처리)
            raise docs.DocError(f"문서 모양을 읽을 수 없습니다 ({type(e).__name__})") from e
    return tidy_blocks(blocks)


# ---- 공통 다듬기
def clean(text):
    text = docs.fix_surrogates(text or "").replace("\r", "\n").replace(" ", " ")
    text = re.sub(r"[ \t　]+", " ", text)
    return re.sub(r" *\n *", "\n", text).strip()


def join_cell(lines):
    """칸 안 문단들 → 칸 글. 한 글자씩 세로로 쓴 칸('회','의','내','용')은 '회의내용' 한 낱말로."""
    lines = [l for l in (clean(x) for x in lines) for l in l.split("\n")]
    body = [l for l in lines if l]
    if len(body) >= 2 and all(len(l) == 1 for l in body):
        return "".join(body)
    return "\n".join(lines).strip("\n")


def tidy_blocks(blocks):
    """빈 문단·빈 표는 빼고, 너무 길면 앞부분만."""
    out, total = [], 0
    for b in blocks:
        if b["t"] == "p":
            x = clean(b["x"])
            if not x:
                continue
            b = {"t": "p", "x": x}
            total += len(x)
        else:
            if not b["rows"]:
                continue
            total += sum(len(c["x"]) for row in b["rows"] for c in row)
        out.append(b)
        if len(out) >= MAX_BLOCKS or total >= MAX_CHARS:
            out.append({"t": "p", "x": "(문서가 길어 앞부분만 보여 줍니다 — 원본으로 확인)"})
            break
    return out


def table_rows(cells):
    """[(행, 열, 열 합침, 행 합침, 글)] → 행마다 열 순서로 고른 rows."""
    rows = {}
    for r, c, cs, rs, x in cells:
        rows.setdefault(r, []).append((c, {"x": x, "c": max(1, cs), "r": max(1, rs)}))
    return [[cell for _, cell in sorted(rows[r], key=lambda t: t[0])] for r in sorted(rows)]


def flat_table(rows):
    """표 안 표 → 바깥 칸에 넣을 글 ('칸 / 칸' 줄)."""
    return "\n".join(" / ".join(c["x"].replace("\n", " ") for c in row if c["x"]) for row in rows)


# ---- 한글 5.0 (.hwp)
def hwp_blocks(data):
    try:
        cf = CompoundFile(data)
    except CFBError as e:
        raise docs.DocError(f"한글 파일을 열 수 없습니다 ({e})")
    if not cf.exists("FileHeader"):
        raise docs.DocError("한글 5.0 파일이 아닙니다 (FileHeader 없음)")
    header = cf.read("FileHeader")
    props = struct.unpack_from("<I", header, 36)[0]
    if props & 2:
        raise docs.DocError("암호가 걸린 한글 문서입니다")
    sections = sorted((p for p in cf.list_streams() if p.startswith("BodyText/Section")),
                      key=lambda p: int(re.sub(r"\D", "", p) or 0))
    if props & 4 or not sections:   # 배포용: 본문이 잠겨 있어 미리보기 글만
        return [{"t": "p", "x": x} for x in docs.hwp_text(data).split("\n")]
    blocks = []
    for p in sections:
        raw = cf.read(p)
        if props & 1:
            try:
                raw = safezip.inflate(raw, docs.DocError)
            except zlib.error:
                raise docs.DocError(f"{p} 압축을 풀 수 없습니다")
        blocks.extend(hwp_section_blocks(raw))
    return blocks


def _records(raw):
    pos, n = 0, len(raw)
    while pos + 4 <= n:
        h = struct.unpack_from("<I", raw, pos)[0]
        pos += 4
        tag, level, size = h & 0x3FF, (h >> 10) & 0x3FF, (h >> 20) & 0xFFF
        if size == 0xFFF:
            if pos + 4 > n:
                return
            size = struct.unpack_from("<I", raw, pos)[0]
            pos += 4
        yield tag, level, raw[pos:pos + size]
        pos += size


def hwp_section_blocks(raw):
    """표 칸 안 문단은 LIST_HEADER(표 단계 + 1) 와 같은 단계에 이어 나옴. 표가 끝나면 다음 레코드 단계가 표 단계 이하."""
    blocks = []
    stack = []   # 열린 표: {"level", "cells": [(r, c, cs, rs, [문단])], "cur": 문단 목록 또는 None}

    def sink_text(text):
        if stack and stack[-1]["cur"] is not None:
            stack[-1]["cur"].append(text)
        elif not stack:
            blocks.append({"t": "p", "x": text})
        # 표 안이지만 칸 밖(표 머리 등)의 글은 버림

    def close_table():
        t = stack.pop()
        rows = table_rows([(r, c, cs, rs, join_cell(paras)) for r, c, cs, rs, paras in t["cells"]])
        if stack:
            if stack[-1]["cur"] is not None:
                stack[-1]["cur"].append(flat_table(rows))
        else:
            blocks.append({"t": "tbl", "rows": rows})

    for tag, level, body in _records(raw):
        while stack and level <= stack[-1]["level"]:
            close_table()
        if tag == HWPTAG_CTRL_HEADER and body[:4] == TBL:
            stack.append({"level": level, "cells": [], "cur": None})
        elif tag == HWPTAG_LIST_HEADER and stack and level == stack[-1]["level"] + 1 and len(body) >= 16:
            c, r, cs, rs = struct.unpack_from("<HHHH", body, 8)
            paras = []
            stack[-1]["cells"].append((r, c, cs, rs, paras))
            stack[-1]["cur"] = paras
        elif tag == HWPTAG_PARA_TEXT:
            sink_text(docs.hwp_para_text(body))
    while stack:
        close_table()
    return blocks


# ---- 한글 새 형식 (.hwpx)
def _local(tag):
    return tag.rsplit("}", 1)[-1]


def hwpx_blocks(data):
    try:
        z = zipfile.ZipFile(safezip.as_file(data))
    except zipfile.BadZipFile:
        raise docs.DocError("hwpx 파일을 열 수 없습니다")
    if docs._hwpx_encrypted(z):
        raise docs.DocError("암호가 걸린 한글 문서입니다")
    names = sorted((n for n in z.namelist() if re.match(r"Contents/section\d+\.xml$", n, re.I)),
                   key=lambda n: int(re.sub(r"\D", "", n) or 0))
    if not names:
        raise docs.DocError("hwpx 본문(Contents/section*.xml)이 없습니다")
    blocks = []
    for name in names:
        if z.getinfo(name).file_size > docs.MAX_BYTES:
            raise docs.DocError("hwpx 본문이 너무 큽니다")
        root = ET.parse(io.BytesIO(safezip.read(z, name, docs.DocError))).getroot()
        for p in root:
            if _local(p.tag) == "p":
                _hwpx_para(p, blocks)
    return blocks


def _hwpx_para(p, blocks):
    """문단 하나: 글은 한 문단 블록, 문단 안의 표는 그 뒤에 표 블록."""
    buf, tables = [], []

    def walk(el):
        for c in el:
            name = _local(c.tag)
            if name == "tbl":
                tables.append(_hwpx_table(c))
            elif name == "t":
                buf.append(c.text or "")
                for k in c:
                    kn = _local(k.tag)
                    buf.append("\t" if kn == "tab" else "\n" if kn == "lineBreak" else "")
                    buf.append(k.tail or "")
            elif name in ("subList", "p"):   # 글상자 등 표 아닌 개체 안 문단
                walk(c)
                buf.append("\n")
            else:
                walk(c)

    walk(p)
    text = "".join(buf)
    if text.strip() or not tables:
        blocks.append({"t": "p", "x": text})
    for rows in tables:
        blocks.append({"t": "tbl", "rows": rows})


def _hwpx_table(tbl):
    cells = []
    for ri, tr in enumerate(x for x in tbl if _local(x.tag) == "tr"):
        for ci, tc in enumerate(x for x in tr if _local(x.tag) == "tc"):
            r, c = ri, ci   # 칸 주소(cellAddr)가 없으면 차례대로
            cs = rs = 1
            paras = []
            for k in tc:
                kn = _local(k.tag)
                if kn == "cellAddr":
                    c, r = int(k.get("colAddr", 0)), int(k.get("rowAddr", 0))
                elif kn == "cellSpan":
                    cs, rs = int(k.get("colSpan", 1)), int(k.get("rowSpan", 1))
                elif kn == "subList":
                    for p in k:
                        if _local(p.tag) == "p":
                            sub = []
                            _hwpx_para(p, sub)
                            for b in sub:
                                paras.append(b["x"] if b["t"] == "p" else flat_table(b["rows"]))
            cells.append((r, c, cs, rs, join_cell(paras)))
    return table_rows(cells)


# ---- 오픈 문서 (.odt, 에듀파인 공문 본문)
ODT_TABLE = "{urn:oasis:names:tc:opendocument:xmlns:table:1.0}"


def odt_blocks(data):
    try:
        z = zipfile.ZipFile(safezip.as_file(data))
    except zipfile.BadZipFile:
        raise docs.DocError("odt 파일을 열 수 없습니다")
    if "content.xml" not in z.namelist():
        raise docs.DocError("odt 본문(content.xml)이 없습니다")
    if z.getinfo("content.xml").file_size > docs.MAX_BYTES:
        raise docs.DocError("odt 본문이 너무 큽니다")
    root = ET.parse(io.BytesIO(safezip.read(z, "content.xml", docs.DocError))).getroot()
    blocks = []

    def walk(el, out):
        for c in el:
            name = _local(c.tag)
            if name in ("p", "h"):
                out.append({"t": "p", "x": docs._odt_inline(c)})
            elif name == "table":
                out.append({"t": "tbl", "rows": _odt_table(c)})
            else:
                walk(c, out)

    def _odt_table(tbl):
        rows = []
        for tr in _odt_rows(tbl):
            row = []
            for tc in tr:
                if _local(tc.tag) != "table-cell":
                    continue   # covered-table-cell: 합친 칸에 가려진 자리
                inner = []
                walk(tc, inner)
                x = join_cell([b["x"] if b["t"] == "p" else flat_table(b["rows"]) for b in inner])
                row.append({"x": x, "c": int(tc.get(f"{ODT_TABLE}number-columns-spanned", 1)),
                            "r": int(tc.get(f"{ODT_TABLE}number-rows-spanned", 1))})
            rows.append(row)
        return rows

    def _odt_rows(el):   # 바로 아래 행만 (머리 행 묶음 table-header-rows 안도), 안쪽 표의 행은 빼고
        for c in el:
            name = _local(c.tag)
            if name == "table-row":
                yield c
            elif name in ("table-header-rows", "table-rows", "table-row-group"):
                yield from _odt_rows(c)

    walk(root, blocks)
    return blocks
