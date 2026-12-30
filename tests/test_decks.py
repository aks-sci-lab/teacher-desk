"""밖에서 만든 HTML 슬라이드 묶음(desk/decks.py·deckclean.py): 거르기, 넣기·다시 넣기·되돌리기, 판마다 장 번호. 가짜 덱, 학생 정보 없음."""
import io
import json
import unittest
import zipfile

from desk import deckclean, decks, undo
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env

SVG = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><script>1</script><rect width="9" height="9"/></svg>'


def page(name, title, body="", brow=""):
    return f'<section id="{name}" class="alt"><p class="eyebrow">{brow}</p><h2>{title}</h2>{body}<aside>정답은 42</aside></section>'


def pack(slides, **info):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("deck.json", json.dumps({"title": "가짜 덱", "order": list(slides), "cover": next(iter(slides)), **info}))
        z.writestr("deck.css", "@import url(https://x.example/a.css);.card{color:red}.b{background:url(//x.example/a.png);margin:1px}")
        for k, v in slides.items():
            z.writestr(f"slides/{k}.html", v)
        z.writestr("img/q1.svg", SVG)
    return b.getvalue()


BASE = {"cover": page("cover", "운동량"), "a": page("a", "충돌", '<p class="fragment">식 <img src="img/q1.svg" alt="p"></p>', "충돌 · 44쪽"),
        "rest": page("rest", "", "", "쉬는 시간 10:40"), "b": page("b", "충돌", "", "탄성 · 46쪽"), "c": page("c", "회전", "", "회전 · 53쪽")}


class Clean(unittest.TestCase):
    def test_nothing_dangerous_is_left(self):
        bad = ("<script>alert(1)</script>", "<SCRIPT src=//x></SCRIPT>", '<p onclick="a()">글</p>', '<a href="javascript:a()">글</a>', '<iframe src="//x"></iframe>',
               '<svg><foreignObject><p onload=x>1</p></foreignObject><use href="//x"/><animate attributeName="x"/></svg>', '<img src="https://x.example/a.png">',
               '<img src="data:image/svg+xml,x" onerror="a()">', '<img src="img/../../a.png">', '<p style="background:url(https://x.example)">글</p>',
               '<p style="background:u\\72l(//x)">글</p>', '<svg><rect fill="url(//x.example#a)"/></svg>', '<style>p{color:red}</style>', '<object data=x></object><embed src=x>',
               '<form action="//x"><input></form>', '<meta http-equiv="refresh" content="0;url=//x">', '<base href="//x">', '<p style="background:image-set(\'//x\' 1x)">글</p>',
               '<!--<script>--><p>글</p>', '<math><mtext><img src=x onerror=a()></mtext></math>', '<p title="a" srcset="//x">글</p>')
        for html in bad:
            got = deckclean.slide(f"<section>{html}</section>")["html"]
            self.assertNotRegex(got, r"(?i)<(?!/?(?:section|p|svg|rect|img)\b)|\son\w+=|//|javascript|url\(|image-set|srcset|href", html)
            self.assertTrue(got.startswith("<section>") and got.endswith("</section>"), html)

    def test_keeps_what_slides_use(self):
        html = ('<section id="a" class="dark" style="display:flex"><p class="fragment" data-fragment-index="2">가 &lt; 나<br></p>'
                '<table><tr><td colspan="2">표</td></tr></table><svg viewbox="0 0 9 9"><g transform="rotate(3)"><text x="1" dy="2" font-size="9">m<tspan>1</tspan></text>'
                '<line x1="0" marker-end="url(#h)"></line></g></svg></section>')
        self.assertEqual(deckclean.slide(html)["html"], html)
        self.assertEqual(deckclean.slide(html)["lost"], [])

    def test_memo_is_taken_out(self):
        s = deckclean.slide("<section><p>문제</p><aside><p>정답 <b>42</b></p><aside>안쪽</aside><p>둘째 줄</p></aside><p>끝</p></section>")
        self.assertEqual(s["html"], "<section><p>문제</p><p>끝</p></section>")
        self.assertEqual(s["notes"], "정답 42안쪽\n둘째 줄")

    def test_css(self):
        self.assertEqual(deckclean.css("@font-face{src:url(x)}@keyframes r{from{opacity:0}}.a{fill:url(#g);background:url(x);color:red}/*x*/"),
                         "@keyframes r{from{opacity:0}}.a{fill:url(#g);;color:red}")


class Decks(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.addCleanup(self.env.close)
        self.db, self.dir = self.env.db, self.env.config.data_dir

    def put(self, slides=BASE, **info):
        return decks.put(self.db, self.dir, pack(slides, **info))

    def files(self):
        return sorted(p.name for p in (self.dir / "lesson-decks").iterdir())

    def test_put_and_view(self):
        d, said, _ = self.put(edition="12-28 판", subj="물리학")
        got = decks.view(self.db, self.dir, d["id"])
        self.assertEqual([(s["title"], s["skip"]) for s in got["slides"]],
                         [("운동량", True), ("충돌 (2장)", False), ("쉬는 시간 10:40 (3장)", True), ("충돌 (4장)", False), ("회전", False)])
        self.assertNotIn("42", "".join(s["html"] for s in got["slides"]))
        self.assertEqual(got["slides"][1]["notes"], "정답은 42")
        self.assertTrue(got["pics"]["q1.svg"].startswith("data:image/svg+xml;base64,"))
        self.assertNotIn("example", got["css"])
        self.assertTrue(any("공통 모양" in x for x in said), said)
        self.assertEqual((d["edition"], d["subj"], d["n"]), ("12-28 판", "물리학", 5))

    def test_again_undo_delete(self):
        a, _, first = self.put()
        b, _, again = self.put({k: BASE[k] for k in ("cover", "a")})
        self.assertEqual((a["id"], b["n"], len(decks.all_decks(self.db))), (b["id"], 2, 1))
        self.assertEqual(len(self.files()), 2)                                   # 되돌릴 수 있는 앞 판도 둠
        decks.restore(self.db, undo.take(self.db, again)[1])
        self.assertEqual(decks.view(self.db, self.dir, a["id"])["n"], 5)
        gone = decks.delete(self.db, self.dir, a["id"])
        self.assertEqual(decks.all_decks(self.db), [])
        decks.restore(self.db, undo.take(self.db, gone)[1])
        self.assertEqual(len(decks.view(self.db, self.dir, a["id"])["slides"]), 5)
        decks.restore(self.db, undo.take(self.db, first)[1])
        self.assertEqual(decks.all_decks(self.db), [])

    def test_undo_does_not_cover_a_new_one(self):
        d, _, _ = self.put()
        gone = decks.delete(self.db, self.dir, d["id"])
        self.put()
        with self.assertRaises(decks.DeckError):
            decks.restore(self.db, undo.take(self.db, gone)[1])

    def test_old_number_finds_the_same_slide(self):
        old = self.put()[0]
        self.put({"cover": BASE["cover"], "new": page("new", "새 장"), "a": BASE["a"], "c": BASE["c"]})
        at = lambda no: (lambda r: r and (r["slide"], r["no"]))(decks.here(self.db, old["ver"], no))
        self.assertEqual([at(n) for n in range(7)], [None, ("cover", 1), ("a", 3), ("a", 3), ("a", 3), ("c", 4), None])   # 없어진 장이면 앞쪽 장
        self.assertIsNone(decks.here(self.db, 999, 1))

    def test_refuses(self):
        for raw in (b"", b"PK", b"hello", pack({"a/b": "x"}), pack({"a": "x"}, order=["a", "a"]), pack({"a": "x"}, order=[]), pack({"a": "x"}, order=["z"])):
            with self.assertRaises(decks.DeckError):
                decks.put(self.db, self.dir, raw)
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w") as z:
            z.writestr("../deck.json", "{}")
        with self.assertRaises(decks.DeckError):
            decks.read(b.getvalue())
        self.assertEqual(decks.all_decks(self.db), [])


class Api(ApiBase):
    def test_undo_through_api(self):
        d, _, token = decks.put(self.env.db, self.env.config.data_dir, pack(BASE))
        self.assertEqual(self.req("GET", "/api/lesson-decks")[1]["decks"][0]["n"], 5)
        self.assertEqual(self.req("GET", f"/api/lesson-decks/{d['id']}")[1]["slides"][0]["id"], "cover")
        s, r = self.req("DELETE", f"/api/lesson-decks/{d['id']}")
        self.assertEqual((s, self.req("GET", f"/api/lesson-decks/{d['id']}")[0]), (200, 400))
        self.assertEqual(self.req("POST", "/api/undo", {"undo": r["undo"]})[0], 200)
        self.assertEqual(len(self.req("GET", "/api/lesson-decks")[1]["decks"]), 1)


if __name__ == "__main__":
    unittest.main()
