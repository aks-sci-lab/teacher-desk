"""AI 가 차시 슬라이드 원고 쓰기 (PR 2b, 2026-12-24 선생님 "웹앱에서도 여기서 작업한 방식과 동일하게 슬라이드 생성하게").

- 고른 교과서 쪽(desk/bookread.py)을 소단원으로 묶어 한 번에 하나씩 묻고, 받는 대로 차시 원고에 이어 붙인다(새 판). 창을 닫아도 계속 쓴다.
  소단원마다 따로 물으므로 그 사이에 쪽지 요약 같은 다른 AI 일이 끼어들 수 있다.
- 쪽 그림은 화면이 그려서 보낸다(서버에는 PDF 를 그리는 부품이 없음). 메모리에만 두고 다 쓰면 버린다. 교과서 글·그림은 기록에 남기지 않는다.
- 넘쳤는지는 화면만 잴 수 있다 → 새 장 번호를 fit 에 적어 두고, 화면이 재서 앱이 나누거나(fit.js) 그 장만 다시 묻는다. 창을 닫았다 열어도 이어진다.
- 외부로 나가는 글은 ai.ask 한 곳을 거쳐 이름이 가려진다.
"""

import json
import logging
import re
import threading
import time
import unicodedata

from . import ai, bookread, docmeta, lessons, lessonslides, slideplan, slideprompt, slidestore, slidetalkask
from .lessonslides import SUB, SlideError
from .slidehome import MAX_UNIT, homes, key_for, one_opening, units_of

MAX_TOKENS, TIMEOUT = 64000, 900   # 관문 0: 출력 2만~2만 9천 토큰, 가장 긴 것 193초
EFFORT = "medium"               # 높음이면 6만 4천 가운데 5만 6천을 생각에 써서 원고가 끊김 (12-24 Claude API 로 써 봄)
MAX_PIC = 8 * 1024 * 1024
MAX_TEXT = 20000                # 가린 쪽의 글(화면이 보냄) 한 쪽
LEVELS = tuple(slideprompt.LEVELS)
P_BOOK = re.compile(r"[0-9a-f]{16}")


class DraftError(SlideError):
    pass


CUT = "답이 길어서 중간에 끊겼어요. 쪽을 둘로 나눠 다시 써 주세요"


class DraftCut(DraftError):
    """답이 길어 중간에 끊김 → 쪽을 나눠 다시."""


# ---------------------------------------------------------------- 답 읽기
P_ESC = re.compile(r'\\(\\|"|/|u[0-9a-fA-F]{4}|.)', re.S)
P_TEXNAME = re.compile(r"n(?:u|e|eq|abla|ot|i|eg|parallel|ewline)(?![A-Za-z])")
CONTROL = {"\x08": r"\b", "\x0c": r"\f", "\r": r"\r", "\t": r"\t"}   # \beta·\frac·\rho·\theta 의 역슬래시를 한 번만 쓴 것


P_CONTROL = re.compile(r"[\x08\x0c\r\t](?=[A-Za-z])")


def _double(raw):
    """JSON 글 안에서 한 번만 쓴 역슬래시(\\vec)를 두 번으로."""
    def one(m):
        c = m[1]
        if c in ("\\", '"', "/") or (c[0] == "u" and len(c) == 5):
            return m[0]
        if c == "n" and not P_TEXNAME.match(raw, m.start() + 1):
            return m[0]
        return "\\\\" + c
    return P_ESC.sub(one, raw)


def _clean(v):
    if isinstance(v, str):
        return P_CONTROL.sub(lambda m: CONTROL[m[0]], v)
    if isinstance(v, list):
        return [_clean(x) for x in v]
    if isinstance(v, dict):
        v = {k: _clean(x) for k, x in v.items()}
        if isinstance(v.get("tex"), str):   # \nu 를 줄바꿈 + u 로 읽은 것
            v["tex"] = re.sub(r"\n(?=(?:u|e|eq|abla|ot|i|eg)(?![A-Za-z]))", r"\\n", v["tex"])
    return v


def loads(text, key="slides"):
    """AI 의 답 → 원고 dict(목록 key 가 든 것). 앞뒤 말과 ``` 는 떼고, 역슬래시를 한 번만 쓴 것은 고침."""
    if text.rstrip().endswith(docmeta.CUT_NOTE):
        raise DraftCut(CUT)
    a, b = text.find("{"), text.rfind("}")
    raw = text[a:b + 1] if 0 <= a < b else ""
    for t in (raw, _double(raw)):
        try:
            got = json.loads(t, strict=False)
        except (ValueError, RecursionError):
            continue
        if isinstance(got, dict) and isinstance(got.get(key), list):
            return _clean(got)
    raise DraftError("AI 의 답이 원고 모양이 아니에요. 다시 써 주세요")


def _wrap(t):
    """$ 밖의 x_i 같은 첨자를 $ 로 감쌈 → (글, 몇 곳). $ 짝이 안 맞으면 그대로(화면이 표시)."""
    if not isinstance(t, str) or t.replace("\\$", "").count("$") % 2:
        return t, 0
    n, out = 0, re.split(r"(\$[^$]*\$)", t)
    for i in range(0, len(out), 2):
        out[i], k = SUB.subn(r"$\1$", out[i])
        n += k
    return "".join(out), n


def tidy(got, key, taken=()):
    """AI 의 답 → (장 목록, 기호표, 알릴 말). 번호 앞에 묶음 번호를 붙여 다른 소단원과 겹치지 않게. taken: 그대로 둘 번호들."""
    wrapped = 0

    def fix(d, *names):
        nonlocal wrapped
        for k in names:
            if isinstance(d.get(k), list):
                got = [[_wrap(c) for c in x] if isinstance(x, list) else _wrap(x) for x in d[k]]
                wrapped += sum(n for x in got for n in ([c[1] for c in x] if isinstance(x, list) else [x[1]]))
                d[k] = [[c[0] for c in x] if isinstance(x, list) else x[0] for x in got]
            else:
                d[k], n = _wrap(d[k]) if k in d else (None, 0)
                wrapped += n
                if d[k] is None:
                    del d[k]

    def rename(d):
        v = str(d.get("id") or "")
        if v not in taken:
            d["id"] = v and f"{key}-{v}"
    for s in got["slides"]:
        if not isinstance(s, dict):
            continue
        fix(s, "title", "eye", "note")
        s.pop("design", None)
        s.pop("beyond", None)   # 교과서 밖 장은 출처를 확인한 카드로만 들어옴(slidebeyond.py)
        rename(s)
        for x in (x for col in (s.get("cols") if isinstance(s.get("cols"), list) else []) for x in (col if isinstance(col, list) else [col])):
            if isinstance(x, dict):
                x.pop("src", None)
                x.pop("at", None)
                x.pop("cut", None)   # 자른 자리는 앱만 적음
                rename(x)
                fix(x, "text", "head", "say", "items", "rows")
                if isinstance(x.get("bubble"), dict):
                    fix(x["bubble"], "text")
    doc, said = lessonslides.check({"v": 1, "symbols": got.get("symbols"), "slides": got["slides"]}, key=f"{key}-")
    if wrapped:
        said.append(f"식으로 감싸지 않은 기호 {wrapped}곳을 식으로 바꿨어요")
    return doc["slides"], doc["symbols"], said


# ---------------------------------------------------------------- 소단원 묶음
def units(pages, book, cuts=()):
    """고른 쪽 → 한 번에 물을 묶음 [{key, title, part, pages}]. book: bookread.view. cuts: 이 쪽 앞에서 나눔."""
    groups = []
    for p in sorted(pages):
        sec = next((i for i, s in enumerate(book["sections"]) if s["first"] <= p <= s["last"]), None)
        if not groups or groups[-1][0] != sec:
            groups.append((sec, []))
        groups[-1][1].append(p)
    out = []
    for sec, ps in groups:
        runs = [[]]
        for p in ps:
            if p in cuts and runs[-1]:
                runs.append([])
            runs[-1].append(p)
        parts = []
        for run in runs:
            n = -(-len(run) // MAX_UNIT)
            parts += [run[len(run) * i // n:len(run) * (i + 1) // n] for i in range(n)]
        for i, part in enumerate(parts):
            out.append({"key": f"p{part[0]}", "title": book["sections"][sec]["title"] if sec is not None else "",
                        "part": f"{i + 1}/{len(parts)}" if len(parts) > 1 else "", "pages": part})
    return out


def _figs(slides):
    return [x for s in slides for c in s.get("cols", ()) for x in c if x["t"] == "fig"]


def keep_pictures(old, new):
    """다시 쓰면 사라질 장의 그림을, 이름이 같은 새 자리로 옮김(번호 없는 이름이면 쪽도 같아야)."""
    def spot(x):
        ref = re.sub(r"[\s.]", "", unicodedata.normalize("NFKC", x.get("ref") or ""))
        return ref if re.search(r"\d", ref) else (x.get("page"), ref)
    have = {spot(x): x for x in _figs(old) if x.get("src") and x.get("ref")}
    for x in _figs(new):
        if not x.get("src") and (mine := have.get(spot(x))):
            x.update({k: mine[k] for k in ("src", "cut", "alt") if k in mine})


def merge(doc, slides, symbols, pages, home=None):
    """쓴 장을 차시 원고에 끼움: 같은 쪽으로 전에 쓴 장은 바꾸고, 없으면 쪽 차례에 맞는 자리에. home: slidehome.homes. → 알릴 말"""
    old, home = doc["slides"], homes(doc) if home is None else home
    mine = lambda s: home.get(s["id"]) in pages
    at = next((i for i, s in enumerate(old) if mine(s)), None)
    if at is None:
        keys = [(i, home[s["id"]]) for i, s in enumerate(old) if s["id"] in home]
        before = [i for i, p in keys if p < pages[0]]
        at = before[-1] + 1 if before else keys[0][0] if keys else len(old)
    kept = [s for s in old if not mine(s)]
    drop, slides = one_opening(kept, slides, sum(1 for s in old[:at] if not mine(s)))
    gone = lambda s: mine(s) or s["id"] in drop
    keep_pictures([s for s in old if gone(s)], slides)
    keep = [s for s in old[:at] if not gone(s)], [s for s in old[at:] if not gone(s)]
    doc["slides"] = [*keep[0], *lessonslides.yield_ids(slides, keep[0] + keep[1]), *keep[1]]
    said, have = [], {s["tex"]: s for s in doc["symbols"]}
    for s in symbols:
        mine = have.get(s["tex"])
        if not mine:
            doc["symbols"].append(s)
        elif s["unit"] and mine["unit"] and s["unit"].replace(" ", "") != mine["unit"].replace(" ", ""):
            said.append(f"기호 {s['tex']} 의 단위가 소단원마다 달라요 ({mine['unit']} / {s['unit']})")
    return said


# ---------------------------------------------------------------- 저장해 두는 것 (표 lesson_slide_drafts. 차시 자리가 음수면 [문서 작성]의 슬라이드라 doc_slides — slidestore.for_step)
def _state(db, step):
    lessons.ensure_schema(db)
    r = db.one("SELECT plan, fit, said FROM doc_slides WHERE slide_id = ?" if step < 0 else "SELECT plan, fit, said FROM lesson_slide_drafts WHERE step_id = ?", (abs(step),))
    return {k: json.loads(r[k]) for k in ("plan", "fit", "said")} if r else {"plan": {}, "fit": {}, "said": []}


def _save(db, step, **k):
    with db.lock:
        s = {**_state(db, step), **k}
        if not db.one(f"SELECT id FROM {'lesson_slides' if step < 0 else 'lesson_steps'} WHERE id = ?", (abs(step),)):
            raise DraftError("지운 슬라이드예요. 창을 닫아 주세요" if step < 0 else "없는 차시예요. 진도표를 다시 열어 주세요")
        db.execute(f"INSERT OR REPLACE INTO {'doc_slides(slide_id' if step < 0 else 'lesson_slide_drafts(step_id'}, plan, fit, said) VALUES(?, ?, ?, ?)",
                   (abs(step), *(json.dumps(s[x], ensure_ascii=False) for x in ("plan", "fit", "said"))))


def set_plan(db, step, levels, covers, cuts, link=None):
    """levels: {묶음 번호: more|same|skip}(지금 교과서의 것), covers: [{page, no, box: [왼, 위, 오른, 아래] 0~1}], cuts: [쪽], link: 이어지는 평가(없으면 전에 고른 것 그대로)"""
    page = lambda p: isinstance(p, int) and not isinstance(p, bool) and 0 < p <= bookread.MAX_PAGES
    ok = (isinstance(levels, dict) and all(v in LEVELS for v in levels.values()) and isinstance(cuts, list) and all(map(page, cuts))
          and isinstance(covers, list) and len(covers) <= 200)
    was, now = _state(db, step)["plan"], bookread.pick(db, step) or {"book": None, "pages": []}
    book, clean = now["book"], []
    for c in covers if ok else []:
        box = c.get("box") if isinstance(c, dict) else None
        if not (isinstance(box, list) and len(box) == 4 and all(isinstance(v, (int, float)) and 0 <= v <= 1 for v in box) and page(c.get("page"))):
            ok = False
            break
        no = c.get("no")
        clean.append({"book": c["book"] if P_BOOK.fullmatch(str(c.get("book"))) else book, "page": c["page"], "no": no.strip()[:20] if isinstance(no, str) else "", "box": [round(v, 4) for v in box]})
    if not ok:
        raise DraftError("고른 것을 저장하지 못했어요. 창을 닫았다가 다시 열어 주세요")
    # 화면은 지금 고른 쪽의 가림만 보냄 → 잠깐 뺀 쪽·다른 교과서에서 가린 문제는 그대로 남김. 안 그러면 말없이 풀려 AI 로 갔음 (12-28 점검 49)
    sent = [(c["book"], c["page"], c["box"]) for c in clean]
    for c in was.get("covers", []):
        c = {"book": was.get("book", book), **c}
        if (c["book"] != book or c["page"] not in now["pages"]) and (c["book"], c["page"], c["box"]) not in sent:
            clean.append(c)
    clean = clean[:400]
    _save(db, step, plan={"book": book, "levels": {str(k)[:8]: v for k, v in list(levels.items())[:200]}, "covers": clean, "cuts": sorted(set(cuts)),
                         "link": slideplan.clean(link) if link is not None else was.get("link", {})})


# ---------------------------------------------------------------- 어떤 AI 로
def ask(db, config, prompt, system, images=()):
    """원고·의견 답 부르기. 한 글자도 못 쓰고 끊긴 것은 중간에 끊긴 것과 같이 다룸."""
    try:
        return ai.ask(config["ai_base"], ai.pick_model(config), prompt, timeout=TIMEOUT, system=system,
                      max_tokens=MAX_TOKENS, db=db, images=images, effort=EFFORT)
    except ai.AIError as e:
        if e.kind == "cut":
            raise DraftCut(CUT) from None
        raise


def who(config, pics=True):
    """{label, why}: 원고를 쓸 AI 이름, 쓸 수 없으면 까닭. pics: 교과서 쪽 그림을 보내야 하는지."""
    provider = ai.work_provider(config)
    if not config["ai_enabled"]:
        return {"label": "", "why": ai.OFF_MSG}
    if provider == "local":
        return {"label": "LM Studio", "why": "이 PC 의 LM Studio 로는 원고를 쓸 수 없어요. 설정 → AI 에서 업무자료 AI 를 Claude 같은 외부 AI 로 고르면 돼요"}
    if provider == "agy_cli" and pics:
        return {"label": "Antigravity CLI", "why": "Antigravity CLI 는 교과서 쪽 그림을 받지 못해요. 설정 → AI 에서 다른 AI 를 골라 주세요"}
    try:
        return {"label": ai.model_label(ai.pick_model(config)), "why": ""}
    except ai.AIError as e:
        return {"label": "", "why": str(e)}


# ---------------------------------------------------------------- 쓰기 (앱마다 한 줄로 차례대로)
class Writer:
    def __init__(self, db, config):
        self.db, self.config, self.lock = db, config, threading.RLock()
        self.tasks, self.now, self.thread = [], None, None
        self.pics, self.errors = {}, {}

    # ---- 화면이 부르는 것 ----
    def put_page(self, step, page, raw):
        if not isinstance(raw, bytes) or not raw.startswith(b"\xff\xd8\xff") or len(raw) > MAX_PIC:
            raise DraftError("쪽 그림을 받지 못했어요. 다시 해 주세요")
        with self.lock:
            mine = self.pics.setdefault(step, {})
            if len(mine) >= bookread.MAX_PICK and page not in mine:
                raise DraftError(f"한 번에 {bookread.MAX_PICK}쪽까지 쓸 수 있어요")
            mine[page] = raw

    def take_pages(self, step):
        """화면이 보내 둔 쪽 그림을 꺼냄(내용 점검)."""
        with self.lock:
            return self.pics.pop(step, {})

    def start(self, step, keys, texts):
        """묶음들을 차례에 넣음. texts: {쪽: 글} 문제를 가린 쪽의 글(화면이 가린 자리를 빼고 뽑음)."""
        why = who(self.config)["why"]
        if why:
            raise DraftError(why)
        v = view(self.db, self.config, step)
        plan = v["units"]
        if set(keys) - {u["key"] for u in plan}:   # 책을 다 읽기 전의 묶음이거나 그사이 쪽을 바꿈: 말없이 빼지 않음 (12-28 점검 51)
            raise DraftError("그사이 소단원이 바뀌었어요. 창을 닫았다가 다시 열어 주세요")
        chosen = [u for u in plan if u["key"] in keys and u["level"] != "skip"]
        if not chosen:
            raise DraftError("쓸 소단원을 골라 주세요")
        covered = {c["page"] for c in v["covers"]}
        with self.lock:
            pics = self.pics.pop(step, {})
            if any(p not in pics or (p in covered and p not in texts) for u in chosen for p in u["pages"]):
                raise DraftError("쪽 그림이 빠졌어요. 다시 눌러 주세요")
            self.errors.pop(step, None)
            waiting = {t["key"] for t in self.tasks if t["step"] == step and t["kind"] == "unit"} | (
                {self.now["key"]} if self.now and self.now["step"] == step and self.now["kind"] == "unit" else set())
            for u in chosen:
                if u["key"] not in waiting:
                    self.tasks.append({"kind": "unit", "step": step, "key": u["key"], "title": " ".join(x for x in (u["title"], u["part"]) if x),
                                       "pages": u["pages"], "pics": [pics[p] for p in u["pages"]], "texts": {p: texts[p][:MAX_TEXT] for p in u["pages"] if p in texts}})
            self._go()

    def put(self, task):
        """다른 곳이 만든 일(desk/slidetalk.py)을 차례에. task["run"](self, task) 이 씀."""
        with self.lock:
            if not any(t["step"] == task["step"] and t["kind"] == task["kind"] for t in (*self.tasks, *([self.now] if self.now else []))):
                self.errors.pop(task["step"], None)
                self.tasks.append(task)
            self._go()

    def refit(self, step, asks):
        """넘친 장 다시 묻기. asks: [{slide, say, sizes, room}]"""
        with self.lock:
            have = {t["key"] for t in (*self.tasks, *([self.now] if self.now else [])) if t["step"] == step}
            new = [{"kind": "fit", "step": step, "key": a["slide"], "title": "넘친 장 고치기", **a} for a in asks if a["slide"] not in have]
            self.tasks[:0] = new   # 다음 소단원보다 먼저
            self._go()

    def stop(self, step):
        with self.lock:
            self.tasks = [t for t in self.tasks if t["step"] != step]
            self.pics.pop(step, None)

    def status(self, step):
        with self.lock:
            now = self.now if self.now and self.now["step"] == step else None
            mine = [t for t in self.tasks if t["step"] == step]
            return {"now": {"kind": now["kind"], "key": now["key"], "title": now["title"], "secs": int(time.monotonic() - now["at"])} if now else None,
                    "wait": [{"kind": t["kind"], "key": t["key"]} for t in mine], "error": self.errors.get(step)}

    # ---- 뒤에서 도는 것 ----
    def _go(self):
        if not self.thread and self.tasks:
            self.thread = threading.Thread(target=self._run, name="slide-draft", daemon=True)
            self.thread.start()

    def _run(self):
        while True:
            with self.lock:
                if not self.tasks:
                    self.now = self.thread = None
                    return
                self.now = task = self.tasks.pop(0)
                task["at"] = time.monotonic()
            try:
                task["run"](self, task) if "run" in task else (self._unit if task["kind"] == "unit" else self._fit)(task)
            except Exception as e:   # noqa: BLE001 — 한 소단원이 안 돼도 앱은 계속, 까닭은 화면에
                known = isinstance(e, (ai.AIError, SlideError, bookread.BookError))
                if not known:
                    logging.getLogger(__name__).exception("차시 원고 쓰기 오류")
                self._failed(task, e, str(e) if known else "원고를 쓰다가 문제가 생겼어요. 다시 해 주세요")

    def _failed(self, task, e, text):
        step = task["step"]
        if task["kind"] == "fit":   # 그 장은 '고칠 곳' 표시가 남으므로 넘어감
            _drop_fit(self.db, step, [task["key"]], "답이 중간에 끊겨 그대로 두었어요" if isinstance(e, DraftCut) else text)
            if not getattr(e, "fatal", False):
                return
        with self.lock:
            self.errors[step] = {"key": task["key"], "title": task["title"], "text": text, "cut": isinstance(e, DraftCut) and len(task["pages"]) > 1}
            self.tasks = [t for t in self.tasks if t["step"] != step]

    def _ask(self, prompt, system, images=()):
        return ask(self.db, self.config, prompt, system, images)

    def _unit(self, task):
        db, step, pages = self.db, task["step"], task["pages"]
        v = view(db, self.config, step)
        me = next((u for u in v["units"] if u["key"] == task["key"] and u["pages"] == pages), None)
        if not me:
            raise DraftError("그사이 교과서 쪽을 바꿔서 멈췄어요. 다시 눌러 주세요")
        on = [u for u in v["units"] if u["level"] != "skip"]
        texts = [(no, task["texts"].get(p, t)) for p, no, t in bookread.page_texts(self.config.data_dir, v["book"], pages)]
        deck = slidestore.for_step(db, step)
        doc = deck["doc"] if deck else {"v": 1, "title": v["title"], "slides": [], "symbols": [], "rules": [], "source": {"pages": []}, "skip": []}
        home = homes(doc, v["book"], v["picked"])
        others = [s for s in doc["slides"] if home.get(s["id"]) not in pages]
        eqs = list({x["no"]: x["tex"] for s in lessonslides.core({"slides": others})["slides"] for c in s["cols"] for x in c if x.get("no") and not x.get("again")}.items())
        name = lambda u: u["title"] or f"교과서 {', '.join(str(n) for n in u['nos'])}쪽"
        link = slideplan.tell(v["link"])
        taught = set(map(name, on))   # 긴 소단원의 한 조각만 뺐으면 그 쪽만 뺀다고 말함 (12-28 점검 45)
        left = lambda u: f"{name(u)} 가운데 교과서 {', '.join(str(n) for n in u['nos'])}쪽 내용만" if name(u) in taught else name(u)
        prompt = slideprompt.lesson(
            course=v["course"], lesson=v["title"], title=" ".join(x for x in (name(me), f"({me['part']})" if me["part"] else "") if x),
            sections=list(dict.fromkeys(map(name, on))), level=me["level"], size=min(14, max(4, round(len(pages) * (3 if me["level"] == "more" else 2.4)))),
            hidden=[f"{c['say']}" for c in v["covers"]], dropped=list(dict.fromkeys(left(u) for u in v["units"] if u["level"] == "skip")),
            link=link, first=me["key"] == on[0]["key"], last=me["key"] == on[-1]["key"], eqs=eqs[-60:], symbols=doc["symbols"][-80:] if others else [], pages=texts)
        got = loads(self._ask(prompt, slideprompt.rules(v["course"]), task["pics"]))
        key = key_for(doc, v["book"], me["key"])
        slides, symbols, said = tidy(got, key)
        for s in slides:
            s["sec"] = me["title"]
            if link and s["kind"] == "goal":
                s["eye"] = slideplan.eye(s.get("eye"), link["std"])
        with db.lock:
            deck = slidestore.for_step(db, step)   # 묻는 동안 그림을 넣었을 수 있음 → 지금 판에 이어 붙임
            doc = deck["doc"] if deck else doc
            home, noted = homes(doc, v["book"], v["picked"]), units_of(doc)
            said += merge(doc, slides, symbols, pages, home)
            nos = [n for u in on for n in u["nos"] if isinstance(n, int)]
            doc.update(ai=True, source={"book": v["book"], "pages": nos, "units": {**noted, key: {"book": v["book"], "pages": pages}}, **({"area": link["area"], "std": link["std"]} if link else {})}, skip=[{"page": c["no_page"], "no": c["no"]} for c in v["covers"]])
            slidestore.put(db, self.config.data_dir, step, doc, f"AI 원고: {task['title'] or '교과서 쪽'}"[:80])
            s = _state(db, step)
            fit = {k: n for k, n in s["fit"].items() if home.get(k) not in pages}
            _save(db, step, fit={**fit, **{s["id"]: 0 for s in doc["slides"] if s["id"].startswith(f"{key}-")}}, said=(s["said"] + [f"{task['title'] or '교과서 쪽'}: {t}" for t in said])[-30:])
        db.log(f"차시 원고 AI 가 씀 ({len(slides)}장)")

    def _fit(self, task):
        db, step, sid = self.db, task["step"], task["key"]
        slide = _slide(slidestore.for_step(db, step), sid)
        if not slide or slide["kind"] == "beyond":   # 출처와 맞춰 둔 글은 AI 가 고치지 않음
            return _drop_fit(db, step, [sid])
        ids = {sid, *(x["id"] for c in slide["cols"] for x in c)}
        prompt = slideprompt.fix(json.dumps(lessonslides.plain(slide), ensure_ascii=False), task["say"], json.dumps(task["sizes"]), task["room"])
        got, _, _ = tidy(loads(self._ask(prompt, slidetalkask.RULES if step < 0 else slideprompt.rules(""))), f"{sid}n", ids)
        check_fix(slide, got)
        with db.lock:
            deck = slidestore.for_step(db, step)
            if _slide(deck, sid) != slide:
                raise DraftError("그사이 바뀐 장이라 그대로 두었어요")
            replace(db, self.config.data_dir, step, deck["doc"], {sid: got}, "넘친 장 고치기", tries=1)


def _slide(deck, sid):
    return next((s for s in deck["doc"]["slides"] if s["id"] == sid), None) if deck else None


def _drop_fit(db, step, ids, why=""):
    with db.lock:
        s = _state(db, step)
        _save(db, step, fit={k: n for k, n in s["fit"].items() if k not in ids}, said=(s["said"] + [f"넘친 장 고치기: {why}"] * bool(why))[-30:])


def check_fix(old, new):
    """다시 쓴 장이 식 번호·그림·답을 잃지 않았는지. 앱이 넣어 둔 그림은 되돌려 놓음."""
    items = lambda ss: [x for s in ss for c in s["cols"] for x in c]
    if not 1 <= len(new) <= 4:
        raise DraftError("고친 답이 장 하나를 나눈 것이 아니에요")
    before, after = items([old]), {x["id"]: x for x in items(new)}
    if {x["no"] for x in before if x.get("no")} - {x.get("no") for x in after.values()} or \
            sum(1 for x in before if x.get("answer")) > sum(1 for x in after.values() if x.get("answer")):
        raise DraftError("고친 답에서 식이나 답이 빠져 그대로 두었어요")
    for x in before:
        if x["t"] == "fig" and (x["id"] not in after or after[x["id"]]["t"] != "fig"):
            raise DraftError("고친 답에서 그림 자리가 빠져 그대로 두었어요")
        if x["t"] == "fig":
            after[x["id"]].update({k: x[k] for k in ("src", "alt", "at", "cut", "page") if k in x})
    new[0]["id"] = old["id"]
    for s in new:
        s["sec"] = old["sec"]


def replace(db, data_dir, step, doc, swap, why, tries=None):
    """장을 다른 장(들)로 바꿔 새 판으로. swap: {장 번호: [장, …]}. 첫 장은 번호를 그대로, 나머지는 새 번호."""
    used, out, fit = {s["id"] for s in doc["slides"]}, [], _state(db, step)["fit"]
    for s in doc["slides"]:
        if s["id"] not in swap:
            out.append(s)
            continue
        n = fit.pop(s["id"], 0) if tries is None else (fit.pop(s["id"], 0), tries)[1]
        for i, new in enumerate(lessonslides.yield_ids(swap[s["id"]], [x for x in doc["slides"] if x["id"] not in swap])):
            sid = s["id"]
            if i:
                new.pop("design", None)   # 앞 장의 디자인이라 뒤 장에는 안 맞음
                sid = next(x for x in (f"{s['id']}{c}" for c in (*"bcdefghijklmnopqrstuvwxyz", *(f"x{k}" for k in range(1000)))) if x not in used)
                used.add(sid)
            fit[sid] = n
            out.append({**new, "id": sid})
    doc, _ = lessonslides.check({**doc, "slides": out})
    slidestore.put(db, data_dir, step, doc, why)
    _save(db, step, fit={k: n for k, n in fit.items() if any(s["id"] == k for s in doc["slides"])})


def fitted(db, config, step, rev, ok, swap, asks):
    """화면이 재 본 결과: ok 괜찮은(또는 더 손댈 수 없는) 장, swap 앱이 나눈 장, asks 다시 물을 장."""
    text = lambda v: isinstance(v, str)
    if not (isinstance(ok, list) and all(map(text, ok)) and isinstance(swap, dict) and all(isinstance(v, list) and 0 < len(v) <= 6 for v in swap.values())
            and isinstance(asks, list) and all(isinstance(a, dict) and text(a.get("slide")) and isinstance(a.get("say"), list)
                                               and isinstance(a.get("sizes"), dict) and isinstance(a.get("room"), int) for a in asks)):
        raise DraftError("잰 결과를 읽지 못했어요")
    with db.lock:
        deck = slidestore.for_step(db, step)
        if not deck:
            return
        if deck["rev"] != rev:
            raise slidestore.SlideConflict("그사이 원고가 바뀌었어요")
        _drop_fit(db, step, ok)
        beyond = {s["id"] for s in deck["doc"]["slides"] if s["kind"] == "beyond"}
        swap = {k: v for k, v in swap.items() if k not in beyond}
        if swap:
            replace(db, config.data_dir, step, deck["doc"], swap, "넘친 장 나누기")
    if asks and not who(config, pics=step > 0)["why"]:
        writer(db, config).refit(step, [{"slide": a["slide"], "say": [str(t)[:200] for t in a["say"][:8]], "sizes": {str(k)[:60]: int(v) for k, v in list(a["sizes"].items())[:80]
                                         if isinstance(v, (int, float))}, "room": a["room"]} for a in asks])
    elif asks:
        _drop_fit(db, step, [a["slide"] for a in asks])


def brief(db, step):
    """화면이 몇 초마다 묻는 것: 지금 판, 아직 재 보지 않은 장, 알릴 말."""
    s = _state(db, step)
    row = db.one("SELECT rev FROM lesson_slides WHERE id = ?" if step < 0 else "SELECT rev FROM lesson_slides WHERE step_id = ?", (abs(step),))
    return {"rev": (row["rev"] or None) if row else None, "fit": s["fit"], "said": s["said"]}


def seen(db, config, step):
    _save(db, step, said=[])
    writer(db, config).errors.pop(step, None)


_WRITERS, _WLOCK = {}, threading.Lock()


def writer(db, config):
    with _WLOCK:
        got = _WRITERS.get(str(config.data_dir))
        if not got or got.db is not db:
            got = _WRITERS[str(config.data_dir)] = Writer(db, config)
        return got


def view(db, config, step):
    """원고 쓰기 창에 보일 것. book 이 없으면 쪽을 먼저 골라야 함."""
    lessons.ensure_schema(db)
    row = db.one("SELECT s.title, COALESCE(NULLIF(c.title, ''), c.subj) course FROM lesson_steps s JOIN lesson_courses c ON c.id = s.course_id WHERE s.id = ?", (step,))
    if not row:
        raise DraftError("없는 차시예요. 진도표를 다시 열어 주세요")
    out = {"title": row["title"], "course": row["course"], "book": None, "units": [], "covers": [], "cuts": [], "homes": {}, "picked": []}
    pick, plan = bookread.pick(db, step), _state(db, step)["plan"]
    if not pick:
        return out
    try:
        book = bookread.view(config.data_dir, pick["book"])
    except bookread.BookError:
        return {**out, "lost": True}   # 다른 PC 에서 고른 쪽 → 같은 PDF 를 놓으면 이어짐
    out["link"] = slideplan.look(db, config.data_dir, step, plan.get("link", {}), [s["title"] for s in book["sections"] if any(s["first"] <= p <= s["last"] for p in pick["pages"])])
    deck = slidestore.for_step(db, step)
    if plan.get("book", pick["book"]) != pick["book"]:   # 다른 교과서에서 고른 정도·나눈 자리는 쓰지 않음 (12-28 점검 46)
        plan = {k: v for k, v in plan.items() if k not in ("levels", "cuts")}
    levels, nos, out["cuts"] = plan.get("levels", {}), book["nos"], plan.get("cuts", [])
    out.update(picked=pick["pages"], homes=homes(deck["doc"], pick["book"], pick["pages"]) if deck else {})
    # 이미 쓴 묶음의 첫 쪽에서도 나눔: 앞쪽 한 쪽을 빼면 똑같이 나누는 자리가 밀려 같은 쪽이 두 묶음에 들어갔음 (12-28)
    wrote = units_of(deck["doc"]).values() if deck else ()
    wrote = [u["pages"] for u in wrote if u["book"] in (None, pick["book"])]
    begins = {next((p for p in sorted(ps) if p in pick["pages"]), None) for ps in wrote}
    begins |= {next((p for p in sorted(pick["pages"]) if p > max(ps)), None) for ps in wrote}   # 뒤에 쪽을 더할 때도 쓴 묶음은 그대로
    for u in units(pick["pages"], book, {*out["cuts"], *begins}):
        out["units"].append({**u, "nos": [nos[p - 1] or f"PDF {p}" for p in u["pages"]], "level": levels.get(u["key"], "same"),
                             "done": sum(1 for p in out["homes"].values() if p in u["pages"])})
    for c in plan.get("covers", []):
        if c.get("book", plan.get("book", pick["book"])) == pick["book"] and c["page"] in pick["pages"]:
            no = nos[c["page"] - 1]
            out["covers"].append({**c, "no_page": no, "say": f"{no or 'PDF ' + str(c['page'])}쪽" + (f" {c['no']}번" if c["no"] else "의 가린 문제")})
    return {**out, "book": pick["book"], "blank": book["blank"], "read": book["read"], "total": book["pages"]}


def restore_plan(db, step, raw):
    """지운 차시를 되살릴 때(desk/lessons.py) 고른 것도 되살림. 화면을 거쳐 온 글이라 다시 검사."""
    try:
        p = json.loads(raw)
        now = bookread.pick(db, step) or {}
        same = p.get("book", now.get("book")) == now.get("book")
        covers = [{**({"book": p["book"]} if p.get("book") else {}), **c} for c in p.get("covers", [])]
        set_plan(db, step, p.get("levels", {}) if same else {}, covers, p.get("cuts", []) if same else [], p.get("link", {}))
    except (ValueError, AttributeError, TypeError, DraftError):
        pass
