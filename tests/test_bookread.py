"""교과서 PDF 받기 (PR 2a, desk/bookread.py·desk/api/lessonbook.py) 시험. 교과서는 모두 지어낸 것."""
import http.client
import io
import json
import re
import tempfile
import threading
import time
import unittest
import urllib.parse
import zipfile
from pathlib import Path
from unittest.mock import patch

from desk import bookread, lessons, mydata
from desk.bookread import BookError
from tests.test_classroom_api import ApiBase
from tests.test_scanread import make_pdf, needs_pdf

FRONT = 3   # 번호 없는 표지


def fake_texts(last=40, plate=None, front=FRONT):
    """{쪽: 글}: 표지 front 장 + 1~last 쪽. plate 쪽 뒤에 번호 없는 별지 두 장. 식 번호·연습 문제 번호도 섞음."""
    texts = {p: "표지" for p in range(1, front + 1)}
    for n in range(1, last + 1):
        head = f"{n} Ⅰ. 물결" if n % 2 == 0 else f"1.\t흔들림 {n}"
        texts[len(texts) + 1] = f"{head}\n진자가 오가는 시간\n본문이 이어짐 3\n본문\n본문\n식 (1-{n})\n4 다음을 구해 보자\n2"
        if n == plate:
            texts[len(texts) + 1] = "별지 사진"
            texts[len(texts) + 1] = ""
    return texts


TOC = ("차례\nⅡ 빛\n1 곧게 가는 빛\n01 그림자\t 21\n02 거울 ······ 28\n부록\n• 정답과 풀이 38\n"
       "Ⅰ 물결\n1 흔들림\n01 진자\t\t 8\n02 용수철의 제1법칙\n13\n")   # 두 단이라 글 순서가 뒤섞이고, 번호가 딴 줄인 것도 있음


class Labels(unittest.TestCase):
    def test_offsets(self):
        for front in (0, 1, 7):
            texts = fake_texts(front=front)
            self.assertEqual(bookread.labels(texts, len(texts)), [None] * front + list(range(1, 41)), front)

    def test_book_split_into_files(self):
        """단원별로 나뉜 PDF: 파일 쪽수보다 큰 번호에서 시작해도 읽음. 해마다 같은 연도 글은 쪽 번호가 아님."""
        for start in (68, 300, 900):
            texts = {p: f"{start + p - 1} Ⅱ. 빛\n본문이 이어짐\n본문\n본문\n식 (2-{p})\n4 다음을 구해 보자\n2024" for p in range(1, 59)}
            self.assertEqual(bookread.labels(texts, 58), list(range(start, start + 58)), start)

    def test_plates_in_the_middle(self):
        texts = fake_texts(plate=20)
        nos = bookread.labels(texts, len(texts))
        self.assertEqual(nos[FRONT:FRONT + 24], list(range(1, 21)) + [None, None, 21, 22])
        self.assertEqual(nos[-1], 40)

    def test_equation_numbers_are_not_page_numbers(self):
        self.assertEqual(bookread.labels({p: f"본문\n({p % 7}-3)\n{p * 7 % 11}" for p in range(1, 30)}, 29), [None] * 29)

    def test_only_part_read_yet(self):
        texts = {p: t for p, t in fake_texts().items() if 20 <= p <= 25}
        self.assertEqual(bookread.labels(texts, 43)[10], 11 - FRONT)

    def test_teacher_fix_wins(self):
        self.assertEqual(bookread.labels({}, 5, {3: 1}), [None, None, 1, 2, 3])          # 스캔본
        texts = fake_texts()
        self.assertEqual(bookread.labels(texts, 43, {10: 90})[9], 90)


class Sections(unittest.TestCase):
    def test_two_column_contents_page(self):
        texts = {**fake_texts(), 2: TOC}
        got = bookread.sections(texts, 43, bookread.labels(texts, 43))
        self.assertEqual([(s["unit"], s["sub"], s["title"], s["first"], s["last"]) for s in got], [
            ("Ⅰ 물결", "1 흔들림", "01 진자", 11, 15), ("Ⅰ 물결", "1 흔들림", "02 용수철의 제1법칙", 16, 23),
            ("Ⅱ 빛", "1 곧게 가는 빛", "01 그림자", 24, 30), ("Ⅱ 빛", "1 곧게 가는 빛", "02 거울", 31, 40), ("부록", "", "정답과 풀이", 41, 43)])

    def test_contents_of_whole_book_in_split_file(self):
        """책 전체 차례가 든 나뉜 파일: 그 파일에 있는 소단원만."""
        texts = {1: "차례\n01 진자 8\n02 용수철 30\n03 그림자 70\n04 거울 90\n05 소리 160\n",
                 **{p: f"{66 + p} Ⅱ. 빛\n본문이 이어짐\n본문" for p in range(2, 59)}}
        got = bookread.sections(texts, 58, bookread.labels(texts, 58))
        self.assertEqual([(s["title"], s["first"], s["last"]) for s in got], [("03 그림자", 4, 23), ("04 거울", 24, 58)])

    def test_number_table_without_the_word_is_not_contents(self):
        texts = {**fake_texts(), 5: "낱말 3\n물결 8\n빛 12\n소리 20"}
        self.assertEqual(bookread.sections(texts, 43, bookread.labels(texts, 43)), [])

    def test_bookmarks_when_no_contents_page(self):
        marks = [{"title": "진자", "unit": "물결", "page": 5}, {"title": "거울", "unit": "빛", "page": 9}]
        self.assertEqual([(s["title"], s["first"], s["last"]) for s in bookread.sections({}, 12, [None] * 12, marks)], [("진자", 5, 8), ("거울", 9, 12)])


def fake_pdf(n=230):
    return make_pdf(["", ""] + [f"Swing and spring lesson words {p}" for p in range(1, n - 1)])


def wait(fn, sec=20):
    end = time.monotonic() + sec
    while time.monotonic() < end:
        if fn():
            return
        time.sleep(0.02)
    raise AssertionError("기다려도 안 됨")


@needs_pdf
class Store(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.data = Path(self.tmp.name)
        self.addCleanup(self.tmp.cleanup)
        self.addCleanup(wait, lambda: not bookread._JOBS)

    def test_reads_over_200_pages_and_keeps_only_in_books(self):
        bid = bookread.add(self.data, "가짜_과학.pdf", fake_pdf())
        wait(lambda: bookread.view(self.data, bid)["read"] == 230)
        v = bookread.view(self.data, bid)
        self.assertEqual((v["title"], v["nos"][:4], v["nos"][-1], v["blank"]), ("가짜 과학", [None, None, 1, 2], 228, [1, 2]))
        self.assertNotIn("Swing", json.dumps(v))   # 화면에 책 글을 통째로 보내지 않음
        wait(lambda: not bookread._JOBS)
        self.assertEqual({p.parent.name for p in self.data.rglob("*") if p.is_file()}, {"books"})
        self.assertEqual(bookread.add(self.data, "다른이름.pdf", fake_pdf()), bid)   # 같은 파일은 한 권
        self.assertEqual(len(bookread.books(self.data)), 1)

    def test_picked_pages_first_and_resume_after_closing_the_app(self):
        with patch.object(bookread.threading, "Thread"):   # 읽기 전에 앱이 꺼진 셈
            bid = bookread.add(self.data, "a.pdf", fake_pdf(40))
            job = next(iter(bookread._JOBS.values()))
            bookread.read(self.data, bid, [30, 31])
            self.assertEqual(job._next(), 30)
            job.texts[30] = "x"
            job._save()
            bookread._JOBS.clear()
        self.assertEqual([p[:2] for p in bookread.page_texts(self.data, bid, [31])], [(31, None)])   # 안 읽은 쪽은 그 자리에서
        bookread.read(self.data, bid)
        wait(lambda: bookread.view(self.data, bid)["read"] == 40)
        self.assertEqual(bookread.page_texts(self.data, bid, [5])[0][:2], (5, 3))

    def test_delete_while_reading_leaves_nothing(self):
        gate = threading.Event()

        def slow(reader, page):
            gate.wait(10)
            return "글"
        with patch.object(bookread, "_extract", slow):
            bid = bookread.add(self.data, "a.pdf", fake_pdf(30))
            job = next(iter(bookread._JOBS.values()))
            bookread.delete(self.data, bid)
            gate.set()
            wait(lambda: job.stop and not [t for t in threading.enumerate() if t.name == "book-read"])
        self.assertEqual(list((self.data / "books").iterdir()), [])
        with self.assertRaises(BookError):
            bookread.view(self.data, bid)

    def test_bad_files(self):
        from pypdf import PdfReader, PdfWriter
        w = PdfWriter(clone_from=PdfReader(io.BytesIO(fake_pdf(5))))
        w.encrypt("1234", algorithm="RC4-128")
        locked = io.BytesIO()
        w.write(locked)
        for raw, word in ((locked.getvalue(), "암호"), (b"%PDF-1.4\nbroken", "읽을 수 없"), (b"PK\x03\x04", "PDF 파일")):
            with self.assertRaisesRegex(BookError, word):
                bookread.add(self.data, "a.pdf", raw)
        self.assertEqual(bookread.books(self.data), [])
        for bad in ("../../etc", "", None, "0" * 15):
            with self.assertRaises(BookError):
                bookread.view(self.data, bad)


@needs_pdf
class Api(ApiBase):
    def tearDown(self):
        wait(lambda: not bookread._JOBS)
        super().tearDown()

    def add(self, raw, name="가짜 과학.pdf"):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
        c.request("POST", "/api/lesson-books/add", body=raw, headers={"Host": f"127.0.0.1:{self.port}", "X-Desk-Token": self.app.token,
                  "Content-Type": "application/octet-stream", "X-Desk-Meta": urllib.parse.quote(json.dumps({"name": name}))})
        r = c.getresponse()
        got = json.loads(r.read())
        c.close()
        return r.status, got

    def steps(self):
        self.req("POST", "/api/lessons/courses", {"subj": "가짜과학", "classes": ["2-1"]})
        lessons.add_steps(self.app.db, lessons.all_courses(self.app.db)[0]["id"], [("", "가"), ("", "나")])
        return [r["id"] for r in self.app.db.query("SELECT id FROM lesson_steps ORDER BY ord")]

    def test_pick_undo_fix_delete(self):
        a, b = self.steps()
        code, got = self.add(fake_pdf(30))
        self.assertEqual(code, 200)
        bid = got["book"]["id"]
        put = lambda path, body: self.req("PUT", path, body)
        self.assertEqual(put("/api/lesson-books/pick", {"step": a, "book": bid, "pages": [6, 5, 5]})[0], 200)
        self.assertEqual(self.req("GET", f"/api/lesson-books?step={a}")[1]["pick"], {"book": bid, "pages": [5, 6]})
        nxt = self.req("GET", f"/api/lesson-books?step={b}")[1]
        self.assertEqual((nxt["pick"], nxt["last"]), (None, {"book": bid, "page": 6}))
        for bad in ([0], [31], ["5"], [True], list(range(1, 90)), "5"):
            self.assertEqual(put("/api/lesson-books/pick", {"step": a, "book": bid, "pages": bad})[0], 400, bad)
        self.assertEqual(put("/api/lesson-books/pick", {"step": 999, "book": bid, "pages": [1]})[0], 400)
        # 차시를 지웠다 되살리면 고른 쪽도 돌아옴
        saved = lessons.delete_step(self.app.db, a)
        self.assertEqual(self.app.db.query("SELECT * FROM lesson_book_picks"), [])
        new, _ = lessons.restore_step(self.app.db, saved)
        self.assertEqual(bookread.pick(self.app.db, new), {"book": bid, "pages": [5, 6]})
        self.assertEqual(put("/api/lesson-books/pick", {"step": new, "book": bid, "pages": []})[0], 200)
        self.assertIsNone(bookread.pick(self.app.db, new))
        self.assertEqual(put(f"/api/lesson-books/{bid}", {"page": 2, "no": 50})[1]["book"]["nos"][1], 50)
        self.assertEqual(put(f"/api/lesson-books/{bid}", {"title": " "})[0], 400)
        size = next(g["bytes"] for g in mydata.summary(self.app.db, self.app.config)["groups"] if g["label"] == "교과서 사본")
        self.assertGreater(size, 0)
        self.assertEqual(self.req("DELETE", f"/api/lesson-books/{bid}")[0], 200)
        self.assertEqual(self.req("GET", f"/api/lesson-books/{bid}")[0], 400)

    def test_backup_and_logs_have_no_book(self):
        step = self.steps()[0]
        with self.assertLogs(level="DEBUG") as logs:
            bid = self.add(fake_pdf(30), "비밀교과서.pdf")[1]["book"]["id"]
            self.req("PUT", "/api/lesson-books/pick", {"step": step, "book": bid, "pages": [5]})
            wait(lambda: not bookread._JOBS)
            __import__("logging").getLogger("x").debug("끝")
        self.assertIsNone(re.search("비밀교과서|Swing", "\n".join(logs.output)))
        path, _name = mydata.backup_file(self.app.db, self.app.config)
        with zipfile.ZipFile(path) as z:
            raw = b"".join(i.filename.encode() + z.read(i) for i in z.infolist())
        self.assertNotIn(b"Swing", raw)
        self.assertNotIn("비밀교과서".encode(), raw)


if __name__ == "__main__":
    unittest.main()
