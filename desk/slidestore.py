"""차시 슬라이드 원고 보관: 차시마다 한 벌, 지난 판 30개, 그림, 원고 묶음(ZIP) (PR 1). 원고 모양 검사는 desk/lessonslides.py.

- 표는 desk/db_lessons.py. 그림은 data/lesson-slides/<번호>/ 에 '내용 지문.확장자' 이름으로 두어, 같은 이름의 다른 그림을
  다시 열어도 지난 판의 그림이 바뀌지 않음.
- 고칠 때는 화면이 보고 있던 판(rev)을 함께 받아 다르면 덮지 않음(두 창에서 고칠 때, 메모 편집기 #732 와 같은 까닭).
- 차시를 지우면 원고는 '차시 없는 슬라이드'로 남고, 차시를 되살리면 다시 이어짐(desk/lessons.py restore_step).
"""

import hashlib
import io
import json
import re
import shutil
import unicodedata
import zipfile
import zlib

from . import lessons, lessonslides, safezip, slidesvg, undo
from .db import now_str
from .lessonslides import SlideError

KEEP_REVS = 30
UNDO_KIND = "slides"
MAX_FILES, MAX_JSON, MAX_IMG, MAX_TOTAL = 300, 5 * 1024 * 1024, 20 * 1024 * 1024, 150 * 1024 * 1024
DOC_NAME = "원고.json"
TYPES = {"png": "image/png", "jpg": "image/jpeg", "gif": "image/gif", "webp": "image/webp", "svg": "image/svg+xml"}
STORED = re.compile(r"[0-9a-f]{16}\.(png|jpg|gif|webp|svg)")


class SlideConflict(SlideError):
    pass


def _dir(data_dir, sid):
    return data_dir / "lesson-slides" / str(int(sid))


def _row(db, sid):
    lessons.ensure_schema(db)   # 진도표를 한 번도 안 연 PC 에는 lesson_steps 표가 없음
    r = db.one("SELECT * FROM lesson_slides WHERE id = ?", (int(sid),))
    if not r:
        raise SlideError("없는 슬라이드예요. 창을 닫았다가 다시 열어 주세요")
    return r


def _check_rev(row, rev):
    if rev != row["rev"]:
        raise SlideConflict("그사이 다른 창에서 이 슬라이드가 바뀌었어요. 새로 불러온 뒤 다시 해 주세요")


# ---------------------------------------------------------------- 읽기
def counts(db):
    """차시 번호 → 장 수 (진도표 단추에 붙임)."""
    lessons.ensure_schema(db)
    return {r["step_id"]: r["n"] for r in
            db.query("SELECT step_id, json_array_length(doc, '$.slides') n FROM lesson_slides WHERE step_id IS NOT NULL")}


def view(row):
    doc = json.loads(row["doc"])
    return {"id": row["id"], "step": row["step_id"], "title": row["title"], "rev": row["rev"], "updated_at": row["updated_at"],
            "doc": doc, "marks": lessonslides.marks(doc)}


def for_step(db, step):
    lessons.ensure_schema(db)
    r = db.one("SELECT * FROM lesson_slides WHERE step_id = ?", (step,))
    return view(r) if r else None


def orphans(db):
    """차시가 지워져 주인이 없는 슬라이드."""
    lessons.ensure_schema(db)
    return db.query("SELECT id, title, updated_at, json_array_length(doc, '$.slides') n FROM lesson_slides "
                    "WHERE step_id IS NULL ORDER BY updated_at DESC, id DESC")


def revs(db, sid):
    _row(db, sid)
    return db.query("SELECT rev, why, at, json_array_length(doc, '$.slides') n FROM lesson_slide_revs WHERE slide_id = ? ORDER BY rev DESC", (int(sid),))


# ---------------------------------------------------------------- 그림
def _image(raw):
    """그림 바이트 → (저장할 이름, 저장할 바이트). SVG 는 걸러서 다시 씀. 이름의 확장자는 믿지 않고 내용으로 봄."""
    if len(raw) > MAX_IMG:
        raise SlideError("그림 하나는 20MB까지 넣을 수 있어요")
    ext = ("png" if raw.startswith(b"\x89PNG\r\n\x1a\n") else "jpg" if raw.startswith(b"\xff\xd8\xff") else
           "gif" if raw[:6] in (b"GIF87a", b"GIF89a") else "webp" if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP" else "")
    if not ext:
        if b"<svg" not in raw.lower():
            raise SlideError("그림은 PNG·JPG·GIF·WEBP·SVG 만 넣을 수 있어요")
        try:
            raw, ext = slidesvg.clean(raw).encode("utf-8"), "svg"
        except slidesvg.SvgError as e:
            raise SlideError(str(e))
    return f"{hashlib.sha256(raw).hexdigest()[:16]}.{ext}", raw


def _write(folder, name, raw):
    folder.mkdir(parents=True, exist_ok=True)
    if not (folder / name).exists():
        tmp = folder / f"{name}.tmp"
        tmp.write_bytes(raw)
        tmp.replace(folder / name)


def image(db, data_dir, sid, name):
    """(바이트, 형식). 저장한 이름만 받음."""
    m = STORED.fullmatch(name)
    path = _dir(data_dir, sid) / name
    if not m or not path.is_file():
        raise SlideError("그림 파일이 없어요")
    return path.read_bytes(), TYPES[m[1]]


# ---------------------------------------------------------------- 저장
def _new_rev(db, sid, rev, doc, why):
    text = json.dumps(doc, ensure_ascii=False)
    at = now_str()
    with db.lock, db.conn:   # 두 표를 한 번에 (중간에 꺼져도 어긋나지 않게)
        db.conn.execute("UPDATE lesson_slides SET doc = ?, title = ?, rev = ?, updated_at = ? WHERE id = ?", (text, doc["title"], rev, at, sid))
        db.conn.execute("INSERT INTO lesson_slide_revs(slide_id, rev, doc, why, at) VALUES(?, ?, ?, ?, ?)", (sid, rev, text, why, at))
        db.conn.execute("DELETE FROM lesson_slide_revs WHERE slide_id = ? AND rev <= ?", (sid, rev - KEEP_REVS))


def _sweep(db, data_dir, sid):
    """어느 판도 쓰지 않는 그림 지우기."""
    folder = _dir(data_dir, sid)
    if not folder.is_dir():
        return
    used = set()
    for r in db.query("SELECT doc FROM lesson_slide_revs WHERE slide_id = ?", (sid,)):
        used |= lessonslides.images(json.loads(r["doc"]))
    for p in folder.iterdir():
        if p.name not in used:
            p.unlink(missing_ok=True)


def open_bundle(db, data_dir, step, raw, rev=None):
    """원고 묶음(ZIP)이나 원고.json 을 차시에 붙임. 이미 있으면 새 판. → (view, 알릴 말들)"""
    lessons.ensure_schema(db)
    if not db.one("SELECT id FROM lesson_steps WHERE id = ?", (step,)):
        raise SlideError("없는 차시예요. 진도표를 다시 열어 주세요")
    doc, files, said = read_bundle(raw)
    lessonslides.forget_checks(doc)   # 묶음에 적힌 '확인한 날' 은 이 앱이 확인한 것이 아님
    with db.lock:
        row = db.one("SELECT * FROM lesson_slides WHERE step_id = ?", (step,))
        if row:
            _check_rev(row, rev)
        stored, missing, bad = {}, 0, []
        folder = _dir(data_dir, row["id"]) if row else None
        for s in doc["slides"]:
            for x in (x for col in s["cols"] for x in col if x.get("src")):
                name = x["src"][4:]
                if name not in stored and name in files:
                    try:
                        stored[name] = _image(files[name])
                    except SlideError as e:
                        bad.append(str(e))
                        stored[name] = None
                if stored.get(name):
                    x["src"] = f"img:{stored[name][0]}"
                elif not (folder and STORED.fullmatch(name) and (folder / name).is_file()):   # 원고.json 만 다시 연 것이면 있던 그림을 그대로 씀
                    del x["src"]
                    missing += 1
        if missing:
            said.append(f"그림 파일이 없어 빈 자리로 둔 곳이 {missing}곳이에요")
        said += list(dict.fromkeys(bad))
        if row:
            sid, n = row["id"], row["rev"] + 1
        else:
            sid, n = db.execute("INSERT INTO lesson_slides(step_id, doc, made_at) VALUES(?, ?, ?)", (step, json.dumps(doc, ensure_ascii=False), now_str())), 1
        for got in stored.values():
            if got:
                _write(_dir(data_dir, sid), *got)
        _new_rev(db, sid, n, doc, "원고 열기")
        _sweep(db, data_dir, sid)
        return view(_row(db, sid)), said


def put(db, data_dir, step, doc, why):
    """앱이 고친 원고를 차시의 새 판으로(AI 원고, 넘친 장 나누기). 없으면 새로 만듦. 부르는 쪽이 db.lock 을 잡고 지금 판을 읽어 고친 것이어야 함."""
    lessons.ensure_schema(db)
    with db.lock:
        if not db.one("SELECT id FROM lesson_steps WHERE id = ?", (step,)):
            raise SlideError("없는 차시예요. 진도표를 다시 열어 주세요")
        doc, _ = lessonslides.check(doc)
        row = db.one("SELECT id, rev FROM lesson_slides WHERE step_id = ?", (step,))
        sid, n = (row["id"], row["rev"] + 1) if row else (
            db.execute("INSERT INTO lesson_slides(step_id, doc, made_at) VALUES(?, ?, ?)", (step, json.dumps(doc, ensure_ascii=False), now_str())), 1)
        _new_rev(db, sid, n, doc, why)
        _sweep(db, data_dir, sid)


def save(db, data_dir, row, doc, why):
    """고친 원고를 새 판으로 → view. 부르는 쪽이 db.lock 안에서 읽고 판을 견준 row 여야 함."""
    doc, _ = lessonslides.check(doc)
    _new_rev(db, row["id"], row["rev"] + 1, doc, why)
    _sweep(db, data_dir, row["id"])
    return view(_row(db, row["id"]))


def put_image(db, data_dir, sid, item, raw, rev):
    """그림 자리 하나에 그림 넣기(새 판)."""
    with db.lock:
        row = _row(db, sid)
        _check_rev(row, rev)
        doc = json.loads(row["doc"])
        x = next((x for s in doc["slides"] for col in s["cols"] for x in col if x["id"] == item and x["t"] == "fig"), None)
        if not x:
            raise SlideError("그림 자리에 놓아 주세요")
        name, data = _image(raw)
        _write(_dir(data_dir, row["id"]), name, data)
        x["src"] = f"img:{name}"
        _new_rev(db, row["id"], row["rev"] + 1, doc, "그림 넣기")
        _sweep(db, data_dir, row["id"])
        return view(_row(db, sid))


def revert(db, data_dir, sid, to, rev):
    with db.lock:
        row = _row(db, sid)
        _check_rev(row, rev)
        old = db.one("SELECT doc FROM lesson_slide_revs WHERE slide_id = ? AND rev = ?", (row["id"], to))
        if not old:
            raise SlideError("그 판은 더 남아 있지 않아요")
        _new_rev(db, row["id"], row["rev"] + 1, json.loads(old["doc"]), f"{to}번째 판으로 되돌림")
        _sweep(db, data_dir, row["id"])
        return view(_row(db, sid))


def attach(db, sid, step):
    """차시 없는 슬라이드를 차시에 붙임."""
    with db.lock:
        row = _row(db, sid)
        if not db.one("SELECT id FROM lesson_steps WHERE id = ?", (step,)):
            raise SlideError("없는 차시예요. 진도표를 다시 열어 주세요")
        if row["step_id"] is not None:
            raise SlideError("이미 다른 차시에 붙어 있는 슬라이드예요")
        if db.one("SELECT id FROM lesson_slides WHERE step_id = ?", (step,)):
            raise SlideError("이 차시에는 이미 슬라이드가 있어요. 먼저 지운 뒤 붙여 주세요")
        db.execute("UPDATE lesson_slides SET step_id = ? WHERE id = ?", (step, row["id"]))
        return view(_row(db, sid))


# ---------------------------------------------------------------- 지우기·되살리기 (30일)
def delete(db, data_dir, sid):
    with db.lock:
        row = _row(db, sid)
        old = db.query("SELECT * FROM lesson_slide_revs WHERE slide_id = ? ORDER BY rev", (row["id"],))
        token = undo.stash(db, UNDO_KIND, {"slides": row, "revs": old})
        db.execute("DELETE FROM lesson_slides WHERE id = ?", (row["id"],))
        # 되돌리기 기간이 지난 원고의 그림 폴더 치우기
        alive = {str(r["id"]) for r in db.query("SELECT id FROM lesson_slides")}
        alive |= {str(json.loads(r["data"])["slides"]["id"]) for r in db.query("SELECT data FROM undo_log WHERE kind = ?", (UNDO_KIND,))}
        root = data_dir / "lesson-slides"
        for p in root.iterdir() if root.is_dir() else []:
            if p.name.isdigit() and p.name not in alive:
                shutil.rmtree(p, ignore_errors=True)
    return token


def undelete(db, data):
    lessons.ensure_schema(db)
    row = dict(data["slides"])
    if db.one("SELECT id FROM lesson_slides WHERE id = ?", (row["id"],)):
        return
    step = row["step_id"]
    if step is not None and (not db.one("SELECT id FROM lesson_steps WHERE id = ?", (step,))
                             or db.one("SELECT id FROM lesson_slides WHERE step_id = ?", (step,))):
        row["step_id"] = None   # 그사이 차시가 없어졌거나 새 원고가 붙음 → '차시 없는 슬라이드' 로
    for table, rows in (("lesson_slides", [row]), ("lesson_slide_revs", data["revs"])):
        for r in rows:
            db.execute(f"INSERT INTO {table}({', '.join(r)}) VALUES({', '.join('?' * len(r))})", list(r.values()))


# ---------------------------------------------------------------- 원고 묶음(ZIP)
def _zip_name(info):
    """윈도우 '압축(ZIP) 폴더'는 한글 이름을 cp949 로 적음 → 바로잡기."""
    name = info.filename
    if not info.flag_bits & 0x800:
        try:
            name = name.encode("cp437").decode("cp949")
        except UnicodeError:
            pass
    return unicodedata.normalize("NFC", name)


def read_bundle(raw):
    """ZIP 이나 JSON 바이트 → (다듬은 원고, {그림 이름: 바이트}, 알릴 말들)."""
    if not raw.startswith(b"PK"):
        if len(raw) > MAX_JSON:
            raise SlideError("원고가 너무 커요(5MB 초과)")
        doc, said = lessonslides.check(lessonslides.parse(raw))
        return doc, {}, said
    try:
        z = zipfile.ZipFile(io.BytesIO(raw))
        infos = [i for i in z.infolist() if not i.is_dir()]
    except (zipfile.BadZipFile, ValueError, NotImplementedError):
        raise SlideError("ZIP 파일이 깨져 있어요")
    if len(infos) > MAX_FILES:
        raise SlideError(f"원고 묶음에는 파일을 {MAX_FILES}개까지 넣을 수 있어요")
    if sum(i.file_size for i in infos) > MAX_TOTAL:
        raise SlideError("원고 묶음을 풀면 너무 커요(150MB 초과)")
    names = {}
    for i in infos:
        name = _zip_name(i)
        parts = name.split("/")
        if name.startswith("/") or "\\" in name or ":" in name or ".." in parts or len(parts) > 3:
            raise SlideError("원고 묶음 안에 받을 수 없는 파일 이름이 있어요")
        if parts[0] != "__MACOSX":
            names[name] = i
    docs = [n for n in names if n.split("/")[-1] == DOC_NAME] or [n for n in names if n.lower().endswith(".json")]
    if len(docs) != 1:
        raise SlideError("원고 묶음 안에서 원고.json 을 찾지 못했어요" if not docs else "원고.json 이 여러 개예요. 하나만 넣어 주세요")
    base = docs[0].rpartition("/")[0]
    prefix = f"{base}/img/" if base else "img/"
    try:
        doc, said = lessonslides.check(lessonslides.parse(safezip.read(z, names[docs[0]], SlideError, MAX_JSON)))
        want = lessonslides.images(doc)
        files = {}
        for n, i in names.items():
            short = n[len(prefix):] if n.startswith(prefix) else None
            if short in want:
                files[short] = safezip.read(z, i, SlideError, MAX_IMG)
            elif n != docs[0]:
                files.setdefault(None, []).append(n)
    except (zipfile.BadZipFile, NotImplementedError, RuntimeError, OSError, EOFError, zlib.error):
        raise SlideError("ZIP 파일을 풀지 못했어요. 암호가 걸렸거나 깨져 있어요")
    extra = files.pop(None, [])
    if extra:
        said.append(f"원고가 쓰지 않는 파일 {len(extra)}개는 넣지 않았어요")
    return doc, files, said


def bundle(db, data_dir, sid):
    """원고.json + img/ 를 넣은 ZIP (파일 이름, 바이트)."""
    row = _row(db, sid)
    doc = json.loads(row["doc"])
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(DOC_NAME, json.dumps(doc, ensure_ascii=False, indent=1))
        for name in sorted(lessonslides.images(doc)):
            p = _dir(data_dir, row["id"]) / name
            if p.is_file():
                z.write(p, f"img/{name}", zipfile.ZIP_STORED if not name.endswith(".svg") else zipfile.ZIP_DEFLATED)
    return buf.getvalue()
