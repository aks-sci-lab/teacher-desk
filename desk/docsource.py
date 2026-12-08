"""업무 폴더에서 문서 만들기 (선생님 2026-12-08 "폴더나 다른 위치에서도 자동으로 문서 생성", '파일·폴더 둘 다').

화면 공통 부품 web/js/docmake.js 의 '자료(src)' 를 업무 폴더 색인에서 만들어 줌 (파일을 새로 열지 않고 AI 도 안 씀).
- file_source: 고른 파일 한 개의 짜임(제목·항목 순서)을 본뜬 새 문서용 — 선생님이 직접 고른 파일이라 그대로 씀.
- folder_source: 그 폴더(아래 폴더 포함)의 최근 파일 몇 개를 짧게 모음. 업무 비서 검색과 같은 기준으로
  2년 넘은 '오래된 문서'·학생 개인 자료·임시 파일(~$)·읽기 실패 파일은 뺌.
AI 로 보낼 때 가림은 그대로 ai.ask 한 곳(privacy.py).
"""

from pathlib import PurePosixPath

from . import folderdoc, foldersearch

BODY_MAX = 3000
FOLDER_FILES = 6
PER_FILE = 700


class SourceError(Exception):
    pass


def _key(folder):
    if not folder:
        raise SourceError("설정에서 업무 폴더를 먼저 골라 주세요")
    return folderdoc.index_key(folder)


def file_source(db, folder, path):
    """→ {kind:'파일', title, from:'', body, name}"""
    folderdoc.ensure_schema(db)
    r = db.one("SELECT path, text, error FROM folder_files WHERE folder = ? AND path = ?", (_key(folder), path))
    if not r:
        raise SourceError("색인에 없는 파일이에요. 업무 폴더 창에서 [다시 읽기]를 눌러 주세요")
    text = (r["text"] or "").strip()
    if r["error"] or not text:
        raise SourceError("이 파일은 글을 읽지 못해서 본뜰 수 없어요")
    stem = PurePosixPath(path.replace("\\", "/")).stem
    return {"kind": "파일", "title": stem, "from": "", "body": text[:BODY_MAX], "name": stem}


def folder_source(db, folder, dir_path, this_year=None):
    """→ {kind:'폴더', title, from:'', body, files:[이름…], skipped}"""
    folderdoc.ensure_schema(db)
    key = _key(folder)
    d = (dir_path or "").replace("\\", "/").strip("/")
    this_year = this_year or folderdoc.school_year()
    rows = db.query("SELECT path, mtime FROM folder_files WHERE folder = ? ORDER BY mtime DESC", (key,))
    cand = [r["path"] for r in rows
            if not d or r["path"].replace("\\", "/").startswith(d + "/")]
    picked, skipped = [], 0
    full = foldersearch._rows(db, cand[:60])
    for p in cand[:60]:
        r = full.get(p)
        name = PurePosixPath(p.replace("\\", "/")).name
        if not r or r["error"] or name.startswith("~$") or not (r["body"] or "").strip():
            continue
        year, _how = foldersearch.file_year(p, r["mtime"], r["body"], r["summary"])
        if foldersearch.is_old(p, year, this_year) or foldersearch.is_personal(p, r["body"]):
            skipped += 1
            continue
        picked.append((name, " ".join((r["body"] or "").split())[:PER_FILE]))
        if len(picked) >= FOLDER_FILES:
            break
    if not picked:
        raise SourceError("이 폴더에는 참고할 만한 올해 문서가 없어요" if skipped else "이 폴더에는 읽은 문서가 없어요")
    body = "\n\n".join(f"## {n}\n{t}" for n, t in picked)[:BODY_MAX]
    title = PurePosixPath(d).name if d else "업무 폴더"
    return {"kind": "폴더", "title": title, "from": "", "body": body, "files": [n for n, _ in picked], "skipped": skipped}
