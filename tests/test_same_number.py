"""지운 번호를 새로 넣은 줄이 이어받아도 되돌리기·고치기가 남의 일정·할 일을 건드리지 않는지 (12-28 배포 전 점검)."""
from urllib.parse import quote

from tests.test_classroom_api import ApiBase


class SameNumberTests(ApiBase):
    def todo(self, text, made, **more):
        t = self.req("POST", "/api/todos", {"text": text, **more})[1]
        self.env.db.execute("UPDATE todos SET created_at = ? WHERE id = ?", (made, t["id"]))   # 시험은 1초 안에 끝나므로 만든 때를 나눔
        return {**t, "created_at": made}

    def texts(self, table="todos"):
        return [r["text"] for r in self.env.db.query(f"SELECT text FROM {table} ORDER BY id")]

    def test_todo_that_took_the_number(self):
        old = self.todo("상담 준비", "2026-12-14 09:00:00")
        url = f"/api/todos/{old['id']}?made={quote(old['created_at'])}"
        self.assertEqual(self.req("PATCH", url, {"text": "상담 준비물"})[0], 200)
        undo = self.req("DELETE", url)[1]["undo"]
        new = self.todo("성적 확인", "2026-12-14 10:00:00")
        self.assertEqual(new["id"], old["id"])
        self.assertEqual(self.req("DELETE", url)[0], 409)
        self.assertEqual(self.req("PATCH", url, {"done": True})[0], 409)
        self.assertEqual(self.texts(), ["성적 확인"])
        self.assertEqual(self.req("POST", "/api/undo", {"undo": undo})[0], 200)   # 새 번호로 되살림
        self.assertEqual(self.texts(), ["성적 확인", "상담 준비물"])

    def test_todo_note_does_not_move_to_another(self):
        old = self.todo("상담 준비", "2026-12-14 09:00:00")
        note = self.req("POST", f"/api/todos/{old['id']}/notes", {"text": "자료실"})[1]
        undo = self.req("DELETE", f"/api/todo-notes/{note['id']}")[1]["undo"]
        self.req("DELETE", f"/api/todos/{old['id']}")
        self.todo("성적 확인", "2026-12-14 10:00:00")
        self.req("POST", "/api/undo", {"undo": undo})
        self.assertEqual(self.env.db.query("SELECT * FROM todo_notes"), [])

    def test_event_and_its_todo(self):
        ev = self.req("POST", "/api/events", {"date": "2026-12-24", "kind": "event", "text": "학부모 상담"})[1]
        t = self.todo("학부모 상담", "2026-12-14 09:00:00", origin="event", event_id=ev["id"])
        undo = self.req("DELETE", f"/api/events/{ev['id']}")[1]["undo"]
        new = self.req("POST", "/api/events", {"date": "2026-12-28", "kind": "event", "text": "교과 협의회"})[1]
        self.assertEqual(new["id"], ev["id"])
        link = lambda: self.env.db.one("SELECT event_id FROM todos WHERE id = ?", (t["id"],))["event_id"]
        self.assertIsNone(link())   # 새 일정에 붙지 않음
        self.assertEqual(self.req("PATCH", f"/api/events/{ev['id']}", {"text": "x", "from": {"date": "2026-12-24", "text": "학부모 상담"}})[0], 409)
        self.assertEqual(self.req("DELETE", f"/api/events/{ev['id']}?date=2026-12-24&text={quote('학부모 상담')}")[0], 409)
        self.assertEqual(self.texts("events"), ["교과 협의회"])
        self.assertEqual(self.req("POST", "/api/undo", {"undo": undo})[0], 200)
        self.assertEqual(self.texts("events"), ["교과 협의회", "학부모 상담"])
        self.assertEqual(link(), self.env.db.one("SELECT id FROM events WHERE text = '학부모 상담'")["id"])

    def test_every_repeated_event_can_be_undone(self):
        r = self.req("POST", "/api/events", {"date": "2026-12-14", "kind": "event", "text": "동아리", "repeat": {"days": 7, "until": "2026-12-28"}})[1]
        self.assertEqual(len(r["ids"]), len(r["dates"]))
        for i, d in zip(r["ids"], r["dates"]):
            self.assertEqual(self.req("DELETE", f"/api/events/{i}?date={d}&text={quote('동아리')}")[0], 200)
        self.assertEqual(self.texts("events"), [])
