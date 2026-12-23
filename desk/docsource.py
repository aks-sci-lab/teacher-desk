"""업무 폴더에서 문서 만들기 (선생님 2026-12-08 "폴더나 다른 위치에서도 자동으로 문서 생성", '파일·폴더 둘 다').

화면 공통 부품 web/js/docmake.js 의 '자료(src)' 를 업무 폴더 색인에서 만들어 줌 (파일을 새로 열지 않고 AI 도 안 씀).
- file_source: 고른 파일 한 개의 짜임(제목·항목 순서)을 본뜬 새 문서용 — 선생님이 직접 고른 파일이라 그대로 씀.
- folder_source: 그 폴더(아래 폴더 포함)의 최근 파일 몇 개를 짧게 모음. 업무 비서 검색과 같은 기준으로
  2년 넘은 '오래된 문서'·학생 정보가 든 파일(studentdoc.py)·임시 파일(~$)·읽기 실패 파일은 뺌.
- folder_choices: 쓰기 전에 읽을 파일과 뺀 파일을 보여 줌 — 뺀 것도 선생님이 직접 체크하면 folder_source(files=…) 로 읽음.
AI 로 보낼 때 가림은 그대로 ai.ask 한 곳(privacy.py).
"""

from pathlib import PurePosixPath

from . import folderdoc, foldersearch, studentdoc

BODY_MAX = 3000
FOLDER_FILES = 6
LOOK = 60                 # 최근 파일 몇 개까지 살펴볼지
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
    return {"kind": "파일", "title": stem, "from": "", "body": text[:BODY_MAX], "name": stem, "used": [{"path": path, "name": _name(path)}]}


def _name(p):
    return PurePosixPath(p.replace("\\", "/")).name


def _look(db, folder, dir_path, this_year=None):
    """그 폴더(아래 폴더 포함) 최근 파일 → (읽을 파일 [(경로, 줄)], 학생 정보로 뺀 파일 [(경로, 줄)], 오래돼 뺀 수)."""
    folderdoc.ensure_schema(db)
    key = _key(folder)
    d = (dir_path or "").replace("\\", "/").strip("/")
    this_year = this_year or folderdoc.school_year()
    rows = db.query("SELECT path, mtime FROM folder_files WHERE folder = ? ORDER BY mtime DESC", (key,))
    cand = [r["path"] for r in rows if not d or r["path"].replace("\\", "/").startswith(d + "/")][:LOOK]
    full = foldersearch._rows(db, cand, full=True)   # 학생 이름이 글 뒤쪽에만 있을 수 있어 앞부분만 보지 않음
    names = studentdoc.known_names(db)
    good, student, old = [], [], 0
    for p in cand:
        r = full.get(p)
        if not r or r["error"] or _name(p).startswith("~$") or not (r["body"] or "").strip():
            continue
        year, _how = foldersearch.file_year(p, r["mtime"], r["body"], r["summary"])
        if foldersearch.is_old(p, year, this_year):
            old += 1
        elif studentdoc.has_students(p, r["body"], names):
            student.append((p, r))
        elif len(good) < FOLDER_FILES:
            good.append((p, r))
    return good, student, old


def _none(student, old):
    if student:
        return "이 폴더의 문서에는 학생 정보가 들어 있을 수 있어 저절로 읽지 않았어요. 쓸 파일을 직접 골라 주세요"
    return "이 폴더에는 참고할 만한 올해 문서가 없어요" if old else "이 폴더에는 읽은 문서가 없어요"


def folder_choices(db, folder, dir_path, this_year=None):
    """만들기 전에 보여 줄 파일 → {files: [{path, name, dir, mtime, why[], preset}], student, old}. 학생 정보로 뺀 파일은 체크를 끈 채로."""
    good, student, old = _look(db, folder, dir_path, this_year)
    if not good and not student:
        raise SourceError(_none(student, old))

    def row(p, r, why, preset):
        d = str(PurePosixPath(p.replace("\\", "/")).parent)
        return {"path": p, "name": _name(p), "dir": "" if d == "." else d, "mtime": r["mtime"], "why": why, "preset": preset}
    return {"files": [row(p, r, [], True) for p, r in good] + [row(p, r, ["학생 정보가 있을 수 있음"], False) for p, r in student],
            "student": len(student), "old": old}


def folder_source(db, folder, dir_path, this_year=None, files=None):
    """→ {kind:'폴더', title, from:'', body, files:[이름…], used:[{path, name}], skipped}.
    files: 선생님이 고른 파일들(학생 정보가 든 것도 그대로 씀). 없으면 저절로 고름."""
    skipped = 0
    if files is None:
        good, student, old = _look(db, folder, dir_path, this_year)
        skipped = len(student) + old
        if not good:
            raise SourceError(_none(student, old))
    else:
        folderdoc.ensure_schema(db)
        _key(folder)
        want = list(dict.fromkeys(files))[:FOLDER_FILES]
        full = foldersearch._rows(db, want, full=True)
        good = [(p, full[p]) for p in want if p in full and not full[p]["error"] and (full[p]["body"] or "").strip()]
        if not good:
            raise SourceError("고른 파일의 글을 읽지 못했어요. 다른 파일을 골라 주세요")
    body = "\n\n".join(f"## {_name(p)}\n{' '.join((r['body'] or '').split())[:PER_FILE]}" for p, r in good)[:BODY_MAX]
    d = (dir_path or "").replace("\\", "/").strip("/")
    title = PurePosixPath(d).name if d else "업무 폴더"
    return {"kind": "폴더", "title": title, "from": "", "body": body, "files": [_name(p) for p, _ in good],
            "used": [{"path": p, "name": _name(p)} for p, _ in good], "skipped": skipped}
