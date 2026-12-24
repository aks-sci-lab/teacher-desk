"""차시 슬라이드 (PR 1, desk/lessonslides.py·slidesvg.py·slidestore.py·desk/api/lessonslides.py) 시험. 원고는 지어낸 것(tests/fake_slides.py)."""
import http.client
import io
import json
import unittest
import urllib.parse
import zipfile

from desk import lessons, lessonslides, slidestore, slidesvg, undo
from desk.lessonslides import SlideError
from tests.fake_slides import PNG, SVG, fake_bundle, fake_deck
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env


def one(*items, kind="explain", **k):
    """항목 몇 개만 든 한 장짜리 원고를 검사에 통과시킴."""
    doc, said = lessonslides.check({"v": 1, "title": "가", "slides": [{"id": "s1", "kind": kind, "title": "나", "cols": [list(items)], **k}]})
    return doc["slides"][0], said


class Check(unittest.TestCase):
    def test_good_deck_is_kept(self):
        doc, said = lessonslides.check(fake_deck())
        self.assertEqual([s["id"] for s in doc["slides"]], [s["id"] for s in fake_deck()["slides"]])
        self.assertEqual(said, [])
        self.assertEqual(lessonslides.check(json.loads(json.dumps(doc)))[0], doc)   # 다시 넣어도 그대로

    def test_unknown_keys_empty_cols_and_same_ids(self):
        doc, said = lessonslides.check({"v": 1, "title": "가", "slides": [
            {"id": "a", "kind": "explain", "title": "나", "color": "red", "cols": [[], [
                {"id": "x", "t": "text", "text": "하나", "step": 0, "font": 3}, {"id": "x", "t": "text", "text": "둘", "step": 5}]]},
            {"id": "a", "kind": "모름", "title": "다", "cols": []}]})
        s = doc["slides"][0]
        self.assertEqual(len(s["cols"]), 1)
        self.assertNotIn("color", s)
        self.assertNotIn("font", s["cols"][0][0])
        ids = [x["id"] for x in s["cols"][0]]
        self.assertEqual(len(set(ids)), 2)
        self.assertEqual([x["step"] for x in s["cols"][0]], [0, 1])       # 빠진 순서는 당김
        self.assertNotEqual(doc["slides"][0]["id"], doc["slides"][1]["id"])
        self.assertIn(doc["slides"][1]["kind"], lessonslides.KINDS)
        self.assertTrue(said)

    def test_not_a_deck(self):
        for raw in (b"<html><body>", b"{", b"[]", b'{"a": 1}', b'{"v":1,"slides":[]}', b"\xff\xfe\x00"):
            with self.subTest(raw=raw), self.assertRaises(SlideError):
                lessonslides.check(lessonslides.parse(raw))

    def test_left_side(self):
        for tex, left in ((r"U=\frac{1}{2}kx^2", "U"), (r"=k", ""), (r"\left(a=b\right)+c=d", r"\left(a=b\right)+c"), (r"x_{i=1}+y", None), (r"a\=b", None)):
            with self.subTest(tex=tex):
                self.assertEqual(lessonslides.lhs(tex), left)

    def test_folded_equation_comes_at_once(self):
        """접어 쓴 식 하나는 함께, 유도의 다음 줄은 따로."""
        eq = lambda i, tex, step, **k: {"id": i, "t": "eq", "tex": tex, "step": step, **k}
        steps = lambda *items: (lambda got: ([x["step"] for x in got[0]["cols"][0]], got[1]))(one(*items, kind="derive"))
        for tail in ("+c", r"{}+\frac{c}{d}", r"\qquad + c", r"\times c", "-c"):
            got, said = steps(eq("a", "A=b", 0, of="(1)"), {"id": "l", "t": "label", "text": "이어서", "step": 1}, eq("b", tail, 1, of="(1)", no="(1)"), eq("c", "=e", 2))
            self.assertEqual((got, said), ([0, 0, 0, 1], ["두 줄로 나눈 식 1개가 한 번에 나오게 맞췄어요"]), tail)
        self.assertEqual(steps(eq("a", "A=b+", 0), eq("b", "c", 1))[0], [0, 0])
        for nxt in ("=c", "A=c", "-B=c", "c"):
            self.assertEqual(steps(eq("a", "A=b", 0, of="(1)"), eq("b", nxt, 1, of="(1)")), ([0, 1], []), nxt)
        self.assertEqual(steps(eq("a", r"W\approx b", 0), eq("b", r"-\Delta U=W", 1))[0], [0, 1])   # 음의 부호로 시작하는 새 식
        self.assertEqual(steps(eq("a", "A+B", 0), eq("b", "-C=D", 1))[0], [0, 0])                   # 긴 왼쪽 변을 접은 것
        s, _ = one(eq("a", "A=b", 0), eq("b", "+c", 1, no="(1)"), kind="derive")
        self.assertEqual([x["of"] for x in s["cols"][0]], ["(1)", "(1)"])

    def test_answer_on_words(self):
        s, said = one({"id": "q", "t": "text", "text": "물은 (    ) 에서 끓는다", "step": 0}, {"id": "a", "t": "card", "text": "100도", "answer": True, "step": 1},
                                           {"id": "b", "t": "list", "items": ["가"], "answer": True, "step": 0}, kind="check")
        doc = {"slides": [s]}
        self.assertEqual(([x.get("answer") for x in doc["slides"][0]["cols"][0]], said), ([None, True, True], []))
        self.assertIn("(    )", doc["slides"][0]["cols"][0][0]["text"])
        self.assertEqual([m["item"] for m in lessonslides.marks(doc)], ["b"])

    def test_marks(self):
        s, _ = one({"id": "a", "t": "text", "text": "값은 $x 이다", "step": 0}, {"id": "b", "t": "text", "text": "x_1 과 $x_2$", "step": 0},
                   {"id": "c", "t": "eq", "tex": "a=b", "no": "(1)", "step": 0}, {"id": "d", "t": "eq", "tex": "a=c", "no": "(1)", "step": 0},
                   {"id": "e", "t": "eq", "tex": "a=b", "no": "(1)", "again": True, "step": 0})
        self.assertEqual([m["item"] for m in lessonslides.marks({"slides": [s]})], ["a", "b", "d"])
        s, _ = one({"id": "a", "t": "card", "text": "답", "step": 0}, {"id": "b", "t": "eq", "tex": "a=b", "hl": True, "step": 1}, kind="derive")
        self.assertEqual([m["item"] for m in lessonslides.marks({"slides": [s]})], ["a"])


class Svg(unittest.TestCase):
    def test_harmful_parts_are_dropped(self):
        got = slidesvg.clean("""<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 9 9" onload="alert(1)">
<script>alert(2)</script><foreignObject><iframe src="http://bad.example/"/></foreignObject><a href="http://bad.example/"><text>글</text></a>
<image href="http://bad.example/a.png"/><use href="http://bad.example/b.svg#x"/><style>@import url(http://bad.example/c.css); .k{fill:url(http://bad.example/d)} .z{fill:red}</style>
<rect id="r" class="z" onclick="x()" fill="url(http://bad.example/e)" width="3" height="3"/><use href="#r"/><animate attributeName="href"/></svg>""".encode())
        for bad in ("alert", "bad.example", "onload", "onclick", "foreignObject", "iframe", "import", "animate"):
            self.assertNotIn(bad, got)
        self.assertIn(f'id="{slidesvg.PRE}r"', got)        # 이름표에 머리말이 붙고
        self.assertIn(f"#{slidesvg.PRE}r", got)            # 가리키는 쪽도 같이 바뀜

    def test_entities_and_broken(self):
        for raw in (b'<!DOCTYPE svg [<!ENTITY a "b">]><svg xmlns="http://www.w3.org/2000/svg"><text>&a;</text></svg>', b"<svg><g></svg>", b"<html/>"):
            with self.subTest(raw=raw), self.assertRaises(slidesvg.SvgError):
                slidesvg.clean(raw)

    def test_good_picture_stays(self):
        got = slidesvg.clean(SVG.encode())
        for w in ("늘어난 길이", "<marker", "<line", "#2B6CB0"):
            self.assertIn(w, got)
        self.assertEqual(slidesvg.clean(got.encode()), got)     # 저장한 묶음을 다시 열어도 같은 그림


class Bundle(unittest.TestCase):
    def test_bad_zips(self):
        many = {f"img/{n}.png": PNG for n in range(slidestore.MAX_FILES + 1)}
        for name, raw in (("위 폴더", fake_bundle(files={"../a.png": PNG})), ("맨 위", fake_bundle(files={"/a.png": PNG})),
                          ("깊은 폴더", fake_bundle(files={"a/b/c/d.png": PNG})), ("너무 많음", fake_bundle(files=many)),
                          ("원고 없음", fake_bundle(name="읽기.txt")), ("깨짐", fake_bundle()[:200])):
            with self.subTest(name), self.assertRaises(SlideError):
                slidestore.read_bundle(raw)

    def test_too_big(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("원고.json", " " * (slidestore.MAX_JSON + 1))
        with self.assertRaises(SlideError):
            slidestore.read_bundle(buf.getvalue())

    def test_folder_inside_zip(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("내 수업/원고.json", json.dumps(fake_deck(), ensure_ascii=False))
            z.writestr("내 수업/img/그래프.svg", SVG)
            z.writestr("내 수업/메모.txt", "x")
        _, files, said = slidestore.read_bundle(buf.getvalue())
        self.assertEqual(list(files), ["그래프.svg"])
        self.assertEqual(len(said), 1)


class Store(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db, self.dir = self.env.db, self.env.config.data_dir

    def tearDown(self):
        self.env.close()

    def steps(self, n=2):
        cid = lessons.add_course(self.db, "가짜물리", ["2-1"])
        cid = cid if isinstance(cid, int) else cid["id"]
        lessons.add_steps(self.db, cid, [("", f"차시 {i}") for i in range(n)])
        return cid, [r["id"] for r in self.db.query("SELECT id FROM lesson_steps WHERE course_id = ? ORDER BY ord", (cid,))]

    def opened(self, step, raw=None, rev=None):
        return slidestore.open_bundle(self.db, self.dir, step, raw or fake_bundle(), rev)[0]

    def test_new_pc_without_lesson_table(self):
        self.assertIsNone(slidestore.for_step(self.db, 1))
        self.assertEqual(slidestore.orphans(self.db), [])
        self.assertEqual(slidestore.counts(self.db), {})

    def test_open_save_open_again(self):
        _, (a, b) = self.steps()
        got = self.opened(a)
        self.assertEqual(slidestore.counts(self.db), {a: 9})
        again = self.opened(b, slidestore.bundle(self.db, self.dir, got["id"]))
        self.assertEqual(again["doc"], got["doc"])
        name = next(iter(lessonslides.images(got["doc"])))
        raw, kind = slidestore.image(self.db, self.dir, got["id"], name)
        self.assertEqual(kind, "image/svg+xml")
        self.assertIn("늘어난 길이", raw.decode())
        with self.assertRaises(SlideError):
            slidestore.image(self.db, self.dir, got["id"], "../../desk.db")

    def test_missing_picture_becomes_empty_place(self):
        _, (a, _b) = self.steps()
        got, said = slidestore.open_bundle(self.db, self.dir, a, fake_bundle(files={}))
        self.assertFalse(lessonslides.images(got["doc"]))
        self.assertTrue(any("빈 자리" in s for s in said))

    def test_put_image_revert_and_conflict(self):
        _, (a, _b) = self.steps()
        got = self.opened(a)
        new = slidestore.put_image(self.db, self.dir, got["id"], "x4", PNG, got["rev"])
        self.assertEqual(new["rev"], 2)
        with self.assertRaises(slidestore.SlideConflict):      # 옛 판을 보고 있던 창
            slidestore.put_image(self.db, self.dir, got["id"], "x4", PNG, got["rev"])
        with self.assertRaises(slidestore.SlideConflict):
            self.opened(a, rev=None)
        with self.assertRaises(SlideError):
            slidestore.put_image(self.db, self.dir, got["id"], "e1", PNG, 2)      # 그림 자리가 아님
        with self.assertRaises(SlideError):
            slidestore.put_image(self.db, self.dir, got["id"], "x4", b"MZ\x00", 2)
        back = slidestore.revert(self.db, self.dir, got["id"], 1, 2)
        self.assertEqual((back["rev"], back["doc"]), (3, got["doc"]))

    def test_keeps_thirty_revs_and_sweeps_pictures(self):
        _, (a, _b) = self.steps()
        got = self.opened(a)
        folder = self.dir / "lesson-slides" / str(got["id"])
        rev = slidestore.put_image(self.db, self.dir, got["id"], "x4", PNG, 1)["rev"]
        self.assertEqual(len(list(folder.iterdir())), 2)
        for _ in range(slidestore.KEEP_REVS + 1):
            rev = self.opened(a, rev=rev)["rev"]
        revs = slidestore.revs(self.db, got["id"])
        self.assertEqual((len(revs), revs[0]["rev"]), (slidestore.KEEP_REVS, rev))
        self.assertEqual(len(list(folder.iterdir())), 1)       # 어느 판도 안 쓰는 그림은 지움

    def test_step_deleted_and_restored(self):
        _, (a, b) = self.steps()
        got = self.opened(a)
        saved = json.loads(json.dumps(lessons.delete_step(self.db, a)))
        self.assertEqual([o["id"] for o in slidestore.orphans(self.db)], [got["id"]])
        sid, _lost = lessons.restore_step(self.db, saved)
        self.assertEqual(slidestore.for_step(self.db, sid)["id"], got["id"])
        saved = lessons.delete_step(self.db, sid)               # 그사이 다른 차시에 붙였으면 빼앗지 않음
        slidestore.attach(self.db, got["id"], b)
        sid, _lost = lessons.restore_step(self.db, saved)
        self.assertIsNone(slidestore.for_step(self.db, sid))
        self.assertEqual(slidestore.for_step(self.db, b)["id"], got["id"])

    def test_course_deleted_keeps_slides(self):
        cid, (a, _b) = self.steps()
        got = self.opened(a)
        lessons.delete_course(self.db, cid)
        self.assertEqual([o["id"] for o in slidestore.orphans(self.db)], [got["id"]])

    def test_delete_and_undo(self):
        _, (a, _b) = self.steps()
        got = self.opened(a)
        slidestore.put_image(self.db, self.dir, got["id"], "x4", PNG, 1)
        token = slidestore.delete(self.db, self.dir, got["id"])
        self.assertIsNone(slidestore.for_step(self.db, a))
        self.assertTrue((self.dir / "lesson-slides" / str(got["id"])).is_dir())   # 되돌릴 수 있는 동안 그림을 둠
        row = self.db.one("SELECT data FROM undo_log WHERE kind = ?", (slidestore.UNDO_KIND,))
        self.assertTrue(token)
        slidestore.undelete(self.db, json.loads(row["data"]))
        self.assertEqual(slidestore.for_step(self.db, a)["rev"], 2)
        self.assertEqual(len(slidestore.revs(self.db, got["id"])), 2)


class Api(ApiBase):
    def raw(self, path, meta, data):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("POST", path, body=data, headers={"Host": f"127.0.0.1:{self.port}", "X-Desk-Token": self.app.token,
                  "Content-Type": "application/octet-stream", "X-Desk-Meta": urllib.parse.quote(json.dumps(meta))})
        r = c.getresponse()
        got = json.loads(r.read())
        c.close()
        return r.status, got

    def test_open_conflict_delete_undo(self):
        cid = self.req("POST", "/api/lessons/courses", {"subj": "가짜물리", "classes": ["2-1"]})[1]
        self.assertTrue(cid)
        course = lessons.all_courses(self.app.db)[0]["id"]
        lessons.add_steps(self.app.db, course, [("", "가")])
        step = self.app.db.one("SELECT id FROM lesson_steps")["id"]
        self.assertEqual(self.req("GET", f"/api/lesson-slides?step={step}"), (200, {"slides": None, "orphans": []}))
        code, got = self.raw("/api/lesson-slides/open", {"step": step, "rev": None}, fake_bundle())
        self.assertEqual((code, len(got["slides"]["doc"]["slides"])), (200, 9))
        self.assertEqual(self.raw("/api/lesson-slides/open", {"step": step, "rev": 99}, fake_bundle())[0], 409)
        self.assertEqual(self.raw("/api/lesson-slides/open", {"step": step, "rev": 1}, b"{}")[0], 400)
        sid = got["slides"]["id"]
        code, gone = self.req("DELETE", f"/api/lesson-slides/{sid}")
        self.assertEqual(code, 200)
        self.assertEqual(self.req("POST", "/api/undo", {"undo": gone["undo"]})[0], 200)
        self.assertEqual(self.req("GET", f"/api/lesson-slides?step={step}")[1]["slides"]["id"], sid)


if __name__ == "__main__":
    unittest.main()
