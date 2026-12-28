"""서버 API: 엑셀(.xlsx) 편집기.

- 기존 파일(업무 폴더·만든 문서·내 PC)은 원본 ZIP 을 그대로 두고 바뀐 칸(diffs)만 patch 해 서식을 보존합니다.
- 업무 폴더의 엑셀은 그 파일에 바로 저장하고, 저장 직전 내용은 판 기록(data/xlsxedit_versions/)에 남겨 되돌릴 수 있게 합니다
  (12-10 점검 부장 어-7·정할 것 라: 고칠 때마다 '_고침' 사본이 쌓였음). '양식'·'서식' 폴더의 엑셀은 사본(_고침)으로.
  앱이 만든 문서('만든 문서' 폴더)도 그 파일에 바로 저장하고 판 기록을 남깁니다(2026-12-25). 내 PC 파일은 '만든 문서'에 새 파일로.
- 내 PC 파일 열기(/api/xlsxedit/open)는 원본 바이트를 data/xlsxedit_tmp/<id>.xlsx 에 하루 동안 보관합니다.
"""

import hashlib
import secrets
import threading
import time
import urllib.parse

from ..server import *  # noqa: F401,F403
from .. import indexone, movedpaths, xlsx, xlsxbase, xlsxedit, xlsxpatch, xlsxshift
from .files import _folderdoc_dir
from . import hwpedit as hwpedit_api

MAX_XLSX_BYTES = 50 * 1024 * 1024
TMP_TTL_SEC = 24 * 60 * 60
ZIP_MAGIC = b"PK\x03\x04"
BAD_NAME = re.compile(r'[\\/:*?"<>|\x00-\x1f]')
TMP_ID_RE = re.compile(r"^[0-9a-f]{24,64}$")
_SAVE_LOCK = threading.Lock()
VERSION_KEEP = 30   # 파일마다 남기는 옛 판 수


def _vers_dir(app, rel):
    """판 기록 폴더 (경로마다 하나). 옮긴 파일이면 옛 자리의 판 기록을 새 자리 것으로 이름만 바꿈."""
    at = lambda r: _data_dir(app) / "xlsxedit_versions" / hashlib.sha1(r.encode("utf-8")).hexdigest()[:16]
    d = at(rel)
    if not d.is_dir():
        root = Path(app.config["folderdoc_folder"] or ".")
        for old in movedpaths.olds(app.db, rel):
            if at(old).is_dir() and not (root / old).exists():
                try:
                    at(old).rename(d)
                except OSError:
                    return at(old)
                break
    return d


def _keep_version(app, rel, p, why="저장 전"):
    """덮어쓰기 직전 파일을 판 기록에 남김 (같은 내용이 바로 앞 판이면 또 남기지 않음)."""
    d = _vers_dir(app, rel)
    d.mkdir(parents=True, exist_ok=True)
    data = p.read_bytes()
    olds = sorted(d.glob("*.xlsx"))
    if olds and olds[-1].read_bytes() == data:
        return
    (d / f"{datetime.now():%Y%m%d-%H%M%S-%f}.xlsx").write_bytes(data)
    (d / "meta.json").write_text(json.dumps({"rel": rel, "why": why}, ensure_ascii=False), encoding="utf-8")
    for old in sorted(d.glob("*.xlsx"))[:-VERSION_KEEP]:
        old.unlink(missing_ok=True)


def _out_key(name):
    """만든 문서의 판 기록 열쇠 (업무 폴더 상대 경로와 겹치지 않게 ':' 을 붙임)."""
    return f"output:{name}"


def _out_now(app, name):
    """만든 문서의 지금 이름: 다른 창이 이름을 바꿔 저장했으면 새 이름으로 따라감 (12-28, 두 창 가운데 하나가 저장되지 않았음)."""
    out_dir = Path(_folderdoc_dir(app))
    if not name or (out_dir / name).is_file():
        return name
    r = app.db.one("SELECT now FROM moved_paths WHERE old = ?", (_out_key(name),))
    now = r["now"].partition(":")[2] if r else ""
    return now if now and (out_dir / now).is_file() else name


def _rename_output(app, target, name):
    """저장한 새 엑셀의 이름 칸을 고친 뒤 다시 저장: 만든 문서 파일 이름과 판 기록을 새 이름으로 (2026-12-28, 옛 이름에 계속 저장됐음)."""
    new = _unique_path(target.parent, _clean_stem(name))
    old_vers, new_vers = _vers_dir(app, _out_key(target.name)), _vers_dir(app, _out_key(new.name))
    try:
        target.rename(new)
    except OSError:   # 엑셀이 잡고 있음: 내용은 이미 저장됐으니 이름만 그대로
        return target
    _record_created(app, "output", new.name)
    movedpaths.note(app.db, _out_key(target.name), _out_key(new.name))
    try:
        if new_vers.is_dir():   # 같은 이름이던 지운 문서의 판과 섞이지 않게 비켜 둠
            new_vers.rename(new_vers.with_name(f"{new_vers.name}-{secrets.token_hex(3)}"))
        old_vers.rename(new_vers)
    except OSError:
        pass
    return new


def _own_output(app, body):
    """'만든 문서'에서 연 엑셀이면 그 파일. [사본으로 저장]이거나 연 때의 지문이 없으면 None = 새 파일로."""
    if body.get("as_copy") or not body.get("base_sha"):
        return None
    return folderdoc.output_path(_folderdoc_dir(app), _out_now(app, body.get("output")))   # 있는 파일인지는 out_bytes 가 이미 봄


def _write_in_place(app, rel, target, data):
    """엑셀을 그 자리에 저장 (옛 내용은 판 기록). rel=None 이면 만든 문서. 엑셀 프로그램에서 열려 있으면 알려 줌."""
    _keep_version(app, rel or _out_key(target.name), target)
    try:
        _atomic_write(target, data)
    except ApiError as e:
        if any(k in str(e) for k in ("Permission", "denied", "WinError 32", "WinError 5")):
            raise ApiError(409, "엑셀 프로그램에서 이 파일이 열려 있으면 저장할 수 없어요. 엑셀에서 닫은 뒤 다시 저장해 주세요", {"locked": True})
        raise
    if rel:
        indexone.saved(app.db, app.config, rel)   # 바뀐 글로 바로 찾게


def _data_dir(app):
    return Path(app.config.data_dir)


def _tmp_dir(app):
    d = _data_dir(app) / "xlsxedit_tmp"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _cleanup_tmp(app):
    """하루(24시간) 지난 내 PC 임시 원본 파일을 정리합니다."""
    d = _data_dir(app) / "xlsxedit_tmp"
    if not d.is_dir():
        return
    cutoff = time.time() - TMP_TTL_SEC
    for p in d.glob("*.xlsx"):
        try:
            if p.stat().st_mtime < cutoff:
                p.unlink()
        except OSError:
            pass


def _created_file(app):
    return _data_dir(app) / "xlsxedit_created.json"


def _load_created(app):
    p = _created_file(app)
    if not p.is_file():
        return {"folder": [], "output": []}
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        return {
            "folder": list(data.get("folder") or []),
            "output": list(data.get("output") or []),
        }
    except (OSError, ValueError):
        return {"folder": [], "output": []}


def _record_created(app, kind, key):
    data = _load_created(app)
    items = data.setdefault(kind, [])
    if key not in items:
        items.append(key)
        if len(items) > 1000:
            del items[:-1000]
        p = _created_file(app)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def _is_created(app, kind, key):
    made = _load_created(app).get(kind, []) if key else []
    return key in made or (kind == "folder" and bool(made) and any(o in made for o in movedpaths.olds(app.db, key)))


def _resolve_in_folder(app, rel):
    """업무 폴더 안의 상대 경로를 안전하게 실제 경로로 바꿉니다."""
    base = app.config["folderdoc_folder"]
    need(base, "업무 폴더가 정해져 있지 않습니다")
    root = Path(base).resolve()
    p = (root / rel).resolve()
    try:
        p.relative_to(root)
    except ValueError:
        raise ApiError(400, "업무 폴더 밖의 파일은 열 수 없습니다")
    return root, p


CHANGED = "그 사이 파일이 바뀌었어요(엑셀에서 고쳤거나 옛 판으로 되돌림). [다시 열기]나 [사본으로 저장]을 골라 주세요."
GONE = "파일이 그 자리에 없어요 (지웠거나 앱 밖에서 옮김). [다른 폴더에](F12)나 [받기]를 누르면 고친 내용을 지킬 수 있어요"


def _folder_at(app, rel, base_sha="", saving=False):
    """(지금 상대 경로, 실제 파일). 연 뒤에 옮기거나 이름을 바꿨으면 그 자리로 따라감 (12-24)."""
    from .. import examlock
    root = app.config["folderdoc_folder"]
    now = movedpaths.follow(app.db, root, rel) or rel
    moved = movedpaths.moved_to(app.db, root, rel) if base_sha and now == rel else None
    if moved:   # 옛 자리에 다른 파일이 새로 생김: 연 파일과 내용이 같은 쪽
        _, here = _resolve_in_folder(app, rel)
        _, there = _resolve_in_folder(app, moved)
        if _sha(here.read_bytes()) != base_sha and _sha(there.read_bytes()) == base_sha:
            now = moved
    if saving and not examlock.is_locked(app.db, now) and not _resolve_in_folder(app, now)[1].is_file():
        raise ApiError(400, GONE)
    return now, _folder_xlsx(app, now)


def _folder_xlsx(app, rel):
    from .. import examlock, filetags
    try:
        p = filetags.file_path(app.db, app.config["folderdoc_folder"], rel)
    except filetags.TagError as e:
        # 편집기가 방금 만든 파일은 색인 전이라도 바로 열 수 있게
        if _is_created(app, "folder", rel) and not examlock.is_locked(app.db, rel):
            _, cand = _resolve_in_folder(app, rel)
            p = cand if cand.is_file() else None
        else:
            p = None
        if p is None:
            raise ApiError(400, str(e))
    need(p.suffix.lower() == ".xlsx", "엑셀(.xlsx) 파일만 편집기로 열 수 있습니다")
    need(p.stat().st_size <= MAX_XLSX_BYTES, "파일이 너무 큽니다 (50MB 초과)")
    return p


def _tmp_xlsx(app, tmp_id):
    need(bool(tmp_id and TMP_ID_RE.match(tmp_id)), "임시 파일 번호가 잘못되었습니다")
    p = _tmp_dir(app) / f"{tmp_id}.xlsx"
    need(p.is_file(), "임시 원본 파일이 만료되었습니다. 파일을 다시 열어 주세요", 404)
    return p


def _clean_stem(name, default="새 엑셀"):
    stem = Path(name or "").stem
    stem = BAD_NAME.sub("_", stem).strip(" .")[:80]
    return stem or default


def _unique_path(folder, stem, suffix_tag=""):
    """겹치지 않는 .xlsx 파일 경로를 고릅니다."""
    base = stem
    if suffix_tag == "_고침" and base.endswith("_고침"):
        base = base[:-3] or "엑셀"
    for i in range(1, 1000):
        if suffix_tag:
            fname = f"{base}{suffix_tag}{'' if i == 1 else i}.xlsx"
        else:
            fname = f"{base}{'' if i == 1 else f'_{i}'}.xlsx"
        p = Path(folder) / fname
        if not p.exists():
            return p
    raise ApiError(400, "같은 이름의 파일이 너무 많습니다")


def _atomic_write(target, data):
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(target.suffix + f".{secrets.token_hex(4)}.tmp")
    try:
        tmp.write_bytes(data)
        os.replace(tmp, target)
    except OSError as e:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        raise ApiError(500, f"파일을 저장하지 못했습니다: {e}")


def _layouts(body):
    lays = body.get("layouts")
    need(lays is None or isinstance(lays, list), "모양 바꾸기 목록이 잘못되었습니다")
    return lays or []


def _ops(body):
    ops = body.get("ops")
    need(ops is None or (isinstance(ops, list) and len(ops) <= 200), "줄·열 넣기 목록이 잘못되었습니다")
    return ops or []


def _blank_with_fmts(sheets, fmts, layouts=None, cached=None):
    """새 엑셀: 값·병합·열 너비로 빈 파일을 만든 뒤, 서식·숨김·줄 높이·틀 고정은 기존 파일과 같은 길(xlsxpatch)로 더함 (X2·X3).
    날짜 서식 칸의 날짜는 이때 값도 다시 써서 글자가 아니라 진짜 날짜로 들어가게 하고(12-24), 수식 칸엔 화면이 셈한 값(cached)도 적음."""
    data = xlsxedit.write_blank(sheets)
    if (isinstance(fmts, list) and fmts) or layouts or cached:
        try:
            diffs = []
            for d in fmts or []:
                if not isinstance(d, dict) or not isinstance(d.get("fmt"), dict):
                    continue
                one = {"part": d.get("part"), "r": d.get("r"), "c": d.get("c"), "fmt": d.get("fmt")}
                m = re.fullmatch(r"xl/worksheets/sheet(\d+)\.xml", str(one["part"]))
                rows = sheets[int(m.group(1)) - 1].get("rows") if m and 0 < int(m.group(1)) <= len(sheets) else None
                r, c = int(one["r"]), int(one["c"])
                if rows and 0 <= r < len(rows) and 0 <= c < len(rows[r]) and xlsxedit.serial_from_date(rows[r][c]) is not None:
                    one["v"] = rows[r][c]
                diffs.append(one)
            diffs += [{k: d.get(k) for k in ("part", "r", "c", "cv")} for d in cached or [] if isinstance(d, dict)]
            data = xlsxpatch.patch(data, diffs, layouts)
        except (xlsx.XlsxError, KeyError, TypeError, ValueError) as e:
            raise ApiError(400, f"서식을 넣지 못했습니다: {e}")
    return data


def _sha(data):
    """파일 지문: 저장 기준이 디스크 파일과 같은지 보려고 (12-11 검토 X0a)."""
    return hashlib.sha256(data).hexdigest()[:20]


def _read_orig_bytes(app, body, new_file=False):
    """저장·내보내기 시 기존 파일의 처음 원본 바이트를 읽습니다.
    new_file: 원본을 덮지 않는 것(다른 폴더에 저장·받기·사본) → 원본이 없거나 바뀌었으면 연 때의 내용으로."""
    source = text_field(body.get("source"), "원본 종류", 20, required=False) or ""
    if source == "folder":
        rel = text_field(body.get("path"), "파일 경로", 500, required=True)
        base_sha = str(body.get("base_sha") or "")
        try:
            data = _folder_at(app, rel, base_sha, saving=True)[1].read_bytes()
        except (ApiError, OSError):
            data = xlsxbase.get(_data_dir(app), base_sha) if new_file else None
            if data is None:
                raise
        if new_file and base_sha and _sha(data) != base_sha:
            data = xlsxbase.get(_data_dir(app), base_sha) or data
        return data
    if source == "output":
        out_name = text_field(body.get("output"), "만든 문서", 200, required=True)
        base_sha = str(body.get("base_sha") or "")
        kept = xlsxbase.get(_data_dir(app), base_sha) if new_file else None   # 화면의 고침은 연 때의 내용과 견준 것
        try:
            p = folderdoc.output_path(_folderdoc_dir(app), _out_now(app, out_name))
        except folderdoc.FolderDocError as e:
            if kept:
                return kept
            raise ApiError(404, GONE if base_sha else str(e))
        need(p.suffix.lower() == ".xlsx", "엑셀(.xlsx) 파일만 저장할 수 있습니다")
        return kept or p.read_bytes()
    if source == "local":
        tmp_id = text_field(body.get("tmp_id"), "임시 번호", 80, required=True)
        return _tmp_xlsx(app, tmp_id).read_bytes()
    raise ApiError(400, "원본 파일 정보가 없습니다")


@api("GET", "/api/xlsxedit/file")
def get_xlsxedit_file(app, q, body):
    """?path=업무 폴더 상대 경로 또는 ?output=만든 문서 이름."""
    if q.get("output"):
        try:
            p = folderdoc.output_path(_folderdoc_dir(app), _out_now(app, q["output"]))
        except folderdoc.FolderDocError as e:
            raise ApiError(404, str(e))
        need(p.suffix.lower() == ".xlsx", "엑셀(.xlsx) 파일만 편집기로 열 수 있습니다")
        try:
            sheets = xlsxedit.read_editable(p.read_bytes())
        except xlsx.XlsxError as e:
            raise ApiError(400, str(e))
        xlsxbase.put(_data_dir(app), _sha(p.read_bytes()), p.read_bytes())
        return {"name": p.name, "source": "output", "output": p.name, "editable_existing": True, "sheets": sheets, "sha": _sha(p.read_bytes()), "xfs": xlsxedit.read_xfs_bytes(p.read_bytes())}

    rel = text_field(q.get("path"), "파일", 500, required=True)
    rel, p = _folder_at(app, rel)
    from ..cloudfs import read_bytes
    data = read_bytes(p)
    try:
        sheets = xlsxedit.read_editable(data)
    except xlsx.XlsxError as e:
        raise ApiError(400, str(e))
    from .. import fileopened
    fileopened.record(app.db, rel, "app")
    xlsxbase.put(_data_dir(app), _sha(data), data)
    return {"name": p.name, "source": "folder", "path": rel, "editable_existing": True, "sheets": sheets, "sha": _sha(data), "xfs": xlsxedit.read_xfs_bytes(data)}


@api("POST", "/api/xlsxedit/open", raw=True)
def post_xlsxedit_open(app, q, body):
    """내 PC 엑셀 파일 열기: 바이트 그대로(RAW_PATHS) 받아 임시 원본 저장 후 편집용 구조 반환."""
    raw = body.get(RAW_KEY)
    need(isinstance(raw, bytes) and 0 < len(raw) <= MAX_XLSX_BYTES, "엑셀 파일이 비었거나 너무 큽니다 (50MB 초과)")
    need(raw[:4] == ZIP_MAGIC, "엑셀(.xlsx) 파일 모양이 아닙니다")
    raw_name = body.get("name") or urllib.parse.unquote(q.get("name") or "")
    name = str(raw_name).strip() or "내_엑셀.xlsx"
    if not name.lower().endswith(".xlsx"):
        name = _clean_stem(name, "내_엑셀") + ".xlsx"
    try:
        sheets = xlsxedit.read_editable(raw)
    except xlsx.XlsxError as e:
        raise ApiError(400, str(e))
    _cleanup_tmp(app)
    tmp_id = secrets.token_hex(16)
    _atomic_write(_tmp_dir(app) / f"{tmp_id}.xlsx", raw)
    return {"tmp_id": tmp_id, "name": name, "source": "local", "editable_existing": True, "sheets": sheets, "sha": _sha(raw), "xfs": xlsxedit.read_xfs_bytes(raw)}


def out_bytes(app, body, new_file=False):
    """화면이 보낸 고침(diffs) 또는 새 시트(sheets) → 저장할 .xlsx 내용 (저장·다른 폴더에 저장 saveas.py 가 같이 씀)."""
    source = text_field(body.get("source"), "원본 종류", 20, required=False) or "blank"
    if source in ("folder", "output", "local"):
        diffs = body.get("diffs")
        need(isinstance(diffs, list), "바뀐 칸 목록이 필요합니다")
        orig_bytes = _read_orig_bytes(app, body, new_file or bool(body.get("as_copy")))
        # 화면은 '마지막으로 저장한(연) 파일'과 비교한 차이만 보냄 → 그 사이 디스크 파일이 바뀌었으면(엑셀에서 고침·판 되돌리기) 덮지 않음
        base_sha = str(body.get("base_sha") or "")
        if base_sha and base_sha != _sha(orig_bytes) and not body.get("as_copy"):
            raise ApiError(409, CHANGED)
        try:
            return xlsxpatch.patch(orig_bytes, diffs, _layouts(body), _ops(body))
        except xlsx.XlsxError as e:
            raise ApiError(400, str(e))
    need(source == "blank", "알 수 없는 저장 방식입니다")
    sheets = body.get("sheets")
    need(isinstance(sheets, list) and len(sheets) > 0, "저장할 시트가 없습니다")
    return _blank_with_fmts(sheets, body.get("fmts"), _layouts(body), body.get("cached"))


@api("POST", "/api/xlsxedit/save")
def post_xlsxedit_save(app, q, body):
    """저장: 기존 파일은 원본+diffs 패치, 새 파일은 write_blank. 편집기가 만든 파일만 덮어씁니다."""
    source = text_field(body.get("source"), "원본 종류", 20, required=False) or "blank"
    name = text_field(body.get("name"), "파일 이름", 200, required=False) or "새 엑셀.xlsx"
    data = out_bytes(app, body)

    with _SAVE_LOCK:
        if source == "folder":
            asked = text_field(body.get("path"), "파일 경로", 500, required=True)
            rel, orig_p = _folder_at(app, asked, str(body.get("base_sha") or ""), saving=True)
            root = Path(app.config["folderdoc_folder"]).resolve()
            target_rel = text_field(body.get("target_path"), "저장 경로", 500, required=False) or ""
            target_rel = rel if target_rel == asked else (movedpaths.follow(app.db, root, target_rel) or target_rel)
            as_copy = bool(body.get("as_copy"))
            if not as_copy and not hwpedit_api.is_form_rel(rel) and not (target_rel and target_rel != rel):   # 그 파일에 바로 (옛 판은 판 기록)
                _write_in_place(app, rel, orig_p, data)
                xlsxbase.put(_data_dir(app), _sha(data), data)
                return {"ok": True, "where": "folder", "saved_as": orig_p.name, "path": rel, "target_path": rel, "in_place": True, "moved": rel != asked, "sha": _sha(data)}
            if not as_copy and target_rel and _is_created(app, "folder", target_rel):
                _, target = _resolve_in_folder(app, target_rel)
            else:
                target = _unique_path(orig_p.parent, _clean_stem(orig_p.name), "_고침")
                target_rel = target.resolve().relative_to(root).as_posix()
            _atomic_write(target, data)
            _record_created(app, "folder", target_rel)
            indexone.saved(app.db, app.config, target_rel)   # [다시 읽기] 전에도 목록·찾기에 (한글 편집기와 같게)
            xlsxbase.put(_data_dir(app), _sha(data), data)
            return {"ok": True, "where": "folder", "saved_as": target.name, "path": target_rel, "target_path": target_rel, "sha": _sha(data)}

        rel = text_field(body.get("target_path"), "저장 경로", 500, required=False) or ""
        if source == "blank" and rel and not body.get("as_copy") and _is_created(app, "folder", rel):   # 새 엑셀을 '다른 폴더에' 저장한 뒤: 그 파일에 이어서
            asked = rel
            rel, target = _folder_at(app, rel, str(body.get("base_sha") or ""), saving=True)
            if str(body.get("base_sha") or "") != _sha(target.read_bytes()):
                raise ApiError(409, CHANGED)
            _write_in_place(app, rel, target, data)
            return {"ok": True, "where": "folder", "saved_as": target.name, "path": rel, "target_path": rel, "in_place": True, "moved": rel != asked, "sha": _sha(data)}

        out_dir = Path(_folderdoc_dir(app))
        out_dir.mkdir(parents=True, exist_ok=True)
        target_out = _out_now(app, text_field(body.get("target_output"), "저장 이름", 200, required=False) or "")
        own = _own_output(app, body) if source == "output" else None
        if own:   # 앱이 만든 문서: 사본 없이 그 파일에 (옛 판은 판 기록)
            _write_in_place(app, None, own, data)
            xlsxbase.put(_data_dir(app), _sha(data), data)
            return {"ok": True, "where": "output", "saved_as": own.name, "output": own.name, "target_output": own.name, "in_place": True, "sha": _sha(data)}
        if not body.get("as_copy") and target_out and "/" not in target_out and "\\" not in target_out and _is_created(app, "output", target_out):
            target = out_dir / target_out
            if target.is_file():   # 새 엑셀을 저장한 탭에서 다시 저장: 다른 창이 고쳤으면 덮지 않고, 옛 내용은 판 기록에 (12-27)
                if str(body.get("base_sha") or "") != _sha(target.read_bytes()):
                    raise ApiError(409, CHANGED)
                _write_in_place(app, None, target, data)
                was = target.name
                if body.get("rename") and _clean_stem(name) != target.stem:
                    target = _rename_output(app, target, name)
                    return {"ok": True, "where": "output", "saved_as": target.name, "output": target.name, "target_output": target.name, "in_place": True,
                            "renamed_from": was if target.name != was else "", "rename_failed": target.name == was, "sha": _sha(data)}
                return {"ok": True, "where": "output", "saved_as": target.name, "output": target.name, "target_output": target.name, "in_place": True, "sha": _sha(data)}
        else:
            suffix_tag = "_고침" if source == "output" else ""
            target = _unique_path(out_dir, _clean_stem(name), suffix_tag)
        _atomic_write(target, data)
        _record_created(app, "output", target.name)
        xlsxbase.put(_data_dir(app), _sha(data), data)
        return {"ok": True, "where": "output", "saved_as": target.name, "output": target.name, "target_output": target.name, "sha": _sha(data)}


@api("POST", "/api/xlsxedit/shiftcheck")
def post_xlsxedit_shiftcheck(app, q, body):
    """줄·열 넣기/지우기 전에 원본 파일에서 해도 되는지 미리 봄 (X6b — 표·피벗·메모·배열 수식·시트 보호면 쉬운 말로 막음)."""
    ops = _ops(body)
    need(ops, "줄·열 넣기 목록이 필요합니다")
    try:
        xlsxshift.apply_ops(_read_orig_bytes(app, body, new_file=True), ops)
    except xlsx.XlsxError as e:
        raise ApiError(400, str(e))
    return {"ok": True}


@api("POST", "/api/xlsxedit/export")
def post_xlsxedit_export(app, q, body):
    """내 PC 로 내려받기용 .xlsx 바이트 반환."""
    source = text_field(body.get("source"), "원본 종류", 20, required=False) or "blank"
    if source in ("folder", "output", "local"):
        diffs = body.get("diffs")
        need(isinstance(diffs, list), "바뀐 칸 목록이 필요합니다")
        orig_bytes = _read_orig_bytes(app, body, new_file=True)
        try:
            data = xlsxpatch.patch(orig_bytes, diffs, _layouts(body), _ops(body))
        except xlsx.XlsxError as e:
            raise ApiError(400, str(e))
    elif source == "blank":
        sheets = body.get("sheets")
        need(isinstance(sheets, list) and len(sheets) > 0, "내려받을 시트가 없습니다")
        data = _blank_with_fmts(sheets, body.get("fmts"), _layouts(body), body.get("cached"))
    else:
        raise ApiError(400, "알 수 없는 방식입니다")
    return (200, data, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", {"Cache-Control": "no-store"})


@api("GET", "/api/xlsxedit/versions")
def get_xlsxedit_versions(app, q, body):
    """?path=업무 폴더 엑셀 또는 ?output=만든 문서 → 옛 판 목록 [{id, at, size}] (새것 먼저)."""
    if q.get("output"):
        d = _vers_dir(app, _out_key(_out_now(app, text_field(q["output"], "만든 문서", 200))))
    else:
        rel = text_field(q.get("path"), "파일", 500, required=True)
        d = _vers_dir(app, movedpaths.follow(app.db, app.config["folderdoc_folder"], rel) or rel)
    out = []
    for p in sorted(d.glob("*.xlsx"), reverse=True) if d.is_dir() else ():
        at = datetime.strptime(p.stem[:15], "%Y%m%d-%H%M%S")
        out.append({"id": p.stem, "at": f"{at:%Y-%m-%d %H:%M}", "size": p.stat().st_size})
    return {"versions": out}


@api("POST", "/api/xlsxedit/restore")
def post_xlsxedit_restore(app, q, body):
    """{path 또는 output, id} → 그 옛 판으로 되돌림 (지금 내용도 판 기록에 남김)."""
    out = text_field(body.get("output"), "만든 문서", 200)
    rel = None if out else text_field(body.get("path"), "파일", 500, required=True)
    vid = text_field(body.get("id"), "판", 40, required=True)
    need(re.fullmatch(r"\d{8}-\d{6}-\d{6}", vid), "판 번호가 바르지 않습니다")
    if out:
        try:
            target = folderdoc.output_path(_folderdoc_dir(app), _out_now(app, out))
        except folderdoc.FolderDocError as e:
            raise ApiError(404, str(e))
    else:
        rel, target = _folder_at(app, rel)
    src = _vers_dir(app, rel or _out_key(target.name)) / f"{vid}.xlsx"
    need(src.is_file(), "그 판을 찾을 수 없습니다", 404)
    with _SAVE_LOCK:
        _write_in_place(app, rel, target, src.read_bytes())
    return {"ok": True, "saved_as": target.name, "path": rel}
