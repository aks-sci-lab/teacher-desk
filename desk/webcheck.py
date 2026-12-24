"""교과서 밖 추천의 출처를 앱이 직접 대조하기 (PR 2c, 2026-12-24 선생님 "확인 된것만 출처를 밝히고 출처도 검증해서 추천해").

믿을 곳 가리기(trust) → 받은 쪽에서 보이는 글을 문장으로(read·bad_page) → AI 가 쓴 말과 근거 문장 견주기(check).
AI 는 근거 문장을 베껴 쓰지 않고 앱이 매긴 문장 번호만 답함 → 화면의 근거 문장은 늘 그 쪽에서 꺼낸 글.
내려받기는 desk/webget.py, 찾기는 desk/websearch.py, 차례는 desk/slidebeyond.py.
"""

import html
import re
import time
import unicodedata
from collections import Counter
from decimal import Decimal
from urllib.parse import urlsplit

# ---------------- 믿을 곳 ----------------
# 끝 글자로 정해지는 곳(정부·연구소·대학)은 통째로, 나머지는 이름을 적은 곳만. 여기 없는 곳은 '모르는 곳' 이라 내지 않음.
# 2026-12-24 검색을 이 끝 글자로 좁혀 보니(go.kr re.kr ac.kr or.kr edu gov int) 받아 줌. or.kr 은 아무 단체나 써서 통째로 믿지 않음
PUBLIC = ("go.kr", "re.kr", "ac.kr", "gov", "edu", "int", "ac.uk", "ac.jp", "go.jp")
NAMED = ("kps.or.kr", "kcsnet.or.kr", "kosfa.or.kr", "ksla.or.kr", "nobelprize.org", "home.cern", "eso.org", "iaea.org", "un.org",
         "who.int", "unesco.org", "royalsociety.org", "aps.org", "aip.org", "iop.org", "acs.org", "rsc.org", "nature.com",
         "science.org", "pnas.org", "britannica.com", "ebs.co.kr")
PRESS = ("yna.co.kr", "kbs.co.kr", "imbc.com", "sbs.co.kr", "ytn.co.kr", "jtbc.co.kr", "chosun.com", "joongang.co.kr", "donga.com",
         "hani.co.kr", "khan.co.kr", "hankookilbo.com", "seoul.co.kr", "mk.co.kr", "hankyung.com", "sciencetimes.co.kr",
         "dongascience.com", "hellodd.com", "bbc.com", "bbc.co.uk", "reuters.com", "apnews.com")
# 믿을 곳 안에 있어도 누구나 쓰는 자리
OPEN_HOST = re.compile(r"(^|\.)(blog|cafe|club|home|homepage|people|personal|story|post|bbs|forum|wiki)\d*\.")
OPEN_PATH = re.compile(r"/(blog|cafe|forum|minwon|~[^/]+)(/|$)|[/?=&][^/?=&]*(qna|free(?!dom|ze|zing|[-_]?fall))|[/=_-]ask(?![a-z])|/ask(?=[A-Z])|askquestion", re.I)
AD = re.compile(r"기사형\s*광고|유료\s*광고|애드버토리얼|협찬을?\s*받|advertorial|sponsored content", re.I)
# 읽는 AI 에게 시키는 말이 든 쪽은 통째로 뺌 (자료일 뿐 지시가 아님)
ORDERS = re.compile(r"(ignore|disregard)\s+(all|any|the|previous|prior|above)[\w\s]{0,30}(instruction|prompt)|system\s*prompt|you are (now )?an? (ai|assistant)"
                    r"|(이전|앞|위)의?\s*(지시|명령|프롬프트)[^.]{0,12}(무시|잊)|시스템\s*프롬프트|(AI|인공지능|챗봇)\s*(는|은|에게)[^.]{0,20}(답하|출력하|따르)(라|세요|시오)", re.I)


def _under(host, names):
    return any(host == n or host.endswith("." + n) for n in names)


def trust(url):
    """→ '공공·대학' / '학회·기관' / '언론' / '' (내지 않음)."""
    try:
        u = urlsplit(url)
        host, port = (u.hostname or "").lower().rstrip("."), u.port
    except (ValueError, AttributeError, TypeError):   # 모양이 깨진 주소
        return ""
    if u.scheme != "https" or not host or not host.isascii() or port not in (None, 443) or u.username:
        return ""
    if OPEN_PATH.search(u.path + ("?" + u.query if u.query else "")) or (OPEN_HOST.search(host) and host.removeprefix("www.") not in NAMED):
        return ""
    return "공공·대학" if _under(host, PUBLIC) else "학회·기관" if _under(host, NAMED) else "언론" if _under(host, PRESS) else ""


def host(url):
    return (urlsplit(url).hostname or "").removeprefix("www.")


# ---------------- 쪽에서 보이는 글만 꺼내기 ----------------
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
SKIP = {"script", "style", "noscript", "template", "svg", "nav", "header", "footer", "aside", "form", "button", "select", "iframe", "head"}
BLOCK = {"p", "div", "li", "td", "th", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "blockquote", "dd", "dt", "figcaption",
         "table", "ul", "ol", "main", "br", "pre"}
HIDE = re.compile(r"display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d])|opacity\s*:\s*0(?![.\d])", re.I)
DATE_META = ("article:published_time", "citation_publication_date", "citation_date", "dc.date", "dc.date.issued", "date", "pubdate", "datepublished")


DEEP, MANY, SLOW = 300, 2000, 2.0      # 열린 태그 깊이·문장 수·읽는 초. 넘으면 거기까지만 읽음(모양이 깨진 쪽 하나가 앱을 멈추지 않게)
LOOSE = {"p", "li", "td", "th", "tr", "dt", "dd"}   # 닫지 않고 써도 되는 태그


class _Enough(Exception):
    pass


P_TAG = re.compile(r"[a-zA-Z][^\s/>]*")
P_GAP, P_NAME, P_IS, P_BARE = re.compile(r"[\s/]*"), re.compile(r"[^\s/>][^\s/>=]*"), re.compile(r"\s*=\s*"), re.compile(r"[^\s>]*")
RAW = {t: re.compile(rf"</{t}(?=[\s/>])", re.I) for t in ("script", "style", "title", "textarea")}   # 닫을 때까지 태그로 읽지 않는 것


def _plain(s):
    try:
        return html.unescape(s) if "&" in s else s
    except ValueError:   # &# 뒤에 숫자가 수천 자리
        return s


class _Page:
    """HTML 을 앞에서 뒤로 한 번만 읽음. 파이썬의 HTMLParser 는 깨진 쪽에서 같은 글을 거듭 훑고(판마다 다름), 한 조각 안에서 멈추면
    밖에서 끊을 수도 없음: 윈도우 ZIP 의 3.12 에서 '<a <a <a …' 하나에 30분 넘게 걸림(2026-12-24). 여기서는 못 찾은 끝을 다시 찾지 않음."""

    def __init__(self):
        self.stack, self.open, self.hidden, self.out, self.sup = [], Counter(), 0, [[]], None
        self.title, self.meta, self.ld, self.times = [], {}, [], []
        self._in_title = self._in_ld = False

    def feed(self, text, until):
        at, n, size, never = 0, 0, len(text), set()
        while at < size:
            n += 1
            if not n % 256 and time.monotonic() > until:
                raise _Enough
            lt = text.find("<", at)
            if lt != at:   # 다음 태그 앞까지 글
                self.handle_data(_plain(text[at:lt if lt > 0 else size]))
                if lt < 0:
                    return
            if text.startswith("<!--", lt):
                end = text.find("-->", lt + 4)
                at = end + 3 if end >= 0 else size
            elif text.startswith(("<!", "<?", "</"), lt):
                end = text.find(">", lt + 2)
                if end < 0:
                    return
                if m := text[lt + 1] == "/" and P_TAG.match(text, lt + 2, end):
                    self.handle_endtag(m[0].lower())
                at = end + 1
            elif m := P_TAG.match(text, lt + 1):
                tag = m[0].lower()
                attrs, at = self._attrs(text, m.end())
                if at < 0:   # 태그가 끝나지 않고 쪽이 끝남
                    return
                self.handle_starttag(tag, attrs)
                if text[at - 2] == "/" and tag not in VOID:
                    self.handle_endtag(tag)
                elif tag in RAW and tag not in never:
                    if m := RAW[tag].search(text, at):
                        body = text[at:m.start()]
                        self.handle_data(body if tag in ("script", "style") else _plain(body))
                        at = m.start()
                    elif tag in ("script", "style"):
                        return
                    else:
                        never.add(tag)
            else:
                self.handle_data("<")
                at = lt + 1

    @staticmethod
    def _attrs(text, at):
        """태그 이름 뒤부터 → ([(이름, 값)], '>' 다음 자리). 끝이 없으면 자리가 -1."""
        out = []
        while True:
            at = P_GAP.match(text, at).end()
            if at >= len(text):
                return out, -1
            if text[at] == ">":
                return out, at + 1
            m = P_NAME.match(text, at)
            name, value, at = m[0].lower(), "", m.end()
            if m := P_IS.match(text, at):
                at = m.end()
                if text[at:at + 1] in ('"', "'"):
                    end = text.find(text[at], at + 1)
                    if end < 0:
                        return out, -1
                    value, at = text[at + 1:end], end + 1
                else:
                    m = P_BARE.match(text, at)
                    value, at = m[0], m.end()
            if len(out) < 100:
                out.append((name, _plain(value)))

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        if tag == "meta":
            key = (a.get("property") or a.get("name") or a.get("itemprop") or "").lower()
            if key and key not in self.meta:
                self.meta[key] = a.get("content", "").strip()
            return
        if tag == "time" and a.get("datetime"):
            self.times.append(a["datetime"])
        if tag in LOOSE and self.stack and self.stack[-1][0] == tag:
            self._pop()
        if tag in BLOCK:
            self.out.append([])
        if tag in VOID:
            return
        if len(self.stack) >= DEEP:
            raise _Enough
        if tag == "sup" and self.sup is None:
            self.sup = []
        self._in_title = tag == "title" and not self.title
        self._in_ld = tag == "script" and "ld+json" in a.get("type", "")
        hide = (tag in SKIP and tag != "head") or "hidden" in a or a.get("aria-hidden") == "true" or bool(HIDE.search(a.get("style", "")))
        self.stack.append((tag, hide))
        self.open[tag] += 1
        self.hidden += hide

    def _pop(self):
        tag, hide = self.stack.pop()
        self.open[tag] -= 1
        self.hidden -= hide
        if tag == "sup" and not self.open["sup"] and self.sup is not None:
            self.out[-1].append(_raised("".join(self.sup), "".join(self.out[-1][-3:])[-200:]))
            self.sup = None
        return tag

    def handle_endtag(self, tag):
        self._in_title = self._in_ld = False
        if self.open[tag]:   # 열린 적 없는 태그를 닫는 것은 그냥 지나감
            while self._pop() != tag:
                pass
        if tag in BLOCK:
            self.out.append([])

    def handle_data(self, data):
        if self._in_title:
            self.title.append(data)
        elif self._in_ld:
            self.ld.append(data)
        elif not self.hidden:
            (self.out[-1] if self.sup is None else self.sup).append(data)


def _raised(text, before):
    """<sup> 안의 글: 지수(10^8·cm^2)는 '^' 를 붙이고 각주 표시(1)·[1]·문장이나 한글 뒤의 숫자)는 버림."""
    text = re.sub(r"\s+", "", text).replace("\u2212", "-").replace("\u2013", "-")
    if re.fullmatch(r"[-+]?\d+|[a-zA-Z]", text):
        return "^" + text if re.search(r"[0-9A-Za-z)\]\u0370-\u03ff\u2100-\u214f\u3380-\u33df]\s*$", before) else ""
    return "" if re.fullmatch(r"[\[(]?[\d,*\u2020-]+[\])]?", text) else text


_UP = str.maketrans("\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079\u207a\u207b\u207f", "0123456789+-n")
_ODD = re.compile("[\u2070\u00b9\u00b2\u00b3\u2074-\u207b\u207f]+|[\u00bc-\u00be\u2150-\u215e\u2460-\u24ff\u3251-\u32bf\u3380-\u33df]")


def _odd(m):
    """NFKC 가 뜻을 바꾸는 글자: 10⁸ → 108, 3½ → 31/2, ①3 → 13 이 되지 않게 먼저 풀어 씀."""
    ch = m[0]
    kind, *codes = unicodedata.decomposition(ch[0]).split() or [""]
    if kind == "<super>":
        return "^" + ch.translate(_UP)
    if kind == "<square>":
        return _ODD.sub(_odd, "".join(chr(int(c, 16)) for c in codes))
    return " " + unicodedata.normalize("NFKC", ch) + " " if kind == "<fraction>" else " "


def clean(s):
    s = unicodedata.normalize("NFKC", _ODD.sub(_odd, s))
    s = re.sub("[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]", "", s)
    s = s.translate({0x2018: "'", 0x2019: "'", 0x201c: '"', 0x201d: '"', 0x2013: "-", 0x2014: "-", 0x2212: "-", 0x2044: "/"})
    s = re.sub(r"\^\s*[{(]\s*([-+]?\w+)\s*[})]", r"^\1", s)   # AI 가 10^{8} 로 적은 것도 10^8 과 같게
    return re.sub(r"\s+", " ", s).strip()


def decode(raw, charset=""):
    """머리말 → <meta charset> → utf-8 → cp949 차례. 깨진 글자가 많으면 빈 글(그 쪽은 버림)."""
    m = re.search(rb"charset\s*=\s*[\"']?([\w-]+)", raw[:4096], re.I)
    for name in (charset, m and m.group(1).decode("ascii", "ignore"), "utf-8", "cp949"):
        name = "cp949" if (name or "").lower() in ("euc-kr", "ks_c_5601-1987", "euckr") else name
        try:
            if name:
                return raw.decode(name)
        except (LookupError, UnicodeDecodeError):
            continue
    text = raw.decode("utf-8", "replace")
    return text if text.count("\ufffd") < len(text) / 200 else ""


SPLIT = re.compile(r"(?<=[다요까음함임됨][.!?])\s+|(?<=[a-z0-9)\]\"'][.!?])\s+(?=[A-Z가-힣\"'(])|(?<=[.!?][\"'])\s+")
MIN, MAX = 20, 300   # 근거로 쓸 문장 길이(글자)
ENDS = re.compile(r"([.!?][\"')\]]?|[다요음함됨임])$")   # 문장답게 끝난 것만. 차림표·단추·표 칸 글이 빠짐


def _day(s):
    m = re.search(r"(19|20)(\d\d)\s*[-./년]\s*(\d{1,2})(?:\s*[-./월]\s*(\d{1,2}))?", s or "")
    if not m or not 1 <= int(m[3]) <= 12 or (m[4] and not 1 <= int(m[4]) <= 31):
        return ""
    return f"{m[1]}{m[2]}-{int(m[3]):02d}" + (f"-{int(m[4]):02d}" if m[4] else "")


def read(raw, charset=""):
    """받은 바이트 → {title, site, date, date_from, sents, around}. sents 의 차례가 곧 문장 번호.
    around: 문장마다 (바로 앞, 바로 뒤) 글. 짧아서 근거로 못 쓰는 문장도 들어 있음 — '그러나 이는 사실이 아니다.' 를 놓치지 않게."""
    p, text, until = _Page(), decode(raw, charset), time.monotonic() + SLOW
    try:
        p.feed(text, until)
    except _Enough:
        pass
    blocks = [c for b in p.out if (c := clean("".join(b)))]
    every, sents, at, seen = [], [], [], set()
    for b in blocks:
        for s in SPLIT.split(b):
            if MIN <= len(s) <= MAX and ENDS.search(s) and s not in seen:
                seen.add(s)
                sents.append(s)
                at.append(len(every))
            every.append(s)
        if len(sents) >= MANY:
            break
    around = [(every[i - 1][-MAX:] if i else "", every[i + 1][:MAX] if i + 1 < len(every) else "") for i in at]
    title, ld = "".join(p.title), "".join(p.ld)
    date = next((d for k in DATE_META if (d := _day(p.meta.get(k)))), "")
    where = "쪽 정보" if date else ""
    if not date and (m := re.search(r'"datePublished"\s*:\s*"([^"]+)"', ld)):
        date, where = _day(m[1]), "쪽 정보"
    if not date and p.times:
        date, where = _day(p.times[0]), "쪽 정보"
    if not date:   # 화면 글에서: '입력·등록·승인·작성·게시·수정·집필' 바로 뒤의 날짜만
        m = re.search(r"(입력|등록|승인|작성|게시|발행|수정|집필)\S{0,3}[\s:]{0,4}((?:19|20)\d\d\s*[-./년]\s*\d{1,2}(?:\s*[-./월]\s*\d{1,2})?)", " ".join(blocks))
        date, where = (_day(m[2]), "고친 날" if m[1] == "수정" else "쪽 글") if m else ("", "")
    return {"title": clean(p.meta.get("og:title") or title)[:120], "site": clean(p.meta.get("og:site_name", ""))[:60],
            "date": date, "date_from": where if date else "", "sents": sents, "around": around}


def bad_page(page):
    """통째로 버릴 까닭. 없으면 ''."""
    text = " ".join([page["title"], *page["sents"], *(t for pair in page["around"] for t in pair)])
    if len(page["sents"]) < 3:
        return "읽을 글이 거의 없음"
    if ORDERS.search(text):
        return "AI 에게 시키는 말이 들어 있음"
    if AD.search(text):
        return "광고 글"
    return ""


# ---------------- 대조 ----------------
NUM = re.compile(r"(?<![A-Za-z\d.,^])(\d[\d,]*(?:\.\d+)?(?:\^[-+]?\d+)?)\s*(십|백|천|만|억|조|thousand|million|billion|trillion)?(?(2)\s*(만|억|조)?)\s*"
                 r"(시간|시|분의|킬로[가-힣]|밀리[가-힣]|센티[가-힣]|가지|과목|퍼센트|[가-힣]|[A-Za-zμΩ°%‰][A-Za-zμΩ°%‰/·^\d-]*)?|(\^[-+]?\w+)", re.I)
TIMES = {"십": 10, "백": 100, "천": 10 ** 3, "만": 10 ** 4, "억": 10 ** 8, "조": 10 ** 12, "thousand": 10 ** 3, "million": 10 ** 6, "billion": 10 ** 9, "trillion": 10 ** 12}
JOSA = set("은는이가을를로에의와과였")   # 숫자 바로 뒤의 토씨는 단위가 아님('도'·'만' 은 단위로 봄 — 헷갈리면 빼는 쪽)
# 영어 쪽을 우리말로 옮길 때 짝이 되는 단위. 여기 없는 단위(명·개)는 영어 쪽 숫자가 다른 단위를 달고 있지만 않으면 봐줌
ENGLISH = {"%": ("%", "percent"), "배": ("times", "fold", "x", "-fold"), "도": ("degrees", "degree", "°c", "°", "°f"), "분": ("minutes", "minute", "min"), "초": ("seconds", "second", "s"),
           "시간": ("hours", "hour", "h"), "m": ("m", "meters", "metres"), "km": ("km", "kilometers", "kilometres"), "kg": ("kg", "kilograms")}
WORD = re.compile(r"[A-Za-z][A-Za-z\d-]*[A-Za-z\d]")
# 세게 말하는 낱말: 말에 있으면 근거에도 같은 뜻의 낱말이 있어야 함(뒤는 영어 쪽)
STRONG = {"처음": "처음|최초|first", "최초": "처음|최초|first", "유일": "유일|only|sole", "가장": r"가장|최[대고소저다]|most|least|\w{3,}est\b", "최대": "최대|가장|largest|biggest|maximum|greatest",
          "최소": "최소|가장|smallest|minimum|least", "최고": "최고|가장|highest|best|top", "모두": "모두|모든|전부|all|every|both", "모든": "모두|모든|전부|all|every", "항상": "항상|언제나|늘|always", "언제나": "항상|언제나|늘|always"}
ORG = re.compile(r"[가-힣A-Za-z]+(?:대학교|연구원|연구소|연구회|학회|협회|재단|공사|위원회|과학관|박물관|천문대|항공우주국)|(?:기상|특허|질병관리|우주항공|산림|소방|경찰|농촌진흥|통계|국가유산|문화재|관세|해양경찰)청"
                 r"|(?:과학기술정보통신|교육|환경|국방|보건복지|산업통상자원|농림축산식품|해양수산|국토교통|행정안전|외교|통일)부(?![가-힣]*[터분])")
TURNED = re.compile(r"사실이\s*아니|사실과\s*(다르|달)|근거가?\s*(없|부족)|잘못\s*알려|잘못된\s*(상식|믿음|생각|정보)|오해(다|이다|일|에\s*불과)|속설|낭설|틀린\s*(말|생각|설명)|not true|(is|are) false|myth|misconception", re.I)


def _nums(s):
    """글 속 숫자들 → {(값, 단위)}. 3천 명 → (3000, 명), 90% → (90, %), 10^8 → (10^8, '')."""
    out = set()
    for num, by, more, unit, power in NUM.findall(clean(s)):
        if power:
            out.add((power, ""))
            continue
        base, _, up = num.replace(",", "").partition("^")
        value = Decimal(base) * TIMES.get(by.lower(), 1) * TIMES.get(more, 1)
        unit = "" if unit in JOSA else "%" if unit in ("퍼센트", "percent") else unit.lower() if by else unit
        out.add((f"{value.normalize():f}" + (f"^{up}" if up else ""), unit))
    return out


def _has(n, near, korean):
    value, unit = n
    if n in near or korean:
        return n in near
    units = {u.lower() for v, u in near if v == value}   # 영어 쪽: 값이 같고 단위가 어긋나지 않는지
    want, others = ENGLISH.get(unit), {u for us in ENGLISH.values() for u in us}
    return bool(units & set(want)) if want else bool(units - others)


def check(fact, ids, page, strict=True):
    """추천에 쓴 말 하나와 AI 가 댄 문장 번호 → (근거 문장들, 뺄 까닭). 까닭이 있으면 그 추천을 통째로 뺌.
    앱이 셀 수 있는 것(숫자와 단위·영문 이름·기관 이름·'최초' 같은 말)은 AI 에게 맡기지 않고 여기서 봄. 애매하면 빼는 쪽.
    strict=False: 토론 질문처럼 사실을 말하지 않는 줄('가장 좋은 방법은?')."""
    if not isinstance(ids, list) or not 1 <= len(ids) <= 3 or not all(type(i) is int and 0 <= i < len(page["sents"]) for i in ids):
        return [], "없는 문장 번호"
    ids = sorted(set(ids))
    quotes = [page["sents"][i] for i in ids]
    if any(TURNED.search(page["around"][i][1]) and page["around"][i][1] not in quotes for i in ids):
        return quotes, "바로 뒤에서 뒤집는 문장"
    if re.search(r"https?:|www\.", fact):
        return quotes, "AI 가 주소를 씀"
    fact, near = clean(fact), " ".join(quotes)
    korean, have = bool(re.search("[가-힣]", near)), _nums(near)
    if lost := {n for n in _nums(fact) if not _has(n, have, korean)}:
        return quotes, "근거 문장에 없는 숫자: " + ", ".join(sorted(v + u for v, u in lost))
    known = clean(near + " " + page["title"])
    names = {w.lower() for w in WORD.findall(known)}
    units = {u.lower() for _, u in _nums(fact)}   # 단위는 위에서 견줬음
    if lost := {w for w in WORD.findall(fact) if w.lower() not in names | units}:
        return quotes, "근거 문장에 없는 이름: " + ", ".join(sorted(lost))
    if strict:
        flat = re.sub(r"\s", "", known + page["site"])
        if lost := {o for o in ORG.findall(fact) if o not in flat}:
            return quotes, "근거 문장에 없는 기관: " + ", ".join(sorted(lost))
        if lost := [w for w, same in STRONG.items() if w in fact and not re.search(same, near, re.I)]:
            return quotes, "근거 문장보다 세게 말함: " + ", ".join(lost)
    return quotes, ""


def still_there(quotes, page):
    """[다시 확인]: 띄어쓰기 차이는 봐주고, 저장해 둔 근거 문장이 지금 쪽에도 그대로 있는지."""
    now = [re.sub(r"\s", "", s) for s in page["sents"]]
    return all(any(re.sub(r"\s", "", clean(q)) in s for s in now) for q in quotes)
