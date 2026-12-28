"""업무 폴더 파일 하나를 색인(folder_files)에 바로 넣기 (0.6.146).

선생님 2026-12-04 "메신저에서 첨부파일 열면 팝업으로 첨부파일이 열리고 첨부한 상태로 답장하는 기능":
쿨메신저 첨부는 받자마자 업무 폴더로 옮기지만 색인은 [다시 읽기] 때 만들어서, 그 사이에 [열기]를 누르면
'색인에 없는 파일' 로 막혔음. 연 파일 하나만 전체 색인(folderdoc.index_folder)과 같은 칸으로 넣음.
AI 요약은 다음 색인 때 (index_folder 가 같은 크기·시각이면 다시 읽지 않고 요약만 더함).
"""

from datetime import datetime
from pathlib import Path

from . import applog, docs, examlock, folderdoc
from .config import folder_on


def _rel(folder, p):
    """업무 폴더 기준 경로 (index_folder 처럼 resolve 하지 않은 폴더 기준, 안 되면 resolve 해서). 밖이면 None."""
    for base, path in ((Path(folder), Path(p)), (Path(folder).resolve(), Path(p).resolve())):
        try:
            return path.relative_to(base).as_posix()
        except ValueError:
            continue
    return None


def add(db, folder, p):
    """p 가 업무 폴더 안의 색인할 수 있는 파일이면 색인에 넣고 True (이미 같은 크기·시각으로 있으면 그대로).
    색인하지 않는 종류(그림·압축 등)·업무 폴더 밖이면 False."""
    folderdoc.ensure_schema(db)
    p = Path(p)
    rel = _rel(folder, p)
    if not rel or p.name.startswith(folderdoc.SKIP_PREFIX) or p.suffix.lower() not in folderdoc.SUPPORTED:
        return False
    if examlock.is_locked(db, rel):   # 🔒 시험 잠금 폴더는 색인하지 않음
        return False
    try:
        stat = p.stat()
    except OSError:
        return False
    key = folderdoc.index_key(folder)
    old = db.one("SELECT size, mtime, hash, error FROM folder_files WHERE path = ? AND folder = ?", (rel, key))
    if old and (old["size"], old["mtime"]) == (stat.st_size, stat.st_mtime):
        return True
    try:
        h = folderdoc._file_hash(p)
    except OSError:
        h = None
    if old and h and old["hash"] == h and not old["error"]:   # 고친 날만 바뀜: 읽어 둔 글·AI 요약 그대로
        db.execute("UPDATE folder_files SET size = ?, mtime = ? WHERE path = ?", (stat.st_size, stat.st_mtime, rel))
        return True
    text, error = "", None
    try:
        text = folderdoc.read_text(p)
        if not text.strip():
            error = "글자가 없음 (스캔한 그림 pdf 이면 글을 읽을 수 없음)"
    except docs.DocError as e:
        error = str(e)
    except Exception as e:  # 읽지 못해도 [열기]는 되게 (색인 줄은 남김)
        error = f"읽을 수 없음 ({type(e).__name__})"
        applog.exception("folderdoc", "파일 하나 색인", e)
    db.execute("INSERT INTO folder_files(path, folder, size, mtime, hash, text, summary, error, chars, indexed_at) "
               "VALUES(?,?,?,?,?,?,NULL,?,?,?) ON CONFLICT(path) DO UPDATE SET folder = excluded.folder, "
               "size = excluded.size, mtime = excluded.mtime, hash = excluded.hash, text = excluded.text, "
               "summary = NULL, error = excluded.error, chars = excluded.chars, indexed_at = excluded.indexed_at",
               (rel, key, stat.st_size, stat.st_mtime, h, text, error, len(text),
                datetime.now().strftime("%Y-%m-%d %H:%M")))
    return True


def saved(db, config, rel):
    """편집기가 업무 폴더에 저장한 파일을 바로 색인에 (2026-12-24: [다시 읽기]를 누르기 전엔 업무 폴더 창·최근 파일·찾기에 안 나왔음).
    아직 한 번도 읽지 않은 폴더면 넣지 않음 — 한 줄이라도 있으면 '이미 읽은 폴더'로 보고 처음 읽기를 시작하지 않으므로(folderauto).
    여기서 실패해도 저장은 된 것이라 오류를 내지 않음."""
    folder = config["folderdoc_folder"]
    if not folder or not folder_on(config):
        return False
    try:
        folderdoc.ensure_schema(db)
        if not db.one("SELECT 1 FROM folder_files WHERE folder = ? LIMIT 1", (folderdoc.index_key(folder),)):
            return False
        return add(db, folder, Path(folder) / rel)
    except Exception as e:
        applog.exception("folderdoc", "저장한 파일 색인", e)
        return False
