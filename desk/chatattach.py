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

    partial = ""   # PDF 를 다 못 읽었을 때의 알림
    if ext == ".xlsx":
        try:
            sheets = xlsx.read(data)
        except (xlsx.XlsxError, zipfile.BadZipFile, ET.ParseError, KeyError, ValueError) as e:
            raise docs.DocError("엑셀 파일을 읽을 수 없습니다. Excel에서 .xlsx 로 다시 저장해 주세요.") from e
        parts = []
        for s in sheets:
            rows = []
            for row in s["rows"]:
                vals = [xlsx.cell_text(v).strip() for v in row]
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
        scanned, text, partial = scanread.inspect(clean_name, data, ATTACH_MAX_EXTRACT)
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
    truncated = full_chars > ATTACH_MAX_EXTRACT or bool(partial)
    if partial:   # AI 도 일부만 받았다는 것을 알게 맨 앞에 (뒤에 붙이면 잘려 나감)
        text = f"({partial})\n{text}"
    return {
        "name": clean_name,
        "ext": ext,
        "kind": ATTACH_KIND[ext],
        "chars": full_chars,
        "truncated": truncated,
        "partial": partial,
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


def _shares(sizes, budget):
    """예산 나누기: 짧은 것은 통째로, 남은 자리는 긴 것끼리 고르게."""
    out, left = [0] * len(sizes), budget
    for n, i in enumerate(sorted(range(len(sizes)), key=lambda i: sizes[i])):
        out[i] = min(sizes[i], max(0, left) // (len(sizes) - n))
        left -= out[i]
    return out


def _fit(text, question, budget):
    """예산에 맞춰 추림. 시트가 여럿인 엑셀은 시트마다 자리를 나눔 (앞 시트만 가고 뒤 시트가 통째로 빠지지 않게, 2026-12-22)."""
    sheets = [s for s in re.split(r"(?m)^(?=\[시트: )", text) if s.strip()]
    if len(text) <= budget or len(sheets) < 2:
        return _select_lines(text, question, budget)
    return "\n".join(_select_lines(s, question, n) for s, n in zip(sheets, _shares([len(s) for s in sheets], budget)))


def attach_blocks(attachments, question="", budget=ATTACH_CHARS):
    """채팅창에 첨부한 파일 목록 → (AI 프롬프트에 붙일 글, [{"name", "chars": 읽은 글자, "sent": 보낸 글자}])."""
    valid = [a for a in (attachments or []) if isinstance(a, dict) and isinstance(a.get("text"), str) and a["text"].strip()]
    valid = valid[:ATTACH_MAX_FILES]
    heads = []
    for a in valid:
        kind = _clip(a.get("kind") or "", 16)
        heads.append(f"=== 첨부 파일: {_clip(a.get('name') or '첨부파일', 80)}" + (f" ({kind})" if kind else "") + " ===")
    texts = [a["text"].strip() for a in valid]
    shares = _shares([len(t) for t in texts], budget - sum(len(h) + 3 for h in heads))
    bodies = [_fit(t, question, n) for t, n in zip(texts, shares)]
    return ("\n\n".join(f"{h}\n{b}" for h, b in zip(heads, bodies)),
            [{"name": a.get("name") or "첨부파일", "chars": len(t), "sent": min(len(t), len(b))} for a, t, b in zip(valid, texts, bodies)])


def attach_context(attachments, question="", budget=ATTACH_CHARS):
    return attach_blocks(attachments, question, budget)[0]
