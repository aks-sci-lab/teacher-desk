"""공문·메신저 작은 고장 (12-28 받은 자료·메신저 점검 G3·G6·G8·B9·MN1). 가짜 자료만."""
import unittest
from datetime import date

from desk import coolmsg, extract, memodates
from desk.collect import add_text_item
from tests import test_server
from tests.test_collect import Env

TABLE = ("<html><body><p>12월 학사일정입니다.</p><table>"
         "<tr><td><p>12/14(월)</p></td><td><p>10:00</p></td><td><p>교직원 회의</p></td></tr>"
         "<tr><td><p>12/15(화)</p></td><td><p>14:00</p></td><td><p>학부모 상담</p></td></tr></table></body></html>")


class ExtractTests(unittest.TestCase):
    def test_subject_label_removed(self):
        ev = extract.extract_events("제목 2026년 12월 15일 연수 안내\n본문", date(2026, 12, 10))
        self.assertFalse(ev[0]["text"].startswith("제목"), ev)

    def test_name_number(self):
        self.assertEqual(extract.name_number("C:\\x\\(교육과정과-1234 (본문) 한결교육청) 안내.hwpx"), "교육과정과-1234")
        self.assertIsNone(extract.name_number("C:/x/memo.udb#12"))
        self.assertIsNone(extract.name_number(None))

    def test_table_cells(self):
        env = Env()
        self.addCleanup(env.close)
        got = memodates.memo_dates(env.db, {"id": 1, "title": "12월 학사일정", "body": coolmsg.clean_body(TABLE), "received_at": "2026-12-10 09:00"})
        self.assertEqual([(d["date"], d["time"], d["text"]) for d in got],
                         [("2026-12-14", "10:00", "교직원 회의"), ("2026-12-15", "14:00", "학부모 상담")])


class ApiTests(unittest.TestCase):
    setUpClass = classmethod(test_server.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(test_server.ServerTests.tearDownClass.__func__)
    req = test_server.ServerTests.req

    def test_own_number_first_and_lost_file(self):
        it = add_text_item(self.env.db, "edufine", "관련: 교육과정과-1200\n안내드립니다", title="안내",
                           received_at="2026-12-09 09:00:00", file_path="/nowhere/(교육과정과-1234 (본문) 한결교육청) 안내.hwpx")
        s, d = self.req("GET", f"/api/items/{it['id']}")
        self.assertEqual((s, d["doc_own"], d["doc_numbers"], d["file_lost"]), (200, "교육과정과-1234", ["교육과정과-1234", "교육과정과-1200"], True))

    def test_deleted_event_comes_back(self):
        s, e = self.req("POST", "/api/events", {"date": "2026-12-15", "text": "협의회", "kind": "event", "time": "15:00"})
        s, r = self.req("DELETE", f"/api/events/{e['id']}")
        self.assertTrue(r["undo"])
        self.assertEqual(self.req("POST", "/api/undo", {"undo": r["undo"]})[0], 200)
        row = self.env.db.one("SELECT * FROM events WHERE text = '협의회'")
        self.assertEqual((row["date"], row["time"], row["picked"]), ("2026-12-15", "15:00", 1))

    def test_list_limit(self):
        for i in range(3):
            add_text_item(self.env.db, "cool", f"쪽지 {i}", title=f"쪽지 {i}", received_at=f"2026-12-0{i + 1} 09:00:00")
        self.assertEqual(len(self.req("GET", "/api/items?source=cool&limit=2")[1]), 2)
        self.assertEqual(len(self.req("GET", "/api/items?source=cool&limit=x")[1]), 3)


if __name__ == "__main__":
    unittest.main()
