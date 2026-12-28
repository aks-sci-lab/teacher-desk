import unittest
from datetime import date

from desk.collect import add_text_item
from tests import test_server  # ServerTests 를 이름으로 가져오면 그 시험이 여기서 또 돔


class TodoApiTests(unittest.TestCase):
    setUpClass = classmethod(test_server.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(test_server.ServerTests.tearDownClass.__func__)
    req = test_server.ServerTests.req

    def test_move_from_other_cards_and_back(self):
        db = self.env.db
        it = add_text_item(db, "cool", "운영위원회 11월 4일 15:30 교무실", title="운영위원회", received_at="2026-10-28 09:00:00")
        ev = db.one("SELECT id FROM events WHERE item_id = ?", (it["id"],))["id"]
        # 일정에서 옮겨 옴 (같은 일정은 한 번만)
        status, t1 = self.req("POST", "/api/todos", {"text": "운영위원회", "date": "2026-11-04", "time": "15:30",
                                                     "item_id": it["id"], "event_id": ev, "origin": "event"})
        self.assertEqual(status, 200, t1)
        self.assertEqual(self.req("POST", "/api/todos", {"text": "운영위원회", "event_id": ev, "origin": "event"})[1]["id"], t1["id"])
        self.assertNotIn("existed", t1)   # 새로 만든 것만 화면이 [되돌리기](지우기)를 붙임
        self.assertTrue(self.req("POST", "/api/todos", {"text": "운영위원회", "event_id": ev, "origin": "event"})[1]["existed"])
        # AI 요약의 '알아 둘 내용' 줄에서 옮겨 옴 → 원래 칸에서는 숨김, 지우면 되돌아감
        key = "note||교과서주문확인"
        status, t2 = self.req("POST", "/api/todos", {"text": "교과서 주문 확인", "origin": "ai", "hide_key": key})
        self.assertEqual(status, 200, t2)
        self.assertIn(key, db.get_meta("ai_hidden"))
        # 직접 쓰기
        t3 = self.req("POST", "/api/todos", {"text": "학부모 상담 일지 정리"})[1]
        self.assertEqual(t3["origin"], "manual")
        # 브리핑: 날짜 있는 것 먼저
        todos = self.req("GET", "/api/today")[1]["todos"]
        self.assertEqual([t["text"] for t in todos], ["운영위원회", "교과서 주문 확인", "학부모 상담 일지 정리"])
        # 끝냄 → 오늘은 아래에 줄 그어 보임
        self.assertEqual(self.req("PATCH", f"/api/todos/{t1['id']}", {"done": True})[1]["done"], 1)
        self.assertEqual([t["done"] for t in self.req("GET", "/api/todos")[1]], [0, 0, 1])
        self.assertEqual(self.req("DELETE", f"/api/todos/{t2['id']}")[0], 200)
        self.assertNotIn(key, db.get_meta("ai_hidden"))
        # 잘못된 값
        self.assertEqual(self.req("POST", "/api/todos", {"text": ""})[0], 400)
        self.assertEqual(self.req("POST", "/api/todos", {"text": "x", "date": "11/4"})[0], 400)
        self.assertEqual(self.req("POST", "/api/todos", {"text": "x", "origin": "evil"})[0], 400)
        self.assertEqual(self.req("PATCH", "/api/todos/9999", {"done": True})[0], 404)
        # 텔레그램 브리핑에도
        from desk.telegram import Bot
        text = Bot(db, self.env.config).brief_text(date.today())
        self.assertEqual(text.count("내 할 일 1건"), 1)
        self.assertIn("학부모 상담 일지 정리", text)

    def test_typed_due_words_become_date(self):
        """12-15 어색 6: 직접 쓴 '… 내일까지' 는 마감 날짜로, 날짜를 함께 주면 글 그대로."""
        from datetime import timedelta
        st, t = self.req("POST", "/api/todos", {"text": "가정통신문 나눠주기 내일까지"})
        self.assertEqual((st, t["text"], t["date"]), (200, "가정통신문 나눠주기", (date.today() + timedelta(days=1)).isoformat()))
        st, t = self.req("POST", "/api/todos", {"text": "보고서 내일까지", "date": "2026-11-04"})
        self.assertEqual((t["text"], t["date"]), ("보고서 내일까지", "2026-11-04"))

    def test_order_by_drag(self):
        db = self.env.db
        db.execute("DELETE FROM todos")
        ids = [self.req("POST", "/api/todos", {"text": t, "date": d})[1]["id"]
               for t, d in (("가", "2026-11-09"), ("나", "2026-11-02"), ("다", None))]
        # 새 것은 맨 아래 (날짜와 상관없이 넣은 순서)
        self.assertEqual([t["text"] for t in self.req("GET", "/api/todos")[1]], ["가", "나", "다"])
        # 끌어서 '다' 를 맨 위로
        status, rows = self.req("PUT", "/api/todos/order", {"ids": [ids[2], ids[0], ids[1]]})
        self.assertEqual(status, 200, rows)
        self.assertEqual([t["text"] for t in rows], ["다", "가", "나"])
        # 일부만 보내면 나머지는 그 뒤에 원래 순서대로, 끝낸 것은 아래
        self.req("PATCH", f"/api/todos/{ids[2]}", {"done": True})
        rows = self.req("PUT", "/api/todos/order", {"ids": [ids[1]]})[1]
        self.assertEqual([t["text"] for t in rows], ["나", "가", "다"])
        new = self.req("POST", "/api/todos", {"text": "라"})[1]
        self.assertEqual([t["text"] for t in self.req("GET", "/api/todos")[1]], ["나", "가", "라", "다"])
        self.assertEqual(self.req("PUT", "/api/todos/order", {"ids": ["x"]})[0], 400)
        self.assertGreater(new["sort"], 0)

    def test_old_db_gets_date_order(self):
        import sqlite3
        import tempfile
        from pathlib import Path
        from desk.db import DB
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "old.db"
            DB(path).close()
            conn = sqlite3.connect(path)   # 0.5.18 모양: sort 열이 없음
            conn.executescript("ALTER TABLE todos DROP COLUMN sort;"
                               "INSERT INTO todos(text, date, created_at) VALUES ('늦은 것', '2026-11-09', 'x'), ('빠른 것', '2026-11-02', 'x'), ('날짜 없음', NULL, 'x');")
            conn.commit()
            conn.close()
            db = DB(path)
            from desk import queries
            self.assertEqual([t["text"] for t in queries.todos(db)], ["빠른 것", "늦은 것", "날짜 없음"])
            db.close()

    def test_notes_on_todos(self):
        st, t = self.req("POST", "/api/todos", {"text": "상담 일지 정리", "origin": "manual"})
        self.assertEqual(st, 200, t)
        st, n = self.req("POST", f"/api/todos/{t['id']}/notes", {"text": "  학부모 연락 먼저  "})
        self.assertEqual((st, n["text"], n["updated_at"]), (200, "학부모 연락 먼저", None))
        self.assertEqual(self.req("POST", f"/api/todos/{t['id']}/notes", {"text": " "})[0], 400)
        self.assertEqual(self.req("POST", "/api/todos/99999/notes", {"text": "x"})[0], 404)
        st, n2 = self.req("PATCH", f"/api/todo-notes/{n['id']}", {"text": "학부모 연락 후 진행"})
        self.assertEqual((st, n2["text"]), (200, "학부모 연락 후 진행"))
        self.assertTrue(n2["updated_at"])
        mine = next(x for x in self.req("GET", "/api/todos")[1] if x["id"] == t["id"])
        self.assertEqual([m["text"] for m in mine["notes"]], ["학부모 연락 후 진행"])
        self.assertEqual(self.req("DELETE", f"/api/todo-notes/{n['id']}")[0], 200)
        self.assertEqual(self.req("DELETE", f"/api/todo-notes/{n['id']}")[0], 404)
        # 메모는 할 일과 함께 지워짐
        self.req("POST", f"/api/todos/{t['id']}/notes", {"text": "하나 더"})
        self.assertEqual(self.req("DELETE", f"/api/todos/{t['id']}")[0], 200)
        self.assertEqual(self.env.db.one("SELECT COUNT(*) AS n FROM todo_notes")["n"], 0)


    def test_changed_event_date_moves_linked_todo(self):
        """12-24: 일정 날짜를 바꾸면 그 일정에서 옮긴 할 일도 따라감. 따로 고친 할 일·끝낸 할 일은 그대로."""
        ev = self.req("POST", "/api/events", {"date": "2026-11-04", "time": "15:30", "kind": "deadline", "text": "계획서 제출"})[1]
        body = {"text": "계획서 제출", "event_id": ev["id"], "origin": "event", "date": "2026-11-04", "time": "15:30"}
        t = self.req("POST", "/api/todos", body)[1]
        self.assertEqual(self.req("PATCH", f"/api/events/{ev['id']}", {"date": "2026-11-20", "time": None})[0], 200)
        got = lambda: self.env.db.one("SELECT date, time FROM todos WHERE id = ?", (t["id"],))
        self.assertEqual(got(), {"date": "2026-11-20", "time": None})
        self.req("PATCH", f"/api/todos/{t['id']}", {"date": "2026-11-10"})   # 12-28 가7: 할 일 날짜를 고치면 그 마감도 같이
        self.assertEqual(self.env.db.one("SELECT date FROM events WHERE id = ?", (ev["id"],))["date"], "2026-11-10")
        self.env.db.execute("UPDATE todos SET date = '2026-11-08' WHERE id = ?", (t["id"],))   # 그 전에 따로 고쳐 어긋나 있던 할 일
        self.req("PATCH", f"/api/events/{ev['id']}", {"date": "2026-11-25"})
        self.assertEqual(got()["date"], "2026-11-08")
        self.req("PATCH", f"/api/todos/{t['id']}", {"date": "2026-11-09"})
        self.assertEqual(self.env.db.one("SELECT date FROM events WHERE id = ?", (ev["id"],))["date"], "2026-11-25")
        self.req("DELETE", f"/api/todos/{t['id']}")

    def test_period_event_dates_stay_in_order(self):
        """12-24: 기간 일정의 시작만 끝보다 뒤로 보내면 달력에서 사라지던 것."""
        ev = self.req("POST", "/api/events", {"date": "2026-11-02", "end_date": "2026-11-13", "kind": "deadline", "text": "신청 기간"})[1]
        url = f"/api/events/{ev['id']}"
        self.assertEqual(self.req("PATCH", url, {"date": "2026-11-20"})[0], 400)
        self.assertEqual(self.req("PATCH", url, {"end_date": "2026-11-01"})[0], 400)
        r = self.req("PATCH", url, {"date": "2026-11-20", "end_date": "2026-11-27"})
        self.assertEqual((r[0], r[1]["date"], r[1]["end_date"]), (200, "2026-11-20", "2026-11-27"))
        self.assertEqual(self.req("PATCH", url, {"date": "2026-12-01", "end_date": None})[1]["end_date"], None)

    def test_undo_delete(self):
        """12-08 사용성 점검 ②: 묻지 않고 지운 뒤 [되돌리기] — 같은 번호·메모·AI 요약 숨김까지 그대로."""
        db = self.env.db
        key = "todo||되돌리기시험"
        t = self.req("POST", "/api/todos", {"text": "되돌리기 시험 김가온", "origin": "ai", "hide_key": key, "date": "2026-12-11"})[1]
        n1 = self.req("POST", f"/api/todos/{t['id']}/notes", {"text": "첫 메모"})[1]
        n2 = self.req("POST", f"/api/todos/{t['id']}/notes", {"text": "둘째 메모"})[1]
        # 메모 하나만 지우고 되돌리기
        st, r = self.req("DELETE", f"/api/todo-notes/{n1['id']}")
        self.assertEqual(st, 200)
        self.assertEqual(self.req("POST", "/api/todos/undo", {"undo": r["undo"]})[0], 200)
        self.assertEqual(db.one("SELECT text FROM todo_notes WHERE id = ?", (n1["id"],))["text"], "첫 메모")
        # 할 일 지우기 → 메모도 같이 지워지고 요약 줄은 다시 보임 → 되돌리면 모두 제자리
        st, r = self.req("DELETE", f"/api/todos/{t['id']}")
        self.assertEqual(st, 200)
        self.assertIsNone(db.one("SELECT id FROM todos WHERE id = ?", (t["id"],)))
        self.assertNotIn(key, db.get_meta("ai_hidden", []))
        self.assertEqual(self.req("POST", "/api/todos/undo", {"undo": r["undo"]})[0], 200)
        back = db.one("SELECT * FROM todos WHERE id = ?", (t["id"],))
        self.assertEqual((back["text"], back["date"], back["hide_key"]), (t["text"], "2026-12-11", key))
        self.assertIn(key, db.get_meta("ai_hidden"))
        self.assertEqual([x["id"] for x in db.query("SELECT id FROM todo_notes WHERE todo_id = ? ORDER BY id", (t["id"],))],
                         [n1["id"], n2["id"]])
        # 같은 표는 한 번만, 모르는 표·잘못된 값은 거절
        self.assertEqual(self.req("POST", "/api/todos/undo", {"undo": r["undo"]})[0], 404)
        self.assertEqual(self.req("POST", "/api/todos/undo", {"undo": "없는표"})[0], 404)
        self.assertEqual(self.req("POST", "/api/todos/undo", {"undo": 3})[0], 404)
        self.req("DELETE", f"/api/todos/{t['id']}")


if __name__ == "__main__":
    unittest.main()
