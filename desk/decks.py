"""밖에서 만든 HTML 슬라이드 묶음(덱)을 앱에 넣기 (전자칠판 슬라이드 '가', 2026-12-30). 아직 이 PC 에서 보기만 함.

- 묶음(ZIP) = deck.json(title·order·cover, 있으면 key·subj·edition·fonts) + deck.css + slides/<이름>.html + img/ + fonts/*.woff2. 거르기는 desk/deckclean.py.
- 교과서 그림이 들어 있어 이 PC 의 data/lesson-decks/ 에만 둠. 파일 하나 = 덱의 한 판(<덱 번호>-<판 번호>.json.gz).
- key(없으면 제목)가 같은 덱을 다시 넣으면 그 자리에서 바뀜. 판 번호는 넣을 때마다 새것(다른 덱과도 안 겹침), 판마다 장 이름을
  적어 두어(lesson_deck_vers) 옛 판의 '몇 번째 장' 을 지금 판의 장으로 옮길 수 있음(here).
"""

import base64
import gzip
import io
import json
import re
import zipfile
import zlib
from collections import Counter

from . import deckclean, safezip, slidestore, undo
from .db import now_str
from .htmlscan import TooMuch

UNDO_KIND = "deck"
MAX_FILES, MAX_TOTAL, MAX_FONT = 1000, 30 * 1024 * 1024, 3 * 1024 * 1024
NAME = re.compile(r"[\w-]{1,60}")
SKIP = re.compile(r"학습 목표|오늘의 흐름|쉬는 시간|다음 (?:차시|시간)")   # 진도로 안 세는 장(표지도)
SHOW = "id, title, subj, edition, ver, n, size, at"


class DeckError(ValueError):
    pass


def _path(data_dir, deck_id, ver):
    return data_dir / "lesson-decks" / f"{int(deck_id)}-{int(ver)}.json.gz"


def _json(raw):
    try:
        got = json.loads(raw.decode("utf-8-sig"))
    except ValueError:
        raise DeckError("deck.json 을 읽지 못했어요")
    if not isinstance(got, dict) or not isinstance(got.get("order"), list) or not got["order"]:
        raise DeckError("deck.json 에 장 차례가 없어요")
    return got


def _text(raw):
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise DeckError("묶음 안의 글자를 읽지 못했어요")


def _word(v, size):
    return re.sub(r"\s+", " ", v).strip()[:size] if isinstance(v, str) else ""


def _fonts(info, files):
    out = []
    for f in info.get("fonts") if isinstance(info.get("fonts"), list) else []:
        raw = files.get(f"fonts/{f.get('file')}") if isinstance(f, dict) else None
        if (raw and raw[:4] == b"wOF2" and len(raw) <= MAX_FONT and re.fullmatch(r"[\w -]{1,40}", str(f.get("family")))
                and re.fullmatch(r"\d{3}( \d{3})?", str(f.get("weight"))) and f.get("style", "normal") in ("normal", "italic")):
            out.append({"family": f["family"], "weight": str(f["weight"]), "style": f.get("style", "normal"), "data": base64.b64encode(raw).decode()})
    return out


def _labels(slides):
    """시간표에 보일 장 이름: 제목이 없거나 다른 장과 겹치면 제목 위 작은 글이나 장 번호를 붙임."""
    seen = Counter(s["title"] for s in slides)
    for n, s in enumerate(slides, 1):
        brow = s.pop("brow").split(" · ")[0]
        s["title"] = s["title"] if s["title"] and seen[s["title"]] == 1 else f"{s['title'] or brow} ({n}장)".strip()


def read(raw):
    """ZIP 바이트 → (다듬은 덱, 알릴 말들)."""
    try:
        z = zipfile.ZipFile(io.BytesIO(raw))
        infos = [i for i in z.infolist() if not i.is_dir()]
        if len(infos) > MAX_FILES or sum(i.file_size for i in infos) > MAX_TOTAL:
            raise DeckError("슬라이드 묶음이 너무 커요(30MB·파일 1,000개까지)")
        if any(i.filename.startswith("/") or "\\" in i.filename or ":" in i.filename or ".." in i.filename.split("/") for i in infos):
            raise DeckError("묶음 안에 받을 수 없는 파일 이름이 있어요")
        files = {i.filename: safezip.read(z, i, DeckError, MAX_TOTAL) for i in infos}
    except (zipfile.BadZipFile, NotImplementedError, RuntimeError, OSError, EOFError, zlib.error):
        raise DeckError("슬라이드 묶음(ZIP)이 아니거나 깨져 있어요")
    if "deck.json" not in files:
        raise DeckError("슬라이드 묶음이 아니에요. 받은 ZIP 파일을 그대로 놓아 주세요")
    info = _json(files["deck.json"])
    lost, missing, pics, slides, names = {}, set(), {}, [], set()
    for n, name in enumerate(info["order"], 1):
        page = files.get(f"slides/{name}.html") if isinstance(name, str) and NAME.fullmatch(name) and name not in names else None
        if page is None:
            raise DeckError(f"{n}장 파일이 없거나 이름이 잘못됐어요")
        names.add(name)
        try:
            s = deckclean.slide(_text(page))
        except TooMuch:
            raise DeckError(f"{n}장이 너무 복잡하거나 깨져 있어요")
        for what in s.pop("lost"):
            lost.setdefault(what, []).append(n)
        for pic in s.pop("pics"):
            if pic in pics:
                continue
            try:
                kept, data = slidestore._image(files[f"img/{pic}"])
            except (KeyError, slidestore.SlideError):
                missing.add(pic)
                continue
            pics[pic] = f"data:{slidestore.TYPES[kept.rpartition('.')[2]]};base64,{base64.b64encode(data).decode()}"
        s["skip"] = name == info.get("cover") or bool(SKIP.match(s["title"]) or SKIP.match(s["brow"]))
        slides.append({"id": name, **s})
    _labels(slides)
    gone = []
    deck = {"css": deckclean.css(_text(files.get("deck.css", b"")), gone), "slides": slides, "pics": pics, "fonts": _fonts(info, files)}
    said = [f"{'·'.join(map(str, at[:5]))}{' …' if len(at) > 5 else ''}장에서 {what} 을(를) 뺐어요" for what, at in ((w, list(dict.fromkeys(a))) for w, a in lost.items())]
    said += [f"공통 모양에서 {w} 을(를) 뺐어요" for w in dict.fromkeys(gone)]
    if missing:
        said.append(f"그림 {len(missing)}개를 못 넣었어요")
    title = _word(info.get("title"), 80) or slides[0]["title"]
    return {"key": _word(info.get("key"), 80) or title, "title": title, "subj": _word(info.get("subj"), 40), "edition": _word(info.get("edition"), 20), "deck": deck}, said


def _pack(deck):
    return gzip.compress(json.dumps(deck, ensure_ascii=False).encode("utf-8"), mtime=0)


def put(db, data_dir, raw):
    """묶음 넣기 → (덱 줄, 알릴 말들, 되돌리기 표). 같은 덱이면 그 자리에서 새 판으로."""
    got, said = read(raw)
    deck = got.pop("deck")
    data = _pack(deck)
    size = len(_pack({**deck, "slides": [{k: v for k, v in s.items() if k != "notes"} for s in deck["slides"]]}))   # 칠판으로 갈 크기(메모 빼고)
    names = json.dumps([{k: s[k] for k in ("id", "title", "skip")} for s in deck["slides"]], ensure_ascii=False)
    with db.lock:
        old = db.one("SELECT * FROM lesson_decks WHERE key = ?", (got["key"],))
        row = {**got, "n": len(deck["slides"]), "size": size, "at": now_str()}
        deck_id = old["id"] if old else db.execute("INSERT INTO lesson_decks(key, title) VALUES(?, ?)", (got["key"], got["title"]))
        ver = row["ver"] = db.execute("INSERT INTO lesson_deck_vers(deck_id, slides, at) VALUES(?, ?, ?)", (deck_id, names, now_str()))
        path = _path(data_dir, deck_id, ver)
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(data)
        tmp.replace(path)
        db.execute(f"UPDATE lesson_decks SET {', '.join(f'{k} = ?' for k in row)} WHERE id = ?", (*row.values(), deck_id))
        token = undo.stash(db, UNDO_KIND, {"id": deck_id, "row": old})
        _sweep(db, data_dir)
        return db.one(f"SELECT {SHOW} FROM lesson_decks WHERE id = ?", (deck_id,)), said, token


def _sweep(db, data_dir):
    """지금 판도 아니고 되돌릴 수도 없는 파일 지우기."""
    keep = {(r["id"], r["ver"]) for r in db.query("SELECT id, ver FROM lesson_decks")}
    keep |= {(d["id"], d["ver"]) for d in (json.loads(r["data"])["row"] for r in db.query("SELECT data FROM undo_log WHERE kind = ?", (UNDO_KIND,))) if d}
    names = {_path(data_dir, *k).name for k in keep}
    for p in (data_dir / "lesson-decks").glob("*.json.gz"):
        if p.name not in names:
            p.unlink(missing_ok=True)


def all_decks(db):
    return db.query(f"SELECT {SHOW} FROM lesson_decks ORDER BY at DESC, id DESC")


def _row(db, deck_id):
    r = db.one("SELECT * FROM lesson_decks WHERE id = ?", (int(deck_id),))
    if not r:
        raise DeckError("없는 슬라이드예요. 목록을 다시 열어 주세요")
    return r


def view(db, data_dir, deck_id):
    r = _row(db, deck_id)
    try:
        deck = json.loads(gzip.decompress(_path(data_dir, r["id"], r["ver"]).read_bytes()))
    except (OSError, EOFError, ValueError, zlib.error):
        raise DeckError("슬라이드 파일을 읽지 못했어요. 묶음을 다시 넣어 주세요")
    return {**{k: r[k] for k in SHOW.split(", ")}, **deck}


def delete(db, data_dir, deck_id):
    with db.lock:
        r = _row(db, deck_id)
        token = undo.stash(db, UNDO_KIND, {"id": r["id"], "row": r})
        db.execute("DELETE FROM lesson_decks WHERE id = ?", (r["id"],))
        _sweep(db, data_dir)
    return token


def restore(db, data):
    """넣기·지우기 전으로. 그사이 같은 이름의 덱을 새로 넣었으면 그것을 두고 멈춤."""
    row = data["row"]
    if row and db.one("SELECT id FROM lesson_decks WHERE key = ? AND id <> ?", (row["key"], row["id"])):
        raise DeckError("같은 슬라이드를 새로 넣어서 되돌릴 수 없어요")
    db.execute("DELETE FROM lesson_decks WHERE id = ?", (data["id"],))
    if row:
        db.execute(f"INSERT INTO lesson_decks({', '.join(row)}) VALUES({', '.join('?' * len(row))})", tuple(row.values()))


def here(db, ver, no):
    """그 판의 no 번째 장이 지금 판의 몇 번째인지 → {deck, slide, title, no, total}. 그 장이 없어졌으면 앞쪽에서 가장 가까운 장, 덱이 없으면 None."""
    r = db.one("SELECT v.deck_id, v.slides old, w.slides new FROM lesson_deck_vers v JOIN lesson_decks d ON d.id = v.deck_id "
               "JOIN lesson_deck_vers w ON w.ver = d.ver WHERE v.ver = ?", (ver,))
    old = json.loads(r["old"]) if r else []
    if not 1 <= no <= len(old):
        return None
    new = json.loads(r["new"])
    at = {s["id"]: i for i, s in enumerate(new)}
    i = next((at[s["id"]] for s in reversed(old[:no]) if s["id"] in at), 0)
    return {"deck": r["deck_id"], "slide": new[i]["id"], "title": new[i]["title"], "no": i + 1, "total": len(new)}
