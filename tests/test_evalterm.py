"""학기마다 과목·과목 지우기(2026-12-22, desk/evalterm.py): 이 학기에서 빼기·과목 전체 지우기·30일 보관·되돌리기. 가짜 이름만."""

import json
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path

from desk import evalplan, evalrun, evalterm
from desk.db import DB


class TermTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.db = DB(self.dir / "desk.db")
        self.sid = evalplan.save_subject(self.db, None, {"name": "물리학", "grade": "2학년", "classes": "1~2반"})["id"]
        evalterm.join(self.db, self.sid, 2026, 1)
        evalterm.join(self.db, self.sid, 2026, 2)
        self.p1 = evalplan.get_plan(self.db, self.sid, 2026, 1)["id"]
        self.p2 = evalplan.get_plan(self.db, self.sid, 2026, 2)["id"]
        evalplan.add_area(self.db, self.p2, {"kind": "perf", "label": "수행 A", "title": "탐구 보고서", "ratio": 20})
        self.area = evalplan.areas(self.db, self.p2)[0]["id"]
        evalrun.set_run(self.db, self.area, "2-1", "2026-12-11", "", "", "teacher")
        self.draft = self.db.execute("INSERT INTO eval_draft (title, sheet, subject_id, area_id, updated_at) "
                                     "VALUES ('탐구 보고서', '{}', ?, ?, 'x')", (self.sid, self.area))
        self.db.execute("INSERT INTO eval_class (draft_id, eval_id, name) VALUES (?, 'ev1', '2학년 1반')", (self.draft,))
        self.db.execute("INSERT INTO eval_cloud (eval_id, title, sheet, status, created_at) VALUES ('ev1', 't', '{}', 'closed', 'x')")
        self.db.execute("INSERT INTO eval_answer (eval_id, code, item, t) VALUES ('ev1', 'A1', '1', '\"답\"')")
        self.db.execute("INSERT INTO eval_seteuk (subject_id, year, term, cls, no, text, updated_at) VALUES (?, 2026, 2, '2-1', 1, '세특 글', 'x')",
                        (self.sid,))
        src = self.dir / "eval_plan_src"
        src.mkdir()
        (src / f"{self.p2}.hwpx").write_bytes(b"x")

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def names(self, y, t):
        return [s["name"] for s in evalterm.subjects_in(self.db, y, t)]

    def test_terms_and_usage(self):
        self.assertEqual(self.names(2026, 2), ["물리학"])
        self.assertEqual(self.names(2027, 1), [])
        self.assertEqual(evalterm.others(self.db, 2027, 1)[0]["last"], "2026 2학기")
        u = evalterm.usage(self.db, self.sid, 2026, 2)
        self.assertEqual((u["areas"], u["drafts"], u["answers"], u["seteuk"], u["open"], u["empty"]), (1, 1, 1, 1, [], False))
        self.assertTrue(evalterm.usage(self.db, self.sid, 2026, 1)["empty"])   # 1학기 계획서는 비어 있음
        self.assertEqual(evalterm.usage(self.db, self.sid)["terms"], ["2026 1학기", "2026 2학기"])

    def test_old_subject_gets_term_from_plan(self):
        old = self.db.execute("INSERT INTO eval_subject (name, created_at) VALUES ('화학', 'x')")
        pid = evalplan.get_plan(self.db, old, 2025, 1)["id"]
        evalplan.add_area(self.db, pid, {"kind": "perf", "label": "수행 A"})
        self.assertEqual(self.names(2025, 1), ["화학"])
        self.assertNotIn("화학", self.names(2026, 2))

    def test_delete_draft_and_restore(self):
        """평가 하나 지우기: 열린 평가는 막고, 30일 안에는 블록·반 칩·원본 문서까지 그대로(12-24)."""
        self.db.execute("UPDATE eval_cloud SET status = 'open'")
        self.assertTrue(evalterm.draft_usage(self.db, self.draft)["open"])
        with self.assertRaises(evalterm.TermError):
            evalterm.delete_draft(self.db, self.draft, self.dir)
        self.assertIsNotNone(self.db.one("SELECT 1 FROM eval_draft"))
        self.db.execute("UPDATE eval_cloud SET status = 'closed'")
        self.db.execute("INSERT INTO eval_sched (eval_id, opens_at, closes_at, created_at) VALUES ('ev1', 'x', 'x', 'x')")
        with self.assertRaises(evalterm.TermError):   # 열기로 예약한 것도
            evalterm.delete_draft(self.db, self.draft, self.dir)
        self.db.execute("DELETE FROM eval_sched")
        self.db.execute("UPDATE eval_plan SET self_id = ? WHERE id = ?", (self.draft, self.p1))
        (self.dir / "eval_src").mkdir()
        doc = self.dir / "eval_src" / f"{self.draft}.hwpx"
        doc.write_bytes(b"x")
        before = [self.db.query(f"SELECT * FROM {t}") for t in ("eval_draft", "eval_class", "eval_plan")]
        r = evalterm.delete_draft(self.db, self.draft, self.dir)
        self.assertEqual((self.db.query("SELECT 1 FROM eval_draft"), self.db.query("SELECT 1 FROM eval_class"), doc.exists()), ([], [], False))
        self.assertEqual(self.db.one("SELECT COUNT(*) AS n FROM eval_answer")["n"], 1)
        item = evalterm.trash(self.db, self.dir)[0]
        self.assertEqual((item["kind"], item["label"], item["left"], evalterm.trash_count(self.db)), ("draft", "탐구 보고서", 30, 1))
        evalterm.restore(self.db, r["trash_id"], self.dir)
        self.assertEqual([self.db.query(f"SELECT * FROM {t}") for t in ("eval_draft", "eval_class", "eval_plan")], before)
        self.assertTrue(doc.exists())
        # 그 사이 과목이 지워졌으면 '안 붙은 평가'로, 30일이 지나면 문서까지 비움
        r = evalterm.delete_draft(self.db, self.draft, self.dir)
        s = evalterm.delete_subject(self.db, self.sid, self.dir)
        self.assertIn("안 붙은", evalterm.restore(self.db, r["trash_id"], self.dir)["note"])
        d = self.db.one("SELECT subject_id, area_id FROM eval_draft")
        self.assertEqual((d["subject_id"], d["area_id"]), (None, None))
        evalterm.delete_draft(self.db, self.draft, self.dir)
        evalterm.restore(self.db, s["trash_id"], self.dir)
        evalterm.purge(self.db, self.dir, datetime.now() + timedelta(days=31))
        self.assertEqual(list((self.dir / "eval_src" / ".trash").iterdir()), [])

    def test_leave_term_and_restore(self):
        r = evalterm.leave_term(self.db, self.sid, 2026, 2, self.dir)
        self.assertEqual(self.names(2026, 2), [])
        self.assertEqual(self.names(2026, 1), ["물리학"])
        d = self.db.one("SELECT subject_id, area_id FROM eval_draft WHERE id = ?", (self.draft,))
        self.assertEqual((d["subject_id"], d["area_id"]), (self.sid, None))   # 평가는 남고 과목에만 붙음
        self.assertEqual(self.db.one("SELECT COUNT(*) AS n FROM eval_answer")["n"], 1)   # 학생 답은 안 지움
        self.assertIsNone(self.db.one("SELECT 1 FROM eval_run"))
        self.assertFalse((self.dir / "eval_plan_src" / f"{self.p2}.hwpx").exists())
        evalplan.get_plan(self.db, self.sid, 2026, 2)   # 그 사이 계획서 화면을 열어 빈 계획서가 생겨도
        evalterm.restore(self.db, r["trash_id"], self.dir)
        self.assertEqual(self.names(2026, 2), ["물리학"])
        self.assertEqual(evalplan.areas(self.db, self.p2)[0]["title"], "탐구 보고서")
        self.assertEqual(self.db.one("SELECT area_id FROM eval_draft WHERE id = ?", (self.draft,))["area_id"], self.area)
        self.assertEqual(self.db.one("SELECT planned FROM eval_run")["planned"], "2026-12-11")
        self.assertEqual(self.db.one("SELECT text FROM eval_seteuk")["text"], "세특 글")
        self.assertTrue((self.dir / "eval_plan_src" / f"{self.p2}.hwpx").exists())
        self.assertEqual(evalterm.trash(self.db), [])

    def test_last_term_needs_delete(self):
        evalterm.leave_term(self.db, self.sid, 2026, 1)
        with self.assertRaises(evalterm.TermError):
            evalterm.leave_term(self.db, self.sid, 2026, 2)

    def test_delete_subject_and_restore(self):
        r = evalterm.delete_subject(self.db, self.sid, self.dir)
        self.assertEqual(evalplan.list_subjects(self.db), [])
        d = self.db.one("SELECT subject_id, area_id FROM eval_draft WHERE id = ?", (self.draft,))
        self.assertEqual((d["subject_id"], d["area_id"]), (None, None))   # '계획서에 안 붙은 평가'
        self.assertEqual(self.db.one("SELECT COUNT(*) AS n FROM eval_answer")["n"], 1)
        self.assertEqual(evalterm.trash(self.db)[0]["label"], "물리학")
        evalterm.restore(self.db, r["trash_id"], self.dir)
        self.assertEqual(self.names(2026, 2), ["물리학"])
        d = self.db.one("SELECT subject_id, area_id FROM eval_draft WHERE id = ?", (self.draft,))
        self.assertEqual((d["subject_id"], d["area_id"]), (self.sid, self.area))

    def test_open_eval_blocks(self):
        self.db.execute("UPDATE eval_cloud SET status = 'open'")
        self.assertEqual(evalterm.usage(self.db, self.sid)["open"], ["탐구 보고서"])
        with self.assertRaises(evalterm.TermError) as e:
            evalterm.delete_subject(self.db, self.sid)
        self.assertIn("먼저 닫은", str(e.exception))
        self.assertEqual(len(evalplan.list_subjects(self.db)), 1)

    def test_purge_after_30_days(self):
        r = evalterm.delete_subject(self.db, self.sid, self.dir)
        self.assertTrue((self.dir / "eval_plan_src" / ".trash" / f"{self.p2}.hwpx").exists())
        self.assertEqual(evalterm.purge(self.db, self.dir, now=datetime.now() + timedelta(days=31)), 1)
        self.assertFalse((self.dir / "eval_plan_src" / ".trash" / f"{self.p2}.hwpx").exists())
        with self.assertRaises(evalterm.TermError):
            evalterm.restore(self.db, r["trash_id"])
        self.assertNotIn("세특 글", json.dumps([dict(x) for x in self.db.query("SELECT * FROM eval_trash")], ensure_ascii=False))


if __name__ == "__main__":
    unittest.main()
