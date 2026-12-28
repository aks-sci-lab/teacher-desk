"""슬라이드 디자인 조각 거르기 (디자인 입히기 PR 2가, 2026-12-28): 정해 둔 태그·속성·모양만 남기고 새로 씀. 자바스크립트·바깥 주소가 들어갈 자리가 없음.

디자인 조각은 장 하나의 자리·크기·색·그림만 정함. 글과 식은 원고의 것이고, 조각에는 자리표 <x-i id="항목"/> 만 있음.
- 그릴 수 있는 도형은 TAGS 한 곳에만 적음. 화면이 그리고 파워포인트로 옮기는 것(scene.js·pptxout.py)도 이것과 같아야 함.
- clean: AI 가 쓴 것 받기. 하나라도 잘못되면 Reject — 까닭을 AI 에게 그대로 돌려줌(말없이 지우면 글이 화면에서 사라짐).
- keep: 이미 원고에 든 것 다시 보기(원고를 저장할 때마다). 위험하면 버리고, 원고와 어긋나면 둔 채 off → 그 장은 지금 틀로 보임.
- 누르는 차례(data-step)는 숫자 대신 그 차례의 항목 번호(data-with)로 적어 둠: 항목의 차례를 바꾸면 딸린 그림도 따라감.
"""
import hashlib
import json
import re
import xml.etree.ElementTree as ET
from html import escape

from .svgpath import segments

LOOKS = ("lesson", "paper", "warm")   # 색 분위기. 색은 화면(web/js/slides/)에
MAX, LABEL = 60000, 24                # 조각의 글자 수, 그림에 붙이는 이름표의 글자 수
CLASSES = set("abs col row title huge big head key body small eq eqbig soft main point white panel panel2 tint w7".split())
P_ID = r"[A-Za-z0-9_-]{1,40}"         # lessonslides.P_ID 와 같은 글자
NUM = r"-?\d{1,4}(?:\.\d{1,3})?"
PX, VALUE = NUM + "px", r"\d{1,6}(?:\.\d{1,4})?"
COLOR = r"var\(--(?:bg|panel|ink|soft|line|main|main2|main3|point|point2)\)"
STYLE = {**dict.fromkeys("left top width height gap font-size border-radius margin-top".split(), PX), "padding": rf"{PX}(?: {PX}){{0,3}}",
         "text-align": "left|center|right", "justify-content": "space-between|center|flex-start|flex-end", "align-items": "center|flex-start|flex-end|baseline",
         "flex": r"\d", "background": COLOR, "color": COLOR}
STEP = {"data-step": r"\d{1,2}", "data-with": P_ID}
LOOK = {**STEP, "fill": COLOR + "|none", "stroke": COLOR + "|none", "stroke-width": NUM, "stroke-dasharray": r"[\d .,]{1,40}", "stroke-linecap": "round|butt",
        "stroke-linejoin": "round|miter", "transform": r"(?:(?:translate|rotate|scale)\([-\d., ]{1,40}\) ?){1,3}"}


def _nums(names):
    return dict.fromkeys(names.split(), NUM)


SHAPES = {
    "g": LOOK, "path": {**LOOK, "d": r"[MLHVCSQTAZmlhvcsqtaz\d ,.\-eE+]{1,4000}"}, "rect": {**LOOK, **_nums("x y width height rx")},
    "circle": {**LOOK, **_nums("cx cy r")}, "ellipse": {**LOOK, **_nums("cx cy rx ry")}, "line": {**LOOK, **_nums("x1 y1 x2 y2")},
}
TAGS = {
    "div": STEP, "p": STEP, "x-m": STEP,
    "x-i": {**STEP, "id": P_ID, "part": "head|text", "n": r"\d{1,2}", "r": r"\d{1,2}|head", "c": r"\d{1,2}"},   # 차례는 원고 것을 쓰므로 적힌 data-step 은 버림
    "x-bar": {**STEP, "kind": "bar|arrow|cells", "v": VALUE, "from": VALUE, "max": VALUE, "dir": "up|right", "cell": r"\d{2,3}", "color": "main|main3|point|point2|soft|ink"},
    "svg": {**STEP, **_nums("width height"), "viewBox": r"[-\d. ]{5,40}"}, **SHAPES,
}
HOLDS = {"r": set(TAGS) - set(SHAPES), "div": set(TAGS) - set(SHAPES), "svg": set(SHAPES), "g": set(SHAPES)}   # 안에 무엇이 들어갈 수 있는지. 나머지는 빈 태그
WORDS = ("text", "tspan", "table", "ul", "ol", "li", "span", "img", "image", "h1", "h2", "h3")   # AI 가 글·그림을 직접 넣으려 한 것 → 지우지 않고 돌려보냄


class Reject(ValueError):
    pass


def _items(slide):
    return [x for col in slide["cols"] for x in col]


def _texts(slide):
    """이 장의 글들(식이 든 칸은 빼고)."""
    out = [slide.get("title", ""), slide.get("eye", "")]
    for x in _items(slide):
        head = x.get("head")
        out += [x.get("text", ""), x.get("say", ""), (x.get("bubble") or {}).get("text", ""), *(head if isinstance(head, list) else [head or ""]),
                *x.get("items", []), *(c for r in x.get("rows", []) for c in r)]
    return [t for t in out if t]


def _tight(tex):
    return re.sub(r"\\[,;:! ]|\s|(?<=[^\\])~", "", tex.replace("\\dfrac", "\\frac").replace("\\tfrac", "\\frac"))


def known_math(slide, symbols=()):
    """그림 속에 써도 되는 식: 이 장의 식과 그 '=' 양쪽, 글 속 식, 기호표. 앱이 점검하지 않은 새 식이 화면에 나오지 않게."""
    out = [s["tex"] for s in symbols]
    for tex in [x["tex"] for x in _items(slide) if x["t"] == "eq"] + re.findall(r"\$([^$]+)\$", "\n".join(_texts(slide))):
        out += [tex, *tex.split("=")]
    return {_tight(t) for t in out if _tight(t)}


def numbers(slide):
    """이 장의 글·식에 나오는 수들(나온 차례대로)."""
    return re.findall(r"\d+(?:\.\d+)?", " ".join(_texts(slide) + [f"{x.get('tex', '')} {x.get('unit', '')}" for x in _items(slide)]))


def spots(slide):
    """원고의 글자리 {자리: 꼭 있어야 하는지}. 항목 전체는 '번호', 나눠 놓은 것은 '번호/part'·'번호/n'·'번호/줄/칸'."""
    out = {k: k == "title" for k in ("title", "eye") if slide.get(k) or k == "eye" and slide.get("sec")}
    for x in _items(slide):
        i = x["id"]
        parts = {"card": [f"{i}/{k}" for k in ("head", "text") if x.get(k)], "list": [f"{i}/{n}" for n in range(len(x.get("items", [])))],
                 "table": [f"{i}/{r}/{c}" for r, row in enumerate(x.get("rows", [])) for c, t in enumerate(row) if t]}.get(x["t"])
        out[i] = not parts
        out.update(dict.fromkeys(parts or (), True))
        if x["t"] == "table":
            out.update({f"{i}/head/{c}": False for c, t in enumerate(x["head"]) if t})
    return out


def _spot(a):
    return "/".join([a.get("id", ""), *(a[k] for k in ("part", "n", "r", "c") if k in a)])


def lacks(slide, have):
    """놓은 자리들(have)에 없는 글자리."""
    return [k for k, must in spots(slide).items() if must and k not in have and k.split("/")[0] not in have]


def _parse(src):
    if len(src) > MAX or "<!" in src or "<?" in src:
        raise Reject("쓸 수 없는 글이에요. 정해 준 태그만 쓰세요")
    try:
        return ET.fromstring(f"<r>{src}</r>")
    except (ET.ParseError, ValueError) as e:
        raise Reject(f"태그가 짝이 안 맞아요({e}). 모든 태그를 닫으세요") from None
    except RecursionError:
        raise Reject("묶음을 너무 여러 겹으로 썼어요") from None


class _Clean:
    """wrong: 받을 수 없는 것, miss: 이 장의 원고와 어긋난 것, told: 지운 것(알리기만)."""

    def __init__(self, slide, symbols):
        self.slide, self.wrong, self.miss, self.told, self.have = slide, [], [], [], []
        self.math, self.known = known_math(slide, symbols), {float(n) for n in numbers(slide)} | {0.0, 1.0}
        self.steps = {}
        for x in _items(slide):
            self.steps.setdefault(x["step"], x["id"])
        self.ids = set(self.steps.values()) | {x["id"] for x in _items(slide)}

    def style(self, v):
        ok = []
        for part in v.split(";"):
            k, _, w = (s.strip() for s in part.partition(":"))
            if k in STYLE and re.fullmatch(STYLE[k], w):
                ok.append(f"{k}:{w}")
            elif k and k != "position":
                self.told.append(f"뺀 모양 {k}:{w}"[:60])
        return ";".join(ok)

    def attrs(self, tag, a):
        out = {}
        for k, v in a.items():
            v = " ".join(v.split())
            if k == "class":
                v = " ".join(c for c in v.split() if c in CLASSES)
            elif k == "style":
                v = self.style(v)
            elif not (k in TAGS[tag] and re.fullmatch(TAGS[tag][k], v)):
                (self.wrong if tag in ("x-i", "x-bar") else self.told).append(f"<{tag}> 의 {k}={v[:30]} 은(는) 쓸 수 없어요")
                continue
            if v:
                out[k] = v
        step = out.pop("data-step", None)
        if tag == "x-i":
            out.pop("data-with", None)
        elif step and int(step) and self.steps:   # 없는 차례는 마지막 차례로: 일찍 보이는 것보다 늦게 보이는 것이 안전
            out["data-with"] = self.steps.get(int(step)) or self.steps[max(self.steps)]
        if out.get("data-with", "") not in self.ids | {""}:
            self.miss.append(f"그림이 따라갈 항목 {out['data-with']} 이(가) 원고에 없어요")
        return out

    def go(self, n, up):
        tag, a = n.tag, dict(n.attrib)
        if tag in ("polygon", "polyline"):   # 같은 모양의 선으로 바꿔 받음
            p = re.findall(NUM, a.pop("points", ""))
            a["d"] = "M" + "L".join(f"{x} {y}" for x, y in zip(p[::2], p[1::2])) + ("Z" if tag == "polygon" else "")
            tag = "path"
        if tag not in TAGS:
            (self.wrong if tag in WORDS else self.told).append(f"<{str(tag)[:20]}> 는 쓸 수 없어요" + (". 글은 x-i 나 p 로 놓으세요" if tag in WORDS else ""))
            return ""
        if tag not in HOLDS.get(up, ()):
            self.wrong.append(f"<{tag}> 가 놓일 수 없는 자리에 있어요")
            return ""
        a = self.attrs(tag, a)
        getattr(self, "see_" + tag.replace("-", "_"), lambda a: None)(a)
        text = " ".join((n.text or "").split())
        if tag == "x-m":
            text = text.strip("$").strip()
            if _tight(text) not in self.math:
                self.miss.append(f"그림 속 식 {text[:30]} 은 이 장의 원고에 없어요. 원고에 있는 식만 쓰세요")
        elif tag == "p":
            if len(text) > LABEL:
                self.wrong.append(f"이름표 '{text[:12]}…' 가 {LABEL}자를 넘어요. 짧게 줄이거나 빼세요")
        else:
            loose = " ".join([text, *((c.tail or "").strip() for c in n)]).strip()
            if loose:
                self.told.append(f"태그 밖의 글 '{loose[:12]}' 을 뺐어요")
            text = ""
        return f"<{tag}{''.join(f' {k}={chr(34)}{escape(v)}{chr(34)}' for k, v in a.items())}>{escape(text)}{''.join(self.go(c, tag) for c in n)}</{tag}>"

    def see_x_i(self, a):
        k = _spot(a)
        if k not in spots(self.slide):
            self.miss.append(f"자리표 {k or '(번호 없음)'} 는 원고에 없어요")
        elif k in self.have or any(k.startswith(f"{h}/") or h.startswith(f"{k}/") for h in self.have):
            self.wrong.append(f"자리표 {k} 를 두 번 놓았어요. 한 번만 놓으세요")
        self.have.append(k)

    def see_path(self, a):
        try:
            segments(a.get("d", ""))
        except ValueError as e:
            self.wrong.append(f"path 를 읽지 못했어요({e})")

    def see_x_bar(self, a):
        if not {"kind", "v"} <= set(a) or not re.search(r"(?:^|;)width:", a.get("style", "")) or not re.search(r"(?:^|;)height:", a.get("style", "")):
            self.wrong.append("x-bar 에는 kind·v 와 style 의 width·height 가 있어야 해요")
        elif a["kind"] != "cells" and float(a.get("max", 1)) < float(a["v"]) + float(a.get("from", 0)):
            self.wrong.append(f"x-bar 의 max 가 v={a['v']} 보다 작아요. 견주는 값 가운데 가장 큰 것으로 적으세요")
        elif a["kind"] == "cells" and not (float(a["v"]).is_integer() and 1 <= float(a["v"]) <= 100):
            self.wrong.append("x-bar 의 cells 는 1~100 의 정수만 돼요")


def _run(src, slide, symbols):
    c, root = _Clean(slide, symbols), _parse(src)
    try:
        body = "".join(c.go(n, "r") for n in root)
    except RecursionError:
        raise Reject("묶음을 너무 여러 겹으로 썼어요") from None
    if gone := lacks(slide, c.have):
        c.miss.append(f"원고의 글자리 {', '.join(gone[:8])} 이(가) 빠졌어요. 모두 놓으세요")
    return body, c


def clean(src, slide, symbols=()):
    """AI 의 답 → (거른 조각, 알릴 것들). 못 쓰면 Reject."""
    src = str(src or "")
    if m := re.search(r"```(?:html|xml|svg)?\s*(.*?)```", src, re.S):   # 답을 코드 상자에 담아 온 것
        src = m[1]
    src = re.sub(r"<!--.*?-->", "", src, flags=re.S).strip()
    src = re.sub(r"<br\s*/?>", " ", src).replace("&nbsp;", " ").replace("&middot;", "·")
    src = re.sub(r"&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)", "&amp;", src)
    body, c = _run(src, slide, symbols)
    if c.wrong or c.miss:
        raise Reject(" / ".join(dict.fromkeys(c.wrong + c.miss)))
    return body, list(dict.fromkeys(c.told))


def keep(design, slide, symbols=(), renamed=None):
    """원고에 든 디자인 칸 → {html, seen?, off?}. 쓸 수 없으면 None. renamed: 이 장에서 번호가 바뀐 항목 {옛것: 새것}."""
    if not isinstance(design, dict) or not isinstance(design.get("html"), str) or slide["kind"] == "beyond":   # 교과서 밖 장은 출처 줄이 늘 보여야 함
        return None
    html = design["html"]
    if renamed:
        html = re.sub(r'(<x-i [^>]*?\bid=|\bdata-with=)"([^"]*)"', lambda m: f'{m[1]}"{renamed.get(m[2], m[2])}"', html)
    try:
        body, c = _run(html, slide, symbols)
    except Reject:
        return None
    if c.wrong or not body:
        return None
    seen = design.get("seen")
    return {"html": body, **({"seen": seen} if isinstance(seen, str) and re.fullmatch(r"[0-9a-f]{12}", seen) else {}), **({"off": True} if c.miss else {})}


def early(html, slide):
    """누르기가 있는 장에서 차례를 달지 않아 처음부터 보이는 그림·이름표들(잘못일 수도 아닐 수도 있어 AI 에게 한 번 살피게만 함)."""
    if slide["kind"] == "cover" or not any(x["step"] for x in _items(slide)):
        return []
    out = []

    def go(n, tied):
        tied = tied or "data-with" in n.attrib
        if tied or n.tag == "x-i":
            return
        place = ", ".join(f"{k}:{v}" for k, v in re.findall(r"(left|top):([^;]+)", n.get("style", "")))
        if n.tag == "svg":
            shapes = [(q, any("data-with" in g.attrib for g in (q, *up))) for q, up in _shapes(n)]
            loose = sum(not ok for _, ok in shapes)
            if loose:
                out.append(f"svg({place}) 의 도형 {len(shapes)}개 가운데 {loose}개")
        elif n.tag in ("p", "x-m"):
            out.append(f"이름표 '{n.text or ''}'")
        elif n.tag == "x-bar":
            out.append(f"x-bar({place}, v={n.get('v')})")
        else:
            for c in n:
                go(c, tied)
    go(_parse(html), False)
    return out


def _shapes(n, up=()):
    for c in n:
        if c.tag == "g":
            yield from _shapes(c, (*up, c))
        else:
            yield c, up


def mark(slide):
    """'그림을 확인했음' 의 지문: 그림과 이 장의 수가 그대로인 동안만 맞음."""
    html = re.sub(r'\b(id|data-with)="[^"]*"', "", slide["design"]["html"])   # 항목 번호는 복제하면 바뀌므로 뺌
    return hashlib.sha1(json.dumps([html, numbers(slide)]).encode()).hexdigest()[:12]


def look(slide):
    """디자인을 입힌 장에서 선생님이 볼 곳 [(글, 확인했다고 누를 수 있는지)]. 지금 틀로 보이는 장은 볼 것이 없음."""
    d = slide.get("design")
    if not d or d.get("off"):
        return []
    out, html = [], d["html"]
    if re.search(r"<(?:svg|x-bar)\b", html) and d.get("seen") != mark(slide):
        out.append(("그림을 확인한 뒤에 숫자나 그림이 바뀌었어요. 그림이 아직 맞는지 봐 주세요" if d.get("seen") else "AI 가 그린 그림이 있어요. 내용과 맞는지 봐 주세요", True))
        known = {float(n) for n in numbers(slide)} | {0.0, 1.0}
        odd = [v for v in re.findall(r'<x-bar [^>]*?\bv="([\d.]+)"', html) if float(v) not in known]
        if odd:
            out.append((f"그림의 크기로 쓴 값 {', '.join(dict.fromkeys(odd))} 이(가) 이 장의 글에 없어요", False))
    have = {_spot(dict(re.findall(r'(\w+)="([^"]*)"', t))) for t in re.findall(r"<x-i ([^>]*)>", html)}
    for x in _items(slide):
        if x["t"] == "table" and x["id"] not in have and [c for c, t in enumerate(x["head"]) if t and f"{x['id']}/head/{c}" not in have]:
            out.append(("표의 머리글이 화면에 다 나오지 않아요", False))
    return out
