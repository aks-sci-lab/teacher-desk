"""밖에서 만든 HTML 슬라이드(덱) 거르기: 적힌 태그·속성만 남겨 다시 씀 (전자칠판 슬라이드 '가', 2026-12-30).

- 거른 뒤에도 스크립트를 못 쓰는 틀(web/deck.html) 안에서만 보여 줌 → 여기서 놓친 것이 있어도 업무 자료에 닿지 않음.
- 발표자 메모(<aside>)는 정답이 든 글이라 장에서 떼어 따로 돌려줌. 버린 것은 이름을 모아 넣을 때 알림.
"""

import re
import time
from html import escape

from . import slidesvg
from .htmlscan import VOID, Scanner

HTML_TAGS = {"section", "div", "p", "span", "b", "i", "u", "s", "em", "strong", "small", "mark", "code", "sub", "sup", "br", "hr", "h1", "h2", "h3", "h4",
             "ul", "ol", "li", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "caption", "colgroup", "col", "figure", "figcaption", "blockquote", "img"}
SVG_TAGS = {t.lower() for t in slidesvg.TAGS} - {"use", "image", "style"}
LIMIT = 10   # 장 하나를 거르는 데 많아야 이만큼(초). 넘으면 htmlscan.TooMuch
ATTRS = {"class", "id", "style", "data-fragment-index", "alt", "aria-label", "aria-hidden", "role", "colspan", "rowspan", "xmlns"} | {a.lower() for a in slidesvg.ATTRS}
PIC = re.compile(r"img/([^/\\]{1,120})")
LOCAL = re.compile(r"url\(\s*(['\"]?)#[\w.:-]+\1\s*\)", re.I)
BAD_CSS = re.compile(r"url\s*\(|image-set|image\s*\(|src\s*\(|expression\s*\(|javascript:|behavior\s*:|-moz-binding", re.I)


def css(text, dropped=None):
    """모양 글: 바깥을 부르는 줄만 버림. 역빗금으로 숨긴 이름은 풀어 볼 수 없으므로 그 줄도 버림."""
    lost = [] if dropped is None else dropped
    text = re.sub(r"/\*.*?(\*/|$)", "", text, flags=re.S).replace("<", "")
    text, n = re.subn(r"@(?:import|charset|namespace)\b[^;{}]*(?:;|$)|@font-face\s*\{[^{}]*\}", "", text, flags=re.I)
    if n:
        lost.append("바깥 모양·글꼴")

    def line(m):
        if "\\" in m[0] or BAD_CSS.search(LOCAL.sub("", m[0])) or re.search(r"@import|@font-face", m[0], re.I):
            lost.append("바깥을 부르는 모양")
            return ""
        return m[0]
    return re.sub(r"[^;{}]+", line, text)


class _Slide(Scanner):
    def __init__(self):
        self.out, self.open, self.lost, self.pics, self.memo = [], [], [], [], []
        self.skip, self.aside = [], 0                       # 버리는 태그 안(태그 이름 쌓기), 메모 안
        self.head, self.brow, self.into = "", "", None      # 첫 제목 글, 제목 위 작은 글

    def handle_starttag(self, tag, attrs):
        if self.aside:
            self.aside += tag == "aside"
            if tag in ("p", "li", "br", "div"):
                self.memo.append("\n")
            return
        if self.skip:
            if tag not in VOID:
                self.skip.append(tag)
            return
        if tag == "aside":
            self.aside = 1
            return
        svg = "svg" in self.open
        if tag not in (SVG_TAGS if svg else HTML_TAGS | {"svg"}):
            self.lost.append(tag)
            if tag not in VOID:
                self.skip.append(tag)
            return
        keep = [(k, v) for k, v in ((k, self._attr(tag, k, v or "")) for k, v in attrs) if v is not None]
        self.out.append(f"<{tag}{''.join(f' {k}={chr(34)}{escape(v)}{chr(34)}' for k, v in keep)}>")
        if tag not in VOID:
            self.open.append(tag)
        if self.into is None and tag in ("h1", "h2") and not self.head:
            self.into = ("head", len(self.open))
        elif self.into is None and not self.brow and "eyebrow" in dict(keep).get("class", "").split():
            self.into = ("brow", len(self.open))

    def _attr(self, tag, k, v):
        if tag == "img" and k == "src":
            m = PIC.fullmatch(v)
            if not m:
                self.lost.append("묶음 밖 그림")
                return None
            self.pics.append(m[1])
            return v
        if k not in ATTRS:
            self.lost.append(k)
            return None
        if k == "style":
            return css(v, self.lost)
        if BAD_CSS.search(LOCAL.sub("", v)) and k not in ("alt", "aria-label"):
            self.lost.append(k)
            return None
        return v

    def handle_endtag(self, tag):
        if self.aside:
            self.aside -= tag == "aside"
            return
        if self.skip:
            if tag in self.skip:
                while self.skip.pop() != tag:
                    pass
            return
        if tag in self.open:
            while True:
                t = self.open.pop()
                self.out.append(f"</{t}>")
                if t == tag:
                    break
            if self.into and len(self.open) < self.into[1]:
                self.into = None

    def handle_data(self, data):
        if self.aside:
            self.memo.append(data)
        elif not self.skip:
            self.out.append(escape(data, quote=False))
            if self.into:
                setattr(self, self.into[0], getattr(self, self.into[0]) + data)


def _line(s):
    return re.sub(r"\s+", " ", s).strip()


def slide(html):
    """장 하나 → {html, notes, title, brow, pics, lost}. html 안 그림은 src="img/이름" 그대로(틀에 넣을 때 바꿈)."""
    p = _Slide()
    p.feed(html, until=time.monotonic() + LIMIT)
    out = "".join(p.out).strip() + "".join(f"</{t}>" for t in reversed(p.open))
    if not out.startswith("<section"):
        out = f"<section>{out}</section>"
    return {"html": out, "notes": "\n".join(filter(None, map(_line, "".join(p.memo).split("\n")))), "title": _line(p.head)[:120], "brow": _line(p.brow)[:120],
            "pics": p.pics, "lost": p.lost}
