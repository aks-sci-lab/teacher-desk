"""쿨메신저 받은 파일 폴더가 업무 폴더 안에 있을 때 (F1, 2026-12-08 '파일 정리 한 곳').

학교 PC 에서는 쿨메신저 받은 파일 폴더가 업무 폴더 안('업무 폴더/쿨메신저 받은파일')에 있어서,
첨부 자동 분류(attachfile.Filer.scan)가 '업무 폴더 안 파일은 건너뜀' 줄에 걸려 11월 20일 뒤로 돌지 않았음.
검토 스레드 의견대로 그 폴더는 새 파일 자동 정리(tidy.AutoTidy)의 감시 폴더로 넣음:
- 기준 목록: 감시를 시작할 때 그 폴더에 있던 파일은 건드리지 않음 (쌓여 있던 50여 개 그대로)
- 'AI 가 정한 자리'는 바로 옮기지 않고 정리 기다림(승인 대기)
- 옮기는 동안 '옮기는 중' 표시, 옮긴 뒤 색인·태그·첨부 기록 경로 따라가기 (다시 읽지 않음)
여기는 AutoTidy 가 부르는 작은 도움 함수만 (tidy.py 가 이미 600줄을 넘어서).
"""

from datetime import datetime
from pathlib import Path

from . import attachfile, fileorg

COOL_META = "fileorg_auto_cool"   # 기준 목록을 적어 둔 쿨메신저 받은 파일 폴더 {"root", "sub"}


def wanted(config, download_dir):
    """쿨메신저 첨부 자동 분류가 켜져 있고 받은 파일 폴더를 알 수 있는지."""
    return bool(config["cool_attach_sort"] and config["folderdoc_folder"] and download_dir)


def cool_sub(config, download_dir, root):
    """쿨메신저 받은 파일 폴더가 업무 폴더(root) 안의 하위 폴더이면 '/' 로 쓴 상대 경로, 아니면 None."""
    if not wanted(config, download_dir) or not root:
        return None
    try:
        d = download_dir()
        if not d:
            return None
        base = Path(root).resolve()
        real = Path(d).resolve()
        rel = real.relative_to(base)
    except (ValueError, OSError):
        return None
    if not rel.parts or not real.is_dir() or Path(d).is_symlink():
        return None
    if any(x.startswith(".") for x in rel.parts) or fileorg.old_place(rel.parts):
        return None
    return rel.as_posix()


def under(rel, sub):
    return bool(sub) and "/" in rel and rel.rsplit("/", 1)[0] == sub


def handled(db):
    """업무 데스크가 이미 다룬 첨부 (텔레그램 '첨부 n'·[📁 저장] 등) {(이름, 크기, 시각)} — 두 번 다루지 않게."""
    attachfile.ensure_schema(db)
    out = set()
    for r in db.query("SELECT src, src_size, src_mtime FROM attach_files WHERE src IS NOT NULL"):
        out.add((Path(r["src"]).name, r["src_size"], r["src_mtime"]))
    return out


def link_items(db, dec, rels):
    """받은 파일 이름이 글에 적힌 쿨메신저 쪽지를 찾아 정하는 법(Decider)에 알려 줌 {상대 경로: 쪽지 id}.
    같은 쪽지의 예전 첨부가 간 곳(출처)·쪽지 제목 낱말로 정할 수 있게."""
    out = {}
    for rel in rels:
        it = attachfile.find_item(db, rel.rsplit("/", 1)[-1])
        if it:
            out[rel] = it["id"]
            dec.attach_by_path[rel] = it["id"]
    return out


def record(db, root, rel, dst, size, mtime, item_id, how, state, category=""):
    """쪽지 화면·텔레그램에 '어디로 갔는지' 보이게 첨부 기록(attach_files)에 남김.
    승인 대기면 지금 자리(path)와 '정리 기다림' — 승인해 옮기면 경로 따라가기가 path 를 바꿈."""
    root = Path(root)
    waiting = state == "pending"
    path = root / (rel if waiting else dst)
    db.execute("INSERT INTO attach_files(item_id, name, src, src_size, src_mtime, path, category, how, at) "
               "VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)",
               (item_id, path.name, str(root / rel), size, mtime, str(path), "" if waiting else category,
                attachfile.PENDING if waiting else how, datetime.now().strftime("%Y-%m-%d %H:%M")))


def _key(p):
    try:
        return str(Path(p).resolve()).lower()
    except OSError:
        return str(p).lower()


def settle(db, root, rel, how="그대로"):
    """승인하지 않은 정리 기다림 첨부: 기록의 '정리 기다림' 을 지움 (경로 모양이 달라도 실제 경로로 견줌)."""
    want = _key(Path(root) / rel)
    for r in db.query("SELECT id, path FROM attach_files WHERE how = ?", (attachfile.PENDING,)):
        if _key(r["path"]) == want:
            db.execute("UPDATE attach_files SET how = ? WHERE id = ?", (how, r["id"]))


def log_place(db, config, download_dir):
    """사용 기록에 한 줄 (학교 PC 실측 대신, 검토 6): 쿨메신저 받은 파일 폴더가 업무 폴더 안인지와 맨 위 파일 수.
    경로·파일 이름은 적지 않음."""
    if not config["folderdoc_folder"] or not download_dir:
        return
    try:
        d = download_dir()
    except Exception:
        d = None
    if not d or not Path(d).is_dir():
        db.log("쿨메신저 받은 파일 폴더: 찾지 못함")
        return
    try:
        n = sum(1 for x in Path(d).iterdir() if x.is_file())
    except OSError:
        n = "?"
    try:
        Path(d).resolve().relative_to(Path(config["folderdoc_folder"]).resolve())
        where = "업무 폴더 안 (새 파일 자동 정리가 살핌)"
    except (ValueError, OSError):
        where = "업무 폴더 밖"
    on = "켬" if config["cool_attach_sort"] else "끔"
    db.log(f"쿨메신저 받은 파일 폴더: {where}, 맨 위 파일 {n}개, 첨부 자동 분류 {on}")
