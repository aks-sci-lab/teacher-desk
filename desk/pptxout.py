"""슬라이드 조각 목록(화면이 재어 보낸 것, web/js/slides/scene.js) → 파워포인트 파일. 파이썬 기본 도구(zipfile)만 씀.

글은 글상자, 카드·말풍선은 글이 든 도형, 목록은 점 문단, 표는 파워포인트 표, 식은 파워포인트 수식(못 읽는 프로그램에는 그림),
그림은 그림, 누르는 차례는 '밝기 변화' 나타내기, 메모는 슬라이드 노트로 옮김. 화면 1px = 6350 EMU(1920×1080 → 16:9 큰 화면).
"""

import base64
import datetime
import hashlib
import io
import re
import zipfile
from html import escape as _escape

from . import omml
from .omml import readable
from .svgpath import segments

FONT = "Malgun Gothic"
SIZE = 0.94      # 맑은 고딕은 화면 글꼴(Noto Sans KR)보다 넓어 조금 작게 해야 같은 자리에서 줄이 바뀜
NATURAL = 1.2    # 파워포인트에서 '줄 간격 1.0' 의 높이(글자 크기의 몇 배). 글꼴과 거의 상관없음
ASCENT = 1.03    # 글상자 맨 위에서 첫 줄 글자 밑선까지(글자 크기의 몇 배). 학교 PC 파워포인트에서 견본 15장으로 확인(12-28)
UNSEEN = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]")   # XML 에 넣으면 파일이 안 열리는 글자
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
NS = ('xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
      'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"')
NS_MATH = (NS + ' xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" '
           'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"')
TREE = ('<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/>'
        '<a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>')


def escape(text):
    return _escape(UNSEEN.sub("", text))


def emu(v):
    return int(round(v * 6350))


def fill(c):
    return f'<a:solidFill><a:srgbClr val="{c}"/></a:solidFill>' if c else "<a:noFill/>"


def line(it):
    if not it.get("s") or not it.get("sw"):
        return "<a:ln><a:noFill/></a:ln>"
    cap = "rnd" if it.get("cap") == "round" else "flat"
    return f'<a:ln w="{emu(it["sw"])}" cap="{cap}">{fill(it["s"])}{"<a:prstDash val=%sdash%s/>" % (chr(34), chr(34)) if it.get("dash") else ""}<a:round/></a:ln>'


def xfrm(x, y, w, h, extra="", tag="a:xfrm"):
    return f'<{tag}{extra}><a:off x="{emu(x)}" y="{emu(y)}"/><a:ext cx="{max(0, emu(w))}" cy="{max(0, emu(h))}"/></{tag}>'


def either(rich, plain):
    """식을 아는 프로그램에는 rich, 모르는 프로그램에는 plain."""
    return f'<mc:AlternateContent><mc:Choice Requires="a14">{rich}</mc:Choice><mc:Fallback>{plain}</mc:Fallback></mc:AlternateContent>'


class Slide:
    def __init__(self, sc, media, load):
        self.sc, self.media, self.load, self.no = sc, media, load, 1
        self.parts, self.steps, self.rels, self.lost = [], {}, {}, list(sc.get("lost") or [])

    def add(self, xml):
        self.parts.append(xml)

    def new(self, it, kind):
        """도형 번호. kind: 나타내기에서 무엇으로 다룰지 — bg 도형, tx 글, obj 표·그림."""
        self.no += 1
        if it.get("step"):
            self.steps.setdefault(it["step"], []).append((self.no, kind))
        return self.no

    def image(self, data, mime):
        name = self.media.setdefault((hashlib.sha256(data).hexdigest(), mime), (len(self.media) + 1, data, mime))
        return self.rels.setdefault(name[0], f"rIdImg{name[0]}")

    # ---- 도형 ----
    @staticmethod
    def frame(it):
        """네모·둥근 네모·타원 → (모양 글, 자리). 테두리는 화면처럼 안쪽에 그려지게 반만큼 줄임."""
        x, y, w, h = (it[k] for k in "xywh")
        if it.get("inset") and it.get("sw"):
            q = it["sw"]
            x, y, w, h = x + q / 2, y + q / 2, w - q, h - q
        r = min(it.get("r") or 0, min(w, h) / 2)
        kind = it.get("g", "rect")
        geo = (f'<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val {int(r / min(w, h) * 100000)}"/></a:avLst></a:prstGeom>'
               if kind == "rect" and r >= .5 else f'<a:prstGeom prst="{kind}"><a:avLst/></a:prstGeom>')
        return geo, (x, y, w, h)

    @staticmethod
    def trail(it):
        a, b, c, d, e, f = it["m"]
        segs = [(s[0], *[v for j in range(1, len(s), 2) for v in (a * s[j] + c * s[j + 1] + e, b * s[j] + d * s[j + 1] + f)]) for s in segments(it["d"])]
        xs, ys = [v for s in segs for v in s[1::2]], [v for s in segs for v in s[2::2]]
        x, y, w, h = min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys)
        tag = {"M": "moveTo", "L": "lnTo", "C": "cubicBezTo"}
        out = "".join("<a:close/>" if s[0] == "Z" else f"<a:{tag[s[0]]}>" + "".join(
            f'<a:pt x="{emu(s[j] - x)}" y="{emu(s[j + 1] - y)}"/>' for j in range(1, len(s), 2)) + f"</a:{tag[s[0]]}>" for s in segs)
        geo = ('<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>'
               f'<a:path w="{max(1, emu(w))}" h="{max(1, emu(h))}"{"" if it["f"] else " fill=%snone%s" % (chr(34), chr(34))}>{out}</a:path></a:pathLst></a:custGeom>')
        return geo, (x, y, w, h)

    def shape(self, it):
        try:
            geo, where = self.trail(it) if it["g"] == "path" else self.frame(it)
        except ValueError as e:   # 선 하나 때문에 파일 전체가 실패하지 않게
            self.lost.append(f"도형: {e}")
            return
        i = self.new(it, "bg")
        rot = f' rot="{int(it["rot"] * 60000) % 21600000}"' if it["g"] != "path" and abs(it.get("rot") or 0) > .05 else ""
        self.add(f'<p:sp><p:nvSpPr><p:cNvPr id="{i}" name="도형 {i}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>{xfrm(*where, rot)}{geo}{fill(it["f"])}{line(it)}</p:spPr>'
                 '<p:txBody><a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p><a:endParaRPr lang="ko-KR"/></a:p></p:txBody></p:sp>')

    # ---- 글 ----
    @staticmethod
    def look(p, r):
        fs, c = r.get("fs") or p["fs"], r.get("c") or p["c"]
        mark = f'<a:highlight><a:srgbClr val="{r["hl"]}"/></a:highlight>' if r.get("hl") else ""
        up = ' baseline="30000"' if r.get("sup") else ""
        return (f'<a:rPr lang="ko-KR" altLang="en-US" sz="{int(round(fs * SIZE * 5)) * 10}" b="{int(bool(r.get("b")))}" spc="{int(round(-fs * 1.5))}"{up} dirty="0">'
                f'{fill(c)}{mark}<a:latin typeface="{FONT}"/><a:ea typeface="{FONT}"/><a:cs typeface="{FONT}"/></a:rPr>')

    def runs(self, p, rich):
        out, alone = "", len(p.get("runs") or []) == 1
        for r in p.get("runs") or []:
            if r.get("br"):
                out += "<a:br/>"
            elif "t" in r:
                out += f'<a:r>{self.look(p, r)}<a:t>{escape(" " + r["t"] + " " if r.get("hl") else r["t"])}</a:t></a:r>'
            elif rich:
                body, odd = omml.convert(r["mml"], sz=int(round(p["fs"] * 5)) * 10, color=r.get("c") or p["c"])
                self.lost += [f"식 조각: {t}" for t in odd]
                # 식만 있는 문단은 파워포인트가 가운데로 옮기므로 맞춤을 적어 줌
                out += f"<a14:m>{self.lone(body, p['al'])}</a14:m>" if alone else f"<a14:m><m:oMath>{body}</m:oMath></a14:m>"
            else:
                out += f'<a:r>{self.look(p, {"c": r.get("c")})}<a:t>{escape(readable(r["mml"]))}</a:t></a:r>'
        return out or '<a:endParaRPr lang="ko-KR"/>'

    @staticmethod
    def lone(body, al="l"):
        side = {"ctr": "center", "r": "right"}.get(al, "left")
        return f'<m:oMathPara><m:oMathParaPr><m:jc m:val="{side}"/></m:oMathParaPr><m:oMath>{body}</m:oMath></m:oMathPara>'

    def paragraphs(self, paras, rich):
        """문단들 → (글, 첫 줄 위쪽, 아래 끝). 화면에서 잰 줄 자리에 맞게 줄 높이와 문단 사이를 정함."""
        out, top, low = "", None, None
        for p in paras:
            nat = p["fs"] * SIZE * NATURAL
            pct = min(2, max(.7, p["lh"] / nat)) if p["n"] > 1 else 1
            y = p["y"] + p["fs"] * (1.16 - ASCENT * SIZE) - (pct - 1) * nat   # 1.16: Noto Sans KR 의 글자 위쪽
            up, down = self.tall(p)
            y -= up
            gap = 0 if low is None else max(0, y - low)
            top = y if top is None else top
            low = (y if low is None else low + gap) + nat * pct * p["n"] + up + down
            dot = (f'<a:buClr><a:srgbClr val="{p["dot"]}"/></a:buClr><a:buFont typeface="Arial"/><a:buChar char="•"/>' if p.get("dot") else "<a:buNone/>")
            indent = f' marL="{emu(36)}" indent="{-emu(28)}"' if p.get("dot") else ""
            # 낱말 가운데서 줄이 갈리지 않게: 한국어 파워포인트의 '한글 단어 잘림 허용' 은 latinLnBrk, 다른 언어판은 eaLnBrk 를 봄 → 둘 다 끔
            out += (f'<a:p><a:pPr{indent} algn="{p["al"]}" eaLnBrk="0" latinLnBrk="0" hangingPunct="0"><a:lnSpc><a:spcPct val="{int(pct * 100000)}"/></a:lnSpc>'
                    f'<a:spcBef><a:spcPts val="{int(round(gap * 50))}"/></a:spcBef>{dot}</a:pPr>{self.runs(p, rich)}</a:p>')
        return out, top, low

    @staticmethod
    def tall(p):
        """줄 안 분수가 든 한 줄: 파워포인트는 분수 높이만큼 줄을 키워 글까지 아래로 밀림 → 더 커지는 (위, 아래). 분수의 높이는 화면의 1.08배(12-28 학교 PC: 52px 가 55px)."""
        if p["n"] != 1 or p.get("mt") is None:
            return 0, 0
        fs, base = p["fs"], p["y"] + p["fs"] * 1.16   # 글자 밑선
        return max(0, (base - p["mt"]) * 1.08 - ASCENT * SIZE * fs), max(0, (p["mb"] - base) * 1.08 - (NATURAL - ASCENT) * SIZE * fs)

    @staticmethod
    def width(p):
        """글상자 너비. 한 줄이면 고쳐 쓸 자리를 조금 더 주고, 여러 줄이면 화면과 같은 자리에서 바뀌게 잰 너비에 맞춤."""
        if p["n"] == 1:
            return max(p["ix"] - p["x"] + p["iw"] * 1.06 + 12, min(p["w"], p["iw"] * 1.4))
        return min(p["w"] + min(24, p["w"] * .02), p["iw"] * 1.07 + 8)

    def text(self, it):
        i, paras, box = self.new(it, "bg" if it.get("box") else "tx"), it["paras"], it.get("box")
        _, top, low = self.paragraphs(paras, False)
        if paras[0]["al"] == "l":
            left = min(p["x"] - (36 if p.get("dot") else 0) for p in paras)
            wide = max(p["x"] - left + self.width(p) for p in paras)
        else:   # 가운데·오른쪽 맞춤: 맞추는 자리는 그대로 두고 양쪽(왼쪽)으로 넉넉히
            room = max(24, max(p["iw"] for p in paras) * .08)
            left, right = min(p["x"] for p in paras) - room, max(p["x"] + p["w"] for p in paras) + (room if paras[0]["al"] == "ctr" else 0)
            if it.get("lim"):   # 빈 그림 칸의 점선에 걸치지 않게
                left, right = max(left, it["lim"][0]), min(right, it["lim"][1])
            wide = right - left
        if box:
            geo, (x, y, w, h) = self.frame({**box, "inset": 1})
            if len(paras) == 1 and paras[0]["n"] == 1:   # 글 길이에 맞춘 말풍선은 글꼴이 달라도 한 줄에 남게 조금 넓힘
                w = max(w, 2 * (left - x) + wide)
            pad = [max(0, v) for v in (left - x, top - y, x + w - left - wide, 0)]
            body = fill(box["f"]) + line(box)
        else:
            geo, (x, y, w, h), pad, body = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>', (left, top, wide, low - top), [0] * 4, "<a:noFill/>"
        ins = " ".join(f'{k}="{emu(v)}"' for k, v in zip(("lIns", "tIns", "rIns", "bIns"), pad))
        name = it.get("name") or "글"
        head = (f'<p:cNvPr id="{i}" name="제목"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr>' if it.get("title") else
                f'<p:cNvPr id="{i}" name="{name} {i}"/><p:cNvSpPr{"" if box else " txBox=%s1%s" % (chr(34), chr(34))}/><p:nvPr/>')

        def make(rich):
            return (f'<p:sp><p:nvSpPr>{head}</p:nvSpPr><p:spPr>{xfrm(x, y, w, h)}{geo}{body}</p:spPr><p:txBody><a:bodyPr wrap="square" {ins} rtlCol="0" anchor="t"><a:noAutofit/></a:bodyPr>'
                    f'<a:lstStyle/>{self.paragraphs(paras, rich)[0]}</p:txBody></p:sp>')
        math = any("mml" in r for p in paras for r in p["runs"])
        self.add(either(make(True), make(False)) if math else make(False))

    # ---- 식 ----
    def eq(self, it):
        i, rid = self.new(it, "tx"), self.image(base64.b64decode(it["png"]), "image/png")
        body, odd = omml.convert(it["mml"], sz=int(round(it["fs"] * 5)) * 10, color=it["c"], bold=bool(it.get("b")))
        self.lost += [f"식 조각: {t}" for t in odd]
        x, y, w, h, pad = it["x"], it["y"], it["w"], it["h"], it["fs"] * .35
        name = f'<p:cNvPr id="{i}" name="식 {i}" descr="{escape(it["tex"])}"/>'
        self.add(either(
            f'<p:sp><p:nvSpPr>{name}<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>{xfrm(x, y - pad, w * 1.12 + 8, h + 2 * pad)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>'
            '<p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="l"/>'
            f'<a14:m>{self.lone(body)}</a14:m></a:p></p:txBody></p:sp>',
            f'<p:sp><p:nvSpPr>{name}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>{xfrm(x, y, w, h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></a:blipFill></p:spPr>'
            '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="ko-KR"/><a:t> </a:t></a:r></a:p></p:txBody></p:sp>'))

    # ---- 표·그림 ----
    def table(self, it):
        i = self.new(it, "obj")

        def edge(tag, e):
            return f'<a:{tag} w="{emu(e["w"])}">{fill(e["c"])}</a:{tag}>' if e else f'<a:{tag} w="0"><a:noFill/></a:{tag}>'

        def make(rich):
            rows, above = "", {}
            for row in it["rows"]:
                cells = ""
                for j, c in enumerate(row["cells"]):
                    text = self.paragraphs([c], rich)[0] if c.get("runs") else '<a:p><a:endParaRPr lang="ko-KR"/></a:p>'
                    side, up = c["pad"]
                    cells += (f'<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>{text}</a:txBody><a:tcPr marL="{emu(side)}" marR="{emu(side * .6)}" marT="{emu(up * .8)}" marB="{emu(up * .8)}" anchor="ctr">'
                              f'{edge("lnL", None)}{edge("lnR", None)}{edge("lnT", above.get(j))}{edge("lnB", c["line"])}{fill(c["f"])}</a:tcPr></a:tc>')
                above = {j: c["line"] for j, c in enumerate(row["cells"])}
                rows += f'<a:tr h="{emu(row["h"])}">{cells}</a:tr>'
            grid = "".join(f'<a:gridCol w="{emu(w)}"/>' for w in it["cols"])
            return (f'<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="{i}" name="표 {i}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>'
                    f'{xfrm(it["x"], it["y"], it["w"], it["h"], tag="p:xfrm")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">'
                    f'<a:tbl><a:tblPr firstRow="1"/><a:tblGrid>{grid}</a:tblGrid>{rows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>')
        math = any("mml" in r for row in it["rows"] for c in row["cells"] for r in c.get("runs") or [])
        self.add(either(make(True), make(False)) if math else make(False))

    def pic(self, it):
        data, mime = self.load(it["src"]) if it.get("src") else (base64.b64decode(it["data"]), "image/png")
        i, rid = self.new(it, "obj"), self.image(data, mime)
        self.add(f'<p:pic><p:nvPicPr><p:cNvPr id="{i}" name="그림 {i}" descr="{escape(it.get("alt") or "")}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>'
                 f'<p:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>{xfrm(*(it[k] for k in "xywh"))}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>')

    # ---- 누르는 차례 ----
    def timing(self):
        if not self.steps:
            return ""
        n = 2

        def new():
            nonlocal n
            n += 1
            return n
        clicks = build = ""
        for step in sorted(self.steps):
            inner = ""
            for j, (sid, kind) in enumerate(self.steps[step]):
                a, b, c = new(), new(), new()
                to = f'<p:tgtEl><p:spTgt spid="{sid}"/></p:tgtEl>'
                group = "" if kind == "obj" else ' grpId="0"'
                inner += (f'<p:par><p:cTn id="{a}" presetID="10" presetClass="entr" presetSubtype="0" fill="hold"{group} nodeType="{"withEffect" if j else "clickEffect"}">'
                          f'<p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id="{b}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>{to}'
                          '<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>'
                          f'<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="{c}" dur="400"/>{to}</p:cBhvr></p:animEffect></p:childTnLst></p:cTn></p:par>')
                if kind != "obj":
                    build += f'<p:bldP spid="{sid}" grpId="0"{" animBg=%s1%s" % (chr(34), chr(34)) if kind == "bg" else ""}/>'
            o, q = new(), new()
            clicks += (f'<p:par><p:cTn id="{o}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="{q}" fill="hold">'
                       f'<p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>{inner}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>')
        return ('<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek">'
                f'<p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>{clicks}</p:childTnLst></p:cTn>'
                '<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>'
                '<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst>'
                + (f"<p:bldLst>{build}</p:bldLst>" if build else "") + "</p:timing>")

    def xml(self):
        for it in self.sc["items"]:
            getattr(self, {"shape": "shape", "text": "text", "eq": "eq", "table": "table", "pic": "pic"}[it["k"]])(it)
        return (HEAD + f'<p:sld {NS_MATH}><p:cSld><p:bg><p:bgPr>{fill(self.sc["bg"])}<a:effectLst/></p:bgPr></p:bg><p:spTree>{TREE}{"".join(self.parts)}</p:spTree></p:cSld>'
                f'<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>{self.timing()}</p:sld>')


# ---- 파일 뼈대(테마·바탕·메모) ----
PALETTE = dict(ink="14213D", soft="4A5568", line="D3DAE4", main="2B6CB0", main2="DCE8F6", main3="A9C6E6", point="B5651D", point2="F6E3CC")   # 파워포인트 색 고르기에 뜨는 색(theme.js 의 색)
CLR_MAP = ('<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" '
           'hlink="hlink" folHlink="folHlink"/>')
WHITE = f'<p:bg><p:bgPr>{fill("FFFFFF")}<a:effectLst/></p:bgPr></p:bg>'


def theme(p):
    c = lambda n, v: f'<a:{n}><a:srgbClr val="{v}"/></a:{n}>'
    colors = "".join(c(n, v) for n, v in (("dk1", p["ink"]), ("lt1", "FFFFFF"), ("dk2", p["soft"]), ("lt2", p["main2"]), ("accent1", p["main"]), ("accent2", p["point"]), ("accent3", p["main3"]),
                                          ("accent4", p["point2"]), ("accent5", p["soft"]), ("accent6", p["line"]), ("hlink", p["main"]), ("folHlink", p["soft"])))
    font = f'<a:latin typeface="{FONT}"/><a:ea typeface="{FONT}"/><a:cs typeface=""/>'
    ph = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
    lines = "".join(f'<a:ln w="{w}">{ph}<a:prstDash val="solid"/></a:ln>' for w in (6350, 12700, 19050))
    return (HEAD + f'<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="업무 데스크"><a:themeElements><a:clrScheme name="슬라이드 색">{colors}</a:clrScheme>'
            f'<a:fontScheme name="슬라이드 글꼴"><a:majorFont>{font}</a:majorFont><a:minorFont>{font}</a:minorFont></a:fontScheme><a:fmtScheme name="기본"><a:fillStyleLst>{ph * 3}</a:fillStyleLst>'
            f'<a:lnStyleLst>{lines}</a:lnStyleLst><a:effectStyleLst>{"<a:effectStyle><a:effectLst/></a:effectStyle>" * 3}</a:effectStyleLst><a:bgFillStyleLst>{ph * 3}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>')


def rels(rows):
    return (HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + "".join(f'<Relationship Id="{i}" Type="{t if t.startswith("http") else REL + t}" Target="{to}"/>' for i, t, to in rows) + "</Relationships>")


def note_body(lines):
    """메모 줄들. 줄은 글이거나, 글과 식({mml})이 섞인 조각 목록."""
    say = lambda row: row if isinstance(row, str) else "".join(p["t"] if "t" in p else readable(p["mml"]) for p in row)
    text = "".join(f'<a:p><a:r><a:rPr lang="ko-KR"/><a:t>{escape(say(row))}</a:t></a:r></a:p>' for row in lines or [""])
    return ('<p:sp><p:nvSpPr><p:cNvPr id="2" name="슬라이드"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr>'
            '<p:spPr><a:xfrm><a:off x="685800" y="1143000"/><a:ext cx="5486400" cy="3086100"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>'
            '<p:sp><p:nvSpPr><p:cNvPr id="3" name="메모"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>'
            '<p:spPr><a:xfrm><a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>'
            f'<p:txBody><a:bodyPr/><a:lstStyle/>{text}</p:txBody></p:sp>')


def build(scenes, title, notes=True, load=None, palette=PALETTE):
    """조각 목록들 → (파일 바이트, 못 옮긴 것 {장 번호: [...]}). load(이름): 저장해 둔 그림 → (바이트, 형식)."""
    out, types, media, lost = io.BytesIO(), [], {}, {}
    z = zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED)

    def put(name, text, kind=None):
        z.writestr(name, text)
        if kind:
            types.append(f'<Override PartName="/{name}" ContentType="application/vnd.openxmlformats-officedocument.{kind}+xml"/>')
    head = (f'<a:lvl1pPr algn="l"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:buNone/><a:defRPr sz="3000" b="1">{fill(palette["ink"])}<a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/></a:defRPr></a:lvl1pPr>')
    holder = (f'<p:sp><p:nvSpPr><p:cNvPr id="2" name="제목"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>{xfrm(128, 140, 1664, 90)}'
              '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0"/><a:lstStyle/><a:p><a:r><a:rPr lang="ko-KR"/><a:t>제목</a:t></a:r></a:p></p:txBody></p:sp>')
    put("ppt/slideMasters/slideMaster1.xml", HEAD + f'<p:sldMaster {NS}><p:cSld>{WHITE}<p:spTree>{TREE}{holder}</p:spTree></p:cSld>{CLR_MAP}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/>'
        f'</p:sldLayoutIdLst><p:txStyles><p:titleStyle>{head}</p:titleStyle><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>', "presentationml.slideMaster")
    put("ppt/slideMasters/_rels/slideMaster1.xml.rels", rels([("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"), ("rId2", "theme", "../theme/theme1.xml")]))
    put("ppt/slideLayouts/slideLayout1.xml", HEAD + f'<p:sldLayout {NS} type="titleOnly" preserve="1"><p:cSld name="제목만"><p:spTree>{TREE}{holder}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>',
        "presentationml.slideLayout")
    put("ppt/slideLayouts/_rels/slideLayout1.xml.rels", rels([("rId1", "slideMaster", "../slideMasters/slideMaster1.xml")]))
    put("ppt/theme/theme1.xml", theme(palette), "theme")
    pres = [("rId1", "slideMaster", "slideMasters/slideMaster1.xml"), ("rId3", "theme", "theme/theme1.xml")]
    if notes:
        put("ppt/theme/theme2.xml", theme(palette), "theme")
        put("ppt/notesMasters/notesMaster1.xml", HEAD + f'<p:notesMaster {NS}><p:cSld>{WHITE}<p:spTree>{TREE}{note_body(["메모"])}</p:spTree></p:cSld>{CLR_MAP}</p:notesMaster>', "presentationml.notesMaster")
        put("ppt/notesMasters/_rels/notesMaster1.xml.rels", rels([("rId1", "theme", "../theme/theme2.xml")]))
        pres.append(("rId2", "notesMaster", "notesMasters/notesMaster1.xml"))
    ids = ""
    for n, sc in enumerate(scenes, 1):
        s = Slide(sc, media, load)
        put(f"ppt/slides/slide{n}.xml", s.xml(), "presentationml.slide")
        rows = [("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml")]
        if notes and sc.get("note"):
            put(f"ppt/notesSlides/notesSlide{n}.xml", HEAD + f'<p:notes {NS}><p:cSld><p:spTree>{TREE}{note_body(sc["note"])}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>',
                "presentationml.notesSlide")
            put(f"ppt/notesSlides/_rels/notesSlide{n}.xml.rels", rels([("rId1", "notesMaster", "../notesMasters/notesMaster1.xml"), ("rId2", "slide", f"../slides/slide{n}.xml")]))
            rows.append(("rId2", "notesSlide", f"../notesSlides/notesSlide{n}.xml"))
        kinds = {no: mime for no, _, mime in media.values()}
        rows += [(rid, "image", f"../media/image{no}.{'png' if kinds[no] == 'image/png' else 'jpeg'}") for no, rid in s.rels.items()]
        put(f"ppt/slides/_rels/slide{n}.xml.rels", rels(rows))
        pres.append((f"rId{n + 9}", "slide", f"slides/slide{n}.xml"))
        ids += f'<p:sldId id="{255 + n}" r:id="rId{n + 9}"/>'
        if s.lost:
            lost[n] = s.lost
    for no, data, mime in media.values():
        z.writestr(f"ppt/media/image{no}.{'png' if mime == 'image/png' else 'jpeg'}", data, zipfile.ZIP_STORED)
    master = '<p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst>' if notes else ""
    put("ppt/presentation.xml", HEAD + f'<p:presentation {NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>{master}<p:sldIdLst>{ids}</p:sldIdLst>'
        f'<p:sldSz cx="{emu(1920)}" cy="{emu(1080)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>', "presentationml.presentation.main")
    put("ppt/_rels/presentation.xml.rels", rels(pres))
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    put("docProps/core.xml", HEAD + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" '
        f'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>{escape(title)}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">{now}</dcterms:created></cp:coreProperties>')
    put("docProps/app.xml", HEAD + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>TeacherDesk</Application></Properties>')
    put("_rels/.rels", rels([("rId1", "officeDocument", "ppt/presentation.xml"), ("rId2", "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"),
                            ("rId3", "extended-properties", "docProps/app.xml")]))
    put("[Content_Types].xml", HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>' + "".join(types)
        + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
        '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>')
    z.close()
    return out.getvalue(), lost
