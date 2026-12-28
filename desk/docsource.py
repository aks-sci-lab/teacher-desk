"""업무 폴더에서 문서 만들기 (선생님 2026-12-08 "폴더나 다른 위치에서도 자동으로 문서 생성", '파일·폴더 둘 다').

화면 공통 부품 web/js/docmake.js 의 '자료(src)' 를 업무 폴더 색인에서 만들어 줌 (파일을 새로 열지 않고 AI 도 안 씀).
- file_source: 고른 파일 한 개의 짜임(제목·항목 순서)을 본뜬 새 문서용 — 선생님이 직접 고른 파일이라 그대로 씀.
- folder_source: 그 폴더(아래 폴더 포함)의 최근 파일 몇 개를 짧게 모음. 업무 비서 검색과 같은 기준으로
  2년 넘은 '오래된 문서'·학생 정보가 든 파일(studentdoc.py)·임시 파일(~$)·읽기 실패 파일은 뺌.
- folder_choices: 쓰기 전에 읽을 파일과 뺀 파일을 보여 줌 — 뺀 것도 선생님이 직접 체크하면 folder_source(files=…) 로 읽음.
AI 로 보낼 때 가림은 그대로 ai.ask 한 곳(privacy.py).
"""

from pathlib import PurePosixPath

from . import docrelate, folderdoc, foldersearch, newest, studentdoc

BODY_MAX = 3000
FOLDER_FILES = 6
LOOK = 60                 # 최근 파일 몇 개까지 살펴볼지
PER_FILE = 700
PICK_FILES, PICK_SHOW = 5, 20   # 할 일에 맞춰 고를 때: 미리 체크할 수, 목록에 보일 수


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


def _look(db, folder, dir_path, this_year=None, words=(), limit=FOLDER_FILES):
    """그 폴더(아래 폴더 포함) 최근 파일 → (읽을 파일 [(경로, 줄)], 학생 정보로 뺀 파일 [(경로, 줄)], 오래돼 뺀 수). words 를 주면 이름에 그 낱말이 든 것부터 살펴봄(파일이 많은 폴더)."""
    folderdoc.ensure_schema(db)
    key = _key(folder)
    d = (dir_path or "").replace("\\", "/").strip("/")
    this_year = this_year or folderdoc.school_year()
    rows = db.query("SELECT path, mtime FROM folder_files WHERE folder = ? ORDER BY mtime DESC", (key,))
    cand = [r["path"] for r in rows if not d or r["path"].replace("\\", "/").startswith(d + "/")]
    if words:   # 파이썬 정렬은 차례를 지키므로 같은 수면 최근 것 먼저
        cand.sort(key=lambda p: -sum(folderdoc.norm(w) in folderdoc.norm(_name(p)) for w in words))
    cand = cand[:LOOK]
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
        elif len(good) < limit:
            good.append((p, r))
    return good, student, old


def _none(student, old):
    if student:
        return "이 폴더의 문서에는 학생 정보가 들어 있을 수 있어 저절로 읽지 않았어요. 쓸 파일을 직접 골라 주세요"
    return "이 폴더에는 참고할 만한 올해 문서가 없어요" if old else "이 폴더에는 읽은 문서가 없어요"


def _rank(good, task, words, this_year):
    """할 일과 관련 있는 것부터 [(경로, 줄, 까닭, 미리 체크)]. 선생님이 그 폴더를 보라고 했으므로 파일이 몇 개뿐이면 다 체크하고, 관련 있는 것이 하나도 없으면 최근 것 셋을 체크."""
    want = foldersearch.target_year(task, this_year)
    out = []
    for p, r in good:
        name, body = folderdoc.norm(_name(p)), folderdoc.norm(r["body"])
        hits = [w for w in words if folderdoc.norm(w) in name]
        inside = [w for w in words if w not in hits and folderdoc.norm(w) in body]
        year = newest.name_year(p, foldersearch.file_year(p, r["mtime"], r["body"][:foldersearch.HEAD_CHARS], r["summary"])[0])
        score = (2 * len(hits) + len(inside)) * docrelate.weight(p, year, want)
        why = [f"이름에 '{hits[0]}'"] if hits else [f"내용에 '{inside[0]}'"] if inside else []
        if want and year and year < want:
            why.insert(0, f"{year}학년도")
        out.append((score, p, r, why, docrelate.related(p, r["body"], words)))
    out.sort(key=lambda x: -x[0])
    if len(out) <= PICK_FILES:
        return [(p, r, why, True) for _, p, r, why, _ in out]
    if any(x[4] for x in out):
        picked = [x[1] for x in out if x[4]][:PICK_FILES]
        return [(p, r, why, p in picked) for _, p, r, why, _ in out]
    return [(p, r, ["최근 것", *why] if i < 3 else why, i < 3) for i, (_, p, r, why, _) in enumerate(sorted(out, key=lambda x: -(x[2]["mtime"] or 0)))]


def folder_choices(db, folder, dir_path, this_year=None, task=""):
    """만들기 전에 보여 줄 파일 → {files: [{path, name, dir, mtime, why[], preset}], student, old}. 학생 정보로 뺀 파일은 체크를 끈 채로.
    task(할 일·질문)를 주면 그 일과 관련 있는 것부터 놓고 몇 개만 체크 (선생님 2026-12-28 "참고할 파일이나 폴더도 지정할 수 있게")."""
    words = docrelate.words(task) if task else []
    good, student, old = _look(db, folder, dir_path, this_year, words, LOOK if task else FOLDER_FILES)
    if not good and not student:
        raise SourceError(_none(student, old))

    def row(p, r, why, preset):
        d = str(PurePosixPath(p.replace("\\", "/")).parent)
        return {"path": p, "name": _name(p), "dir": "" if d == "." else d, "mtime": r["mtime"], "why": why, "preset": preset}
    ranked = _rank(good, task, words, this_year or folderdoc.school_year())[:PICK_SHOW] if task else [(p, r, [], True) for p, r in good]
    return {"files": [row(*x) for x in ranked] + [row(p, r, ["학생 정보가 있을 수 있음"], False) for p, r in student],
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
