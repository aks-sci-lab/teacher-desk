"""식(화면의 MathJax 가 만든 MathML) → 파워포인트 '수식'(OMML), 또는 읽을 수 있는 한 줄 글자. 파이썬 기본 도구만 씀.

- convert(mml) : 파워포인트에서 두 번 눌러 고칠 수 있는 식. 모르는 꼬리표가 있으면 그 이름을 같이 돌려줌
- readable(mml): 발표자 메모와, 식을 못 읽는 프로그램에서 식 자리에 보일 글
"""

import xml.etree.ElementTree as ET
from html import escape

NARY = "∑∫∮∬∭∏⋃⋂"
STOP = ("=", "≈", "<", ">", "≤", "≥", "→", "⇒", ",", "≠", "∝")   # 합·적분이 여기서 끝남
ACCENT = {"^": "\u0302", "ˆ": "\u0302", "~": "\u0303", "˜": "\u0303", "¯": "\u0305", "‾": "\u0305", "―": "\u0305", "→": "\u20d7", "⃗": "\u20d7", ".": "\u0307", "˙": "\u0307", "¨": "\u0308"}
HIDDEN = dict.fromkeys(map(ord, "\u2061\u2062\u2063\u2064"))   # 곱셈·함수 적용처럼 안 보이는 글자
SCRIPTS = {"msup": ("sSup", ("e", "sup")), "msub": ("sSub", ("e", "sub")), "msubsup": ("sSubSup", ("e", "sub", "sup"))}


def _root(mml):
    if "<!" in mml:   # MathJax 는 쓰지 않는 꼴(DOCTYPE·ENTITY)
        raise ValueError("식의 모양이 잘못되었습니다")
    return ET.fromstring(mml.replace('xmlns="http://www.w3.org/1998/Math/MathML"', "").replace("&nbsp;", "\u00a0"))


def _text(n):
    return "".join(n.itertext()).translate(HIDDEN)


def _bare(n):
    while n.tag in ("mrow", "mstyle") and len(n) == 1:
        n = n[0]
    return n


class _Omml:
    def __init__(self, sz, color, bold=False):
        self.sz, self.color, self.bold, self.unknown = sz, color, bold, set()

    # ---- 글자 ----
    def look(self, plain):
        return (f'<a:rPr lang="en-US" altLang="ko-KR" sz="{self.sz}" b="{int(self.bold)}" i="{0 if plain else 1}"><a:solidFill><a:srgbClr val="{self.color}"/></a:solidFill>'
                '<a:latin typeface="Cambria Math"/><a:ea typeface="Malgun Gothic"/></a:rPr>')

    def run(self, text, plain=False, words=False):
        """plain: 바로 선 글자(숫자·기호·함수 이름), words: 식이 아닌 보통 글."""
        if not text:
            return ""
        style = "<m:nor/>" if words else f'<m:sty m:val="{("b" if plain else "bi") if self.bold else "p"}"/>' if plain or self.bold else ""
        return f'<m:r>{f"<m:rPr>{style}</m:rPr>" if style else ""}{self.look(plain or words)}<m:t xml:space="preserve">{escape(text)}</m:t></m:r>'

    def ctrl(self):
        return f"<m:ctrlPr>{self.look(False)}</m:ctrlPr>"

    # ---- 짜임 ----
    def kids(self, n):
        return self.seq(list(n))

    def arg(self, n, tag):
        return f"<m:{tag}>{self.node(n)}</m:{tag}>"

    @staticmethod
    def big(n):
        """합·적분 기호면 그 글자."""
        n = _bare(n)
        sign = _text(n).strip()
        return sign if n.tag == "mo" and sign and sign in NARY else ""

    def seq(self, nodes):
        out, i = "", 0
        while i < len(nodes):
            n = nodes[i]
            sign = self.big(n[0] if n.tag in ("munderover", "msubsup", "munder", "msub", "mover", "msup") and len(n) else n)
            if not sign:
                out += self.node(n)
                i += 1
                continue
            j = i + 1   # 합·적분은 뒤따르는 것까지 하나로
            while j < len(nodes) and not (nodes[j].tag == "mo" and _text(nodes[j]) in STOP):
                j += 1
            out += self.nary(n, sign, nodes[i + 1:j])
            i = j
        return out

    def nary(self, n, sign, body):
        low = n[1] if n.tag in ("munderover", "msubsup", "munder", "msub") else None
        high = n[2] if n.tag in ("munderover", "msubsup") else n[1] if n.tag in ("mover", "msup") else None
        where = "undOvr" if n.tag.startswith("mund") or n.tag == "mover" else "subSup"
        hide = ('<m:subHide m:val="1"/>' if low is None else "") + ('<m:supHide m:val="1"/>' if high is None else "")
        return (f'<m:nary><m:naryPr><m:chr m:val="{sign}"/><m:limLoc m:val="{where}"/>{hide}{self.ctrl()}</m:naryPr>'
                f'<m:sub>{"" if low is None else self.node(low)}</m:sub><m:sup>{"" if high is None else self.node(high)}</m:sup><m:e>{self.seq(body)}</m:e></m:nary>')

    def limit(self, kind, base, n):
        return f"<m:{kind}><m:{kind}Pr>{self.ctrl()}</m:{kind}Pr><m:e>{base}</m:e>{self.arg(n, 'lim')}</m:{kind}>"

    def row(self, n):
        a, b = (n[0], n[-1]) if len(n) >= 2 else (None, None)
        if a is None or a.get("data-mjx-texclass") != "OPEN" or b.get("data-mjx-texclass") != "CLOSE":
            return self.kids(n)
        return f'<m:d><m:dPr><m:begChr m:val="{escape(_text(a))}"/><m:endChr m:val="{escape(_text(b))}"/>{self.ctrl()}</m:dPr><m:e>{self.seq(list(n)[1:-1])}</m:e></m:d>'

    def letter(self, n):
        text, kind = _text(n), n.get("mathvariant", "")
        if kind.startswith("bold"):
            return _Omml(self.sz, self.color, True).run(text, "italic" not in kind)
        return self.run(text, kind == "normal" or len(text) > 1)

    def space(self, n):
        try:
            em = float(n.get("width", "0em").replace("em", ""))
        except ValueError:
            em = 0
        return self.run("\u2003" if em >= .9 else "\u2009" if em > .05 else "", True)

    def over(self, n):
        mark = _text(n[1]).strip()
        if mark in ACCENT:
            return f'<m:acc><m:accPr><m:chr m:val="{ACCENT[mark]}"/>{self.ctrl()}</m:accPr>{self.arg(n[0], "e")}</m:acc>'
        if mark == "⏞":
            return f'<m:groupChr><m:groupChrPr><m:chr m:val="⏞"/><m:pos m:val="top"/><m:vertJc m:val="bot"/>{self.ctrl()}</m:groupChrPr>{self.arg(n[0], "e")}</m:groupChr>'
        return self.limit("limUpp", self.node(n[0]), n[1])

    def under(self, n):
        if _text(n[1]).strip() == "⏟":
            return f'<m:groupChr><m:groupChrPr>{self.ctrl()}</m:groupChrPr>{self.arg(n[0], "e")}</m:groupChr>'
        return self.limit("limLow", self.node(n[0]), n[1])

    def table(self, n):
        rows = [list(r) for r in n]
        wide = max(map(len, rows), default=0)
        cells = "".join("<m:mr>" + "".join(f"<m:e>{self.kids(c)}</m:e>" for c in r) + "<m:e/>" * (wide - len(r)) + "</m:mr>" for r in rows)
        return f'<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="{wide}"/><m:mcJc m:val="center"/></m:mcPr></m:mc></m:mcs>{self.ctrl()}</m:mPr>{cells}</m:m>'

    def enclose(self, n):
        kind = n.get("notation", "")
        hide = "" if "box" in kind else "".join(f'<m:hide{side} m:val="1"/>' for side in ("Top", "Bot", "Left", "Right"))
        strike = ('<m:strikeBLTR m:val="1"/>' if "updiagonalstrike" in kind else "") + ('<m:strikeTLBR m:val="1"/>' if "downdiagonalstrike" in kind else "")
        return f"<m:borderBox><m:borderBoxPr>{hide}{strike}{self.ctrl()}</m:borderBoxPr><m:e>{self.kids(n)}</m:e></m:borderBox>"

    def node(self, n):
        t = n.tag
        if t in ("math", "mstyle", "mpadded", "semantics", "merror"):
            return self.kids(n)
        if t == "mrow":
            return self.row(n)
        if t == "mi":
            return self.letter(n)
        if t in ("mn", "mo"):
            return self.run(_text(n), True)
        if t == "mtext":
            return self.run(_text(n), words=True)
        if t == "mspace":
            return self.space(n)
        if t == "mfrac":
            bar = '<m:type m:val="noBar"/>' if n.get("linethickness") in ("0", "0px", "0em") else ""
            return f'<m:f><m:fPr>{bar}{self.ctrl()}</m:fPr>{self.arg(n[0], "num")}{self.arg(n[1], "den")}</m:f>'
        if t in SCRIPTS:
            kind, tags = SCRIPTS[t]
            return f"<m:{kind}><m:{kind}Pr>{self.ctrl()}</m:{kind}Pr>{''.join(self.arg(c, g) for c, g in zip(n, tags))}</m:{kind}>"
        if t == "msqrt":
            return f'<m:rad><m:radPr><m:degHide m:val="1"/>{self.ctrl()}</m:radPr><m:deg/><m:e>{self.kids(n)}</m:e></m:rad>'
        if t == "mroot":
            return f'<m:rad><m:radPr>{self.ctrl()}</m:radPr>{self.arg(n[1], "deg")}{self.arg(n[0], "e")}</m:rad>'
        if t == "mover":
            return self.over(n)
        if t == "munder":
            return self.under(n)
        if t == "munderover":
            return self.limit("limLow", self.limit("limUpp", self.node(n[0]), n[2]), n[1])
        if t == "mtable":
            return self.table(n)
        if t == "menclose":
            return self.enclose(n)
        if t == "mphantom":
            return f'<m:phant><m:phantPr><m:show m:val="0"/>{self.ctrl()}</m:phantPr><m:e>{self.kids(n)}</m:e></m:phant>'
        if t in ("mprescripts", "none"):
            return ""
        self.unknown.add(t)
        return self.kids(n)


def convert(mml, sz=2400, color="14213D", bold=False):
    """→ (OMML 글, 모르는 꼬리표들)."""
    o = _Omml(sz, color, bold)
    return o.node(_root(mml)), o.unknown


# ---------------------------------------------------------------- 읽을 수 있는 글자로
UP = dict(zip("0123456789+-−=()ni", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ⁿⁱ"))
DOWN = dict(zip("0123456789+-−=()aehijklmnoprstuvx", "₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ"))


def _small(text, table, mark):
    if text in ("′", "″", "'"):
        return text
    return "".join(table[c] for c in text) if text and all(c in table for c in text) else f"{mark}({text})" if len(text) > 1 else mark + text


def _go(n):
    kids = [_go(c) for c in n]
    t = n.tag
    if t == "mfrac":
        a, b = (f"({k})" if len(k) > 1 and not k.isalnum() else k for k in kids)
        return f"{a}/{b}"
    if t in ("msup", "msub", "msubsup", "munder", "mover", "munderover"):
        if t == "mover" and kids[1] in "→⃗^ˆ¯‾―~˙¨.":
            return kids[0]
        down = kids[1] if t in ("msub", "msubsup", "munder", "munderover") else ""
        up = kids[-1] if t in ("msup", "msubsup", "mover", "munderover") else ""
        return kids[0] + (_small(down, DOWN, "_") if down else "") + (_small(up, UP, "^") if up else "")
    if t == "msqrt":
        body = "".join(kids)
        return f"√({body})" if len(body) > 1 else f"√{body}"
    if t == "mroot":
        return f"{_small(kids[1], UP, '^')}√({kids[0]})"
    if t == "mtr":
        return ", ".join(kids)
    if t == "mtable":
        return "; ".join(kids)
    if t == "mspace":
        return " "
    own = " " if t == "mtext" and not (n.text or "x").strip() else (n.text or "").strip().translate(HIDDEN)   # \\ 로 띄운 자리
    if t == "mo" and own in "=<>≤≥≈+−-×→⇒∝≠" and own:
        own = f" {own} "
    for i, c in enumerate(n):   # 1/2kx² 로 읽히지 않게, 뒤에 글자가 이어지는 분수는 묶음
        after = "".join(kids[i + 1:]).strip()[:1]
        if _bare(c).tag == "mfrac" and after and (after.isalnum() or after in "(√"):
            kids[i] = f"({kids[i]})"
    return own + "".join(kids)


def readable(mml):
    return " ".join(_go(_root(mml)).replace("\u00a0", " ").split())
