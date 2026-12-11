"""엑셀(.xlsx) 서식 읽기·바꾸기 (X2, 표준 라이브러리만).

읽기: cellXfs 마다 화면에 보일 모양(굵게·기울임·밑줄·글자색·크기·글꼴·채우기·테두리·맞춤·줄 바꿈·표시 형식)을 뽑고,
      시트의 숨긴 줄·열·줄 높이·줄/열 서식을 뽑습니다.
바꾸기(Styler): '바탕 서식 번호 + 바꿀 것' 으로 새 서식 번호를 정합니다. styles.xml 은 문자열로만 고치고(ElementTree 로
      다시 쓰면 접두어·mc:Ignorable 이 깨짐), 같은 모양의 글꼴·채우기·테두리·표시 형식·xf 가 있으면 그 번호를 다시 씀
      (안 그러면 저장마다 늘어 엑셀 서식 한도에 닿음). 복제한 xf 의 xfId·quotePrefix·protection 은 그대로,
      글꼴 이름을 바꾸면 <scheme> 을 뺌(남기면 엑셀이 테마 글꼴로 보여 이름이 무시됨), 테두리는 left→right→top→bottom→diagonal,
      새 표시 형식은 164 이상 빈 번호, <numFmts> 가 없으면 styleSheet 맨 앞에 만듦. 속성 값은 큰따옴표까지 바꿈.
"""

import re
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape

from .xlsx import NS, THEME, _tint

BUILTIN_FMTS = {0: "General", 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%", 11: "0.00E+00",
                14: "yyyy-mm-dd", 20: "h:mm", 21: "h:mm:ss", 22: "yyyy-mm-dd h:mm", 49: "@"}
_BUILTIN_BY_CODE = {v: k for k, v in BUILTIN_FMTS.items() if k != 14}   # 14 는 PC 지역 날짜라 새로 쓸 땐 사용자 지정으로
_DATE_IDS = set(range(14, 18)) | {22} | set(range(27, 37)) | set(range(50, 59))   # 내장 날짜(시각만인 18~21·45~47 빼고)
BORDER_STYLES = ("thin", "medium", "thick", "double", "dashed", "dotted", "hair")
_FONT_ORDER = ("b", "i", "strike", "condense", "extend", "outline", "shadow", "u", "vertAlign", "sz", "color", "name", "family", "charset", "scheme")
_SIDES = (("l", "left"), ("r", "right"), ("t", "top"), ("b", "bottom"))


def attr(v):
    """XML 속성 값 (큰따옴표까지 바꿈 — 검토 5: yyyy"년" 같은 표시 형식)."""
    return escape(str(v), {'"': "&quot;"})


def _color(el):
    if el is None:
        return None
    if el.get("rgb"):
        return "#" + el.get("rgb")[-6:].upper()
    if el.get("theme") is not None:
        t = int(el.get("theme"))
        return _tint(THEME[t] if t < len(THEME) else "000000", float(el.get("tint") or 0))
    return None


def _on(el):
    return el is not None and (el.get("val") or "1").lower() not in ("0", "false", "none")


def read_xfs(styles_xml):
    """cellXfs 차례대로 화면 모양 사전 목록. 기본값(굵게 아님·맞춤 없음 등)은 빼서 작게."""
    root = ET.fromstring(styles_xml)
    m = NS["m"]
    fmts = dict(BUILTIN_FMTS)
    for nf in root.findall(f"{{{m}}}numFmts/{{{m}}}numFmt"):
        if (nf.get("numFmtId") or "").isdigit():
            fmts[int(nf.get("numFmtId"))] = nf.get("formatCode") or ""
    fonts = []
    for fn in root.findall(f"{{{m}}}fonts/{{{m}}}font"):
        d = {}
        if _on(fn.find(f"{{{m}}}b")):
            d["b"] = True
        if _on(fn.find(f"{{{m}}}i")):
            d["i"] = True
        if _on(fn.find(f"{{{m}}}u")):
            d["u"] = True
        if _on(fn.find(f"{{{m}}}strike")):
            d["s"] = True
        sz = fn.find(f"{{{m}}}sz")
        if sz is not None and sz.get("val"):
            d["size"] = float(sz.get("val"))
        col = _color(fn.find(f"{{{m}}}color"))
        if col and col not in ("#000000",):
            d["color"] = col
        nm = fn.find(f"{{{m}}}name")
        if nm is not None and nm.get("val"):
            d["font"] = nm.get("val")
        fonts.append(d)
    fills = []
    for f in root.findall(f"{{{m}}}fills/{{{m}}}fill"):
        pf = f.find(f"{{{m}}}patternFill")
        col = None
        if pf is not None and pf.get("patternType") not in (None, "none", "gray125"):
            col = _color(pf.find(f"{{{m}}}fgColor")) or _color(pf.find(f"{{{m}}}bgColor"))
            if col and col.upper() == "#FFFFFF":
                col = None
        fills.append(col)
    borders = []
    for b in root.findall(f"{{{m}}}borders/{{{m}}}border"):
        d = {}
        for k, name in _SIDES:
            side = b.find(f"{{{m}}}{name}")
            if side is None and name in ("left", "right"):
                side = b.find(f"{{{m}}}{'start' if name == 'left' else 'end'}")
            if side is not None and side.get("style") in BORDER_STYLES:
                d[k] = side.get("style")
        borders.append(d)
    out = []
    for xf in root.findall(f"{{{m}}}cellXfs/{{{m}}}xf"):
        d = dict(fonts[int(xf.get("fontId") or 0)] if int(xf.get("fontId") or 0) < len(fonts) else {})
        fi = int(xf.get("fillId") or 0)
        if fi < len(fills) and fills[fi]:
            d["fill"] = fills[fi]
        bi = int(xf.get("borderId") or 0)
        if bi < len(borders) and borders[bi]:
            d["bd"] = borders[bi]
        nid = int(xf.get("numFmtId") or 0)
        if nid:
            d["nf"] = fmts.get(nid, "General")
        al = xf.find(f"{{{m}}}alignment")
        if al is not None:
            if al.get("horizontal") in ("left", "center", "right", "centerContinuous", "justify", "distributed"):
                d["h"] = {"centerContinuous": "center", "justify": "left", "distributed": "center"}.get(al.get("horizontal"), al.get("horizontal"))
            if al.get("vertical") in ("top", "center", "bottom"):
                d["v"] = al.get("vertical")
            if (al.get("wrapText") or "").lower() in ("1", "true"):
                d["wrap"] = True
        out.append(d)
    return out


def read_sheet_layout(root, max_rows, max_cols):
    """시트의 숨긴 줄·열, 줄 높이(px), 줄·열 서식 번호."""
    m = NS["m"]
    hidden_rows, hidden_cols, row_ht, row_xf, col_xf = [], [], {}, {}, {}
    for col in root.findall(f"{{{m}}}cols/{{{m}}}col"):
        try:
            c1, c2 = int(col.get("min")) - 1, int(col.get("max")) - 1
        except (TypeError, ValueError):
            continue
        for c in range(max(0, c1), min(c2 + 1, max_cols)):
            if (col.get("hidden") or "").lower() in ("1", "true"):
                hidden_cols.append(c)
            if col.get("style") and col.get("style") != "0":
                col_xf[str(c)] = int(col.get("style"))
    for row in root.iter(f"{{{m}}}row"):
        try:
            r = int(row.get("r")) - 1
        except (TypeError, ValueError):
            continue
        if r >= max_rows:
            break
        if (row.get("hidden") or "").lower() in ("1", "true"):
            hidden_rows.append(r)
        if row.get("ht") and (row.get("customHeight") or "").lower() in ("1", "true"):
            try:
                row_ht[str(r)] = round(float(row.get("ht")) * 4 / 3)
            except ValueError:
                pass
        if row.get("s") and (row.get("customFormat") or "").lower() in ("1", "true"):
            row_xf[str(r)] = int(row.get("s"))
    return {"hiddenRows": hidden_rows, "hiddenCols": hidden_cols, "rowHt": row_ht, "rowXf": row_xf, "colXf": col_xf}


def is_date_code(code):
    s = re.sub(r'"[^"]*"|\[[^\]]*\]|\\.', "", code or "").lower()
    return any(ch in s for ch in ("y", "d")) or ("m" in s and not any(ch in s for ch in ("h", "s", "0", "#")))


# ── 바꾸기 ──────────────────────────────────────────────────────────────

def _items(inner, p, tag):
    return re.findall(rf"<{p}{tag}\b(?:[^>]*/>|[^>]*>.*?</{p}{tag}>)", inner, re.S)


def _attrs(open_tag):
    return dict(re.findall(r'([\w:]+)\s*=\s*"([^"]*)"', open_tag))


def _open_tag(raw):
    return re.match(r"<[^>]+?>", raw).group(0)


class Styler:
    """styles.xml 문자열 하나를 붙들고 derive(바탕 번호, 바꿀 것) → 새 번호. 다 쓰면 text() 로 새 styles.xml."""

    SECTIONS = (("numFmts", "numFmt"), ("fonts", "font"), ("fills", "fill"), ("borders", "border"), ("cellXfs", "xf"))

    def __init__(self, styles_xml):
        self.src = styles_xml
        m = re.search(r"<((?:[A-Za-z_][\w.-]*:)?)styleSheet\b", styles_xml)
        self.p = m.group(1) if m else ""
        self.lists, self.changed = {}, set()
        for sec, item in self.SECTIONS:
            sm = re.search(rf"<{re.escape(self.p)}{sec}\b[^>]*?(?:/>|>(.*?)</{re.escape(self.p)}{sec}>)", styles_xml, re.S)
            self.lists[sec] = _items(sm.group(1) or "", re.escape(self.p), item) if sm else []
        self.codes = dict(BUILTIN_FMTS)
        for raw in self.lists["numFmts"]:
            a = _attrs(raw)
            if a.get("numFmtId", "").isdigit():
                self.codes[int(a["numFmtId"])] = a.get("formatCode", "").replace("&quot;", '"').replace("&amp;", "&")
        self.cache = {}

    def _intern(self, sec, raw):
        lst = self.lists[sec]
        if raw in lst:
            return lst.index(raw)
        lst.append(raw)
        self.changed.add(sec)
        return len(lst) - 1

    def _font(self, base, props):
        p = self.p
        kids = {}
        for k in re.findall(rf"<{re.escape(p)}(\w+)\b[^>]*/>", base):
            if k == "font":
                continue
            km = re.search(rf"<{re.escape(p)}{k}\b[^>]*/>", base)
            kids[k] = km.group(0)
        for k in ("b", "i", "u"):
            if k in props:
                if props[k]:
                    kids[k] = f"<{p}{k}/>"
                else:
                    kids.pop(k, None)
        if "size" in props and props["size"]:
            kids["sz"] = f'<{p}sz val="{attr(props["size"])}"/>'
        if "color" in props:
            hex6 = _hex6(props["color"])
            if hex6:
                kids["color"] = f'<{p}color rgb="FF{hex6}"/>'
            else:
                kids.pop("color", None)
        if props.get("font"):
            kids["name"] = f'<{p}name val="{attr(props["font"])}"/>'
            kids.pop("scheme", None)
        body = "".join(kids[k] for k in _FONT_ORDER if k in kids) + "".join(v for k, v in kids.items() if k not in _FONT_ORDER)
        return f"<{p}font>{body}</{p}font>"

    def _fill(self, color):
        hex6 = _hex6(color)
        if not hex6:
            return 0
        p = self.p
        return self._intern("fills", f'<{p}fill><{p}patternFill patternType="solid"><{p}fgColor rgb="FF{hex6}"/><{p}bgColor indexed="64"/></{p}patternFill></{p}fill>')

    def _border(self, base, sides):
        p = self.p
        parts = {}
        for name in ("left", "right", "top", "bottom", "diagonal", "vertical", "horizontal", "start", "end"):
            m = re.search(rf"<{re.escape(p)}{name}\b(?:[^>]*/>|[^>]*>.*?</{re.escape(p)}{name}>)", base, re.S)
            if m:
                parts[name] = m.group(0)
        parts.setdefault("left", parts.pop("start", f"<{p}left/>"))
        parts.setdefault("right", parts.pop("end", f"<{p}right/>"))
        parts.pop("start", None)
        parts.pop("end", None)
        for k, name in _SIDES:
            if k in sides:
                st = sides[k]
                parts[name] = (f'<{p}{name} style="{st}"><{p}color indexed="64"/></{p}{name}>' if st in BORDER_STYLES else f"<{p}{name}/>")
        parts.setdefault("top", f"<{p}top/>")
        parts.setdefault("bottom", f"<{p}bottom/>")
        parts.setdefault("diagonal", f"<{p}diagonal/>")
        open_m = re.match(rf"<{re.escape(p)}border\b[^>]*?(?=/?>)", base)
        open_tag = open_m.group(0) if open_m else f"<{p}border"
        body = "".join(parts[n] for n in ("left", "right", "top", "bottom", "diagonal", "vertical", "horizontal") if n in parts)
        return f"{open_tag}>{body}</{p}border>"

    def _numfmt(self, code):
        if code in _BUILTIN_BY_CODE:
            return _BUILTIN_BY_CODE[code]
        for k, v in self.codes.items():
            if v == code and k >= 164:
                return k
        nid = max([163] + [k for k in self.codes if k >= 164]) + 1
        self.codes[nid] = code
        self.lists["numFmts"].append(f'<{self.p}numFmt numFmtId="{nid}" formatCode="{attr(code)}"/>')
        self.changed.add("numFmts")
        return nid

    def is_date(self, s):
        xfs = self.lists["cellXfs"]
        if s is None or s >= len(xfs):
            return False
        nid = int(_attrs(_open_tag(xfs[s])).get("numFmtId", "0") or 0)
        return nid in _DATE_IDS or (nid >= 164 and is_date_code(self.codes.get(nid, "")))

    def derive(self, base, props):
        """바탕 번호(base)에 props 를 더한 서식 번호. props 키: b i u color size font fill bd{l,r,t,b} h v wrap nf."""
        xfs = self.lists["cellXfs"]
        if not xfs:
            return 0
        base = base if base is not None and 0 <= base < len(xfs) else 0
        key = (base, repr(sorted((k, sorted(v.items()) if isinstance(v, dict) else v) for k, v in props.items())))
        if key in self.cache:
            return self.cache[key]
        p = self.p
        raw = xfs[base]
        a = _attrs(_open_tag(raw))
        if any(k in props for k in ("b", "i", "u", "color", "size", "font")):
            fid = int(a.get("fontId", "0") or 0)
            fonts = self.lists["fonts"]
            a["fontId"] = str(self._intern("fonts", self._font(fonts[fid] if fid < len(fonts) else f"<{p}font/>", props)))
            a["applyFont"] = "1"
        if "fill" in props:
            a["fillId"] = str(self._fill(props["fill"]))
            a["applyFill"] = "1"
        if "bd" in props:
            bid = int(a.get("borderId", "0") or 0)
            borders = self.lists["borders"]
            a["borderId"] = str(self._intern("borders", self._border(borders[bid] if bid < len(borders) else f"<{p}border/>", props["bd"])))
            a["applyBorder"] = "1"
        if "nf" in props:
            a["numFmtId"] = str(self._numfmt(props["nf"] or "General"))
            a["applyNumberFormat"] = "1"
        kids = re.search(rf">(.*)</{re.escape(p)}xf>\s*$", raw, re.S)
        inner = kids.group(1) if kids else ""
        if any(k in props for k in ("h", "v", "wrap")):
            am = re.search(rf"<{re.escape(p)}alignment\b[^>]*/>|<{re.escape(p)}alignment\b[^>]*>.*?</{re.escape(p)}alignment>", inner, re.S)
            al = _attrs(_open_tag(am.group(0))) if am else {}
            for k, name in (("h", "horizontal"), ("v", "vertical")):
                if k in props:
                    if props[k]:
                        al[name] = props[k]
                    else:
                        al.pop(name, None)
            if "wrap" in props:
                if props["wrap"]:
                    al["wrapText"] = "1"
                else:
                    al.pop("wrapText", None)
            new_al = (f"<{p}alignment" + "".join(f' {k}="{attr(v)}"' for k, v in al.items()) + "/>") if al else ""
            inner = (inner[:am.start()] + new_al + inner[am.end():]) if am else new_al + inner
            a["applyAlignment"] = "1"
        for k in ("numFmtId", "fontId", "fillId", "borderId"):
            a.setdefault(k, "0")
        head = ("numFmtId", "fontId", "fillId", "borderId", "xfId")
        attrs = "".join(f' {k}="{a[k]}"' for k in head if k in a) + "".join(f' {k}="{v}"' for k, v in a.items() if k not in head)
        new_raw = f"<{p}xf{attrs}>{inner}</{p}xf>" if inner else f"<{p}xf{attrs}/>"
        sid = self._intern("cellXfs", new_raw)
        self.cache[key] = sid
        return sid

    def text(self):
        """바뀐 칸(section)만 갈아 끼운 새 styles.xml."""
        out = self.src
        p = re.escape(self.p)
        for sec, item in self.SECTIONS:
            if sec not in self.changed:
                continue
            lst = self.lists[sec]
            m = re.search(rf"<{p}{sec}\b([^>]*?)(?:/>|>(.*?)</{p}{sec}>)", out, re.S)
            if m:
                attrs = re.sub(r'\s+count\s*=\s*"[^"]*"', "", m.group(1))
                rep = f'<{self.p}{sec} count="{len(lst)}"{attrs}>{"".join(lst)}</{self.p}{sec}>'
                out = out[:m.start()] + rep + out[m.end():]
            elif sec == "numFmts":   # 없으면 styleSheet 맨 앞에
                sm = re.search(rf"<{p}styleSheet\b[^>]*>", out)
                rep = f'<{self.p}numFmts count="{len(lst)}">{"".join(lst)}</{self.p}numFmts>'
                out = out[:sm.end()] + rep + out[sm.end():]
        return out


def _hex6(color):
    m = re.fullmatch(r"#?([0-9a-fA-F]{6})", str(color or "").strip())
    return m.group(1).upper() if m else None
