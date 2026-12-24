"""차시 슬라이드 고치기 (desk/slideedit.py): 눌러서 고친 것 하나가 새 판 하나. 원고는 지어낸 것(tests/fake_slides.py)."""
import copy
import unittest

from desk import lessons, lessonslides, slideedit, slidestore
from desk.lessonslides import SlideError
from tests.fake_slides import fake_bundle, fake_deck
from tests.test_collect import Env


def done(*ops, deck=None):
    doc = lessonslides.check(deck or fake_deck())[0]
    return lessonslides.check(slideedit.apply(doc, list(ops)))[0]


def slide(doc, sid):
    return next(s for s in doc["slides"] if s["id"] == sid)


def ids(s):
    return [[x["id"] for x in c] for c in s["cols"]]


class Ops(unittest.TestCase):
    def test_set_and_clear(self):
        s = slide(done({"op": "set", "slide": "s04", "id": "e2", "value": {"tex": "F=ma", "bubble": None, "hl": True}},
                       {"op": "set", "slide": "s04", "value": {"title": "새 제목", "note": "메모"}}), "s04")
        x = s["cols"][1][1]
        self.assertEqual((x["tex"], "bubble" in x, x["hl"], x["no"], s["title"], s["note"]), ("F=ma", False, True, "(1-1)", "새 제목", "메모"))
        s = slide(done({"op": "set", "slide": "s04", "id": "e1", "value": {"text": "  "}}), "s04")    # 글을 모두 지우면 항목도 빠짐
        self.assertEqual(ids(s), [["f1"], ["e2", "e3"]])

    def test_picture_file_cannot_be_set(self):
        for bad in ({"src": "img:x.png"}, {"cut": {}}, {"id": "z"}, {"t": "eq"}, {"없는칸": 1}, {}, None):
            with self.subTest(bad=bad), self.assertRaises(SlideError):
                done({"op": "set", "slide": "s04", "id": "f1", "value": bad})

    def test_add_move_del(self):
        s = slide(done({"op": "add", "slide": "s04", "col": 1, "before": "e2", "value": {"t": "label", "text": "사이 글"}}), "s04")
        new = s["cols"][1][1]
        self.assertEqual((new["text"], new["step"], ids(s)[1][0], ids(s)[1][2]), ("사이 글", 3, "e1", "e2"))
        s = slide(done({"op": "move", "slide": "s04", "id": "e3", "col": 1, "before": "e1"}, {"op": "move", "slide": "s04", "id": "e2", "col": 2}), "s04")
        self.assertEqual(ids(s), [["f1"], ["e3", "e1"], ["e2"]])
        s = slide(done({"op": "move", "slide": "s04", "id": "f1", "col": 1}), "s04")
        self.assertEqual(ids(s), [["e1", "e2", "e3", "f1"]])                    # 빈 단은 사라짐
        s = slide(done({"op": "del", "slide": "s04", "id": "e1"}, {"op": "del", "slide": "s04", "id": "f1"}), "s04")
        self.assertEqual([x["step"] for x in s["cols"][0]], [0, 1])             # 누르는 차례를 다시 매김
        for bad in ({"col": 5}, {"col": 0, "before": "없음"}, {"col": "0"}):
            with self.subTest(bad=bad), self.assertRaises(SlideError):
                done({"op": "move", "slide": "s04", "id": "e1", **bad})

    def test_slides(self):
        order = lambda *ops: [s["id"] for s in done(*ops)["slides"]]
        self.assertEqual(order({"op": "moveSlide", "slide": "s09", "before": "s01"})[:2], ["s09", "s01"])
        self.assertEqual(order({"op": "moveSlide", "slide": "s01"})[-1], "s01")
        self.assertNotIn("s02", order({"op": "delSlide", "slide": "s02"}))
        doc = done({"op": "addSlide", "after": "s02"}, {"op": "copySlide", "slide": "s04"})
        self.assertEqual((doc["slides"][2]["title"], doc["slides"][5]["title"], doc["slides"][5]["cols"][0][0]["src"]), ("새 장", "늘어난 만큼 당긴다", "img:그래프.svg"))
        one = {**fake_deck(), "slides": fake_deck()["slides"][:1]}
        with self.assertRaises(SlideError):
            done({"op": "delSlide", "slide": "s01"}, deck=one)

    def test_split_then_merge_comes_back(self):
        old = slide(lessonslides.check(fake_deck())[0], "s05")
        a, b = [x for x in old["cols"][0] if x["step"] < 2], [x for x in old["cols"][0] if x["step"] > 1]
        again = {**a[-1], "id": a[-1]["id"] + "r", "again": True, "step": 0}
        split = {"op": "split", "slide": "s05", "pair": [{"title": "저장 (1/2)", "cols": [a, [old["cols"][1][0]]]}, {"title": "저장 (2/2)", "cols": [[again, *b], [old["cols"][1][1]]]}]}
        doc = done(split)
        i = [s["id"] for s in doc["slides"]].index("s05")
        self.assertEqual((doc["slides"][i + 1]["title"], ids(doc["slides"][i + 1])), ("저장 (2/2)", [["d4r", "d5", "d6"], ["d8"]]))
        back = lessonslides.check(slideedit.apply(copy.deepcopy(doc), [{"op": "merge", "slide": doc["slides"][i + 1]["id"]}]))[0]
        s = slide(back, "s05")
        self.assertEqual((s["title"], ids(s), len(back["slides"]), s["note"]), ("저장", ids(old), 9, "한 줄씩 누른다."))
        self.assertEqual([x["step"] for x in s["cols"][0]], [x["step"] for x in old["cols"][0]])
        with self.assertRaises(SlideError):                                      # 항목이 빠진 나누기
            done({**split, "pair": [split["pair"][0], split["pair"][0]]})
        with self.assertRaises(SlideError):
            done({"op": "merge", "slide": "s01"})

    def test_unknown_or_gone(self):
        for ops in ([], None, [{"op": "eval"}], ["x"], [{"op": "del", "slide": "s04", "id": "없음"}], [{"op": "delSlide", "slide": "없음"}]):
            with self.subTest(ops=ops), self.assertRaises(SlideError):
                slideedit.apply(lessonslides.check(fake_deck())[0], ops)

    def test_beyond_slide_says_teacher_changed_it(self):
        src = {"org": "가짜 과학관", "title": "의자", "date": "2025-03-04", "url": "https://www.nasa.gov/x", "checked": "2026-12-24", "quotes": ["x"]}
        deck = fake_deck()
        deck["slides"].append({"id": "b1", "kind": "beyond", "title": "도는 의자", "cols": [[{"id": "b1a", "t": "text", "text": "글", "step": 0}]], "beyond": {"type": "life", "sources": [src]}})
        self.assertNotIn("edited", slide(done({"op": "set", "slide": "b1", "value": {"note": "메모"}}, deck=deck), "b1")["beyond"])
        self.assertTrue(slide(done({"op": "set", "slide": "b1", "id": "b1a", "value": {"text": "고친 글"}}, deck=deck), "b1")["beyond"]["edited"])
        for bad in ({"op": "merge", "slide": "b1"}, {"op": "add", "slide": "b1", "col": 0, "value": {"t": "eq", "tex": "a"}}, {"op": "set", "slide": "b1", "value": {"kind": "explain"}}, {"op": "set", "slide": "s04", "value": {"kind": "beyond"}}):
            with self.subTest(bad=bad), self.assertRaises(SlideError):
                done(bad, deck=deck)


class Save(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        db = self.env.db
        cid = lessons.add_course(db, "가짜물리", ["2-1"])
        lessons.add_steps(db, cid if isinstance(cid, int) else cid["id"], [("", "차시")])
        self.got = slidestore.open_bundle(db, self.env.config.data_dir, db.one("SELECT id FROM lesson_steps")["id"], fake_bundle())[0]

    def tearDown(self):
        self.env.close()

    def edit(self, rev, *ops):
        return slideedit.edit(self.env.db, self.env.config.data_dir, self.got["id"], list(ops), rev)

    def test_one_edit_one_rev(self):
        op = {"op": "set", "slide": "s04", "value": {"title": "고침"}}
        new = self.edit(1, op, {"op": "del", "slide": "s04", "id": "e1"})
        self.assertEqual((new["rev"], slidestore.revs(self.env.db, self.got["id"])[0]["why"]), (2, "고치기"))
        self.assertEqual(self.edit(2, op)["rev"], 2)                             # 바뀐 것이 없으면 판이 안 늘어남
        with self.assertRaises(slidestore.SlideConflict):
            self.edit(1, op)
        with self.assertRaises(SlideError):                                      # 뒤의 것이 안 되면 앞의 것도 안 함
            self.edit(2, {"op": "set", "slide": "s04", "value": {"title": "둘째"}}, {"op": "del", "slide": "s04", "id": "없음"})
        self.assertEqual(slide(slidestore.for_step(self.env.db, new["step"])["doc"], "s04")["title"], "고침")
        back = slidestore.revert(self.env.db, self.env.config.data_dir, self.got["id"], 1, 2)
        self.assertEqual(back["doc"], self.got["doc"])
        self.assertEqual(self.edit(3, {"op": "moveSlide", "slide": "s09", "before": "s01"})["rev"], 4)
        self.assertEqual(slidestore.revs(self.env.db, self.got["id"])[0]["why"], "장 옮기기")

    def test_book_name_follows_the_shelf(self):
        folder = self.env.config.data_dir / "books"
        folder.mkdir(parents=True, exist_ok=True)
        book = "0" * 15 + "a"
        (folder / f"{book}.pdf").write_bytes(b"%PDF-")
        (folder / f"{book}.json").write_text('{"title": "고친 물리", "pages": 3, "added": "2026-12-24 10:00", "marks": [], "fixes": {}}', encoding="utf-8")
        got = copy.deepcopy(self.got)
        fig = slide(got["doc"], "s04")["cols"][0][0]
        for bid, want in ((book, "고친 물리"), ("1" * 16, "파일 이름")):          # 이 PC 에 없는 교과서면 적힌 이름 그대로
            fig["cut"] = {"book": bid, "name": "파일 이름", "p": 1, "box": [0, 0, 1, 1]}
            self.assertEqual(slide(slidestore.named(got, self.env.config.data_dir)["doc"], "s04")["cols"][0][0]["cut"]["name"], want)
        self.assertIsNone(slidestore.named(None, self.env.config.data_dir))


if __name__ == "__main__":
    unittest.main()
