"""슬라이드 그림(SVG) 거르기: 허용한 태그·속성만 남겨 다시 씁니다 (차시 슬라이드 PR 1).

SVG 는 화면에 바로 그리므로(글꼴이 맞고 겹침을 잴 수 있게) 스크립트·바깥 주소가 한 글자도 남지 않아야 합니다.
남은 이름표(id)와 모양표 선택자에는 PRE 를 붙입니다. 화면(web/js/slides/draw.js)이 그릴 때마다 다른 글자로 바꿔 그림끼리 안 섞임.
"""

import re
import xml.etree.ElementTree as ET
from xml.sax.saxutils import quoteattr

from .cleantext import escape

PRE = "tdsvg-"
MAX_NODES, MAX_DEPTH = 40000, 60
SVG_NS = "http://www.w3.org/2000/svg"
XLINK = "{http://www.w3.org/1999/xlink}href"

TAGS = {"svg", "g", "defs", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan", "marker",
        "linearGradient", "radialGradient", "stop", "clipPath", "mask", "pattern", "symbol", "use", "image", "style"}
ATTRS = {"id", "class", "style", "transform", "viewBox", "width", "height", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry",
         "fx", "fy", "d", "points", "dx", "dy", "rotate", "textLength", "lengthAdjust", "offset", "preserveAspectRatio",
         "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin",
         "stroke-dasharray", "stroke-dashoffset", "stroke-miterlimit", "opacity", "color", "visibility", "display", "paint-order",
         "vector-effect", "font-family", "font-size", "font-weight", "font-style", "text-anchor", "dominant-baseline",
         "alignment-baseline", "baseline-shift", "letter-spacing", "word-spacing", "text-decoration", "clip-path", "clip-rule", "mask",
         "marker-start", "marker-mid", "marker-end", "markerWidth", "markerHeight", "markerUnits", "refX", "refY", "orient",
         "gradientUnits", "gradientTransform", "spreadMethod", "stop-color", "stop-opacity", "patternUnits", "patternContentUnits",
         "patternTransform", "clipPathUnits", "maskUnits", "maskContentUnits"}
DATA_IMG = re.compile(r"data:image/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+")
LOCAL_URL = re.compile(r"url\(\s*(['\"]?)#([\w.:-]+)\1\s*\)")


class SvgError(ValueError):
    pass


def _value(v):
    """속성·모양 값: 그림 안(#이름)을 가리키는 url 만 남김. 바깥을 부르거나 수상하면 None."""
    left = LOCAL_URL.sub("", v)
    if re.search(r"url\s*\(|expression|javascript:|@import|image-set|image\s*\(|\\|/\*|<", left, re.I):
        return None
    return LOCAL_URL.sub(lambda m: f"url(#{PRE}{m[2]})", v)


def _decls(css):
    """'fill:red;…' 에서 쓸 수 있는 줄만."""
    out = []
    for line in css.split(";"):
        name, _, val = line.partition(":")
        name, val = name.strip().lower(), _value(val.strip())
        if val and re.fullmatch(r"[a-z-]+", name) and name not in ("position", "behavior", "-moz-binding", "content", "src"):
            out.append(f"{name}:{val}")
    return ";".join(out)


def _sheet(css):
    """<style>: '선택자 { … }' 모양만. @ 로 시작하는 것은 버리고, 모든 선택자를 이 그림 안으로 가둠."""
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    css = re.sub(r"@[^{};]*(?:;|\{(?:[^{}]|\{[^{}]*\})*\})", "", css)
    out = []
    for sels, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        good = []
        for s in sels.split(","):
            s = s.strip()
            if re.fullmatch(r"[\w\s.#*>-]+", s):
                good.append(f".{PRE}root " + re.sub(r"#([\w-]+)", rf"#{PRE}\1", s))
        body = _decls(body)
        if good and body:
            out.append(f"{','.join(good)}{{{body}}}")
    return "".join(out)


def _attrs(node, tag, top):
    out = []
    for key, val in node.attrib.items():
        if key in ("href", XLINK):
            v = val.strip()
            if tag == "use" and re.fullmatch(r"#[\w.:-]+", v):
                out.append(("href", f"#{PRE}{v[1:]}"))
            elif tag == "image" and DATA_IMG.fullmatch(v):
                out.append(("href", re.sub(r"\s+", "", v)))
            continue
        if key not in ATTRS or (top and key in ("x", "y", "style", "class")):
            continue
        v = _decls(val) if key == "style" else f"{PRE}{val.strip()}" if key == "id" else _value(val)
        if v:
            out.append((key, v))
    return out


def clean(raw):
    """SVG 바이트 → 걸러 낸 SVG 글. 받을 수 없으면 SvgError(쉬운 말)."""
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise SvgError("그림(SVG)의 글자를 읽지 못했어요")
    text = text.replace(f".{PRE}root ", "").replace(PRE, "")   # 앱이 저장한 묶음을 다시 연 것이면 전에 붙인 머리말을 떼고 새로 거름(같은 그림 = 같은 이름)
    if re.search(r"<!\s*(DOCTYPE|ENTITY)", text, re.I):
        raise SvgError("이 SVG 그림은 안전하게 읽을 수 없는 머리글(DOCTYPE)이 있어요. PNG 로 바꿔 넣어 주세요")
    try:
        root = ET.fromstring(text)
    except (ET.ParseError, ValueError, RecursionError):
        raise SvgError("SVG 그림이 깨져 있어요")
    if root.tag not in ("svg", f"{{{SVG_NS}}}svg"):
        raise SvgError("SVG 그림이 아니에요")
    count = [0]

    def write(node, depth):
        if not isinstance(node.tag, str):
            return ""
        tag = node.tag.replace(f"{{{SVG_NS}}}", "")
        count[0] += 1
        if count[0] > MAX_NODES or depth > MAX_DEPTH:
            raise SvgError("SVG 그림이 너무 복잡해요. PNG 로 바꿔 넣어 주세요")
        if tag not in TAGS:
            return ""
        if tag == "style":
            css = _sheet("".join(node.itertext()))
            return f"<style>{escape(css)}</style>" if css else ""
        top = depth == 0
        attrs = _attrs(node, tag, top)
        if top:
            have = dict(attrs)
            if not have.get("viewBox"):
                size = [re.match(r"[\d.]+", have.get(k, "")) for k in ("width", "height")]
                if not all(size):
                    raise SvgError("SVG 그림의 크기를 알 수 없어요")
                attrs.append(("viewBox", f"0 0 {size[0][0]} {size[1][0]}"))
            attrs = [(k, v) for k, v in attrs if k not in ("width", "height")] + [("xmlns", SVG_NS), ("class", f"{PRE}root")]
        keep_text = tag in ("text", "tspan")
        inner = escape(node.text or "") if keep_text else ""
        for child in node:
            inner += write(child, depth + 1) + (escape(child.tail or "") if keep_text else "")
        return f"<{tag}{''.join(f' {k}={quoteattr(v)}' for k, v in attrs)}>{inner}</{tag}>"

    return write(root, 0)
