"""🧾 에듀파인 화면 일 목록·진행 단계 EF1 (desk/edufine.py, desk/api/edufine.py).

고른 품의 하나 = 확장 대상, 진행은 stage 칸(쓰는 중 → 넣음(저절로) → 결재 올림 → 검수 → 끝),
넣은 기록은 지문 앞 번호로 그 품의에, 오래 안 바뀐 일은 '끝낸 일'로 접힘, 옛 DB 칸 더하기.
"""

import sqlite3
import unittest
from datetime import datetime, timedelta

from desk import edufine, pumui
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env


class EdufineBoardTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db

    def tearDown(self):
        self.env.close()

    def _draft(self, title, n=1):
        pumui.set_draft(self.db, {"title": title})
        for i in range(n):
            pumui.add(self.db, {"name": f"비커{i}", "qty": 1, "price": 1000})
        return pumui.current(self.db)["id"]

    def test_new_keeps_old_in_list_and_select(self):
        a = self._draft("실험 물품")
        pumui.new_draft(self.db)
        b = self._draft("도서 구입", 2)
        bd = edufine.board(self.db)
        self.assertEqual([r["id"] for r in bd["pumui"]], [b, a])           # 고른 것 먼저
        self.assertEqual([r["selected"] for r in bd["pumui"]], [True, False])
        self.assertEqual((bd["pumui"][0]["count"], bd["pumui"][0]["total"]), (2, 2000))
        self.assertEqual(bd["gian"], [])
        edufine.select_pumui(self.db, a)
        self.assertEqual(pumui.current(self.db)["id"], a)
        self.assertEqual(self.db.one("SELECT COUNT(*) AS n FROM pumui_drafts WHERE state = 'open'")["n"], 1)
        self.assertEqual(len(edufine.board(self.db)["pumui"]), 2)          # 다른 것은 그대로 진행 중
        with self.assertRaises(KeyError):
            edufine.select_pumui(self.db, 999)

    def test_empty_drafts_hidden(self):
        pumui.new_draft(self.db)
        bd = edufine.board(self.db)
        self.assertEqual(len(bd["pumui"]), 1)   # 고른 빈 품의 하나만
        self.assertEqual(bd["pumui"][0]["stage"], "write")

    def test_stages_and_inserted_by_fp_number(self):
        a = self._draft("실험 물품")
        fp = pumui.state(self.db)["draft"]["fp"]
        pumui.new_draft(self.db)
        self._draft("도서 구입")
        pumui.mark_inserted(self.db, fp)                  # 넣는 사이 다른 품의를 골라도 a 에
        row = self.db.one("SELECT * FROM pumui_drafts WHERE id = ?", (a,))
        self.assertEqual((row["stage"], row["edufine_fp"]), ("inserted", fp))
        with self.assertRaises(ValueError):
            pumui.mark_inserted(self.db, "x")
        self.assertEqual(edufine.set_pumui_stage(self.db, a, "approval"), "inserted")
        pumui.mark_inserted(self.db, fp)                  # 다시 넣어도 결재 올림은 그대로
        self.assertEqual(self.db.one("SELECT stage FROM pumui_drafts WHERE id = ?", (a,))["stage"], "approval")
        with self.assertRaises(ValueError):
            edufine.set_pumui_stage(self.db, a, "삭제")
        edufine.set_pumui_stage(self.db, a, "done")
        bd = edufine.board(self.db)
        self.assertEqual(([r["id"] for r in bd["done"]], bd["done_count"]), ([a], 1))
        self.assertNotIn(a, [r["id"] for r in bd["pumui"]])
        edufine.select_pumui(self.db, a)                  # 끝낸 것을 열어 보기만 하면 끝낸 채 (12-28 점검 67)
        self.assertEqual(pumui.state(self.db)["draft"]["stage"], "done")
        bd = edufine.board(self.db)
        self.assertEqual([(r["id"], r["selected"]) for r in bd["done"]], [(a, True)])   # 고른 채라도 '끝낸 일'에
        self.assertNotIn(a, [r["id"] for r in bd["pumui"]])
        edufine.set_pumui_stage(self.db, a, "inserted")   # [다시 진행 중으로]
        self.assertEqual(pumui.state(self.db)["draft"]["stage"], "inserted")
        self.assertEqual(pumui.state(self.db)["draft"]["stage_name"], "에듀파인에 넣음")

    def test_old_untouched_folds(self):
        a = self._draft("작년 품의")
        pumui.new_draft(self.db)
        self._draft("올해 품의")
        later = datetime.now() + timedelta(days=edufine.FOLD_DAYS + 1)
        self.db.execute("UPDATE pumui_drafts SET updated_at = ? WHERE id = ?", ((datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d %H:%M:%S"), a))
        bd = edufine.board(self.db, now=later)
        self.assertEqual([r["id"] for r in bd["done"]], [a])
        self.assertTrue(bd["done"][0]["folded"])
        self.assertEqual(bd["done"][0]["stage"], "write")   # 단계는 그대로, 보이는 곳만 접힘
        self.assertEqual(len(bd["pumui"]), 1)                # 고른 것은 오래돼도 진행 중에

    def test_old_db_stage_columns(self):
        from desk.db_pumui import migrate_pumui
        c = sqlite3.connect(":memory:")
        c.execute("CREATE TABLE pumui_drafts (id INTEGER PRIMARY KEY, title TEXT, state TEXT, edufine_at TEXT NOT NULL DEFAULT '')")
        c.execute("INSERT INTO pumui_drafts(title, state, edufine_at) VALUES ('넣은 품의', 'done', '2026-12-10 10:00:00')")
        c.execute("INSERT INTO pumui_drafts(title, state) VALUES ('쓰는 품의', 'open')")
        migrate_pumui(c)
        migrate_pumui(c)
        self.assertEqual(c.execute("SELECT stage FROM pumui_drafts ORDER BY id").fetchall(), [("inserted",), ("write",)])


class EdufineApiTests(ApiBase):
    def test_board_select_stage(self):
        self.req("PATCH", "/api/pumui", {"title": "실험 물품"})
        self.req("POST", "/api/pumui/items", {"name": "비커", "qty": 2, "price": 3000})
        a = self.req("GET", "/api/pumui")[1]["draft"]["id"]
        self.req("POST", "/api/pumui/new", {})
        s, b = self.req("GET", "/api/edufine/board")
        self.assertEqual(s, 200)
        self.assertIn(a, [r["id"] for r in b["pumui"]])
        s, r = self.req("POST", "/api/edufine/pumui/select", {"id": a})
        self.assertEqual((s, r["draft"]["id"], len(r["items"])), (200, a, 1))
        s, r = self.req("POST", "/api/edufine/pumui/stage", {"id": a, "stage": "approval"})
        self.assertEqual((s, r["prev"], r["draft"]["stage"], r["draft"]["stage_name"]), (200, "write", "approval", "결재 올림"))
        self.assertEqual(self.req("POST", "/api/edufine/pumui/stage", {"id": a, "stage": "x"})[0], 400)
        self.assertEqual(self.req("POST", "/api/edufine/pumui/stage", {"id": 999, "stage": "done"})[0], 404)
        self.assertEqual(self.req("POST", "/api/edufine/pumui/select", {"id": "1"})[0], 400)
        self.assertEqual(self.req("POST", "/api/edufine/pumui/select", {"id": 999})[0], 404)


if __name__ == "__main__":
    unittest.main()
