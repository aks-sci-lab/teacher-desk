"""차시 슬라이드 내용 점검 (PR 5, 2026-12-24): AI 에게 다시 읽혀 틀린 말·빠진 까닭·먼저 샌 답을 찾음. 고치는 것은 의견(desk/slidenotes.py)이 함.

채점에서 식과 답은 맞았지만 말의 뜻이 어긋난 곳이 원고마다 있었고, 쓴 쪽에게 넘친 장을 다시 물어도 그대로 남았음 → 쓰기와 따로 한 번 더 물음.
- 묶음(소단원)마다 두 번: ① 원고와 교과서를 견줘 읽기 ② 예제는 풀이를 빼고 문제만 다시 풀어 답을 견줌.
- 찾은 것은 화면에 있는 글을 그대로 짚어야 받음(짚은 글이 그 장에 없으면 버림). 의견 표에 state 'found' 로 두고, 넘긴 것은 'skip' 으로 남겨 다시 알리지 않음.
- 점검한 장은 글의 지문을 적어 두고 다음에는 바뀐 장만. AI 끼리 견준 것이라 '통과'라고 하지 않음.
"""
import hashlib
import html
import json
import re

from . import bookread, lessonslides, slidedraft, slideprompt, sliderules, slidetalkask
from .lessonslides import SlideError

MAX_GROUP, MAX_PAGES, MAX_FIND = 16, 6, 12
MAX_BEFORE, MAX_BEFORE_ALL = 600, 12000   # 앞 묶음의 장 하나, 모두의 글자 수
KINDS = {"wrong": "틀린 곳", "copy": "교과서와 다름", "cond": "빠진 조건", "gap": "빠진 설명", "answer": "답", "symbol": "기호"}
MUST_QUOTE = ("wrong", "copy", "symbol")
HIDE = ("src", "cut", "alt", "at")   # AI 에 보내지 않는 그림 칸
P_PART = re.compile(r"\s*\(\s*\d+\s*/\s*\d+\s*\)\s*$")


def lean(s):
    return {**lessonslides.plain(s), "cols": [[{k: v for k, v in x.items() if k not in HIDE} for x in c] for c in s["cols"]]}


def shown(s):
    """점검할 장: 디자인을 입힐 때 AI 가 그림에 새로 적은 이름표도 함께(원고에 없던 글이라 아무도 안 본 것)."""
    d = s.get("design") or {}
    words = [html.unescape(t) for t in re.findall(r"<p\b[^>]*>([^<]+)</p>", d.get("html", ""))] if not d.get("off") else []
    return {**lean(s), **({"pic_words": words} if words else {})}


def _sum(s):
    return hashlib.sha1(json.dumps(shown(s), ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def _items(s):
    return [x for c in s["cols"] for x in c]


def changed(db, sid, doc):
    """아직 점검하지 않았거나 점검한 뒤 바뀐 장 번호들."""
    seen = {r["page"]: r["sum"] for r in db.query("SELECT page, sum FROM lesson_slide_checks WHERE slide_id = ?", (sid,))}
    return [s["id"] for s in lessonslides.core(doc)["slides"] if s["kind"] != "cover" and seen.get(s["id"]) != _sum(s)]


def stale(db, sid, doc):
    """점검한 뒤 글이 바뀐 장들: 찾아 둔 것이 이제 안 맞을 수 있음. 판을 되돌려 같은 글이 되면 다시 맞음."""
    now = {s["id"]: s for s in doc["slides"]}
    return {r["page"] for r in db.query("SELECT page, sum FROM lesson_slide_checks WHERE slide_id = ?", (sid,)) if r["page"] in now and _sum(now[r["page"]]) != r["sum"]}


# ---------------------------------------------------------------- 묶음과 교과서 쪽
def book_of(db, config, step):
    """이 차시의 교과서와 묶음 {book, units, covers}. 없으면 {}."""
    try:
        v = slidedraft.view(db, config, step) if step else {}
        return v if v.get("book") else {}
    except (SlideError, bookread.BookError):
        return {}


def pages_of(v, slides):
    """장들이 쓴 PDF 쪽: 머리줄과 항목에 적힌 쪽, 없으면 그 장을 쓴 묶음의 쪽."""
    want = [(p, no) for u in v.get("units", ()) if u["level"] != "skip" for p, no in zip(u["pages"], u["nos"])]
    nums = {x["page"] for s in slides for x in _items(s) if x.get("page") is not None}
    for s in slides:
        for a, b in re.findall(r"(\d+)(?:\s*[~∼–-]\s*(\d+))?\s*쪽", s.get("eye") or ""):
            nums |= set(range(int(a), min(int(b or a), int(a) + 9) + 1))
    return ([p for p, no in want if no in nums] or [p for u in v.get("units", ()) if u["level"] != "skip" and any(v["homes"].get(s["id"]) in u["pages"] for s in slides) for p in u["pages"]])[:MAX_PAGES]


def plan(db, config, sid, doc, step):
    """점검할 묶음 [{slides: 함께 보낼 장, look: 점검할 장 번호, pages}] 과 교과서."""
    v, todo, out = book_of(db, config, step), set(changed(db, sid, doc)), []
    for s in lessonslides.core(doc)["slides"]:
        key = next((u["key"] for u in v.get("units", ()) if v["homes"].get(s["id"]) in u["pages"]), "")
        if not out or len(out[-1]["slides"]) >= MAX_GROUP or key and out[-1]["key"] and key != out[-1]["key"]:
            out.append({"key": key, "slides": []})
        out[-1]["key"] = out[-1]["key"] or key
        out[-1]["slides"].append(s)
    out = [{"slides": g["slides"], "look": look, "pages": pages_of(v, [s for s in g["slides"] if s["id"] in look])}
           for g in out if (look := [s["id"] for s in g["slides"] if s["id"] in todo])]
    return out, v


def before(doc, slides):
    """이 묶음보다 앞에서 식이 나온 장들의 식과 글(한 장에 한 줄). 뒤 묶음이 앞에서 조건과 함께 나온 식을 처음 나온 것으로 알지 않게."""
    out, left = [], MAX_BEFORE_ALL
    every = lessonslides.core(doc)["slides"]
    for s in reversed(every[:next(i for i, x in enumerate(every) if x["id"] == slides[0]["id"])]):   # 넘치면 먼 장부터 뺌
        eqs = [f"${x['tex']}$" + (f" {x['no']}" if x.get("no") else "") for x in _items(s) if x["t"] == "eq" and not x.get("again")]
        if not eqs:
            continue
        words = [t for x in _items(s) if x["t"] != "eq" for t in sliderules._shown(x)] + [x["bubble"]["text"] for x in _items(s) if x.get("bubble")]
        line = f"{s['title']}: {', '.join(eqs)} | {' / '.join(words)}"[:MAX_BEFORE]
        left -= len(line)
        if left < 0:
            break
        out.append(line)
    return out[::-1]


# ---------------------------------------------------------------- 답 읽기
def _flat(t):
    return re.sub(r"[\s$\\{}]+", "", str(t or ""))


def _words(s):
    return _flat("".join(str(t) for t in (s["title"], s.get("eye"), s.get("note"), *shown(s).get("pic_words", ()), *(json.dumps(list(x.values()), ensure_ascii=False).replace("\\\\", "\\") for x in _items(s)))))


def finds(raw, slides, look, kinds=KINDS):
    """AI 의 목록 → [(장, 항목, 글)]. 없는 장·짚은 글이 그 장에 없는 것·같은 것은 버림."""
    have, out = {s["id"]: s for s in slides if s["id"] in look}, []
    for f in raw[:60]:
        f = slidedraft._clean(f) if isinstance(f, dict) else {}
        s, kind, say = have.get(f.get("slide")), f.get("kind"), str(f.get("say") or "").strip()[:300]
        if not s or kind not in kinds or not say:
            continue
        quote = _flat(f.get("quote"))
        if (kind in (*MUST_QUOTE, "made") or quote) and (len(quote) < 2 or quote not in _words(s)):
            continue
        item = f.get("item") if any(x["id"] == f.get("item") for x in _items(s)) else ""
        fix = str(f.get("fix") or "").strip()[:400]
        row = (s["id"], item, f"[{kinds[kind]}] {slidedraft._wrap(say)[0]}" + (f" → {slidedraft._wrap(fix)[0]}" if fix else ""))
        if row not in out:
            out.append(row)
    return out[:MAX_FIND]


def problems(slides, look):
    """다시 풀 문제들 [{slide, item, title, ask: 풀이와 답을 뺀 글, answers: [(값, 단위, 적힌 식)]}]. (1/2)(2/2) 로 나눈 장은 하나로."""
    out = []
    for s in slides:
        if s["kind"] not in ("example", "check"):
            continue
        name = P_PART.sub("", s["title"])
        if not (out and out[-1]["title"] == name and P_PART.search(s["title"])):
            out.append({"slide": s["id"], "item": "", "title": name, "ask": [], "answers": [], "on": False})
        g = out[-1]
        g["on"] = g["on"] or s["id"] in look
        first = min((x["step"] for x in _items(s)), default=0)
        for x in _items(s):
            if x.get("answer") and x["t"] == "eq" and (got := sliderules.written(x["tex"])):
                g["answers"].append((got[0], x.get("unit") or "", x["tex"]))
                g["slide"], g["item"] = s["id"], x["id"]
            elif not g["answers"] and not x.get("answer") and not x.get("again") and (x["step"] == first or x["t"] == "fig") and x["t"] != "eq":
                g["ask"] += sliderules._shown(x) + [" / ".join(r) for r in [x.get("head") or [], *(x.get("rows") or [])] if x["t"] == "table"]
    return [g for g in out if g["on"] and g["ask"] and g["answers"]]


def differs(got, asked):
    """다시 푼 답과 다른 것 [(장, 항목, 글)]. 다시 푼 쪽이 값을 못 냈으면 넘어감."""
    out = []
    for n, g in enumerate(asked, 1):
        mine = next((x for x in got if isinstance(x, dict) and x.get("n") == n), {})
        vals = [(float(v["value"]), str(v.get("unit") or "")) for v in mine.get("values") or [] if isinstance(v, dict) and type(v.get("value")) in (int, float)]

        def same(a, unit, v, vu):
            if abs(a - v) <= 0.02 * max(abs(a), abs(v)) or a == v:
                return True
            flat = lambda t: re.sub(r"[\s$\\{}·.]|text|mathrm", "", t)
            return flat(unit) != flat(vu) and a * v > 0 and any(abs(a / v / 10.0 ** k - 1) <= 0.02 for k in range(-12, 13))   # cm 와 m 처럼 단위만 다름
        bad = [(a, u, tex) for a, u, tex in g["answers"] if vals and not any(same(a, u, *v) for v in vals)]
        if bad:
            out.append((g["slide"], g["item"], f"[답] 문제만 다시 풀어 보니 {', '.join(' '.join((sliderules.short(v), u)).strip() for v, u in vals[:4])} 이(가) 나왔어요. 원고의 답은 ${bad[0][2]}$ 예요. 어느 쪽이 맞는지 교과서 답과 견줘 주세요"))
    return out


# ---------------------------------------------------------------- 한 묶음 점검
def run(db, config, sid, group, doc, step, book, texts, pics, talk=None):
    """한 묶음을 묻고 찾은 것을 의견 표에 둠 → 찾은 수. texts·pics: 화면이 보낸 {쪽: 가린 쪽의 글}·{쪽: 그림}. talk: 차시 없는 발표 원고의 부탁과 자료(desk/slidetalk.py)."""
    look, slides = set(group["look"]), group["slides"]
    pages = []
    if book:
        hid = {c["page"] for c in book["covers"]}
        ask_for = [p for p in group["pages"] if p not in hid or p in texts]   # 가린 문제가 있는 쪽은 가린 글이 왔을 때만
        pages = [(no or f"PDF {p}", texts.get(p, t)[:slidedraft.MAX_TEXT], pics.get(p)) for p, no, t in bookread.page_texts(config.data_dir, book["book"], ask_for)]
    images = [x for _, _, x in pages if x]
    info = db.one("SELECT s.title, COALESCE(NULLIF(c.title, ''), c.subj) course FROM lesson_steps s JOIN lesson_courses c ON c.id = s.course_id WHERE s.id = ?", (step,)) or {}
    passed = [r["text"] for r in db.query("SELECT page, text FROM lesson_slide_notes WHERE slide_id = ? AND state = 'skip'", (sid,)) if r["page"] in look]
    if talk:
        prompt = slidetalkask.review(title=doc["title"], task=talk["task"], slides=[shown(s) for s in slides], look=group["look"], titles=[s["title"] for s in doc["slides"]], passed=passed, material=talk["material"])
        found = finds(slidedraft.loads(slidedraft.ask(db, config, prompt, slidetalkask.REVIEW), "finds")["finds"], slides, look, slidetalkask.KINDS)
        return _keep(db, sid, slides, look, found, passed)
    prompt = slideprompt.review(course=info.get("course"), lesson=info.get("title") or doc["title"], slides=[shown(s) for s in slides], look=group["look"],
                                titles=[s["title"] for s in lessonslides.core(doc)["slides"]], symbols=doc["symbols"][-80:], passed=passed, before=before(doc, slides),
                                pages=[(no, t) for no, t, _ in pages], pics=[no for no, _, x in pages if x])
    found = finds(slidedraft.loads(slidedraft.ask(db, config, prompt, slideprompt.REVIEW, images), "finds")["finds"], slides, look)
    if asked := problems(slides, look):
        got = slidedraft.loads(slidedraft.ask(db, config, slideprompt.solve(info.get("course"), [(g["title"], g["ask"], len(g["answers"])) for g in asked]), slideprompt.SOLVE), "solved")["solved"]
        found += [f for f in differs(got, asked) if f[0] in look]
    return _keep(db, sid, slides, look, found, passed)


def _keep(db, sid, slides, look, found, passed):
    with db.lock:
        row = db.one("SELECT doc FROM lesson_slides WHERE id = ?", (sid,))
        now = {s["id"]: s for s in json.loads(row["doc"])["slides"]} if row else {}
        same = {s["id"] for s in slides if s["id"] in look and now.get(s["id"]) and _sum(now[s["id"]]) == _sum(s)}   # 묻는 동안 바뀐 장의 것은 버림(다음에 다시)
        for page in same:
            db.execute("DELETE FROM lesson_slide_notes WHERE slide_id = ? AND page = ? AND state = 'found'", (sid, page))
            db.execute("INSERT OR REPLACE INTO lesson_slide_checks(slide_id, page, sum) VALUES(?, ?, ?)", (sid, page, _sum(now[page])))
        keep = [f for f in found if f[0] in same and f[2] not in passed]
        for page, item, text in keep:
            db.execute("INSERT INTO lesson_slide_notes(slide_id, page, item, text, state) VALUES(?, ?, ?, ?, 'found')", (sid, page, item, text))
    return len(keep)
