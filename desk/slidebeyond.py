"""교과서 밖 추천 (PR 2c, 2026-12-24 선생님 "교과서 외의 수업할 만한 연계 내용도 추천하게" · "확인 된것만 출처를 밝히고 출처도 검증해서").

일곱 걸음: 1 찾을 말 만들기(AI, 도구 없음) → 2 찾기(AI, 검색만, 찾을 말만 앎) → 3 열어 보기(앱) → 4 고르고 쓰기(AI, 도구 없음)
→ 5 대조(앱) → 6 뒷받침 확인(AI, 도구 없음, 새로 물음) → 7 맞는 말인지(AI, 도구 없음: 출처에 적혀 있어도 과학적으로 틀리거나 교과서와 어긋나면 뺌). **1과 2, 4와 6을 합치지 않음**: 도구를 든 AI 는 아무것도 모르고
웹 글을 읽는 AI 는 도구가 없어야, 웹 글에 시키는 말이 숨어 있어도 새어 나갈 길이 없음.
하나라도 확인하지 못한 카드는 통째로 버림. 화면에는 몇 장을 왜 뺐는지만 말하고 뺀 글은 보이지 않음. 고른 카드는 AI 를 다시 거치지 않고 그대로 한 장이 됨.
일감은 앱마다 차시별로 하나(메모리), 마지막 결과는 표 lesson_beyond. 웹 글 전체와 찾은 주소 목록은 저장·기록하지 않음.
"""

import json
import logging
import re
import secrets
import threading
import time
from collections import Counter
from datetime import date

from . import ai, bookread, lessons, slidebeyondask as asks, slidedraft, slideplan, slidestore, webcheck, webget, websearch
from .lessonslides import BEYOND_KINDS, MINUTES, SlideError

MAX_OPEN, MAX_SENTS, MAX_CARDS, MAX_BOOK = 12, 30, 8, 30000
MAX_TOKENS, TIMEOUT, EFFORT = 32000, 600, "medium"   # 생각한 것도 이 길이에 들어감
RECENT_YEARS = 3
STAGES = {"words": "찾을 말을 고르는 중", "find": "찾는 중", "open": "출처를 여는 중", "write": "고르는 중", "check": "대조하는 중"}
TIERS = ("공공·대학", "학회·기관", "언론")


class BeyondError(SlideError):
    pass


class _Stopped(Exception):
    pass


# 카드를 뺀 까닭(화면에 몇 장씩 뺐는지 보임)
OUT_SHAPE, OUT_OLD, OUT_SOURCE, OUT_TOP, OUT_BACK, OUT_WRONG, OUT_SAME = ("모양이 맞지 않음", "3년이 지났거나 날짜를 모르는 소식", "숫자나 이름이 출처와 다름",
                                                       "'최초·가장' 같은 말은 출처 하나로 확인할 수 없음", "출처가 그 말을 뒷받침하지 않음",
                                                                              "사실과 다르거나 교과서와 어긋남", "같은 출처로 만든 다른 카드")
# 출처에 적혀 있어도 틀리기 쉬운 말(실제로 '안경에 관한 최초의 기록은 1306년' 이 대조를 지나갔음: 1300년 기록이 있음)
P_TOP = re.compile(r"최초|유일|가장|처음(?!에는|\s*(?:속도|위치|상태|온도|높이))")
P_PAGE = re.compile(r"(?:\s*\((?:교과서\s*)?|(?P<bare>교과서)\s*)(\d+)(?:\s*[~∼–-]\s*(\d+))?\s*쪽(?(bare)|\))")   # (98쪽) · (98~99쪽) · 교과서 98쪽


CUT = "답이 길어서 중간에 끊겼어요. 종류나 주제 낱말을 줄여 다시 찾아 주세요"


def _json(text, key):
    try:
        got = slidedraft.loads(text, key)
    except slidedraft.DraftCut:
        raise BeyondError(CUT) from None
    except SlideError:
        return []
    return got[key]


# ---------------------------------------------------------------- 3: 어디를 열지
def choose(found):
    """찾기마다 온 주소 → 열 주소(믿을 곳만, 12곳까지). 찾을 말마다 고르게, 믿을 곳 차례로."""
    rows = [sorted(((TIERS.index(t), u) for x in one if (t := webcheck.trust(u := re.sub(r"^http://", "https://", x["url"]).split("#")[0]))), key=lambda r: r[0])
            for one in found]
    out = []
    for i in range(max(map(len, rows), default=0)):
        out += [r[i][1] for r in rows if i < len(r) and r[i][1] not in out]
    return list(dict.fromkeys(out))[:MAX_OPEN]


def near(sents, words):
    """주제 낱말과 가까운 문장 번호들(30개)과 그 앞뒤 문장(바로 뒤에서 뒤집는 글을 AI 도 보게)."""
    keys = {k for w in words for k in re.split(r"\W+", w.lower()) if len(k) >= 2}
    score = [(-sum(k in s.lower() for k in keys), i) for i, s in enumerate(sents)]
    return sorted({j for _, i in sorted(score)[:MAX_SENTS] for j in (i - 1, i, i + 1) if 0 <= j < len(sents)})


# ---------------------------------------------------------------- 5: 대조
def _no_page(text, pages):
    """교과서 쪽수를 뗀 글. 쪽수는 출처가 아니라 고른 교과서 쪽과 견줄 것(카드에 따로 보임). 고르지 않은 쪽이면 그대로 두어 아래 대조에서 걸림."""
    return P_PAGE.sub(lambda m: (m["bare"] or "") if all(int(n) in pages for n in m.groups()[1:] if n) else m[0], text).strip()


def card(raw, docs, kinds, pages, today):
    """AI 가 쓴 카드 하나 → (근거 문장을 붙인 카드, ""). 하나라도 안 맞으면 (None, 까닭) — 그 말만 지우면 남은 말의 뜻이 달라질 수 있어 통째로."""
    if not isinstance(raw, dict):
        return None, OUT_SHAPE
    line = lambda k, n: re.sub(r"\s+", " ", raw[k]).strip() if isinstance(raw.get(k), str) and len(raw[k]) <= n else ""
    page = docs.get(raw["doc"]) if isinstance(raw.get("doc"), str) else None
    title, link, ask = (_no_page(line(k, n), pages) for k, n in (("title", 60), ("link", 200), ("ask", 200)))
    facts = raw.get("facts")
    if not page or raw.get("kind") not in kinds or not title or not link or not isinstance(facts, list) or not 2 <= len(facts) <= 4 or raw.get("page") not in pages:
        return None, OUT_SHAPE
    if raw["kind"] == "recent" and not _recent(page["date"], today):
        return None, OUT_OLD
    out = []
    for f in facts:
        text = re.sub(r"\s+", " ", f["text"]).strip() if isinstance(f, dict) and isinstance(f.get("text"), str) else ""
        quotes, why = webcheck.check(text, f.get("from") if isinstance(f, dict) else None, page)
        if not text or len(text) > 120 or why:
            return None, OUT_SOURCE
        out.append({"text": text, "quotes": quotes})
    if any(P_TOP.search(t) for t in (title, link, *(f["text"] for f in out))):
        return None, OUT_TOP
    ids = sorted({i for f in facts for i in f["from"]})
    whole = {**page, "sents": [" ".join(page["sents"][i] for i in ids)], "around": [("", "")]}
    if any(webcheck.check(t, [0], whole, strict=t != ask)[1] for t in (title, link, ask) if t):
        return None, OUT_SOURCE
    return {"kind": raw["kind"], "title": title, "facts": out, "link": link, "page": raw["page"], "ask": ask,
            "min": raw["min"] if raw.get("min") in MINUTES else 10, "level": raw["level"] if raw.get("level") in ("쉬움", "보통", "도전") else "보통",
            "source": {"org": page["site"] or webcheck.host(page["url"]), "title": page["title"], "date": page["date"], "date_from": page["date_from"],
                       "url": page["url"], "checked": f"{today:%Y-%m-%d}"}, "tier": webcheck.trust(page["url"]),
            "around": {page["sents"][i]: page["around"][i] for i in ids}}, ""   # around: 6걸음에만 쓰고 저장하지 않음


def _recent(day, today):
    return bool(day) and f"{today.year - RECENT_YEARS}{today:-%m-%d}"[:len(day)] <= day <= f"{today:%Y-%m-%d}"


def backed(cards, ask):
    """6: 말마다 근거 문장이 뒷받침하는지 새로 물음 → 모두 '예' 인 카드만. 빠진 번호·깨진 답은 '아니오'."""
    pairs = []   # (카드 차례, 말, 근거)
    for n, c in enumerate(cards):
        every = list(dict.fromkeys(q for f in c["facts"] for q in f["quotes"]))
        pairs += [(n, f["text"], f["quotes"], c) for f in c["facts"]] + [(n, c["title"], every, c), (n, c["link"], every, c)]
    if not pairs:
        return []
    got = _json(ask(asks.verify([(t, [(*c["around"][s], s) for s in q], c["source"]["title"]) for _, t, q, c in pairs])), "r")
    said = {}
    for r in got:
        if isinstance(r, dict) and type(r.get("n")) is int:
            said[r["n"]] = r.get("ok") == "yes" and said.get(r["n"], True)   # 같은 번호가 두 번이면 하나라도 아니오면 아니오
    return [c for n, c in enumerate(cards) if all(said.get(i + 1) for i, p in enumerate(pairs) if p[0] == n)]


def sound(cards, base, ask):
    """7: 출처와 맞는 카드가 과학적으로도 맞고 교과서와 어긋나지 않는지. 분명히 '예' 인 것만."""
    if not cards:
        return []
    said = {}
    for r in _json(ask(asks.sound(base, cards)), "r"):
        if isinstance(r, dict) and type(r.get("n")) is int:
            said[r["n"]] = r.get("ok") == "yes" and said.get(r["n"], True)
    return [c for n, c in enumerate(cards, 1) if said.get(n)]


# ---------------------------------------------------------------- 일감
class Finder:
    """앱마다 하나. 차시마다 한 번에 한 일만."""

    def __init__(self, db, config):
        self.db, self.config, self.lock, self.jobs = db, config, threading.Lock(), {}

    def start(self, step, topics, kinds):
        if why := websearch.why_not(self.config):
            raise BeyondError(why)
        topics = [t.strip()[:websearch.MAX_LEN] for t in topics if isinstance(t, str) and t.strip()][:12] if isinstance(topics, list) else []
        kinds = [k for k in BEYOND_KINDS if k in kinds] if isinstance(kinds, list) else []
        if not topics or not kinds:
            raise BeyondError("주제 낱말과 종류를 하나씩은 골라 주세요")
        base = context(self.db, self.config, step)
        with self.lock:
            if (old := self.jobs.get(step)) and old["on"]:
                return
            job = self.jobs[step] = {"on": True, "stage": "words", "words": [], "at": time.monotonic(), "error": "", "stop": False}
        threading.Thread(target=self._run, args=(step, job, base, topics, kinds), name="slide-beyond", daemon=True).start()

    def stop(self, step):
        with self.lock:
            if job := self.jobs.get(step):
                job["stop"] = True

    def status(self, step):
        with self.lock:
            job = dict(self.jobs.get(step) or {"on": False, "stage": "", "words": [], "at": 0, "error": "", "stop": False})
        on = job["on"] and not job["stop"]
        return {"on": on, "say": STAGES[job["stage"]] if on else "", "secs": int(time.monotonic() - job["at"]) if on else 0, "error": job["error"],
                "words": job["words"] if on else []}   # 실제로 웹에 나가는 말 그대로

    def _run(self, step, job, base, topics, kinds):
        try:
            self._find(step, job, base, topics, kinds)
        except _Stopped:
            pass
        except Exception as e:   # noqa: BLE001 — 찾기가 안 돼도 앱은 계속, 까닭은 화면에
            known = isinstance(e, (ai.AIError, SlideError, bookread.BookError))
            if not known:
                logging.getLogger(__name__).exception("교과서 밖 추천 오류")
            if not job["stop"]:
                job["error"] = str(e) if known else "찾다가 문제가 생겼어요. 다시 해 주세요"
        finally:
            job["on"] = False

    def _find(self, step, job, base, topics, kinds):
        cfg, db, began = self.config, self.db, time.monotonic()

        def stage(name):
            if job["stop"]:
                raise _Stopped
            job["stage"] = name

        def ask(prompt, **k):
            try:
                return ai.ask(cfg["ai_base"], ai.pick_model(cfg), prompt, timeout=TIMEOUT, system=asks.SYSTEM, max_tokens=MAX_TOKENS, db=db, effort=EFFORT, **k)
            except ai.AIError as e:
                if e.kind == "cut":
                    raise BeyondError(CUT) from None
                raise

        texts = [t for _, t in base["texts"]]
        # 가렸던 이름을 되살리지 않은 답을 받음: 이 답이 웹으로 나갈 말이 되므로
        got = [w for w in _json(ask(asks.words(base, topics, kinds), restore=False), "q") if isinstance(w, dict) and w.get("kind") in kinds]
        fallback = base["nos"][0]
        rows = [{"kind": w["kind"], "words": w["words"], "page": w["page"] if w.get("page") in base["nos"] else fallback}
                for w in got if isinstance(w.get("words"), str)]
        words = websearch.clean([re.sub(r"\s+", " ", r["words"]).strip() for r in rows], cfg, db, [*texts, base["area"]], [*topics, *base["sections"]])
        rows = [next(r for r in rows if re.sub(r"\s+", " ", r["words"]).strip() == w) for w in words]
        if not words:
            raise BeyondError("웹에 내보내도 되는 찾을 말을 만들지 못했어요. 주제 낱말을 더해 주세요")
        job["words"] = words
        stage("find")
        model = ai.pick_model(cfg)
        found = ai.web_search(model, words, db=db)
        news = [r["words"] for r in rows if r["kind"] in ("recent", "life")][:2]
        if news:
            stage("find")
            try:
                found = found + ai.web_search(model, news, news=True, db=db)
            except ai.AIError:
                if not any(found):   # 앞에서 찾은 것이 있으면 그것으로 계속
                    raise
        stage("open")
        urls = choose(found)
        pages, why = webget.pages(urls, lambda: job["stop"])
        pages = [p for p in pages if not webcheck.bad_page(p)]
        stage("write")
        docs = {chr(65 + i): p for i, p in enumerate({p["url"]: p for p in pages}.values())}
        cards, out = [], Counter()
        if docs:
            today = date.today()
            tell = {k: (p, near(p["sents"], [*words, *topics])) for k, p in docs.items()}
            raw = _json(ask(asks.write(base, rows, kinds, tell, secrets.token_hex(6))), "cards")[:MAX_CARDS]
            stage("check")
            seen = {k: set(ids) for k, (_, ids) in tell.items()}
            for r in raw:
                c, no = card(r, docs, kinds, base["nos"], today) if isinstance(r, dict) and _shown(r, seen) else (None, OUT_SOURCE)
                if c:
                    cards.append(c)
                else:
                    out[no] += 1
            for test, no in ((backed, OUT_BACK), (lambda got, a: sound(got, base, a), OUT_WRONG)):
                kept = test(cards, ask)
                out[no] += len(cards) - len(kept)
                cards = kept
                stage("check")
        cards.sort(key=lambda c: TIERS.index(c["tier"]))
        one = list({c["source"]["url"]: c for c in reversed(cards)}.values())[::-1]   # 한 출처에서 한 장만
        out[OUT_SAME] += len(cards) - len(one)
        cards = one
        for c in cards:
            c["id"] = secrets.token_hex(4)
            del c["around"]
        doc = {"words": words, "opened": len(pages), "cards": cards, "topics": topics, "kinds": kinds, "out": {k: n for k, n in out.items() if n}}
        with db.lock:
            if db.one("SELECT id FROM lesson_steps WHERE id = ?", (step,)):
                db.execute("INSERT OR REPLACE INTO lesson_beyond(step_id, at, doc) VALUES(?, ?, ?)",
                           (step, f"{date.today():%Y-%m-%d}", json.dumps(doc, ensure_ascii=False)))
        db.log(f"교과서 밖 추천: 찾은 곳 {sum(map(len, found))} · 믿을 곳 {len(urls)} · 열린 곳 {len(pages)} · 확인된 것 {len(cards)} · 뺀 것 {sum(out.values())}"
               f" · {int(time.monotonic() - began)}초" + (f" (못 연 까닭 {' '.join(f'{k} {n}' for k, n in sorted(why.items()))})" if why else ""))


def _shown(c, seen):
    """AI 에게 보여 준 문장의 번호만 댔는지(보여 주지 않은 문장 번호는 지어낸 것)."""
    facts = c.get("facts")
    return isinstance(facts, list) and all(isinstance(f, dict) and isinstance(f.get("from"), list) and all(type(i) is int and i in seen.get(c.get("doc"), ()) for i in f["from"]) for f in facts)


_FINDERS, _LOCK = {}, threading.Lock()


def finder(db, config):
    with _LOCK:
        got = _FINDERS.get(str(config.data_dir))
        if not got or got.db is not db:
            got = _FINDERS[str(config.data_dir)] = Finder(db, config)
        return got


# ---------------------------------------------------------------- 화면이 보는 것
def context(db, config, step):
    """이 차시의 과목·소단원·쪽 글. 문제를 가린 쪽의 글은 넣지 않음(가린 것은 AI 에 보내지 않기로 했으므로)."""
    v = slidedraft.view(db, config, step)
    units = [u for u in v["units"] if u["level"] != "skip"]
    if not units:
        raise BeyondError("이 차시에 쓸 교과서 쪽을 먼저 골라 주세요")
    pages = [p for u in units for p in u["pages"]]
    hid = {c["page"] for c in v["covers"]}
    texts, left = [], MAX_BOOK
    for p, no, t in bookread.page_texts(config.data_dir, v["book"], [p for p in pages if p not in hid]):
        texts.append((no or f"PDF {p}", t[:left]))
        left -= len(texts[-1][1])
    return {"course": v["course"], "title": v["title"], "sections": list(dict.fromkeys(u["title"] for u in units if u["title"])),
            "nos": [n for u in units for n in u["nos"]], "texts": texts, "skip": [c["say"] for c in v["covers"]],
            "area": (slideplan.tell(v["link"]) or {}).get("area", "")}


def view(db, config, step):
    lessons.ensure_schema(db)
    row = db.one("SELECT at, doc FROM lesson_beyond WHERE step_id = ?", (step,))
    try:
        base = context(db, config, step)
        topics, need = [re.sub(r"^\d+\s*", "", s) for s in base["sections"]] or [base["title"]], ""
    except SlideError as e:
        topics, need = [], str(e)
    doc = json.loads(row["doc"]) if row else None
    return {"topics": doc["topics"] if doc else topics, "kinds": doc["kinds"] if doc else list(BEYOND_KINDS), "names": BEYOND_KINDS,
            "why": need or websearch.why_not(config), "at": row["at"] if row else "", "found": doc, "job": finder(db, config).status(step)}


# ---------------------------------------------------------------- 슬라이드에 넣기·다시 확인
def slide(c, sid, sec):
    """확인한 카드 → 원고 한 장. 글을 바꾸지 않음(확인한 글과 들어간 글이 같아야 함)."""
    cols = [{"id": f"{sid}a", "t": "text", "text": c["link"], "step": 0}, {"id": f"{sid}b", "t": "list", "items": [f["text"] for f in c["facts"]], "step": 1}]
    if c["ask"]:
        cols.append({"id": f"{sid}c", "t": "card", "head": "생각해 보기", "text": c["ask"], "step": 2})
    quotes = list(dict.fromkeys(q for f in c["facts"] for q in f["quotes"]))
    return {"id": sid, "kind": "beyond", "sec": sec, "eye": f"교과서 밖 · {BEYOND_KINDS[c['kind']]}", "title": c["title"], "note": "", "cols": [cols],
            "beyond": {"type": c["kind"], "page": c["page"], "min": c["min"], "level": c["level"], "sources": [{**c["source"], "quotes": quotes}]}}


def _deck(db, sid, rev):
    row = slidestore._row(db, sid)
    slidestore._check_rev(row, rev)
    return row, json.loads(row["doc"])


def put(db, data_dir, sid, cid, at, rev):
    """카드를 at 번째 자리(0부터)에 새 장으로. → 새 원고"""
    with db.lock:
        row, doc = _deck(db, sid, rev)
        got = db.one("SELECT doc FROM lesson_beyond WHERE step_id = ?", (row["step_id"],))
        c = next((x for x in json.loads(got["doc"])["cards"] if x["id"] == cid), None) if got else None
        if not c:
            raise BeyondError("추천이 새로 바뀌었어요. 창을 다시 열어 주세요")
        used = {s["id"] for s in doc["slides"]} | {x["id"] for s in doc["slides"] for col in s["cols"] for x in col}
        new = next(f"b{n}" for n in range(1, 10000) if not {f"b{n}", f"b{n}a", f"b{n}b", f"b{n}c"} & used)   # p숫자- 가 아니라야 소단원을 다시 써도 남음
        at = min(max(at, 0), len(doc["slides"])) if type(at) is int else len(doc["slides"])
        doc["slides"].insert(at, slide(c, new, doc["slides"][at - 1]["sec"] if at else ""))
        doc["ai"] = True   # 글은 AI 가 썼으므로 '확인이 필요해요' 알림이 그대로 보임
        return slidestore.save(db, data_dir, row, doc, "교과서 밖 추천 넣기")


def recheck(db, data_dir, sid, slide_id, rev):
    """출처를 다시 열어 근거 문장이 지금도 있는지 봄(AI 안 부름). → (새 원고, 알릴 말)"""
    _, doc = _deck(db, sid, rev)
    s = next((x for x in doc["slides"] if x["id"] == slide_id and x["kind"] == "beyond"), None)
    if not s:
        raise BeyondError("교과서 밖 추천으로 넣은 장이 아니에요")
    ok = True
    for src in s["beyond"]["sources"]:   # 웹을 여는 동안에는 DB 를 잡지 않음
        try:
            page = webget.page(src["url"])
        except webget.WebError:
            raise BeyondError("출처를 열지 못했어요. 인터넷 연결을 확인하거나 [출처 열기]로 직접 봐 주세요") from None
        ok = ok and bool(src["quotes"]) and webcheck.still_there(src["quotes"], page)
    with db.lock:
        row, doc = _deck(db, sid, rev)
        s = next(x for x in doc["slides"] if x["id"] == slide_id)
        for src in s["beyond"]["sources"]:
            src["checked"] = f"{date.today():%Y-%m-%d}" if ok else ""
        s["beyond"].pop("changed", None)
        if not ok:
            s["beyond"]["changed"] = True
        got = slidestore.save(db, data_dir, row, doc, "출처 다시 확인")
    return got, "출처의 글이 그대로예요. 확인한 날을 오늘로 적었어요" if ok else "출처의 글이 바뀌었어요. [출처 열기]로 확인해 주세요"
