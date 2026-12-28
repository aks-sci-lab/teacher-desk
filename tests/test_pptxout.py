"""차시 슬라이드를 파워포인트로 저장(desk/pptxout.py·omml.py·svgpath.py, /api/lesson-slides/<id>/pptx) 시험.

tests/slide_scenes.json: 지어낸 원고 9장(장 종류마다 하나)과, 그것을 진짜 브라우저에서 web/js/slides/scene.js 로 읽은 조각 목록(식 그림은 1px 로 바꿈).
"""
import base64
import copy
import io
import json
import math
import re
import unittest
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from desk import lessons, omml, pptxout, svgpath
from tests.fake_slides import PNG, fake_bundle
from tests.test_classroom_api import ApiBase

A, M, P = ("{http://schemas.openxmlformats.org/%s}" % x for x in ("drawingml/2006/main", "officeDocument/2006/math", "presentationml/2006/main"))
MC = "{http://schemas.openxmlformats.org/markup-compatibility/2006}"
DATA = json.loads((Path(__file__).parent / "slide_scenes.json").read_text(encoding="utf-8"))
MATH = re.compile(r"\$[^$]+\$")


def flat(s):
    return re.sub(r"[\s\u00a0^]+", "", s)


def opened(raw):
    z = zipfile.ZipFile(io.BytesIO(raw))
    return z, {n: ET.fromstring(z.read(n)) for n in z.namelist() if n.endswith((".xml", ".rels"))}


def said(slide):
    """원고 한 장의 글 조각들과 식 줄 수."""
    out, eqs = [slide.get("eye") or slide.get("sec") or "", slide.get("title") or ""], 0
    for x in (x for col in slide["cols"] for x in col):
        if x["t"] == "eq":
            eqs += 1
            out += [x.get("no", ""), (x.get("bubble") or {}).get("text", "")]
        elif x["t"] == "table":
            out += x["head"] + [c for r in x["rows"] for c in r]
        elif x["t"] == "list":
            out += x["items"]
        elif x["t"] == "fig":
            out.append(x.get("say", ""))
        else:
            out += [x.get("head", ""), x.get("text", "")]
    return out, eqs


def text(*runs, **k):
    p = {"runs": list(runs), "fs": 34, "n": 1, "lh": 49, "y": 100, "x": 128, "w": 800, "ix": 128, "iw": 200, "al": "l", "c": "14213D"}
    return {"k": "text", "step": 0, "paras": [{**p, **k}]}


def page(*items):
    return {"id": "s1", "bg": "EEF1F5", "note": [], "items": list(items), "lost": []}


X = '<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>x</mi></math>'


class Deck(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw, cls.lost = pptxout.build(copy.deepcopy(DATA["scenes"]), "가짜 <용수철>")
        cls.zip, cls.xml = opened(cls.raw)

    def test_every_word_and_equation_is_there(self):
        self.assertEqual(self.lost, {})
        for n, slide in enumerate(DATA["slides"], 1):
            root = copy.deepcopy(self.xml[f"ppt/slides/slide{n}.xml"])
            for alt in root.iter(MC + "AlternateContent"):
                alt.remove(alt.find(MC + "Fallback"))
            have, (words, eqs) = flat("".join(t.text or "" for t in root.iter(A + "t"))), said(slide)
            for piece in (p for w in words for part in MATH.split(w) for p in part.split("\n")):
                self.assertIn(flat(piece), have, f"{n}장")
            self.assertEqual(len(list(root.iter(M + "oMath"))), eqs + sum(len(MATH.findall(w)) for w in words), f"{n}장 식 수")

    def test_parts_point_to_real_files(self):
        for name, root in self.xml.items():
            if name.endswith(".rels"):
                here = Path(name).parent.parent
                for r in root:
                    target = (Path("/") / here / r.get("Target")).resolve().relative_to(Path("/").resolve()).as_posix()
                    self.assertIn(target, self.zip.namelist(), name)
        for part in self.xml["[Content_Types].xml"]:
            if part.get("PartName"):
                self.assertIn(part.get("PartName")[1:], self.zip.namelist())

    def test_clicks_come_in_order(self):
        """누르는 횟수는 원고의 차례 수와 같고, 가리키는 도형이 그 장에 있음."""
        for n, slide in enumerate(DATA["slides"], 1):
            root = self.xml[f"ppt/slides/slide{n}.xml"]
            steps = {x["step"] for col in slide["cols"] for x in col} - {0}
            self.assertEqual(sum(c.get("nodeType") == "clickEffect" for c in root.iter(P + "cTn")), len(steps), f"{n}장")
            ids = {c.get("id") for c in root.iter(P + "cNvPr")}
            self.assertLessEqual({t.get("spid") for t in root.iter(P + "spTgt")}, ids)

    def test_notes_can_be_left_out(self):
        note = "".join(self.xml["ppt/notesSlides/notesSlide1.xml"].itertext())
        self.assertIn("(1/2)kx²", note)   # 메모 속 식은 읽을 수 있는 글자로
        raw, _ = pptxout.build(copy.deepcopy(DATA["scenes"]), "가짜", notes=False)
        z, _ = opened(raw)
        self.assertFalse([n for n in z.namelist() if "notes" in n.lower()])
        self.assertNotIn("식이 든 메모", "".join(z.read(n).decode("utf-8", "ignore") for n in z.namelist() if n.endswith(".xml")))


class Pieces(unittest.TestCase):
    def slide(self, *items, **k):
        raw, lost = pptxout.build([page(*items)], "가", **k)
        z, xml = opened(raw)
        return z, xml["ppt/slides/slide1.xml"], lost

    def test_lone_equation_keeps_its_side(self):
        """식만 있는 문단은 파워포인트가 가운데로 옮김(12-28 학교 PC, 표 칸) → 맞춤을 적음."""
        for al, want in (("l", "left"), ("ctr", "center"), ("r", "right")):
            _, root, _ = self.slide(text({"mml": X}, al=al))
            self.assertEqual([j.get(M + "val") for j in root.iter(M + "jc")], [want])
        _, root, _ = self.slide(text({"t": "값 "}, {"mml": X}))
        self.assertEqual(list(root.iter(M + "jc")), [])

    def test_line_with_a_fraction_is_not_pushed_down(self):
        """글 속 분수(12-28 학교 PC, 렌즈 8장): 파워포인트가 분수만큼 줄을 키우므로 상자를 그만큼 위에서 시작."""
        where = lambda **k: next((int(o.get("y")), int(e.get("cy"))) for s in self.slide(text({"t": "대입 "}, {"mml": X}, fs=30, lh=43.5, **k))[1].iter(A + "xfrm") for o, e in [(s.find(A + "off"), s.find(A + "ext"))] if e.get("cx") != "0")
        y, h = where()
        self.assertEqual(where(mt=108, mb=139), (y, h))                       # 줄보다 작은 식
        up, tall = where(mt=101, mb=153)                                      # 밑선 134.8 에서 위로 34, 아래로 18
        self.assertTrue(6 < (y - up) / pptxout.emu(1) < 10 and (up + tall) > (y + h), (y - up) / pptxout.emu(1))
        self.assertEqual(where(mt=101, mb=153, n=2), where(n=2))

    def test_words_stay_inside_an_empty_picture(self):
        """빈 그림 칸의 가운데 글: 고쳐 쓸 자리를 주되 점선에 걸치지 않게."""
        t = {**text({"t": "그림 설명"}, x=163, w=650, ix=165, iw=646, n=2, al="ctr"), "lim": [140, 836]}
        x = opened(pptxout.build([page(t)], "가")[0])[1]["ppt/slides/slide1.xml"].find(f".//{P}sp/{P}spPr/{A}xfrm")
        left, wide = int(x.find(f"{A}off").get("x")), int(x.find(f"{A}ext").get("cx"))
        self.assertEqual((left, left + wide), (pptxout.emu(140), pptxout.emu(836)))

    def test_broken_letters_do_not_break_the_file(self):
        _, root, _ = self.slide(text({"t": "가\x0b<나>&\ud800"}))
        self.assertIn("가<나>&", "".join(t.text or "" for t in root.iter(A + "t")))

    def test_stored_picture_by_name(self):
        pic = {"k": "pic", "x": 0, "y": 0, "w": 10, "h": 10, "step": 0, "alt": '"따옴"'}
        z, _, _ = self.slide({**pic, "src": "a.jpg"}, {**pic, "data": base64.b64encode(PNG).decode()}, load=lambda name: (name.encode(), "image/jpeg"))
        self.assertEqual((z.read("ppt/media/image1.jpeg"), z.read("ppt/media/image2.png")), (b"a.jpg", PNG))

    def test_unknown_shape_is_told_not_fatal(self):
        one = {"k": "shape", "g": "path", "m": [1, 0, 0, 1, 0, 0], "f": "FFFFFF", "s": None, "sw": 0, "step": 0}
        _, root, lost = self.slide({**one, "d": "M0 0L10 10"}, {**one, "d": "엉뚱"})
        self.assertEqual(len(list(root.iter(A + "custGeom"))), 1)
        self.assertEqual(list(lost), [1])


class Math(unittest.TestCase):
    def tags(self, inner, **k):
        out, odd = omml.convert(f"<math>{inner}</math>", **k)
        root = ET.fromstring(f'<r xmlns:m="{M[1:-1]}" xmlns:a="{A[1:-1]}">{out}</r>')
        return root, [n.tag.split("}")[1] for n in root.iter() if n.tag.startswith(M)], odd

    def test_shapes_of_equations(self):
        x, y = "<mi>x</mi>", "<mn>2</mn>"
        for inner, want in ((f"<mfrac>{x}{y}</mfrac>", "f"), (f"<msup>{x}{y}</msup>", "sSup"), (f"<msubsup>{x}{y}{y}</msubsup>", "sSubSup"), (f"<msqrt>{x}</msqrt>", "rad"),
                            (f"<mover>{x}<mo>→</mo></mover>", "acc"), (f"<mtable><mtr><mtd>{x}</mtd></mtr></mtable>", "m"), (f"<menclose notation='updiagonalstrike'>{x}</menclose>", "borderBox")):
            with self.subTest(want=want):
                _, tags, odd = self.tags(inner)
                self.assertIn(want, tags)
                self.assertFalse(odd)

    def test_integral_takes_what_follows(self):
        root, _, _ = self.tags("<msubsup><mo>∫</mo><mn>0</mn><mi>x</mi></msubsup><mi>F</mi><mi>d</mi><mo>=</mo><mi>W</mi>")
        nary = root.find(M + "nary")
        self.assertEqual("".join(nary.find(M + "e").itertext()), "Fd")
        self.assertEqual([n.tag for n in root], [M + "nary", M + "r", M + "r"])

    def test_unknown_tag_is_told(self):
        root, _, odd = self.tags("<mglyphx><mi>q</mi></mglyphx>")
        self.assertEqual((odd, "".join(root.itertext())), ({"mglyphx"}, "q"))

    def test_readable(self):
        for inner, want in (("<mfrac><mn>1</mn><mn>2</mn></mfrac><mi>k</mi><msup><mi>x</mi><mn>2</mn></msup>", "(1/2)kx²"), ("<msub><mi>x</mi><mn>1</mn></msub><mo>=</mo><msqrt><mi>k</mi></msqrt>", "x₁ = √k")):
            self.assertEqual(omml.readable(f"<math>{inner}</math>"), want)

    def test_no_entities(self):
        with self.assertRaises(ValueError):
            omml.convert('<!DOCTYPE m [<!ENTITY a "b">]><math><mi>&a;</mi></math>')


class Paths(unittest.TestCase):
    def test_lines_and_curves(self):
        self.assertEqual(svgpath.segments("m1 1 2 0v3H0z"), [("M", 1, 1), ("L", 3, 1), ("L", 3, 4), ("L", 0, 4), ("Z",)])
        self.assertEqual(svgpath.segments("M0 0Q3 3 6 0")[1], ("C", 2, 2, 4, 2, 6, 0))

    def test_arc_stays_on_the_circle(self):
        out = svgpath.segments("M10 0A10 10 0 0 1-10 0")
        self.assertEqual([s[0] for s in out], ["M", "C", "C"])
        self.assertTrue(all(math.isclose(math.hypot(*s[-2:]), 10, abs_tol=1e-6) for s in out))

    def test_bad_path(self):
        for d in ("", "L1 1", "M1", "M0 0X3", "M0 0A1 1 0 2 0 3 3"):
            with self.subTest(d=d), self.assertRaises(ValueError):
                svgpath.segments(d)


class Api(ApiBase):
    def test_save_and_bad_pieces(self):
        self.req("POST", "/api/lessons/courses", {"subj": "가짜물리", "classes": ["2-1"]})
        lessons.add_steps(self.app.db, lessons.all_courses(self.app.db)[0]["id"], [("", "가")])
        step = self.app.db.one("SELECT id FROM lesson_steps")["id"]
        from desk import slidestore
        got, _ = slidestore.open_bundle(self.app.db, self.app.config.data_dir, step, fake_bundle())
        url = f"/api/lesson-slides/{got['id']}/pptx"
        code, r = self.req("POST", url, {"scenes": DATA["scenes"], "notes": True})
        self.assertEqual((code, r["lost"]), (200, {}))
        _, xml = opened(base64.b64decode(r["file"]))
        self.assertEqual(sum(n.startswith("ppt/slides/slide") for n in xml), 9)
        pic = {"k": "pic", "x": 0, "y": 0, "w": 1, "h": 1, "step": 0}
        for scenes in (None, [], ["가"], [{}], [page({"k": "모름"})], [page(text({"mml": "<math>"}))], [page({**pic, "src": "../../desk.db"})], [page({**pic, "src": 3})]):
            with self.subTest(scenes=scenes):
                self.assertEqual(self.req("POST", url, {"scenes": scenes})[0], 400)
        self.assertEqual(self.req("POST", "/api/lesson-slides/999/pptx", {"scenes": DATA["scenes"]})[0], 400)


if __name__ == "__main__":
    unittest.main()
