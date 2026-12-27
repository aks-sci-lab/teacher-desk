"""앱이 만든 한글 문서는 사본 없이 그 파일에 이어 저장 (2026-12-25, 점검 44번) — desk/api/hwpedit.py 저장이 부름.

확실히 앱이 만든 것만: '만든 문서' 폴더(data/documents)에서 연 파일. 업무 폴더 파일은 편집기가 저장한 기록(문서 번호)이 있고
내용도 그 판 그대로일 때만 이어 저장하고(folder_doc), 그 밖의 원본은 예전처럼 '이름_고침' 새 파일로.
"""

import os
import secrets
from datetime import datetime
from pathlib import Path

from . import folderdoc, movedpaths


def keep_disk(d, meta, target, ext):
    """덮어쓰기 전: 지금 파일이 마지막 판과 다르면(판 기록이 없던 AI 초안, 한컴에서 고친 것) 그 내용도 판으로 남김."""
    from .api import hwpedit
    if not target.is_file():
        return
    data, vs = target.read_bytes(), meta.get("versions") or []
    try:
        if vs and (d / vs[-1]["file"]).read_bytes() == data:
            return
    except OSError:
        pass
    hwpedit._add_version(d, meta, data, ext, False, "고치기 전")


def write_file(target, data):
    """임시 파일에 쓴 뒤 바꿔 넣기. 다른 프로그램이 잡고 있어 못 바꾸면 임시 파일을 치움."""
    tmp = target.with_name(target.name + ".tmp")
    try:
        tmp.write_bytes(data)
        os.replace(tmp, target)
    except OSError:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        raise


def retire(app, where, rel):
    """새 파일을 만든 자리에 남은 옛 기록(그 문서는 지워졌음)은 이름으로 찾지 않게: 지운 문서의 판이 새 문서에 섞여 나왔음 (2026-12-28)."""
    from .api import hwpedit
    for doc, meta in list(hwpedit._find_docs(app, where, rel)):
        hwpedit._write_meta(hwpedit._vers_root(app) / doc, {**meta, "gone": True})


def folder_doc(app, rel):
    """업무 폴더에서 연 파일이 앱이 저장한 바로 그 문서면 (문서 번호, 기록), 아니면 (None, None) = 원본으로 보고 새 파일로 (2026-12-28).
    자리만 보면 같은 이름의 다른 파일까지 이어 써서 덮으므로 내용이 남은 판과 같은 것만. 서식 폴더의 것은 앱이 만들었어도 서식."""
    from .api import hwpedit
    base = app.config["folderdoc_folder"]
    if not base or not rel:
        return None, None
    root = Path(base).resolve()
    now = movedpaths.follow(app.db, root, rel) or rel
    p = (root / now).resolve()
    if hwpedit.is_form_rel(now) or not p.is_relative_to(root) or not p.is_file():
        return None, None
    data = p.read_bytes()
    for at in dict.fromkeys((now, rel)):
        for doc, meta in hwpedit._find_docs(app, "folder", at):
            if any(v.get("size") == len(data) and _same(hwpedit._vers_root(app) / doc / v["file"], data) for v in reversed(meta.get("versions") or [])):
                return doc, meta
    return None, None


def _same(p, data):
    try:
        return p.read_bytes() == data
    except OSError:
        return False


def own_doc(app, body, ext):
    """'만든 문서'에서 연 파일이면 그 파일의 문서 번호(없으면 새로 붙임), 아니면 None = 새 파일로 저장.
    연 때의 지문(base_sha)이 없으면(옛 화면·[사본으로 저장]) 확실하지 않으므로 None."""
    from .api import hwpedit
    if body.get("as_form") or body.get("path") or not body.get("output") or not body.get("base_sha"):
        return None
    try:
        p = folderdoc.output_path(hwpedit._folderdoc_dir(app), body["output"])
    except (folderdoc.FolderDocError, TypeError):
        return None   # 그 사이 지웠으면 새 파일로
    if p.suffix.lower() != ext:
        return None
    doc, _ = hwpedit._find_doc(app, "outputs", p.name)
    if not doc:
        doc = secrets.token_hex(8)
        d = hwpedit._vers_root(app) / doc
        d.mkdir(parents=True, exist_ok=True)
        hwpedit._write_meta(d, {"where": "outputs", "rel": p.name, "created": datetime.now().isoformat(timespec="seconds"),
                                "new": False, "stem": None, "versions": []})
    return doc
