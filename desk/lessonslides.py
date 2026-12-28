"""차시 슬라이드 원고 검사 (PR 1, 2026-12-24 선생님 "앱에 통합하는 작업") — 원고 모양 v1.

원고는 글과 식(LaTeX)만 든 JSON 하나이고, 글자 크기·자리·색은 화면 틀(web/js/slides/)이 맡습니다. HTML·스크립트는 받지 않음.
고칠 수 있는 것(빈 단, 모르는 칸, 겹친 번호, 건너뛴 누르는 차례)은 고치고 한 줄로 알리고, 못 고치는 것만 거절합니다.
원고 보관·그림·지난 판은 desk/slidestore.py. 학생 정보는 다루지 않음.
"""

import json
import re
from datetime import date, timedelta

from . import slideclean, standards, webcheck

VERSION = 1
KINDS = ("cover", "ask", "goal", "explain", "derive", "example", "check", "summary", "beyond")
# 교과서 밖 추천으로 넣은 장(kind "beyond", desk/slidebeyond.py): 확인한 출처가 꼭 있어야 하고 글만 받음
BEYOND_KINDS = {"life": "실생활·기술", "recent": "최근 연구·소식", "history": "역사·배경", "link": "다른 과목·진로", "demo": "실험·시범"}
BEYOND_ITEMS, MINUTES, FRESH_DAYS = ("text", "label", "list", "card"), (5, 10, 15, 20), 30
MAX_SLIDES, MAX_ITEMS, MAX_COLS = 300, 60, 3
MAX_TEXT, MAX_NOTE = 4000, 20000
IMG_NAME = re.compile(r"[^/\\:*?\"<>|\x00-\x1f]{1,120}")

DECK_KEYS = {"v", "ai", "look", "title", "rules", "source", "symbols", "skip", "slides"}
SLIDE_KEYS = {"id", "sec", "kind", "eye", "title", "cols", "note", "beyond", "design"}   # design: 이 장의 디자인 조각 {html, seen, off}(desk/slideclean.py)
COMMON = {"id", "t", "step", "extra"}
ITEM_KEYS = {
    "text": {"text", "answer"}, "label": {"text", "answer"}, "list": {"items", "answer"}, "card": {"head", "text", "answer"},
    "eq": {"tex", "no", "page", "of", "hl", "again", "answer", "calc", "unit", "bubble"},
    "fig": {"page", "ref", "say", "src", "alt", "at", "cut"},
    "table": {"head", "rows", "answer"},
}
FLAGS = ("extra", "hl", "again", "answer")
SUB = re.compile(r"(?<![\\A-Za-z])((?:Δ)?[A-Za-z]_(?:\{[^}]*\}|[A-Za-z0-9]))")


P_PAD = re.compile(r"(?:\s|\{\}|\\(?:q?quad(?![A-Za-z])|[,;:! ]))+")
P_JOIN = r"(?:[+\-]|\\(?:times|cdot|div|pm|mp)(?![A-Za-z]))"
P_REL = re.compile(r"\\(?:approx|simeq|sim|propto|equiv|neq?|leq?|geq?|ll|gg)(?![A-Za-z])|[<>]")


class SlideError(Exception):
    pass


def lhs(tex):
    """맨 바깥 첫 '=' 앞의 글. 괄호 {}·\\left…\\right·\\begin…\\end 안의 '=' 는 건너뜀. 없으면 None. (화면의 split.js lhs 와 같음)"""
    depth = pair = i = 0
    while i < len(tex):
        c = tex[i]
        if c == "\\":
            m = re.match(r"\\([A-Za-z]+|.)", tex[i:], re.S)
            if not m:
                return None
            pair += {"left": 1, "begin": 1, "right": -1, "end": -1}.get(m[1], 0)
            i += len(m[0])
            continue
        depth += {"{": 1, "}": -1}.get(c, 0)
        if c == "=" and not depth and not pair:
            return tex[:i].strip()
        i += 1
    return None


def runs_on(prev, tex):
    """tex 가 앞줄 식의 나머지인지(긴 식을 둘로 접은 것). 같은 of 라도 '=' 로 시작하는 유도의 다음 줄, '-' 로 시작하는 새 식은 아님."""
    body, before = P_PAD.sub(" ", tex).strip(), P_PAD.sub(" ", prev).strip()
    whole = all(lhs(t) is not None or P_REL.search(t) for t in (before, body))   # 둘 다 제 등호가 있는 온전한 식
    return bool(re.match(P_JOIN, body)) and not whole or bool(re.search(f"{P_JOIN}$", before))


def groups(slide):
    """이어지는 식 묶기: '=' 로 시작하거나 묶음 첫 줄과 왼쪽 변이 같으면 같은 묶음, 식 번호가 나오면 묶음을 닫음."""
    out, cur = [], None
    for item in (x for col in slide["cols"] for x in col if x["t"] == "eq"):
        left = lhs(item["tex"])
        if cur and (left == "" or (left is not None and left == lhs(cur[0]["tex"]))):
            cur.append(item)
        else:
            cur = [item]
            out.append(cur)
        if item.get("no"):
            cur = None
    return out


def _str(v, limit=MAX_TEXT):
    if isinstance(v, bool) or not isinstance(v, (str, int, float)):
        return ""
    return str(v).replace("\x00", "").strip()[:limit]


def _int(v):
    if isinstance(v, bool):
        return None
    if isinstance(v, str) and re.fullmatch(r"\d{1,5}", v.strip()):
        return int(v)
    return v if isinstance(v, int) and 0 <= v < 100000 else None


P_ID = re.compile(r"[A-Za-z0-9_-]+")


def ids(slides):
    """장과 항목에 이미 적힌 번호들. 아직 다듬지 않은 원고에도 씀."""
    rows = lambda v: v if isinstance(v, list) else [v]
    out = [s for s in slides if isinstance(s, dict)]
    out += [x for s in out for col in rows(s.get("cols")) for x in rows(col) if isinstance(x, dict)]
    return {v for v in (_str(x.get("id"), 40) for x in out) if P_ID.fullmatch(v)}


def yield_ids(slides, keep):
    """새로 끼우는 장의 항목 번호가 남는 장(keep)의 것과 같으면 비움 → check 가 새 번호를 줌. 있던 항목의 번호는 바뀌지 않음."""
    used = ids(keep)
    new = lambda x: {**x, "id": ""} if isinstance(x, dict) and _str(x.get("id"), 40) in used else x
    return [{**s, "cols": [[new(x) for x in col] if isinstance(col, list) else new(col) for col in s["cols"]]} if isinstance(s.get("cols"), list) else s for s in slides]


class _Check:
    def __init__(self, taken=(), key=""):
        self.ids, self.taken, self.key, self.n = set(), taken, key, {}
        self.used = max((int(m[1]) for v in taken if (m := re.fullmatch(re.escape(key) + r"[is](\d{1,9})", v))), default=0)   # 지운 번호를 되도록 다시 쓰지 않게 가장 큰 것 뒤부터
        self.unknown = set()
        self.symbols, self.renamed = [], {}   # renamed: 지금 보는 장에서 번호가 바뀐 항목

    def count(self, what, k=1):
        self.n[what] = self.n.get(what, 0) + k

    def drop_unknown(self, d, known):
        for k in set(d) - known:
            self.count("key")
            self.unknown.add(str(k)[:20])
        return {k: v for k, v in d.items() if k in known}

    def new_id(self, raw, prefix):
        """덱에서 하나뿐인 번호. 비었거나 겹치면 새로 매김. 새 번호는 뒤에 나올 것까지 피함: 안 그러면 뒤 항목들의 번호가 줄줄이 밀림."""
        v = _str(raw, 40)
        if P_ID.fullmatch(v) and v not in self.ids:
            self.ids.add(v)
            return v
        if v:
            self.count("id")
        while True:
            self.used += 1
            v = f"{self.key}{prefix}{self.used}"
            if v not in self.ids and v not in self.taken:
                self.ids.add(v)
                return v

    # ---- 항목 하나 ----
    def item(self, raw, kind):
        if not isinstance(raw, dict) or raw.get("t") not in ITEM_KEYS:
            self.count("item")
            return None
        t = raw["t"]
        if kind == "beyond" and t not in BEYOND_ITEMS:
            self.count("item")
            return None
        d = self.drop_unknown(raw, COMMON | ITEM_KEYS[t])
        out = {"id": "", "t": t}
        for k in ("text", "head", "no", "of", "calc", "unit", "ref", "say", "alt"):
            if k in d and not (t == "table" and k == "head"):
                v = _str(d[k])
                if v:
                    out[k] = v
        if t == "eq":
            out["tex"] = _str(d.get("tex")).strip("$").strip()
            b = d.get("bubble")
            if isinstance(b, dict):
                b = self.drop_unknown(b, {"text", "at"})
                if _str(b.get("text")):
                    out["bubble"] = {"text": _str(b["text"], 300)}
                    if self.at(b.get("at")):
                        out["bubble"]["at"] = self.at(b["at"])
            elif _str(b):
                out["bubble"] = {"text": _str(b, 300)}
        if t == "list":
            out["items"] = [x for x in (_str(v) for v in (d.get("items") if isinstance(d.get("items"), list) else [])) if x][:30]
        if t == "table":
            row = lambda r: [_str(c, 1000) for c in r][:12] if isinstance(r, list) else []
            out["head"], out["rows"] = row(d.get("head")), [r for r in map(row, d.get("rows") if isinstance(d.get("rows"), list) else []) if any(r)][:40]
        if t in ("eq", "fig") and _int(d.get("page")) is not None:
            out["page"] = _int(d["page"])
        if t == "fig":
            src = d.get("src")
            if isinstance(src, str) and src.startswith("img:") and IMG_NAME.fullmatch(src[4:]) and ".." not in src:
                out["src"] = src
            elif src:
                self.count("src")
            if self.at(d.get("at")):
                out["at"] = self.at(d["at"])
            if self.cut(d.get("cut")):
                out["cut"] = self.cut(d["cut"])
        for k in FLAGS:
            if d.get(k) is True:
                out[k] = True
        if kind == "beyond":
            out.pop("answer", None)
        if kind in ("example", "check"):
            out.pop("extra", None)   # 문제 풀이는 원래 교과서에 없는 말 → '보충' 표시를 달지 않음(알리지 않음)
        full = {"text": "text", "label": "text", "card": "text", "eq": "tex", "list": "items", "table": "rows"}.get(t)
        if (full and not out.get(full) and not (t == "card" and out.get("head"))) or \
                (t == "fig" and not any(out.get(k) for k in ("src", "page", "ref", "say"))):
            self.count("empty")
            return None
        step = d.get("step", 0)
        out["step"] = step if isinstance(step, int) and not isinstance(step, bool) else 0
        out["id"] = self.new_id(d.get("id"), "i")
        if _str(d.get("id"), 40) not in ("", out["id"]):
            self.renamed[_str(d["id"], 40)] = out["id"]
        return out

    @staticmethod
    def at(v):
        """손으로 옮긴 자리 {x, y, w} (1920×1080 화면의 px)."""
        if not isinstance(v, dict):
            return None
        out = {k: round(v[k]) for k in ("x", "y", "w")
               if isinstance(v.get(k), (int, float)) and not isinstance(v.get(k), bool) and 0 <= v[k] <= 1920}
        return out if len(out) == 3 and out["w"] >= 20 else None

    @staticmethod
    def cut(v):
        """교과서에서 잘라 낸 자리 {book: 책 지문, name: 교과서 이름, p: PDF 의 쪽, box: [왼, 위, 오른, 아래] 0~1}. 앱만 적음."""
        if not isinstance(v, dict) or not re.fullmatch(r"[0-9a-f]{16}", str(v.get("book"))) or not _int(v.get("p")):
            return None
        b = v.get("box")
        if not (isinstance(b, list) and len(b) == 4 and all(isinstance(n, (int, float)) and not isinstance(n, bool) and 0 <= n <= 1 for n in b)
                and b[0] < b[2] and b[1] < b[3]):
            return None
        return {"book": v["book"], "name": _str(v.get("name"), 80), "p": _int(v["p"]), "box": [round(n, 4) for n in b]}

    @staticmethod
    def beyond(v):
        """교과서 밖 장의 출처. 출처가 없거나 믿을 곳이 아니면 None(그 장을 버림)."""
        v = v if isinstance(v, dict) else {}
        out = []
        for s in v.get("sources") if isinstance(v.get("sources"), list) else []:
            if not isinstance(s, dict) or not webcheck.trust(s.get("url")):
                return None
            day = lambda k: _str(s.get(k), 10) if re.fullmatch(r"\d{4}(-\d\d){1,2}", _str(s.get(k), 10)) else ""
            out.append({"org": _str(s.get("org"), 80), "title": _str(s.get("title"), 200), "date": day("date"), "date_from": _str(s.get("date_from"), 20),
                        "url": s["url"][:1000], "checked": day("checked"),
                        "quotes": [q for q in (_str(x, 400) for x in (s.get("quotes") if isinstance(s.get("quotes"), list) else [])) if q][:12]})
        if not out or len(out) > 3 or v.get("type") not in BEYOND_KINDS:
            return None
        got = {"type": v["type"], "page": _int(v.get("page")), "min": v["min"] if v.get("min") in MINUTES else None, "level": _str(v.get("level"), 10), "sources": out}
        return {**got, **{k: True for k in ("changed", "edited") if v.get(k) is True}}   # changed: 출처의 글이 바뀜, edited: 선생님이 글을 고침

    # ---- 한 장 ----
    def slide(self, raw):
        if not isinstance(raw, dict):
            self.count("item")
            return None
        d = self.drop_unknown(raw, SLIDE_KEYS)
        kind = d.get("kind")
        if kind not in KINDS:
            self.count("kind")
            kind = "explain"
        beyond = self.beyond(d.get("beyond")) if kind == "beyond" else None
        if kind == "beyond" and not beyond:
            self.count("beyond")
            return None
        out = {"id": self.new_id(d.get("id"), "s"), "kind": kind}
        if beyond:
            out["beyond"] = beyond
        for k, limit in (("sec", 200), ("eye", 200), ("title", 300), ("note", MAX_NOTE)):
            out[k] = _str(d.get(k), limit)
        cols, self.renamed = [], {}
        for col in d.get("cols") if isinstance(d.get("cols"), list) else []:
            if isinstance(col, dict):   # 단 하나를 [ ] 없이 적은 것
                col = [col]
            items = [x for x in (self.item(i, kind) for i in (col if isinstance(col, list) else [])[:MAX_ITEMS]) if x]
            if items:
                cols.append(items)
            else:
                self.count("col")
        if len(cols) > MAX_COLS:
            self.count("cols")
            cols[MAX_COLS - 1:] = [[x for col in cols[MAX_COLS - 1:] for x in col]]
        out["cols"] = cols
        if not cols and not out["title"]:
            self.count("slide")
            return None
        joined = self.n.get("join", 0)
        for col in cols:   # 접어 쓴 식 하나는 한 번에 나와야 함: 앞줄만 보이면 항이 빠진 틀린 식으로 읽힘
            at = None
            for i, x in enumerate(col):
                if x["t"] != "eq":
                    continue
                if at is not None and runs_on(col[at]["tex"], x["tex"]):
                    if x.get("of") or x.get("no"):
                        col[at].setdefault("of", x.get("of") or x["no"])
                    if col[at].get("of"):
                        x.setdefault("of", col[at]["of"])
                    if x["step"] != col[at]["step"]:
                        self.count("join")
                        for y in col[at + 1:i + 1]:
                            y["step"] = col[at]["step"]
                at = i
        steps = sorted({x["step"] for col in cols for x in col})
        order = {s: n for n, s in enumerate(steps)}
        if steps and steps != list(range(len(steps))) and joined == self.n.get("join", 0):
            self.count("step")
        for col in cols:
            for x in col:
                x["step"] = order[x["step"]]
        for g in groups(out):   # 번호 붙은 여러 줄 식: 줄마다 of 에 그 번호(이미 적혀 있으면 그대로)
            if len(g) > 1 and g[-1].get("no"):
                for x in g:
                    x.setdefault("of", g[-1]["no"])
        if d.get("design"):
            design = slideclean.keep(d["design"], out, self.symbols, self.renamed)
            if design:
                out["design"] = design
            else:
                self.count("design")
        return out

    def said(self):
        """선생님께 알릴 한 줄들 (고친 것·버린 것)."""
        words = {"col": "빈 단 {}개를 뺐어요", "item": "쓸 수 없는 항목 {}개를 뺐어요", "empty": "내용이 없는 항목 {}개를 뺐어요",
                 "slide": "빈 장 {}개를 뺐어요", "cols": "단이 셋을 넘는 장 {}개는 셋으로 모았어요", "id": "겹치거나 잘못된 번호 {}개를 새로 매겼어요",
                 "kind": "모르는 장 종류 {}개는 '설명'으로 두었어요", "step": "{}장의 누르는 차례를 0부터 다시 매겼어요",
                 "join": "두 줄로 나눈 식 {}개가 한 번에 나오게 맞췄어요", "beyond": "출처를 믿을 수 없는 교과서 밖 장 {}개를 뺐어요", "src": "쓸 수 없는 그림 주소 {}개를 비웠어요",
                 "design": "쓸 수 없는 디자인 {}개를 빼고 기본 모양으로 두었어요"}
        out = [t.format(self.n[k]) for k, t in words.items() if self.n.get(k)]
        if self.n.get("key"):
            out.append(f"모르는 칸 {self.n['key']}개를 버렸어요 ({', '.join(sorted(self.unknown)[:4])})")
        return out


def parse(raw):
    """바이트 → JSON. 왜 못 읽는지 쉬운 말로."""
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise SlideError("원고 파일의 글자를 읽지 못했어요. 원고.json 이 맞는지 확인해 주세요")
    if text.lstrip().startswith("<"):
        raise SlideError("화면 코드(HTML)로 된 슬라이드는 열 수 없어요. 원고 묶음(ZIP)이나 원고.json 을 넣어 주세요")
    try:
        return json.loads(text)
    except (json.JSONDecodeError, RecursionError):
        raise SlideError("원고 파일이 중간에 끊겼거나 모양이 달라서 읽지 못했어요")


def check(doc, avoid=(), key=""):
    """원고 → (다듬은 원고, 알릴 말 목록). 받을 수 없으면 SlideError. avoid: 새 번호로 쓰지 않을 것들, key: 새 번호 앞에 붙일 글."""
    if not isinstance(doc, dict) or not isinstance(doc.get("slides"), list):
        raise SlideError("슬라이드 원고가 아니에요. 장 목록(slides)이 없어요")
    if doc.get("v", VERSION) != VERSION:
        raise SlideError("이 앱보다 새로운 모양의 원고예요. 업무 데스크를 업데이트한 뒤 다시 열어 주세요")
    if len(doc["slides"]) > MAX_SLIDES:
        raise SlideError(f"한 차시에 {MAX_SLIDES}장까지 넣을 수 있어요")
    c = _Check(ids(doc["slides"]) | set(avoid), key)
    d = c.drop_unknown(doc, DECK_KEYS)
    out = {"v": VERSION, "title": _str(d.get("title"), 300)}
    if d.get("ai") is True:   # AI 가 쓴 장이 있음 → 화면이 '확인이 필요해요' 를 보임
        out["ai"] = True
    if d.get("look") in slideclean.LOOKS:   # 디자인의 색 분위기
        out["look"] = d["look"]
    lst = lambda k: d[k] if isinstance(d.get(k), list) else []
    out["rules"] = [x for x in (_str(r, 40) for r in lst("rules")) if x][:20]
    src = d.get("source") if isinstance(d.get("source"), dict) else {}
    pages = src.get("pages") if isinstance(src.get("pages"), list) else []
    out["source"] = {"pages": list(dict.fromkeys(p for p in map(_int, pages) if p is not None))[:500]}
    if re.fullmatch(r"[0-9a-f]{16}", str(src.get("book"))):   # 교과서 사본의 지문(desk/bookread.py)
        out["source"]["book"] = src["book"]
    elif _int(src.get("book")) is not None:
        out["source"]["book"] = _int(src["book"])
    units = {k: {"book": u["book"] if re.fullmatch(r"[0-9a-f]{16}", str(u.get("book"))) else None, "pages": ps}   # 묶음마다 쓴 쪽(desk/slidehome.py)
             for k, u in (src["units"].items() if isinstance(src.get("units"), dict) else ()) if re.fullmatch(r"(?:b[0-9a-f]{4})?p\d{1,5}", k) and isinstance(u, dict)
             and isinstance(u.get("pages"), list) and (ps := [p for p in map(_int, u["pages"]) if p is not None][:50])}
    if units:
        out["source"]["units"] = dict(list(units.items())[:300])
    if _str(src.get("area")):   # 이어진 평가(desk/slideplan.py)
        out["source"]["area"] = _str(src["area"], 200)
    std = [{"code": _str(s.get("code"), 30), "text": _str(s.get("text"), 400)} for s in (src.get("std") if isinstance(src.get("std"), list) else []) if isinstance(s, dict) and _str(s.get("code"))]
    if std:
        out["source"]["std"] = std[:20]
    out["symbols"] = [{"tex": _str(s.get("tex"), 200), "mean": _str(s.get("mean"), 300), "unit": _str(s.get("unit"), 60), "page": _int(s.get("page"))}
                      for s in lst("symbols") if isinstance(s, dict) and _str(s.get("tex"))][:300]
    out["skip"] = [{"page": _int(s.get("page")), "no": _str(s.get("no"), 40)} for s in lst("skip") if isinstance(s, dict)][:300]
    c.symbols = out["symbols"]
    out["slides"] = [s for s in map(c.slide, d["slides"]) if s]
    if not out["slides"]:
        raise SlideError("원고에 그릴 장이 하나도 없어요")
    return out, c.said()


def core(doc):
    """교과서 밖 장을 뺀 원고. AI 에게 원고를 보낼 때는 늘 이것(교과서 밖 내용이 문제·정답에 섞이지 않게)."""
    return {**doc, "slides": [s for s in doc["slides"] if s["kind"] != "beyond"]}


def plain(s):
    """디자인을 뺀 장. AI 에게 보낼 때와 글이 그대로인지 견줄 때."""
    return {k: v for k, v in s.items() if k != "design"}


def forget_checks(doc):
    for s in doc["slides"]:
        s.get("design", {}).pop("seen", None)
        for src in s.get("beyond", {}).get("sources", ()):
            src["checked"] = ""


# 답이 있어야 하는 물음: 물음표, 빈칸, ○×, '…해 보자'. 실험·조사·토의는 정해진 답이 없어 세지 않음
P_ASK = re.compile(r"\?|\(\s{2,}\)|○\s*[,/·]?\s*[×X]|\bO\s*[,/]\s*X\b|(?:보자|보세요|시오|하라)\s*[.!]?\s*$")
P_OPEN = re.compile(r"실험|조사|토의|토론|발표|설계|공유|만들어")


def unanswered(slide):
    """생각 열기·개념 확인 장에서 답이 화면에 나오지 않는 물음의 항목들. (실제 AI 원고: 물음 4개 가운데 답이 있는 것은 1개, 2026-12-24)"""
    if slide["kind"] not in ("ask", "check"):
        return []
    items = sorted((x for col in slide["cols"] for x in col), key=lambda x: x["step"])
    asks = [x for x in items if not x.get("answer") and x["t"] in ("text", "card", "list")
            and any(P_ASK.search(t) and not P_OPEN.search(t) for t in [x.get("text") or "", *(x.get("items") or [])])]
    answers = {x["step"] for x in items if x.get("answer")}
    if len(answers) >= len(asks):   # 물음을 다 보인 뒤 답을 모아 보이는 장
        return []
    ends = [x["step"] for x in asks[1:]] + [float("inf")]
    return [x for x, end in zip(asks, ends) if not any(x["step"] < a and (a < end or x["step"] == end) for a in answers)]


def _open_asks(doc):
    """{장 번호: 답 없는 물음 수}. 생각 열기의 물음을 뒤 장에 다시 적고 답했으면 답이 있는 것."""
    flat = lambda x: re.sub(r"[\W_]+", "", x.get("text") or "".join(x.get("items") or []))
    left = {s["id"]: unanswered(s) for s in doc["slides"]}
    done = {flat(x) for s in doc["slides"] if s["kind"] in ("ask", "check") and any(y.get("answer") for c in s["cols"] for y in c)
            for c in s["cols"] for x in c if not x.get("answer") and x not in left[s["id"]]} - {""}
    return {k: n for k, v in left.items() if (n := sum(not any(len(d) > 9 and (flat(x) in d or d in flat(x)) for d in done) for x in v))}


def _source_mark(b):
    """교과서 밖 장에서 볼 곳 한 줄. 없으면 ''."""
    days = [s["checked"] for s in b["sources"]]
    if b.get("changed"):
        return "출처의 글이 바뀌었어요. 출처를 열어 내용이 아직 맞는지 봐 주세요"
    if not all(days):
        return "출처를 확인한 날이 없어요. [다시 확인]을 눌러 주세요"
    return f"출처를 확인한 지 {FRESH_DAYS}일이 지났어요. [다시 확인]을 눌러 주세요" if min(days) < f"{date.today() - timedelta(FRESH_DAYS):%Y-%m-%d}" else ""


def images(doc):
    """원고가 쓰는 그림 이름들."""
    return {x["src"][4:] for s in doc["slides"] for col in s["cols"] for x in col if x.get("src")}


def _texts(x):
    yield from (x[k] for k in ("text", "say") if x.get(k))
    if isinstance(x.get("head"), str):
        yield x["head"]
    yield from x.get("items") or []
    if x["t"] == "table":
        yield from (c for r in [x["head"], *x["rows"]] for c in r)
    if x.get("bubble"):
        yield x["bubble"]["text"]


def marks(doc):
    """선생님이 볼 곳(고치지 않고 표시만): [{slide, item, text, bad?}]. bad 는 '고칠 곳'. 넘침·겹침은 화면이 그려 보고 잼."""
    out, seen = [], {}
    skip = [(x, re.compile(rf"(?:문제|연습|예제|탐구)\s*0?{re.escape(x['no'])}(?![\d.])|(?<!\d)0?{re.escape(x['no'])}번"))
            for x in doc.get("skip") or [] if x.get("no")]
    asks = _open_asks(doc) if doc.get("ai") else {}
    std = {s["code"]: s["text"] for s in (doc.get("source") or {}).get("std") or []}
    for s in doc["slides"]:
        add = lambda item, text: out.append({"slide": s["id"], "item": item, "text": text})
        if s.get("beyond") and (t := _source_mark(s["beyond"])):
            add("", t)
        for t, askable in slideclean.look(s):
            out.append({"slide": s["id"], "item": "", "text": t, **({"seen": True} if askable else {})})   # seen: [그림 맞아요] 를 누를 수 있는 것
        items = [x for col in s["cols"] for x in col]
        words = "\n".join([s.get("eye") or "", s["title"], s.get("note") or "", *(t for x in items for t in _texts(x))])
        for t in (s.get("eye") or "", s["title"], *(t for x in items for t in _texts(x))) if doc.get("ai") else ():
            for r in standards.read(t):   # 성취기준은 AI 가 짓지 않음: 보낸 것과 글자로 견줌
                if r["code"] not in std:
                    add("", f"보내지 않은 성취기준 번호가 있어요: [{r['code']}]")
                elif r["text"] and std[r["code"]] and standards.flat(r["text"]) != standards.flat(std[r["code"]]):
                    add("", f"성취기준 [{r['code']}] 의 문장이 평가계획서와 달라요")
        if n := asks.get(s["id"]):
            out.append({"slide": s["id"], "item": "", "bad": True, "text": f"답이 화면에 없는 질문이 {n}개 있어요. 답을 넣어 주세요. 정해진 답이 없는 질문이면 그대로 두어도 돼요"})
        for x, p in skip:
            if p.search(words):
                add("", f"빼기로 한 문제({x['page'] or '?'}쪽 {x['no']}번)와 같은 번호가 나와요. 그 문제인지 봐 주세요")
        concl = [x["step"] for x in items if x.get("hl")] if s["kind"] == "derive" else []
        for x in items:
            if s["kind"] in ("ask", "check") and x.get("answer") and not x["step"]:
                add(x["id"], "답이 누르기 전부터 보여요")
            for t in _texts(x):
                outside = "".join(re.split(r"\$[^$]*\$", t))
                if "$" in outside.replace("\\$", ""):
                    add(x["id"], "식을 여닫는 $ 의 짝이 안 맞아요")
                elif SUB.search(outside):
                    add(x["id"], f"식으로 감싸지 않은 기호가 있어요: {SUB.search(outside)[1]}")
            if x.get("no") and not x.get("again"):
                if x["no"] in seen and seen[x["no"]] != x["tex"]:
                    add(x["id"], f"식 번호 {x['no']} 이(가) 모양이 다른 식에 또 붙었어요")
                seen.setdefault(x["no"], x["tex"])
            if x["t"] == "card" and concl and x["step"] < min(concl):
                add(x["id"], "결론 식보다 먼저 나오는 카드예요. 답을 미리 말하는지 봐 주세요")
    return out
