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
