"""받은 자료 '끝냄' 하나·되돌리기 DB 30일·받은 자료 숫자 하나 (12-09 흐름 검토 규칙 4·5·11, A1). 가짜 자료만."""

import unittest
from urllib.parse import quote
from datetime import datetime, timedelta

from desk import queries, undo
from desk.collect import add_text_item
from tests import test_server  # ServerTests 를 이름으로 가져오면 그 시험이 여기서 또 돔


class ItemDoneTests(unittest.TestCase):
    setUpClass = classmethod(test_server.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(test_server.ServerTests.tearDownClass.__func__)
    req = test_server.ServerTests.req

    def _memo(self, text, title):
        it = add_text_item(self.env.db, "cool", text, title=title, received_at="2026-12-09 09:00:00")
        self.env.db.execute("UPDATE items SET status = 'read' WHERE id = ?", (it["id"],))
        return it["id"]

    def _todo(self, item_id, text="교육과정 협의회 자료 내기", origin="item"):
        # 받은 자료에서 옮긴 할 일(origin item)은 자료마다 하나, 직접 쓴 할 일도 자료에 이을 수 있음
        s, t = self.req("POST", "/api/todos", {"text": text, "item_id": item_id, "origin": origin})
        self.assertEqual(s, 200, t)
        return t

    def test_finish_item_closes_linked_todos_and_deadlines_with_one_undo(self):
        db = self.env.db
        iid = self._memo("협의회 자료를 내 주세요", "협의회 자료")
        t = self._todo(iid)
        dl = db.execute("INSERT INTO events(item_id, date, kind, text) VALUES(?, '2026-12-12', 'deadline', '자료 제출')", (iid,))
        ev = db.execute("INSERT INTO events(item_id, date, kind, text) VALUES(?, '2026-12-15', 'event', '협의회')", (iid,))
        s, it = self.req("PATCH", f"/api/items/{iid}", {"status": "done"})
        self.assertEqual(s, 200, it)
        self.assertEqual(it["status"], "done")
        self.assertTrue(it["undo"])
        self.assertEqual((it["done_todos"], it["done_deadlines"]), (1, 1))
        self.assertEqual(db.one("SELECT done FROM todos WHERE id = ?", (t["id"],))["done"], 1)
        self.assertEqual(db.one("SELECT done FROM events WHERE id = ?", (dl,))["done"], 1)
        self.assertEqual(db.one("SELECT done FROM events WHERE id = ?", (ev,))["done"], 0)   # 달력 일정은 그대로
        # [되돌리기] 하나로 모두 돌아옴, 같은 표는 두 번 못 씀
        self.assertEqual(self.req("POST", "/api/undo", {"undo": it["undo"]})[0], 200)
        self.assertEqual(db.one("SELECT status FROM items WHERE id = ?", (iid,))["status"], "read")
        self.assertEqual(db.one("SELECT done, done_at FROM todos WHERE id = ?", (t["id"],)), {"done": 0, "done_at": None})
        self.assertEqual(db.one("SELECT done FROM events WHERE id = ?", (dl,))["done"], 0)
        self.assertEqual(self.req("POST", "/api/undo", {"undo": it["undo"]})[0], 404)

    def test_item_shows_its_made_todos(self):
        """쪽지 창 '만든 것' 한 줄: 그 자료에서 만든 할 일만 자료와 같이 옴."""
        iid, other = self._memo("협의록을 내 주세요", "협의록"), self._memo("다른 안내", "다른 것")
        self._todo(iid, "협의록 내기")
        self._todo(other, "다른 일")
        s, it = self.req("GET", f"/api/items/{iid}")
        self.assertEqual((s, [(t["text"], t["done"]) for t in it["todos"]]), (200, [("협의록 내기", 0)]))

    def test_checking_last_todo_finishes_item_and_unchecking_reopens(self):
        db = self.env.db
        iid = self._memo("생활기록부 점검 두 가지", "생기부 점검")
        a, b = self._todo(iid, "출결 특기사항 점검"), self._todo(iid, "세특 점검", origin="manual")
        self.assertNotEqual(a["id"], b["id"])
        r = self.req("PATCH", f"/api/todos/{a['id']}", {"done": True})[1]
        self.assertIsNone(r["item_done"])   # 하나 남음
        self.assertEqual(db.one("SELECT status FROM items WHERE id = ?", (iid,))["status"], "read")
        r = self.req("PATCH", f"/api/todos/{b['id']}", {"done": True})[1]
        self.assertEqual(r["item_done"]["item_id"], iid)
        self.assertEqual(r["item_done"]["title"], "생기부 점검")
        self.assertEqual(db.one("SELECT status FROM items WHERE id = ?", (iid,))["status"], "done")
        # 되돌리기: 자료도, 방금 체크한 할 일도 돌아옴 (앞서 체크한 할 일은 그대로)
        self.assertEqual(self.req("POST", "/api/undo", {"undo": r["item_done"]["undo"]})[0], 200)
        self.assertEqual(db.one("SELECT status FROM items WHERE id = ?", (iid,))["status"], "read")
        self.assertEqual(db.one("SELECT done FROM todos WHERE id = ?", (b["id"],))["done"], 0)
        self.assertEqual(db.one("SELECT done FROM todos WHERE id = ?", (a["id"],))["done"], 1)
        # 다시 다 체크 → 끝냄, 하나 풀면 자료는 다시 '할 일'
        self.req("PATCH", f"/api/todos/{b['id']}", {"done": True})
        self.assertEqual(db.one("SELECT status FROM items WHERE id = ?", (iid,))["status"], "done")
        self.req("PATCH", f"/api/todos/{a['id']}", {"done": False})
        self.assertEqual(db.one("SELECT status FROM items WHERE id = ?", (iid,))["status"], "read")

    def test_finish_only_if_free_after_reply(self):
        iid = self._memo("감독 바꿔 주실 수 있나요", "감독 교체 부탁")
        t = self._todo(iid, "감독표 고치기")
        s, r = self.req("POST", f"/api/items/{iid}/finish", {"only_if_free": True})
        self.assertEqual((s, r["done"], r["left"]), (200, False, 1))   # '할 일 1개 남아 있어요'
        self.req("PATCH", f"/api/todos/{t['id']}", {"done": True})
        iid2 = self._memo("급식 바뀜 안내", "급식 안내")
        s, r = self.req("POST", f"/api/items/{iid2}/finish", {"only_if_free": True})
        self.assertEqual((s, r["done"]), (200, True))
        self.assertTrue(r["undo"])
        self.assertEqual(self.req("POST", "/api/items/99999/finish", {})[0], 404)

    def test_reply_keeps_deadlines_ahead(self):
        """할 일 없는 쪽지에 답장: 안 지난 마감이 둘이면 쪽지와 마감을 그대로, 하나만 남았으면(다른 것은 지남) 끝냄 (12-28)."""
        iid = self._memo("답장만 할 쪽지, 두 번 내 주세요", "답장 두 번")
        a, b = self._dl(iid, 1, "1차 제출"), self._dl(iid, 10, "2차 제출")
        r = self.req("POST", f"/api/items/{iid}/finish", {"only_if_free": True})[1]
        self.assertEqual((r["done"], r["left"], r["days"]), (False, 0, [self._day(1), self._day(10)]))
        self.assertEqual(self._state(iid, eids=[a, b]), ("read", [], [0, 0]))
        iid = self._memo("앞 마감은 지난 쪽지", "하나 남음")
        a, b = self._dl(iid, -3, "1차 제출"), self._dl(iid, 5, "2차 제출")
        r = self.req("POST", f"/api/items/{iid}/finish", {"only_if_free": True})[1]
        self.assertTrue(r["done"])
        self.assertEqual(self._state(iid, eids=[a, b]), ("done", [], [1, 1]))

    def test_hide_has_undo_and_shows_only_in_hidden_search(self):
        db = self.env.db
        iid = self._memo("숨김시험용 연수 안내 쪽지", "숨김시험 연수 안내")
        s, r = self.req("POST", f"/api/items/{iid}/hide", {})
        self.assertEqual(s, 200, r)
        self.assertEqual(db.one("SELECT status FROM items WHERE id = ?", (iid,))["status"], "archived")
        found = self.req("GET", "/api/search?q=" + quote("숨김시험"))[1]
        self.assertEqual([x["id"] for x in found["items"]], [])
        self.assertEqual([x["id"] for x in found["hidden"]], [iid])
        self.assertEqual(self.req("POST", "/api/undo", {"undo": r["undo"]})[0], 200)
        self.assertEqual(db.one("SELECT status FROM items WHERE id = ?", (iid,))["status"], "read")
        # 예전 화면의 PATCH 'archived' 도 되돌리기 표를 줌
        it = self.req("PATCH", f"/api/items/{iid}", {"status": "archived"})[1]
        self.assertTrue(it["undo"])

    def test_inbox_count_is_unread_plus_todo_left(self):
        db = self.env.db
        db.execute("DELETE FROM todos")
        db.execute("UPDATE items SET status = 'done'")
        new = add_text_item(db, "cool", "새로 온 쪽지", title="새 쪽지", received_at="2026-12-09 10:00:00")["id"]
        busy = self._memo("할 일이 남은 공문 같은 쪽지", "할 일 남은 쪽지")
        self._todo(busy, "회신 자료 만들기")
        self._memo("읽고 끝난 쪽지", "읽기만 한 쪽지")
        add_text_item(db, "cool_sent", "내가 보낸 쪽지", title="보냄", received_at="2026-12-09 10:00:00")
        c = queries.inbox_counts(db)
        self.assertEqual((c["total"], c["unread"], c["todo_left"]), (2, 1, 1))
        state = self.req("GET", "/api/state")[1]
        self.assertEqual(state["counts"]["new_items"], 2)
        self.assertEqual(state["counts"]["inbox"]["total"], 2)
        # 띠 숫자를 셀 수 있게 목록에 todo_left
        rows = {r["id"]: r for r in self.req("GET", "/api/items?source=cool&memo=1")[1]}
        self.assertEqual(rows[busy]["todo_left"], 1)
        self.assertEqual(rows[new]["todo_left"], 0)

    def test_briefing_folds_old_and_seen_today(self):
        """브리핑 받은 자료 칸: 14일 안 안 읽은 것만 줄로, 오래된 것은 '오래된 N', 오늘 연 것은 '오늘 본 것 N', 숫자는 하나."""
        db = self.env.db
        db.execute("DELETE FROM todos")
        db.execute("UPDATE items SET status = 'done', read_at = NULL")
        today = datetime.now().date()
        fresh = add_text_item(db, "cool", "오늘 온 쪽지", title="오늘 쪽지", received_at=f"{today} 08:00:00")["id"]
        old = add_text_item(db, "edufine", "오래된 공문", title="오래된 공문",
                            received_at=f"{today - timedelta(days=20)} 08:00:00")["id"]
        seen = add_text_item(db, "cool", "열어 본 쪽지", title="열어 본 쪽지", received_at=f"{today} 07:00:00")["id"]
        self.assertEqual(self.req("GET", f"/api/items/{seen}")[0], 200)   # 열면 읽음 + 읽은 때
        s = self.req("GET", "/api/today")[1]
        self.assertEqual([x["id"] for x in s["new_items"]], [fresh])
        self.assertEqual((s["recent_unread"], s["old_total"], [x["id"] for x in s["old_items"]]), (1, 1, [old]))
        self.assertEqual(s["more_items"], [])   # 10개가 안 되면 [더 보기] 없음 (12-28 B19)
        self.assertEqual([x["id"] for x in s["seen_today"]], [seen])
        self.assertEqual((s["new_total"], s["inbox"]["unread"]), (2, 2))   # 오래된 것도 안 읽었으면 셈
        self.assertEqual(s["new_total"], self.req("GET", "/api/state")[1]["counts"]["new_items"])

    # ---- 할 일 하나 ↔ 마감 하나 (12-28 업무 잇기 가7) ----
    def _day(self, n):
        return (datetime.now().date() + timedelta(days=n)).isoformat()

    def _dl(self, iid, n, text="자료 제출", end=None, kind="deadline"):
        return self.env.db.execute("INSERT INTO events(item_id, date, end_date, kind, text) VALUES(?, ?, ?, ?, ?)",
                                   (iid, self._day(n), None if end is None else self._day(end), kind, text))

    def _ev_todo(self, iid, eid, n):
        return self.req("POST", "/api/todos", {"text": "내기", "date": self._day(n), "item_id": iid, "event_id": eid, "origin": "event"})[1]

    def _state(self, iid, tids=(), eids=()):
        db = self.env.db
        return (db.one("SELECT status FROM items WHERE id = ?", (iid,))["status"], [db.one("SELECT done FROM todos WHERE id = ?", (t,))["done"] for t in tids],
                [db.one("SELECT done FROM events WHERE id = ?", (e,))["done"] for e in eids])

    def _check(self, t, done=True):
        s, r = self.req("PATCH", f"/api/todos/{t['id']}", {"done": done})
        self.assertEqual(s, 200, r)
        return r["item_done"]

    def test_two_deadlines_later_one_stays(self):
        """마감이 둘(내일·열흘 뒤)인 쪽지: 앞의 것을 하면 뒤 마감과 쪽지는 남고, 뒤의 것까지 하면 쪽지도 끝."""
        iid = self._memo("자료를 두 번 내 주세요", "두 번 내기")
        a, b = self._dl(iid, 1, "1차 제출"), self._dl(iid, 10, "2차 제출")
        t = self._todo(iid)   # 가장 가까운 마감 날짜로 만들어짐
        r = self._check(t)
        self.assertEqual((r["finished"], r["days"], r["left"]), (False, [self._day(1)], [self._day(10)]))
        self.assertEqual(self._state(iid, [t["id"]], [a, b]), ("read", [1], [1, 0]))
        self.assertEqual(self.req("POST", "/api/undo", {"undo": r["undo"]})[0], 200)
        self.assertEqual(self._state(iid, [t["id"]], [a, b]), ("read", [0], [0, 0]))
        self._check(t)
        t2 = self._ev_todo(iid, b, 10)
        r = self._check(t2)
        self.assertEqual((r["finished"], r["days"]), (True, [self._day(10)]))
        self.assertEqual(self._state(iid, [t["id"], t2["id"]], [a, b]), ("done", [1, 1], [1, 1]))
        self.req("POST", "/api/undo", {"undo": r["undo"]})   # 한 번에 할 일·마감·쪽지가 돌아오고 앞서 끝낸 것은 그대로
        self.assertEqual(self._state(iid, [t["id"], t2["id"]], [a, b]), ("read", [1, 0], [1, 0]))

    def test_same_day_and_unknown_deadlines_are_left(self):
        iid = self._memo("같은 날 두 가지", "같은 날 둘")
        a, b = self._dl(iid, 3, "명단"), self._dl(iid, 3, "동의서")
        t = self._ev_todo(iid, a, 3)
        r = self._check(t)
        self.assertEqual((r["finished"], r["left"]), (False, [self._day(3)]))
        self.assertEqual(self._state(iid, [t["id"]], [a, b]), ("read", [1], [1, 0]))
        # 어느 마감인지 모르면(이어진 것이 없고 같은 날이 둘) 마감은 그대로
        iid = self._memo("또 같은 날 두 가지", "같은 날 둘 더")
        a, b = self._dl(iid, 3, "명단"), self._dl(iid, 3, "동의서")
        t = self._todo(iid, origin="manual")
        self.assertIsNone(self._check(t))
        self.assertEqual(self._state(iid, [t["id"]], [a, b]), ("read", [1], [0, 0]))

    def test_period_deadline_and_passed_ones(self):
        """기간 마감은 끝나는 날로 봄. 남은 마감이 모두 지났으면 쪽지까지 끝냄."""
        iid = self._memo("기간 안에 내 주세요", "기간 마감")
        old, per = self._dl(iid, -5, "지난 것"), self._dl(iid, -1, "기간", end=4)
        t = self._todo(iid)
        self.assertEqual(t["date"], self._day(4))
        r = self._check(t)
        self.assertEqual((r["finished"], r["days"]), (True, sorted([self._day(-5), self._day(4)])))
        self.assertEqual(self._state(iid, [t["id"]], [old, per]), ("done", [1], [1, 1]))
        self._check(t, False)   # 체크를 풀면 그 할 일의 마감과 쪽지가 다시 남음
        self.assertEqual(self._state(iid, [t["id"]], [old, per]), ("read", [0], [1, 0]))

    def test_deadline_waits_for_other_todos_and_events_stay(self):
        iid = self._memo("두 사람 몫", "두 몫")
        a = self._dl(iid, 2)
        t1, t2 = self._todo(iid, "하나"), self._todo(iid, "둘", origin="manual")
        self.assertIsNone(self._check(t1))   # 같은 마감을 보는 할 일이 남음
        self.assertEqual(self._state(iid, [], [a]), ("read", [], [0]))
        self.assertTrue(self._check(t2)["finished"])
        eid = self._dl(None, 2, "협의회", kind="event")   # 회의에서 만든 할 일: 달력은 그대로
        self.assertIsNone(self._check(self._ev_todo(None, eid, 2)))
        self.assertEqual(self.env.db.one("SELECT done FROM events WHERE id = ?", (eid,))["done"], 0)
        eid = self._dl(None, 2, "직접 넣은 마감")   # 받은 자료 없이 달력에 넣은 마감
        t = self._ev_todo(None, eid, 2)
        r = self._check(t)
        self.assertEqual(self.env.db.one("SELECT done FROM events WHERE id = ?", (eid,))["done"], 1)
        self.req("POST", "/api/undo", {"undo": r["undo"]})
        self.assertEqual((self.env.db.one("SELECT done FROM events WHERE id = ?", (eid,))["done"], self.env.db.one("SELECT done FROM todos WHERE id = ?", (t["id"],))["done"]), (0, 0))

    def test_moving_todo_moves_its_deadline_with_one_undo(self):
        db = self.env.db
        look = lambda e, t: (db.one("SELECT date, end_date, time FROM events WHERE id = ?", (e,)), db.one("SELECT date, time FROM todos WHERE id = ?", (t["id"],)))
        eid = self._dl(None, 2, "옮길 마감", end=4)
        t = self._ev_todo(None, eid, 4)
        self.assertEqual([x["event_due"] for x in self.req("GET", "/api/todos")[1] if x["id"] == t["id"]], [self._day(4)])
        before = look(eid, t)
        r = self.req("PATCH", f"/api/todos/{t['id']}", {"date": self._day(6), "time": "15:00"})[1]
        self.assertEqual(look(eid, t), ({"date": self._day(2), "end_date": self._day(6), "time": "15:00"}, {"date": self._day(6), "time": "15:00"}))
        self.assertEqual(self.req("POST", "/api/undo", {"undo": r["event_moved"]["undo"]})[0], 200)
        self.assertEqual(look(eid, t), before)
        r = self.req("PATCH", f"/api/todos/{t['id']}", {"date": self._day(1)})[1]   # 기간의 첫날보다 앞이면 그날 하루 마감
        self.assertEqual(look(eid, t)[0], {"date": self._day(1), "end_date": None, "time": None})
        self.req("POST", "/api/undo", {"undo": r["event_moved"]["undo"]})
        self.assertEqual(look(eid, t), before)
        self.assertNotIn("event_moved", self.req("PATCH", f"/api/todos/{t['id']}", {"date": None})[1])   # 날짜 없애기는 할 일만
        ev = self._dl(None, 2, "협의회", kind="event")
        t = self._ev_todo(None, ev, 2)
        self.assertNotIn("event_moved", self.req("PATCH", f"/api/todos/{t['id']}", {"date": self._day(7)})[1])
        self.assertEqual(look(ev, t)[0]["date"], self._day(2))   # 마감이 아닌 행사는 그대로

    def test_undo_written_by_older_version(self):
        iid = self._memo("앞 판에서 끝낸 것", "앞 판")
        a = self._dl(iid, 2)
        self.env.db.execute("UPDATE events SET done = 1 WHERE id = ?", (a,))
        self.req("POST", "/api/undo", {"undo": undo.stash(self.env.db, "item", {"item_id": iid, "status": "read", "todos": [], "deadlines": [a]})})
        self.assertEqual(self._state(iid, [], [a]), ("read", [], [0]))

    def test_todo_from_finished_item_reopens_it(self):
        db = self.env.db
        iid = self._memo("끝냈다가 다시 할 일", "다시 할 일")
        self.req("PATCH", f"/api/items/{iid}", {"status": "done"})
        self._todo(iid, "빠뜨린 것 하기")
        self.assertEqual(db.one("SELECT status FROM items WHERE id = ?", (iid,))["status"], "read")


class UndoLogTests(unittest.TestCase):
    """되돌리기 기록은 DB 에 30일 (앱을 껐다 켜도 남음)."""

    def setUp(self):
        import tempfile
        from pathlib import Path
        from desk.db import DB as Database
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "desk.db"
        self.db = Database(self.path)

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def test_survives_restart_and_expires_after_30_days(self):
        from desk.db import DB as Database
        token = undo.stash(self.db, "note", {"notes": []})
        self.db.close()
        self.db = Database(self.path)   # 앱을 다시 켬
        self.assertEqual(undo.take(self.db, token), ("note", {"notes": []}))
        self.assertIsNone(undo.take(self.db, token))   # 한 번만
        old = undo.stash(self.db, "note", {"notes": []})
        when = (datetime.now() - timedelta(days=31)).strftime("%Y-%m-%d %H:%M:%S")
        self.db.execute("UPDATE undo_log SET created_at = ? WHERE token = ?", (when, old))
        self.assertIsNone(undo.take(self.db, old))
        self.assertIsNone(undo.take(self.db, 3))
        self.assertIsNone(undo.take(self.db, "x" * 100))

    def test_old_db_gets_undo_table(self):
        self.db.execute("DROP TABLE undo_log")
        self.db.refresh_schema()
        self.assertTrue(undo.stash(self.db, "note", {"notes": []}))


if __name__ == "__main__":
    unittest.main()
