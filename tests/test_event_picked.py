"""일정마다 '넣음'(picked) 표시 (12-09 흐름 검토 A3 — 일정 창 하나).

받은 자료에서 날짜 하나를 넣으면 그 날짜만 달력에 보이고, 같은 자료의 다른 날짜는 후보로 남는지.
후보 하나를 [넣기]·[되돌리기], 자료 통째로 넣기·빼기, 옛 DB(칸 없음)는 보이던 일정이 그대로인지.
이름은 가짜(김가온).
"""

import sqlite3
import tempfile
import unittest
from datetime import date
from pathlib import Path

from desk.db import DB
from tests.test_classroom_api import ApiBase

BODY = "12/15(화) 15:30 과학과 협의회, 12월 18일까지 성적 입력 마감입니다. (보낸 사람: 김가온)"


class PickedApiTests(ApiBase):
    def add_item(self, registered=0):
        db = self.env.db
        iid = db.execute("INSERT INTO items(source, title, body, received_at, created_at, registered) "
                         "VALUES('cool', '협의회', ?, '2026-12-08 08:00', 'x', ?)", (BODY, registered))
        a = db.execute("INSERT INTO events(date, kind, category, text, item_id) VALUES('2026-12-15', 'event', '회의', '과학과 협의회', ?)", (iid,))
        b = db.execute("INSERT INTO events(date, kind, category, text, item_id) VALUES('2026-12-18', 'deadline', '제출·마감', '성적 입력 마감', ?)", (iid,))
        return iid, a, b

    def shown(self):
        st, evs = self.req("GET", "/api/events?from=2026-12-01&to=2026-12-31")
        self.assertEqual(st, 200)
        return sorted(e["date"] for e in evs)

    def test_one_date_keeps_other_candidates_hidden(self):
        iid, a, b = self.add_item()
        self.assertEqual(self.shown(), [])
        st, ev = self.req("POST", "/api/events", {"item_id": iid, "date": "2026-12-15", "kind": "event",
                                                  "category": "회의", "text": "과학과 협의회"})
        self.assertEqual(st, 200)
        self.assertEqual(ev["picked"], 1)
        self.assertEqual(self.shown(), ["2026-12-15"])   # 12-18 후보는 달력에 안 뜸
        it = self.env.db.one("SELECT registered FROM items WHERE id = ?", (iid,))
        self.assertEqual(it["registered"], 0)              # 자료 전체를 '등록'으로 바꾸지 않음
        st, r = self.req("POST", "/api/messenger/dates", {"item_id": iid})
        added = {d["date"]: d["added"] for d in r["dates"]}
        self.assertTrue(added["2026-12-15"])
        self.assertFalse(added["2026-12-18"])             # 다른 날짜는 ✓ 없음

    def test_pick_and_unpick_candidate(self):
        iid, a, b = self.add_item()
        rev = self.env.db.get_meta("events_rev") or 0
        st, ev = self.req("PATCH", f"/api/events/{b}", {"picked": True, "text": "2학기 성적 입력 마감"})
        self.assertEqual(st, 200)
        self.assertEqual((ev["picked"], ev["text"]), (1, "2학기 성적 입력 마감"))
        self.assertEqual(self.shown(), ["2026-12-18"])
        self.assertGreater(self.env.db.get_meta("events_rev"), rev)   # 다른 창도 다시 읽게
        st, ev = self.req("PATCH", f"/api/events/{b}", {"picked": False})
        self.assertEqual(ev["picked"], 0)
        self.assertEqual(self.shown(), [])
        self.assertEqual(self.req("PATCH", f"/api/events/{b}", {"picked": "yes"})[0], 400)

    def test_whole_item_register_and_unregister(self):
        iid, a, b = self.add_item()
        self.req("PATCH", f"/api/events/{a}", {"picked": True})
        st, _ = self.req("PATCH", f"/api/items/{iid}", {"registered": True})
        self.assertEqual(self.shown(), ["2026-12-15", "2026-12-18"])
        st, _ = self.req("PATCH", f"/api/items/{iid}", {"registered": False})
        self.assertEqual(self.shown(), [])                 # 빼면 골라 넣은 것도 같이 빠짐(일정은 후보로 남음)
        self.assertEqual(len(self.env.db.query("SELECT id FROM events WHERE item_id = ?", (iid,))), 2)

    def test_item_list_counts_picked(self):
        iid, a, b = self.add_item()
        self.req("PATCH", f"/api/events/{a}", {"picked": True})
        st, items = self.req("GET", "/api/items")
        row = next(x for x in (items["items"] if isinstance(items, dict) else items) if x["id"] == iid)
        self.assertEqual((row["event_count"], row["picked_count"]), (2, 1))

    def test_edufine_item_same_rule(self):
        # 공문도 쪽지와 같은 길: 하나만 넣으면 그 날짜만
        iid, a, b = self.add_item()
        self.env.db.execute("UPDATE items SET source = 'edufine' WHERE id = ?", (iid,))
        self.req("POST", "/api/events", {"item_id": iid, "date": "2026-12-18", "kind": "deadline", "text": "성적 입력 마감"})
        self.assertEqual(self.shown(), ["2026-12-18"])

    def test_ai_summary_leaves_picked_date(self):
        # 하나만 넣은 자료는 '통째 등록'이 아니라 AI 요약이 후보를 고치지만, 넣은 날짜는 그대로이고 새 후보는 안 보임
        from desk import ai
        iid, a, b = self.add_item()
        self.req("PATCH", f"/api/events/{a}", {"picked": True})
        text = "## 할 일\n- 12/15(화) · 협의회 자료 제출 [1]\n- 12/21(월) · 새로 찾은 일 [1]"
        r = ai.apply_summary(self.env.db, text, [iid], today=date(2026, 12, 8))
        self.assertEqual((r["added"], r["changed"]), (1, 0))
        row = self.env.db.one("SELECT kind, text FROM events WHERE id = ?", (a,))
        self.assertEqual((row["kind"], row["text"]), ("event", "과학과 협의회"))
        self.assertEqual(self.shown(), ["2026-12-15"])

    def test_telegram_register_button_only_when_left(self):
        from desk.tg.menu import MenuMixin
        iid, a, b = self.add_item()
        bot = type("B", (), {"db": self.env.db})()
        left = lambda: MenuMixin.has_candidates(bot, iid)
        self.req("PATCH", f"/api/events/{a}", {"picked": True})
        self.assertTrue(left())
        self.req("PATCH", f"/api/events/{b}", {"picked": True})
        self.assertFalse(left())

    def test_manual_event_without_item_still_shows(self):
        st, ev = self.req("POST", "/api/events", {"date": "2026-12-20", "kind": "event", "text": "학년 협의회"})
        self.assertEqual(st, 200)
        self.assertEqual(self.shown(), ["2026-12-20"])


class PickedDbTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "desk.db"

    def tearDown(self):
        self.tmp.cleanup()

    def test_old_db_gets_column_and_keeps_shown_events(self):
        # 칸이 없던 옛 DB: 등록한 자료의 일정은 그대로 보이고, 후보는 그대로 후보
        con = sqlite3.connect(self.path)
        con.executescript("""
            CREATE TABLE items (id INTEGER PRIMARY KEY, source TEXT, title TEXT, body TEXT, received_at TEXT, created_at TEXT,
                content_hash TEXT, summary TEXT, category TEXT, doc_numbers TEXT, status TEXT DEFAULT 'new', file_path TEXT,
                registered INTEGER DEFAULT 0);
            CREATE TABLE events (id INTEGER PRIMARY KEY, item_id INTEGER, date TEXT NOT NULL, end_date TEXT, time TEXT,
                kind TEXT NOT NULL, category TEXT, text TEXT, done INTEGER DEFAULT 0, source TEXT);
            INSERT INTO items(id, source, title, registered) VALUES (1, 'cool', '넣은 자료', 1), (2, 'cool', '안 넣은 자료', 0);
            INSERT INTO events(item_id, date, kind, text) VALUES (1, '2026-12-15', 'event', '협의회'), (2, '2026-12-16', 'event', '후보'),
                (NULL, '2026-12-17', 'event', '따로 넣음');
        """)
        con.commit()
        con.close()
        db = DB(self.path)
        try:
            from desk import queries
            shown = [e["text"] for e in queries.events_between(db, date(2026, 12, 1), date(2026, 12, 31))]
            self.assertEqual(shown, ["협의회", "따로 넣음"])
            self.assertEqual({r["picked"] for r in db.query("SELECT picked FROM events")}, {0})
        finally:
            db.conn.close()

    def test_replace_events_keeps_picked_date(self):
        db = DB(self.path)
        try:
            iid = db.execute("INSERT INTO items(source, title, body, received_at, created_at) VALUES('cool', 't', 'b', 'x', 'x')")
            db.execute("INSERT INTO events(item_id, date, kind, text, picked) VALUES(?, '2026-12-15', 'event', '넣은 날', 1)", (iid,))
            db.execute("INSERT INTO events(item_id, date, kind, text) VALUES(?, '2026-12-18', 'event', '옛 후보')", (iid,))
            db.replace_events(iid, [
                {"date": "2026-12-15", "kind": "event", "category": "참고", "text": "다시 찾은 같은 날"},
                {"date": "2026-12-19", "kind": "event", "category": "참고", "text": "새 후보"}])
            got = [(r["date"], r["text"], r["picked"]) for r in db.query("SELECT * FROM events WHERE item_id = ? ORDER BY date", (iid,))]
            self.assertEqual(got, [("2026-12-15", "넣은 날", 1), ("2026-12-19", "새 후보", 0)])
        finally:
            db.conn.close()


class SameDayTests(ApiBase):
    """한 쪽지의 같은 날 마감 둘을 화면이 하는 대로 넣기: 넣어 둔 마감이 다른 일로 바뀌지 않게 (12-28)."""
    A, B = "동아리 결과 보고서 제출", "봉사활동 확인서 제출"

    def memo(self, *raws):
        body = "12/30까지 동아리 결과 보고서 제출\n12/30까지 봉사활동 확인서 제출"
        db = self.env.db
        iid = db.execute("INSERT INTO items(source, title, body, received_at, created_at) VALUES('cool', '제출 안내', ?, '2026-12-28 08:00', 'x')", (body,))
        for raw in raws or ("12/30까지 동아리 결과 보고서 제출",):   # 받을 때는 시각·종류가 같아 하나만 후보로 남음
            db.execute("INSERT INTO events(date, kind, category, text, item_id) VALUES('2026-12-30', 'deadline', '제출·마감', ?, ?)", (raw, iid))
        return iid

    def dates(self, iid):
        return {d["text"]: d for d in self.req("POST", "/api/messenger/dates", {"item_id": iid})[1]["dates"]}

    def put(self, iid, d):
        """web/js/eventpop.js putEvent 와 같은 부탁."""
        f = {"date": d["date"], "kind": d["kind"], "category": "제출·마감", "text": d["text"]}
        c = d["candidate"]
        if c:
            return self.req("PATCH", f"/api/events/{c['id']}", {**f, "end_date": None, "time": None, "picked": True,
                                                                "from": {"item_id": iid, "date": c["date"], "text": c["text"]}})
        return self.req("POST", "/api/events", {**f, "item_id": iid})

    def shown(self):
        return sorted(e["text"] for e in self.req("GET", "/api/events?from=2026-12-30&to=2026-12-30")[1])

    def test_two_deadlines_from_the_bottom(self):
        for later_memo in (False, True):   # 뒤에 온 쪽지가 있으면 번호가 이어지지 않음
            with self.subTest(later_memo=later_memo):
                self.env.db.execute("DELETE FROM events")
                iid = self.memo()
                if later_memo:
                    self.env.db.execute("INSERT INTO events(date, kind, text) VALUES('2027-01-05', 'event', '딴 일')")
                seen = self.dates(iid)                          # 화면은 처음 받은 목록으로 둘 다 누름
                self.assertEqual(self.put(iid, seen[self.B])[0], 200)
                self.assertEqual(self.put(iid, seen[self.A])[0], 200)
                self.assertEqual(self.shown(), [self.A, self.B])
                self.assertTrue(all(d["added"] for d in self.dates(iid).values()))
                self.assertEqual(len(self.env.db.query("SELECT id FROM events WHERE item_id = ?", (iid,))), 2)   # 겹친 후보 없음

    def test_number_taken_by_another_event_is_not_touched(self):
        iid = self.memo()
        a = self.dates(iid)[self.A]
        self.env.db.execute("DELETE FROM events WHERE id = ?", (a["candidate"]["id"],))   # 그 사이 후보를 다시 찾음 등
        st, other = self.req("POST", "/api/events", {"date": "2026-12-30", "kind": "event", "text": "학년 협의회"})
        self.assertEqual(other["id"], a["candidate"]["id"])                               # sqlite 가 같은 번호를 다시 줌
        st, ev = self.put(iid, a)
        self.assertEqual((st, ev["made"], ev["item_id"]), (200, True, iid))
        self.assertEqual(self.shown(), [self.A, "학년 협의회"])
        was = {"item_id": iid, "date": "2026-12-30", "text": self.A}
        self.assertEqual(self.req("PATCH", f"/api/events/{other['id']}", {"picked": False, "from": was})[0], 409)   # 되돌리기도
        self.assertEqual(self.req("DELETE", f"/api/events/{other['id']}?date=2026-12-30&text=x")[0], 409)
        self.assertEqual(self.shown(), [self.A, "학년 협의회"])

    def test_same_candidate_twice_and_undo(self):
        iid = self.memo()
        a = self.dates(iid)[self.A]
        ev = self.put(iid, a)[1]
        self.assertTrue(self.put(iid, a)[1]["already"])   # 다른 창에서 한 번 더: 두 줄이 되지 않음
        self.assertEqual(self.shown(), [self.A])
        st, _ = self.req("PATCH", f"/api/events/{ev['id']}", {"text": a["candidate"]["text"], "picked": False,
                                                              "from": {"item_id": iid, "date": ev["date"], "text": ev["text"]}})
        self.assertEqual((st, self.shown()), (200, []))
        self.assertEqual(self.dates(iid)[self.A]["candidate"]["id"], ev["id"])


if __name__ == "__main__":
    unittest.main()
