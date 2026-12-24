"""서버 API: 한글·엑셀 편집기 '다른 폴더에 저장' (선생님 2026-12-22 "문서 작성에서 다른 폴더에 저장하는 기능도 추가").

- 고른 업무 폴더의 폴더에 고른 이름으로 **새 파일**을 만듦. 원래 파일은 그대로 두고, 그 뒤 저장은 새 파일에 이어서.
- 같은 이름이 있으면 덮어쓰지 않고 {exists, free: 비어 있는 이름} 만 돌려줌 → 화면이 다시 물음.
- 추천 폴더·폴더 찾기·새 폴더는 쪽지 첨부 [📁 저장]·'업무 폴더로' 와 같은 것(attachsuggest·_work_dir·_new_folder).
- 화면은 web/js/views/saveas.js. 업무 폴더 밖(바탕화면 등)에 저장하는 것은 브라우저가 하므로 여기 없음.
"""

from ..server import *  # noqa: F401,F403
import threading

from . import hwpedit as hwp, xlsxedit as xl
from .messenger import _new_folder, _work_dir

_LOCK = threading.Lock()


@api("POST", "/api/saveas/suggest")
def post_saveas_suggest(app, q, body):
    """{name, path?: 지금 업무 폴더 파일, output?: 만든 문서} → {suggest, recent, dirs, here: 지금 있는 폴더 | None}."""
    from .. import attachsuggest, tidysim
    name = text_field(body.get("name"), "파일 이름", 200, required=True)
    rel, out = text_field(body.get("path"), "파일", 500), text_field(body.get("output"), "만든 문서", 200)
    p, here = None, None
    try:   # 글이 닮은 폴더를 찾으려고 읽을 뿐이라, 파일을 못 찾으면 이름만으로 추천
        if rel:
            rel = xl.movedpaths.follow(app.db, app.config["folderdoc_folder"], rel) or rel   # 연 뒤에 옮긴 파일
            _, p = xl._resolve_in_folder(app, rel)
            here = rel.rsplit("/", 1)[0] if "/" in rel else ""
        elif out:
            p = folderdoc.output_path(hwp._folderdoc_dir(app), out)
    except (ApiError, folderdoc.FolderDocError):
        p = None
    text = tidysim.file_head(p) if p is not None and p.is_file() else ""
    r = attachsuggest.suggest(app.db, app.config, getattr(app, "fileorg", None), name=name, file_text=text)
    return {**r, "suggest": [s for s in r["suggest"] if s["dir"] != here], "here": here}   # 지금 폴더는 따로 한 줄


def _stem(name, ext):
    """화면에서 고친 이름 → 확장자 뺀 이름. 쓸 수 없는 글자는 몰래 바꾸지 않고 알려 줌."""
    s = text_field(name, "파일 이름", 120, required=True).strip()
    if s.lower().endswith(ext):
        s = s[:-len(ext)].rstrip()
    need(s.strip(" .") and not s.endswith("."), "파일 이름을 적어 주세요 (끝에 점은 못 써요)")
    need(not hwp.BAD_NAME.search(s), '파일 이름에 쓸 수 없는 글자가 있습니다 (\\ / : * ? " < > |)')
    return s


def _write_new(app, body, stem, ext, data):
    """고른 폴더에 새 파일로만 씀 → (결과, 상대 경로). 같은 이름이 있으면 쓰지 않고 {exists}."""
    from .. import examlock, fileorg
    root, d = _work_dir(app, _new_folder(app, body) or text_field(body.get("dir"), "폴더", 500), make=bool(body.get("make")))
    dst = d / (stem + ext)
    rel = dst.resolve().relative_to(root.resolve()).as_posix()
    need(not examlock.is_locked(app.db, rel), "🔒 시험 잠금 폴더에는 앱에서 저장할 수 없어요. 다른 폴더를 골라 주세요", 403)
    if dst.exists():
        return {"ok": False, "exists": True, "name": dst.name, "free": fileorg._free_name(dst, set()).stem,
                "dir": d.resolve().relative_to(root.resolve()).as_posix() if d != root else ""}
    tmp = dst.with_name(f"{dst.name}.{secrets.token_hex(4)}.tmp")
    try:
        tmp.write_bytes(data)
        os.rename(tmp, dst)   # 윈도우 rename 은 그 사이 같은 이름이 생겼으면 실패함 (덮어쓰지 않음)
    except OSError as e:
        tmp.unlink(missing_ok=True)
        raise ApiError(400, f"그 폴더에 저장하지 못했습니다 ({e.strerror or type(e).__name__})") from e
    return {"ok": True, "where": "folder", "name": dst.name, "path": rel}


@api("POST", "/api/hwpedit/saveas", raw=True)
def post_hwpedit_saveas(app, q, body):
    """한글: {name, ext, dir | new_name, make?} + 파일 그대로 → 새 파일 + 새 문서 번호(판 기록은 새 파일에서 새로 시작)."""
    ext = "." + text_field(body.get("ext"), "형식", 5, required=True).lower().lstrip(".")
    need(ext in hwp.EDIT_EXTS, "한글 파일(.hwp · .hwpx)로만 저장합니다")
    stem = _stem(body.get("name"), ext)
    data = hwp.hwp_data(body, ext)
    with _LOCK:
        r = _write_new(app, body, stem, ext, data)
    if not r["ok"]:
        return r
    applog.event("hwpedit", "다른 폴더에 저장", **hwp._loss_log(body), ext=ext, size=len(data))
    hwp._to_index(app, r)
    return {**hwp._start_doc(app, {}, r, data, ext), **hwp._broken(data, ext)}


@api("POST", "/api/xlsxedit/saveas")
def post_xlsxedit_saveas(app, q, body):
    """엑셀: 저장과 같은 내용(source·diffs… 또는 sheets) + {saveas: {name, dir | new_name, make?}} → 새 파일."""
    to = body.get("saveas")
    need(isinstance(to, dict), "저장할 폴더를 골라 주세요")
    stem = _stem(to.get("name"), ".xlsx")
    data = xl.out_bytes(app, body, new_file=True)
    with _LOCK:
        r = _write_new(app, to, stem, ".xlsx", data)
    if not r["ok"]:
        return r
    xl._record_created(app, "folder", r["path"])   # 색인 전이라도 바로 열고 이어 저장하게
    xl.xlsxbase.put(app.config.data_dir, xl._sha(data), data)
    hwp._to_index(app, r)
    applog.event("xlsxedit", "다른 폴더에 저장", size=len(data))
    return {**r, "saved_as": r["name"], "target_path": r["path"], "sha": xl._sha(data)}
