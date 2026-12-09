"""쿨메신저 쪽지 원문(HTML)을 안전하게 걸러 '원문처럼' 보이게 (선생님 2026-12-09 "원문처럼 보이게", "링크도 깨졌어").

쪽지 본문은 지금까지 글자로만 풀어(`coolmsg.clean_body`) 저장해서, 표가 칸마다 한 줄씩 풀리고 굵게·밑줄·색·링크가 사라졌음.
원문 HTML 을 그대로 화면에 넣으면 위험하므로 **허용한 태그·속성만** 남겨 `items.body_html` 에 둠(이 PC DB 에만):
- 남김: 글 꾸밈(굵게·기울임·밑줄·취소선·색·글자 크기), 문단·줄바꿈, 표(칸 합치기·칸 색·테두리), 목록, 링크(http·https·mailto 만).
- 뺌: 스크립트·스타일 태그·바깥 그림(img — 쪽지 안 그림은 따로 `memoImages` 가 보여 줌)·iframe·폼·입력 칸·주석,
  `on…` 같은 동작 속성, style 안 url()·expression, 글꼴 이름(앱 글꼴로), 위치·띄우기 같은 배치 속성.
- AI 요약·텔레그램·찾기는 지금처럼 글(`items.body`)만 씀.
화면(`web/js/views/msghtml.js`)은 이것을 한 번 더 같은 허용 목록으로 걸러 그림.
"""

import re
from html import escape
from html.parser import HTMLParser

MAX_RAW = 2 * 1024 * 1024     # 이보다 큰 원문은 글로만 보여 줌
MAX_OUT = 600 * 1024

TAGS = {"p", "div", "span", "br", "b", "strong", "i", "em", "u", "s", "strike", "del", "ins", "font", "small", "big",
        "sub", "sup", "mark", "center", "pre", "blockquote", "hr", "h1", "h2", "h3", "h4", "h5", "h6",
        "table", "thead", "tbody", "tfoot", "tr", "td", "th", "caption", "colgroup", "col", "ul", "ol", "li", "a", "nobr"}
VOID = {"br", "hr", "col"}
# 안의 글까지 통째로 뺄 태그
DROP = {"script", "style", "head", "title", "iframe", "frame", "frameset", "object", "embed", "applet", "noscript",
        "template", "svg", "math", "select", "textarea", "button", "option", "xml", "meta", "link", "base"}

ALIGN = {"left", "right", "center", "justify"}
VALIGN = {"top", "middle", "bottom", "baseline"}
COLOR_RE = re.compile(r"^(#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\(\s*[\d.%\s,]+\))$", re.I)
SIZE_RE = re.compile(r"^\d{1,4}(\.\d+)?(px|%|pt)?$", re.I)
INT_RE = re.compile(r"^\d{1,3}$")

STYLE_PROPS = {
    "color", "background-color", "background", "font-weight", "font-style", "font-size", "text-decoration",
    "text-decoration-line", "text-underline-position", "text-align", "vertical-align", "line-height", "text-indent",
    "letter-spacing", "white-space", "width", "height", "min-width", "max-width",
    "border", "border-collapse", "border-spacing", "border-width", "border-style", "border-color",
    "border-top", "border-right", "border-bottom", "border-left",
    "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
    "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
    "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
    "padding", "padding-top", "padding-right", "padding-bottom", "padding-left", "margin-left", "margin-right",
    "margin-top", "margin-bottom",
}
STYLE_BAD = re.compile(r"url\s*\(|expression|javascript|vbscript|behavior|binding|@|\\|<|>|/\*", re.I)
STYLE_VALUE_RE = re.compile(r"^[\w\s#%.,()\-+'\"]{1,160}$")


def clean_style(s):
    out = []
    for part in (s or "").split(";"):
        if ":" not in part:
            continue
        prop, val = part.split(":", 1)
        prop, val = prop.strip().lower(), val.strip()
        if prop not in STYLE_PROPS or not val or STYLE_BAD.search(val) or not STYLE_VALUE_RE.match(val):
            continue
        if prop == "background" and not COLOR_RE.match(val):   # 배경은 색만 (그림 배경 막기)
            continue
        if prop.startswith("margin") and re.search(r"-|\d{4,}", val):   # 밖으로 밀어내는 큰·음수 여백 막기
            continue
        out.append(f"{prop}: {val}")
    return "; ".join(out)


def clean_href(v):
    v = re.sub(r"[\x00-\x20\x7f]+", "", v or "")
    if len(v) > 2000 or not re.match(r"^(https?://|mailto:)", v, re.I):
        return None
    return v


def clean_attrs(tag, attrs):
    out = []
    for name, val in attrs:
        name, val = (name or "").lower(), (val or "").strip()
        if name == "style":
            st = clean_style(val)
            if st:
                out.append(("style", st))
        elif name == "href" and tag == "a":
            href = clean_href(val)
            if href:
                out.append(("href", href))
        elif name == "align" and val.lower() in ALIGN:
            out.append((name, val.lower()))
        elif name == "valign" and val.lower() in VALIGN:
            out.append((name, val.lower()))
        elif name in ("width", "height") and tag in ("table", "td", "th", "col", "colgroup") and SIZE_RE.match(val):
            out.append((name, val))
        elif name in ("colspan", "rowspan") and tag in ("td", "th") and INT_RE.match(val) and 0 < int(val) <= 100:
            out.append((name, val))
        elif name in ("border", "cellpadding", "cellspacing") and tag == "table" and INT_RE.match(val):
            out.append((name, val))
        elif name in ("bgcolor", "color") and COLOR_RE.match(val):
            if name == "color" and tag != "font":
                continue
            out.append((name, val))
        elif name == "size" and tag == "font" and re.match(r"^[+-]?[1-7]$", val):
            out.append((name, val))
    if tag == "a" and any(n == "href" for n, _ in out):
        out += [("target", "_blank"), ("rel", "noopener noreferrer")]
    return out


class _Cleaner(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.stack, self.drop = [], [], 0

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag in DROP:
            if tag not in ("meta", "link", "base"):   # 닫는 태그가 없는 것은 세지 않음
                self.drop += 1
            return
        if self.drop or tag not in TAGS:
            return
        a = "".join(f' {n}="{escape(v, quote=True)}"' for n, v in clean_attrs(tag, attrs))
        self.out.append(f"<{tag}{a}>")
        if tag not in VOID:
            self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag.lower() not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag in DROP:
            if tag not in ("meta", "link", "base"):
                self.drop = max(0, self.drop - 1)
            return
        if self.drop or tag not in self.stack:
            return
        while self.stack:   # 안 닫힌 안쪽 태그도 같이 닫음
            t = self.stack.pop()
            self.out.append(f"</{t}>")
            if t == tag:
                break

    def handle_data(self, data):
        if not self.drop:
            self.out.append(escape(data, quote=False))

    def result(self):
        while self.stack:
            self.out.append(f"</{self.stack.pop()}>")
        return "".join(self.out)


HTML_RE = re.compile(r"<(html|body|p|div|br|span|font|table|b|u|a)\b", re.I)


def safe_html(raw):
    """쪽지 원문 → 걸러 낸 HTML. HTML 이 아니거나(글·RTF) 너무 크면 '' (화면은 글로 보여 줌)."""
    if not raw or len(raw) > MAX_RAW or raw.lstrip().startswith("{\\rtf") or not HTML_RE.search(raw):
        return ""
    c = _Cleaner()
    try:
        c.feed(raw)
        c.close()
    except Exception:   # 망가진 HTML 이면 글로만
        return ""
    out = c.result().strip()
    if len(out) > MAX_OUT or not re.sub(r"<[^>]*>|\s|&nbsp;", "", out):
        return ""
    return out


def ensure_column(db):
    """items.body_html 칸 (db.py 를 600줄 아래로 두려고 여기서 더함, 옛 DB 도 처음 쓸 때 한 번)."""
    with db.lock:
        if "body_html" not in {r["name"] for r in db.query("PRAGMA table_info(items)")}:
            try:
                db.execute("ALTER TABLE items ADD COLUMN body_html TEXT")
            except Exception as e:   # 다른 요청이 먼저 더했으면 그대로
                if "duplicate column" not in str(e).lower():
                    raise


def save(db, item_id, raw):
    """새로 받은 쪽지의 원문 모양 저장."""
    ensure_column(db)
    db.execute("UPDATE items SET body_html = ? WHERE id = ?", (safe_html(raw), item_id))


def fill_missing(db, path, read_rows):
    """예전에 받은 쪽지에도 원문 모양을 한 번 채움 (body_html 이 비어 있는 것만, 쪽지 기록을 한 번만 읽음).
    read_rows(path, rowids) → {rowid: raw 본문}. 원문이 HTML 이 아니면 '' 로 적어 다시 읽지 않음."""
    ensure_column(db)
    rows = db.query("SELECT id, file_path FROM items WHERE source = 'cool' AND body_html IS NULL AND file_path LIKE ?",
                    (f"{path}#%",))
    ids = {}
    for r in rows:
        tail = r["file_path"].rsplit("#", 1)[1]
        if tail.isdigit():
            ids[int(tail)] = r["id"]
    if not ids:
        return 0
    raws = read_rows(path, ids)
    for rowid, item_id in ids.items():
        db.execute("UPDATE items SET body_html = ? WHERE id = ?", (safe_html(raws.get(rowid)), item_id))
    return len(ids)
