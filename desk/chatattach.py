"""AI 채팅창 첨부 파일 글 뽑기·고르기 (0.6.68). 2026-12-09 sidechat.py 가 600줄을 넘어 나눔 — sidechat 이 그대로 다시 내보냄."""

import re
from pathlib import Path

ATTACH_CHARS = 6000     # 채팅창 첨부 파일 참고량 (LM Studio 기준)
ATTACH_MAX_FILES = 5
ATTACH_MAX_EXTRACT = 40000
ATTACH_KIND = {
    ".xlsx": "엑셀", ".pdf": "PDF", ".hwp": "한글", ".hwpx": "한글",
    ".docx": "워드", ".csv": "CSV", ".txt": "텍스트", ".md": "텍스트", ".html": "웹", ".htm": "웹",
}
ATTACH_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"}


def _clip(text, limit):
    text = (text or "").strip() if isinstance(text, str) else ""
    return text if len(text) <= limit else text[:limit] + " …(이하 생략)"


def extract_attachment(name, data):
    """0.6.68 채팅창에 붙여 넣거나 첨부한 파일(엑셀·PDF·한글·워드·CSV·텍스트)에서 글자 뽑기.
    디스크·DB 에 저장하지 않고 메모리에서만 읽음."""
    from . import docs, docwrite, xlsx
    import zipfile
    import xml.etree.ElementTree as ET

    clean_name = Path((name or "첨부파일").replace("\\", "/")).name[:160] or "첨부파일"
    ext = Path(clean_name).suffix.lower()
    if not data:
        raise docs.DocError("빈 파일은 읽을 수 없습니다.")
    if len(data) > docs.MAX_BYTES:
        raise docs.DocError(f"파일이 너무 큽니다 ({docs.MAX_BYTES // (1024 * 1024)}MB 초과).")
    if ext == ".xls":
        raise docs.DocError("옛 엑셀(.xls)은 읽을 수 없습니다. 엑셀에서 .xlsx 로 다시 저장해 올려 주세요.")
    if ext in ATTACH_IMAGE_EXTS:
        raise docs.DocError("사진·그림은 화면이 먼저 그림으로 줄여 AI 로 읽습니다. 이 길로는 읽을 수 없으니 채팅창에 다시 붙여 넣어 주세요.")
    if ext not in ATTACH_KIND:
        raise docs.DocError(f"지원하지 않는 파일 형식입니다({ext or '확장자 없음'}). "
                            "엑셀(.xlsx)·PDF·한글(.hwp/.hwpx)·워드(.docx)·CSV·텍스트(.txt)를 붙여 넣어 주세요.")

    if ext == ".xlsx":
        try:
            sheets = xlsx.read(data)
        except (xlsx.XlsxError, zipfile.BadZipFile, ET.ParseError, KeyError, ValueError) as e:
            raise docs.DocError("엑셀 파일을 읽을 수 없습니다. Excel에서 .xlsx 로 다시 저장해 주세요.") from e
        parts = []
        for s in sheets:
            rows = []
            for row in s["rows"]:
                vals = ["" if v is None else str(v).strip() for v in row]
                while vals and not vals[-1]:
                    vals.pop()
                if any(vals):
                    rows.append("\t".join(vals))
            if rows:
                parts.append(f"[시트: {s['name']}]\n" + "\n".join(rows))
        text = docs.tidy("\n\n".join(parts))
    elif ext == ".docx":
        try:
            text = docs.tidy(docwrite.docx_text(data))
        except Exception as e:
            raise docs.DocError(f"워드(.docx) 파일을 읽을 수 없습니다 ({type(e).__name__}).") from e
    elif ext in (".csv", ".md"):
        text = docs.tidy(docs.decode_text(data))
    elif ext == ".pdf":
        from . import scanread   # 0.6.120 스캔 PDF 면 화면이 쪽을 그림으로 바꿔 AI 로 읽음
        scanned, text = scanread.inspect(clean_name, data)
        if scanned:
            return scanned
        text = docs.tidy(text)
    else:
        text = docs.read_bytes(clean_name, data)

    if not text.strip():
        if ext == ".pdf":
            raise docs.DocError("이 PDF 는 글자가 없거나 스캔한 그림 파일이라 내용을 읽을 수 없습니다.")
        raise docs.DocError("파일에서 읽을 수 있는 글자를 찾지 못했습니다.")

    full_chars = len(text)
    truncated = full_chars > ATTACH_MAX_EXTRACT
    return {
        "name": clean_name,
        "ext": ext,
        "kind": ATTACH_KIND[ext],
        "chars": full_chars,
        "truncated": truncated,
        "text": text[:ATTACH_MAX_EXTRACT],
    }


def _select_lines(text, question, budget):
    """첨부 파일 글이 예산보다 길면 앞부분(표 머리글·개요) + 질문 낱말이 들어 있는 줄 위주로 추림."""
    text = (text or "").strip()
    if len(text) <= budget:
        return text
    words = [w for w in re.findall(r"[가-힣A-Za-z0-9]{2,}", question or "") if len(w) >= 2][:10]
    head_budget = int(budget * 0.45)
    head = text[:head_budget]
    cut = head.rfind("\n")
    if cut > head_budget // 2:
        head = head[:cut]
    if not words:
        return _clip(text, budget)
    rest_lines = text[len(head):].splitlines()
    picked = []
    used = len(head) + 30
    for ln in rest_lines:
        s = ln.strip()
        if not s:
            continue
        low = s.lower()
        if any(w.lower() in low for w in words):
            if used + len(s) + 1 > budget:
                break
            picked.append(s)
            used += len(s) + 1
    if not picked:
        return _clip(text, budget)
    return head + "\n…(중간 생략, 질문과 관련된 줄)\n" + "\n".join(picked)


def attach_context(attachments, question="", budget=ATTACH_CHARS):
    """채팅창에 첨부한 파일 목록 → AI 프롬프트에 붙일 글."""
    valid = [a for a in (attachments or []) if isinstance(a, dict) and isinstance(a.get("text"), str) and a["text"].strip()]
    valid = valid[:ATTACH_MAX_FILES]
    if not valid:
        return ""
    each = max(800, budget // len(valid))
    blocks = []
    used = 0
    for a in valid:
        name = _clip(a.get("name") or "첨부파일", 80)
        kind = _clip(a.get("kind") or "", 16)
        remain = budget - used
        if remain < 200:
            break
        allow = min(each, remain)
        body = _select_lines(a["text"], question, allow)
        head = f"=== 첨부 파일: {name}" + (f" ({kind})" if kind else "") + " ==="
        blocks.append(f"{head}\n{body}")
        used += len(head) + len(body) + 3
    return "\n\n".join(blocks)
