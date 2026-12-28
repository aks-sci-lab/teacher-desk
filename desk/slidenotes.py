"""슬라이드에 의견 달아 고치기 (PR 4, 2026-12-24 선생님 "웹앱에서도 슬라이드에 의견을 붙이면서 수정하게 할 수 있어?").

의견을 달고 [AI 에게 보내기] → 한 장의 의견을 한 번에 물음 → 답과 고침 목록 → 화면에서 전과 후를 보고 [적용].
- 저절로 바꾸지 않음. 답은 표 lesson_slide_answers 에 두고 선생님이 고른 고침만 새 판으로(desk/slideedit.py 의 ops, ↶ 로 되돌림).
- 누른 곳을 고친 것과 새로 넣은 것은 켜 두고, 같은 장의 다른 곳을 고친 것은 꺼 둠. AI 가 '안 고치면 틀린다'고 까닭을 댄 것만 켜 둠.
- 다른 장은 못 바꿈(newSlide 로 바로 뒤에 새 장만). 교과서 밖 장은 출처와 맞춰 둔 글이라 AI 가 고치지 않음.
- 그림에 단 의견은 AI 에 묻지 않고(앱의 AI 는 그림을 못 그림) 부탁 목록에 담아 원고 묶음의 부탁.md 로 나감.
- 내용 점검(desk/slidecheck.py)이 찾은 것도 같은 표에(state found). [고쳐 달라고 하기]를 누르면 의견(open)이 되고, 넘기면 skip.
- 디자인을 입힌 장의 그림·색·자리에 단 의견(state shape)은 desk/slidewish.py 가 물음. 답과 [적용] 은 여기와 같음.
- 그사이 그 장이 바뀌었으면 답을 쓰지 않고 다시 묻게 함. 의견과 답은 기록(log)에 남기지 않음.
"""
import copy
import json
import logging
import re
import threading
import time

from . import ai, bookread, lessonslides, slidecheck, slidedraft, slidedress, slideedit, slideprompt, slidestore, slidetalk, slidetalkask
from .lessonslides import SlideError

MAX_TEXT, MAX_NOTES, MAX_BOOK = 1000, 200, 20000
NAMES = {"text": "글", "label": "작은 설명", "list": "목록", "card": "카드", "eq": "식", "fig": "그림", "table": "표"}
FIELDS = {"title": "제목", "eye": "머리줄", "note": "메모"}
AS_IS = {"id", "t", "kind", "tex", "no", "of", "calc", "unit", "ref", "op", "before", "why"}   # 글이 아닌 칸: $ 로 감싸지 않음
P_SPOT = re.compile(r"@(\d{1,4}),(\d{1,4})")   # 모양 의견: 항목이 아닌 그림을 누른 자리(1920×1080)
CUT = "답이 길어서 중간에 끊겼어요. 의견을 나눠 다시 보내 주세요"
OLD = "의견을 보낸 뒤에 이 장이 바뀌었어요. 다시 보내 주세요"


def _doc(db, sid):
    return json.loads(slidestore._row(db, sid)["doc"])


def _items(s):
    return [x for c in s["cols"] for x in c]


# ---------------------------------------------------------------- 의견
def can_shape(s):
    d = s.get("design")
    if not d or d.get("off"):
        raise SlideError("디자인을 입힌 장에만 모양 의견을 달 수 있어요. [디자인]에서 이 장을 먼저 입혀 주세요")


def add(db, sid, pages, item, text, shape=False):
    """pages: 의견을 달 장들. 여러 장이면 장 전체에 단 의견으로(항목 번호는 한 장의 것)."""
    text = text.strip()[:MAX_TEXT] if isinstance(text, str) else ""
    if not text:
        raise SlideError("의견을 적어 주세요")
    if not pages or not isinstance(pages, list) or not all(isinstance(p, str) for p in pages):
        raise SlideError("의견을 달 장을 골라 주세요")
    doc, item, rows = _doc(db, sid), item if len(pages) == 1 else "", []
    for page in dict.fromkeys(pages):
        s = doc["slides"][slideedit._index(doc, page)]
        if s.get("beyond"):
            raise SlideError("교과서 밖 추천 장은 출처와 맞춰 둔 글이라 AI 가 고치지 않아요. 직접 눌러 고쳐 주세요")
        x = next((x for x in _items(s) if x["id"] == item), None)
        if shape:
            can_shape(s)
        if item and not x and not (shape and P_SPOT.fullmatch(item)):
            raise SlideError("그 항목이 없어졌어요. 창을 다시 열어 주세요")
        rows.append((sid, page, item or "", text, "shape" if shape else "list" if x and x["t"] == "fig" else "open"))
    if db.one("SELECT COUNT(*) n FROM lesson_slide_notes WHERE slide_id = ? AND state IN ('open', 'list', 'shape')", (sid,))["n"] + len(rows) > MAX_NOTES:
        raise SlideError(f"의견은 {MAX_NOTES}개까지 달 수 있어요")
    with db.lock:
        for r in rows:
            db.execute("INSERT INTO lesson_slide_notes(slide_id, page, item, text, state) VALUES(?, ?, ?, ?, ?)", r)


def drop(db, sid, note):
    """의견 지우기. 점검이 찾은 것은 넘긴 것으로 남겨 다음 점검이 다시 알리지 않게."""
    with db.lock:
        db.execute("DELETE FROM lesson_slide_notes WHERE id = ? AND slide_id = ? AND state != 'found'", (note, sid))
        db.execute("UPDATE lesson_slide_notes SET state = 'skip' WHERE id = ? AND slide_id = ? AND state = 'found'", (note, sid))


def take(db, sid, note):
    """점검이 찾은 것을 의견으로 → 그 장."""
    with db.lock:
        r = db.one("SELECT page, item FROM lesson_slide_notes WHERE id = ? AND slide_id = ? AND state = 'found'", (note, sid))
        if not r:
            raise SlideError("그 점검 결과가 없어졌어요. 창을 다시 열어 주세요")
        doc = _doc(db, sid)
        x = next((x for x in _items(doc["slides"][slideedit._index(doc, r["page"])]) if x["id"] == r["item"]), {})
        db.execute("UPDATE lesson_slide_notes SET state = ?, item = ? WHERE id = ?", ("list" if x.get("t") == "fig" else "open", r["item"] if x else "", note))
        return r["page"]


def wish(db, sid):
    """그림에 단 의견 → 부탁.md 의 글. 없으면 ''."""
    doc, out = _doc(db, sid), []
    rows = db.query("SELECT * FROM lesson_slide_notes WHERE slide_id = ? AND state = 'list' ORDER BY id", (sid,))
    for i, s in enumerate(doc["slides"], 1):
        for r in (r for r in rows if r["page"] == s["id"]):
            x = next((x for x in _items(s) if x["id"] == r["item"]), {})
            out.append(f"- {i}장 '{s['title']}', {' '.join(t for t in (x.get('ref'), x.get('say')) if t) or '그림'} (장 {s['id']}, 항목 {r['item']}): {r['text']}")
    return "\n".join(["# 그림 부탁", "", "이 묶음의 원고.json 에서 아래 그림을 만들거나 고쳐, 같은 모양의 묶음으로 돌려주세요.", "", *out, ""]) if out else ""


# ---------------------------------------------------------------- AI 의 고침 → 원고
def _neat(v, key=""):
    if isinstance(v, str):
        return v if key in AS_IS else slidedraft._wrap(v)[0]
    if isinstance(v, list):
        return [_neat(x, key) for x in v]
    return {k: _neat(x, k) for k, x in v.items()} if isinstance(v, dict) else v


def _item(v):
    """AI 가 쓴 새 항목에서 받을 칸만."""
    if not isinstance(v, dict) or v.get("t") not in lessonslides.ITEM_KEYS:
        return None
    return {k: x for k, x in v.items() if k == "t" or k in slideedit._fields(v["t"]) - {"at"}}


def read_ops(raw, s):
    """AI 의 ops → 이 장에 쓸 수 있는 것만 다듬어서. 못 쓰는 것은 버림(없는 항목, 모르는 칸, 다른 장)."""
    have, out, gone = {x["id"]: x for x in _items(s)}, [], set()   # gone: 지우거나 새 장으로 옮긴 항목(두 번은 못 함)
    for op in raw[:40]:
        op = _neat(op)
        if not isinstance(op, dict):
            continue
        kind, v, iid = op.get("op"), op.get("value"), op.get("id") or ""
        if iid and iid not in have or op.get("before") and op["before"] not in have:
            continue
        got = {"op": kind, "slide": s["id"], "need": op.get("need") is True and bool(op.get("why")), "why": str(op.get("why") or "")[:200]}
        if kind == "set" and isinstance(v, dict):
            allow = slideedit._fields(have[iid]["t"]) - {"at"} if iid else set(FIELDS)
            v = {k: x for k, x in v.items() if k in allow and (have[iid] if iid else s).get(k) != x}
            if have.get(iid, {}).get("bubble", {}).get("at") and isinstance(v.get("bubble"), dict):
                v["bubble"] = {**v["bubble"], "at": have[iid]["bubble"]["at"]}   # 손으로 놓은 말풍선 자리는 그대로
            if v:
                out.append({**got, "id": iid, "value": v})
        elif kind == "del" and iid and iid not in gone:
            gone.add(iid)
            out.append({**got, "id": iid})
        elif kind == "move" and iid and type(op.get("col")) is int:
            out.append({**got, "id": iid, "col": op["col"], "before": op.get("before")})
        elif kind == "add" and type(op.get("col")) is int and _item(v):
            out.append({**got, "col": op["col"], "before": op.get("before"), "value": _item(v)})
        elif kind == "newSlide" and isinstance(v, dict) and isinstance(v.get("cols"), list):
            cols = [[x if set(x) == {"id"} and x["id"] in have and x["id"] not in gone else _item(x) for x in c if isinstance(x, dict)] for c in v["cols"] if isinstance(c, list)]
            cols = [c for c in ([x for x in c if x] for c in cols) if c]
            moved = [x["id"] for c in cols for x in c if set(x) == {"id"}]
            if cols and len(moved) == len(set(moved)):
                gone.update(moved)
                out.append({**got, "value": {**{k: v[k] for k in ("title", "eye", "note", "kind") if isinstance(v.get(k), str)}, "cols": cols}})
    return out


def _is_on(op, asked):
    """처음에 켜 둘지. asked: 의견을 단 항목 번호들('' 이면 장 전체)."""
    return op["need"] or op["op"] in ("add", "newSlide", "dress") or "" in asked or op.get("id") in asked


def _say(op, s):
    x = next((x for x in _items(s) if x["id"] == op.get("id")), None)
    name = NAMES[x["t"]] if x else ""
    if op["op"] == "dress":
        return "모양 고치기"
    if op["op"] == "set":
        return f"{name} 고치기" if x else f"{'·'.join(FIELDS[k] for k in op['value'])} 고치기"
    return {"del": f"{name} 지우기", "move": f"{name} 옮기기", "add": f"{NAMES.get(op.get('value', {}).get('t'), '')} 넣기", "newSlide": "뒤에 새 장 만들기"}[op["op"]]


def _new_slide(doc, page, at, v):
    s = doc["slides"][slideedit._index(doc, page)]
    cols = []
    for c in v["cols"]:
        cols.append([])
        for x in c:
            if set(x) == {"id"}:
                col, i = slideedit._find(s, x["id"])
                cols[-1].append(col.pop(i))
            else:
                cols[-1].append({"step": 0, **x, "id": ""})
    doc["slides"].insert(at, {"id": "", "kind": "explain", "title": "", "eye": s.get("eye") or "", "note": "", "sec": s.get("sec") or "", **{k: x for k, x in v.items() if k != "cols"}, "cols": cols})


def _ranks(s):
    """1.5 처럼 사이에 넣은 차례를 0, 1, 2 … 로."""
    num = lambda x: x["step"] if type(x.get("step")) in (int, float) else 0
    rank = {n: i for i, n in enumerate(sorted({num(x) for x in _items(s)}))}
    for x in _items(s):
        x["step"] = rank[num(x)]


def applied(doc, page, ops, avoid=()):
    """고른 고침을 적용한 원고와, 그 장에서 나온 장 수(새 장까지). avoid: 새 항목이 받지 않을 번호."""
    avoid, doc, n = lessonslides.ids(doc["slides"]) | set(avoid), copy.deepcopy(doc), 1
    i = slideedit._index(doc, page)
    for op in sorted(ops, key=lambda o: o["op"] in ("del", "newSlide")):   # 지우거나 옮겨 갈 항목 앞에 넣는 것부터
        if op["op"] == "newSlide":
            _new_slide(doc, page, i + n, op["value"])
            n += 1
        elif op["op"] == "dress":
            doc["slides"][i]["design"] = {"html": op["html"]}   # 확인했다는 표시(seen)도 지워 '그림 확인' 이 다시 나옴
        else:
            slideedit.apply(doc, [op])
    for s in doc["slides"][i:i + n]:
        _ranks(s)
    return lessonslides.check(doc, avoid)[0], n


# ---------------------------------------------------------------- 답
def _answer(db, sid, page):
    r = db.one("SELECT * FROM lesson_slide_answers WHERE slide_id = ? AND page = ?", (sid, page))
    if not r:
        raise SlideError("그 답이 없어졌어요. 의견을 다시 보내 주세요")
    return {**r, "base": json.loads(r["base"]), "ops": json.loads(r["ops"]), "notes": json.loads(r["notes"])}


def answer(db, sid, page, base, notes, reply, ops):
    db.execute("INSERT OR REPLACE INTO lesson_slide_answers(slide_id, page, base, notes, reply, ops) VALUES(?, ?, ?, ?, ?, ?)",
               (sid, page, json.dumps(base, ensure_ascii=False), json.dumps(notes), reply, json.dumps(ops, ensure_ascii=False)))


def _old(a, s):
    """물은 뒤에 그 장이 바뀌었는지. 모양을 고친 답이면 디자인이 바뀌어도."""
    html = lambda x: (x.get("design") or {}).get("html")
    return lessonslides.plain(s) != lessonslides.plain(a["base"]) or any(op["op"] == "dress" for op in a["ops"]) and html(s) != html(a["base"])


def free(db, config, sid, page, kind):
    """답은 장마다 하나 → 내용과 모양을 함께 묻지 않게. kind: 'dress' 면 모양."""
    if page in asker(db, config).status(sid)["asking"] or page in slidedress.dresser(db, config).wishes(sid)["asking"]:
        raise SlideError("이 장의 답을 쓰는 중이에요. 답이 온 뒤에 보내 주세요")
    if db.one("SELECT page FROM lesson_slide_answers WHERE slide_id = ? AND page = ?", (sid, page)):
        a, doc = _answer(db, sid, page), _doc(db, sid)
        if a["ops"] and (a["ops"][0]["op"] == "dress") != (kind == "dress") and not _old(a, doc["slides"][slideedit._index(doc, page)]):
            raise SlideError("먼저 온 답을 [적용]하거나 [그대로 두기] 한 뒤에 보내 주세요")


def _picked(db, doc, sid, page, pick):
    a = _answer(db, sid, page)
    if _old(a, doc["slides"][slideedit._index(doc, page)]):
        raise SlideError(OLD)
    if not (isinstance(pick, list) and all(type(i) is int and 0 <= i < len(a["ops"]) for i in pick)):
        raise SlideError("고친 것 고르기가 잘못되었어요")
    return a, [op for i, op in enumerate(a["ops"]) if i in pick]


def look(db, sid, page, pick):
    """저장하지 않은 '후' 모습 → 그 장(과 새 장)들."""
    doc = _doc(db, sid)
    _, ops = _picked(db, doc, sid, page, pick)
    i = slideedit._index(doc, page)
    out, n = applied(doc, page, ops)
    return out["slides"][i:i + n]


def use(db, data_dir, sid, page, pick, rev):
    """고른 고침을 새 판으로 하고, 물었던 의견은 끝난 것으로."""
    with db.lock:
        row = slidestore._row(db, sid)
        slidestore._check_rev(row, rev)
        doc = json.loads(row["doc"])
        a, ops = _picked(db, doc, sid, page, pick)
        new = applied(doc, page, ops, slidestore.noted(db, sid))[0]
        got = slidestore.save(db, data_dir, row, new, "의견대로 고치기") if new != doc else slidestore.view(row)
        close(db, sid, page, a["notes"])
        return got


def close(db, sid, page, notes=None):
    """답을 거둠. notes: 끝난 의견(주지 않으면 의견은 남음)."""
    with db.lock:
        db.execute("DELETE FROM lesson_slide_answers WHERE slide_id = ? AND page = ?", (sid, page))
        for n in notes or []:
            drop(db, sid, n)


def seen(db, sid, page):
    """고칠 것이 없는 답을 읽음."""
    close(db, sid, page, _answer(db, sid, page)["notes"])


def view(db, config, sid):
    doc = _doc(db, sid)
    pages = {s["id"]: s for s in doc["slides"]}
    notes = [r for r in db.query("SELECT id, page, item, text, state FROM lesson_slide_notes WHERE slide_id = ? AND state != 'skip' ORDER BY id", (sid,)) if r["page"] in pages]
    old = slidecheck.stale(db, sid, doc) if any(r["state"] == "found" for r in notes) else ()
    for r in notes:
        if r["state"] == "found" and r["page"] in old:
            r["old"] = True
    item = {r["id"]: r["item"] for r in notes}
    answers = {}
    for r in db.query("SELECT page FROM lesson_slide_answers WHERE slide_id = ?", (sid,)):
        if r["page"] in pages:
            a = _answer(db, sid, r["page"])
            asked = {item[n] for n in a["notes"] if n in item}
            answers[r["page"]] = {"reply": a["reply"], "old": _old(a, pages[r["page"]]), "notes": a["notes"],
                                  "changes": [{"say": _say(op, a["base"]), "why": op["why"], "on": _is_on(op, asked)} for op in a["ops"]]}
    got, wish = asker(db, config).status(sid), slidedress.dresser(db, config).wishes(sid)
    return {"notes": notes, "answers": answers, "ai": slidedraft.who(config, _pics(db, sid)), "shape": slidedress.who(config), "left": len(slidecheck.changed(db, sid, doc)), **got,
            "asking": {**got["asking"], **wish["asking"]}, "errors": {**got["errors"], **wish["errors"]}, "see": wish["see"]}


# ---------------------------------------------------------------- 묻기 (뒤에서 하나씩)
def _pics(db, sid):
    """교과서 쪽 그림을 함께 볼 원고인지(차시 없는 발표 원고는 글 자료만)."""
    return not slidestore._row(db, sid).get("talk")


def _book(db, config, step, s):
    """이 장이 쓴 교과서 쪽의 글 [(찍힌 번호, 글)]. 문제를 가린 쪽은 보내지 않음. 교과서가 없으면 원고만으로 물음."""
    v = slidecheck.book_of(db, config, step)
    if not v:
        return []
    hid, out, left = {c["page"] for c in v["covers"]}, [], MAX_BOOK
    try:
        for p, no, text in bookread.page_texts(config.data_dir, v["book"], [p for p in slidecheck.pages_of(v, [s]) if p not in hid]):
            out.append((no or f"PDF {p}", text[:left]))
            left -= len(out[-1][1])
    except bookread.BookError:
        pass
    return out


class Asker:
    """앱마다 하나. 의견을 물을 장들을 차례로, 그다음 내용 점검을 한 묶음씩."""

    def __init__(self, db, config):
        self.db, self.config, self.lock = db, config, threading.Lock()
        self.wait, self.now, self.thread, self.errors, self.checks = [], None, None, {}, {}

    def put(self, sid, page):
        why = slidedraft.who(self.config, _pics(self.db, sid))["why"]
        if why:
            raise SlideError(why)
        slideedit._index(_doc(self.db, sid), page)
        if not self.db.one("SELECT id FROM lesson_slide_notes WHERE slide_id = ? AND page = ? AND state = 'open'", (sid, page)):
            raise SlideError("보낼 의견이 없어요")
        free(self.db, self.config, sid, page, "")
        with self.lock:
            self.errors.pop((sid, page), None)
            if (sid, page) not in self.wait and (not self.now or self.now[:2] != (sid, page)):
                self.wait.append((sid, page))
            self._go()

    def _go(self):
        if not self.thread:
            self.thread = threading.Thread(target=self._run, name="slide-notes", daemon=True)
            self.thread.start()

    def check(self, sid, texts):
        """내용 점검 시작. 쪽 그림은 화면이 먼저 보내 둠(원고 쓰기와 같은 자리)."""
        why = slidedraft.who(self.config, _pics(self.db, sid))["why"]
        if why:
            raise SlideError(why)
        row = slidestore._row(self.db, sid)
        groups, _ = slidecheck.plan(self.db, self.config, sid, json.loads(row["doc"]), row["step_id"])
        pics = slidedraft.writer(self.db, self.config).take_pages(row["step_id"])
        if not groups:
            raise SlideError("점검한 뒤로 바뀐 장이 없어요")
        with self.lock:
            if sid not in self.checks:
                self.errors.pop((sid, ""), None)
                self.checks[sid] = {"looks": [g["look"] for g in groups], "total": len(groups), "found": 0, "pics": pics, "texts": {p: t[:slidedraft.MAX_TEXT] for p, t in texts.items()}}
            self._go()

    def stop(self, sid):
        with self.lock:
            self.checks.pop(sid, None)

    def status(self, sid):
        with self.lock:
            now = self.now if self.now and self.now[0] == sid else None
            c, secs = self.checks.get(sid), int(time.monotonic() - now[2]) if now else 0
            now = now if now and now[1] else None
            return {"check": {"done": c["total"] - len(c["looks"]), "total": c["total"], "found": c["found"], "secs": secs} if c else None,
                    "asking": {**({now[1]: secs} if now else {}), **{p: -1 for s, p in self.wait if s == sid}},   # 초. -1 은 차례를 기다림
                    "errors": {p: t for (s, p), t in self.errors.items() if s == sid}}

    def _run(self):
        while True:
            with self.lock:
                if not self.wait and not self.checks:
                    self.now = self.thread = None
                    return
                sid, page = self.wait.pop(0) if self.wait else (next(iter(self.checks)), "")   # page 가 '' 이면 내용 점검
                self.now = (sid, page, time.monotonic())
            try:
                if page:
                    self._one(sid, page)
                else:
                    self._check(sid)
            except Exception as e:   # noqa: BLE001 — 한 장이 안 돼도 앱은 계속, 까닭은 화면에
                known = isinstance(e, (ai.AIError, SlideError))
                if not known:
                    logging.getLogger(__name__).exception("의견 묻기 오류")
                with self.lock:
                    if not page:
                        self.checks.pop(sid, None)
                    self.errors[(sid, page)] = CUT if isinstance(e, slidedraft.DraftCut) else str(e) if known else "답을 받다가 문제가 생겼어요. 다시 보내 주세요"

    def _check(self, sid):
        with self.lock:
            c = self.checks[sid]
            look = set(c["looks"][0])
        row = slidestore._row(self.db, sid)
        doc = json.loads(row["doc"])
        groups, book = slidecheck.plan(self.db, self.config, sid, doc, row["step_id"])   # 앞 묶음을 묻는 동안 고쳤을 수 있음 → 지금 글로
        found = sum(slidecheck.run(self.db, self.config, sid, {**g, "look": mine}, doc, row["step_id"], book, c["texts"], c["pics"], slidetalk.material_of(self.db, row))
                    for g in groups if (mine := [p for p in g["look"] if p in look]))
        with self.lock:
            c["found"] += found
            c["looks"].pop(0)
            if not c["looks"] and self.checks.get(sid) is c:
                del self.checks[sid]

    def _one(self, sid, page):
        db, row = self.db, slidestore._row(self.db, sid)
        doc = json.loads(row["doc"])
        s = doc["slides"][slideedit._index(doc, page)]
        notes = db.query("SELECT id, item, text FROM lesson_slide_notes WHERE slide_id = ? AND page = ? AND state = 'open' ORDER BY id", (sid, page))
        if not notes:
            return
        core = lessonslides.core(doc)["slides"]   # 교과서 밖 장은 제목도 보내지 않음
        i = next(i for i, x in enumerate(core) if x["id"] == page)
        near = lambda k: core[k]["title"] if 0 <= k < len(core) else ""
        step = db.one("SELECT s.title, COALESCE(NULLIF(c.title, ''), c.subj) course FROM lesson_steps s JOIN lesson_courses c ON c.id = s.course_id WHERE s.id = ?", (row["step_id"],)) or {}
        prompt = slideprompt.notes(
            course=step.get("course"), lesson=step.get("title") or doc["title"], before=near(i - 1), after=near(i + 1), slide_json=json.dumps(slidecheck.lean(s), ensure_ascii=False),
            said=[(n["item"], n["text"]) for n in notes], symbols=doc["symbols"][-80:], rules=doc["rules"],
            skip=[f"{x['page'] or '?'}쪽 {x['no']}번" for x in doc["skip"] if x["no"]], pages=_book(db, self.config, row["step_id"], s))
        system = slideprompt.rules(step.get("course"))
        if talk := slidetalk.material_of(db, row):
            system, prompt = slidetalkask.RULES, slidetalkask.notes(title=doc["title"], before=near(i - 1), after=near(i + 1), slide_json=json.dumps(slidecheck.lean(s), ensure_ascii=False),
                                                                    said=[(n["item"], n["text"]) for n in notes], material=f"[부탁] {talk['task']}\n{talk['material']}")
        got = slidedraft.loads(slidedraft.ask(db, self.config, prompt, system), "ops")
        ops, reply = read_ops(got["ops"], s), str(got.get("reply") or "")[:1500]
        if got["ops"] and not ops:
            raise SlideError("AI 의 답을 이 장에 쓸 수 없어요. 의견을 조금 더 자세히 적어 다시 보내 주세요")
        with db.lock:
            slidestore._row(db, sid)
            answer(db, sid, page, s, [n["id"] for n in notes], reply, ops)


_ASKERS, _LOCK = {}, threading.Lock()


def asker(db, config):
    with _LOCK:
        got = _ASKERS.get(str(config.data_dir))
        if not got or got.db is not db:
            got = _ASKERS[str(config.data_dir)] = Asker(db, config)
        return got
