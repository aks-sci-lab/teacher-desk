"""서버 빠르기·안정 고침(2026-12-11) 시험: 색인, DB 잠금 밖 인터넷 읽기, 한 번에 저장, 바뀐 것 없으면 쓰지 않기,
쌓이기만 하던 기록 지우기. 가짜 자료(김가온·이하늘)와 가짜 서버만 씀."""
import json
import os
import tempfile
import threading
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest import mock

from desk import attachfile, cloudsync, collect, collectkeep, evalseats, scheduler, watcher
from desk import evalcloud as ec
from tests.test_collect import Env
from tests.test_evalcloud import ts_doc
from tests import test_gcal
from tests.test_gcal import compact, d


def lock_free(db):
    """다른 스레드에서 DB 잠금을 바로 잡을 수 있으면 True (지금 스레드가 잡고 있지 않음)."""
    got = []
    t = threading.Thread(target=lambda: got.append(db.lock.acquire(timeout=0.2) and (db.lock.release() or True)))
    t.start()
    t.join()
    return got == [True]


class IndexTests(unittest.TestCase):
    def test_item_and_run_indexes_are_used(self):
        env = Env()
        try:
            plan = lambda sql: " ".join(r[3] for r in env.db.conn.execute("EXPLAIN QUERY PLAN " + sql))
            self.assertIn("events_item", plan("SELECT * FROM events WHERE item_id = 1"))
            self.assertIn("todos_item", plan("SELECT * FROM todos WHERE item_id = 1"))
            self.assertIn("runs_started", plan("SELECT slot_keys FROM runs WHERE started_at >= '2026-12-11'"))
        finally:
            env.close()


class EvalCloudTests(unittest.TestCase):
    def setUp(self):
        from tests.fake_firebase import FakeFirebase
        from tests.test_evalseats import SHEET
        self.env = Env()
        self.fake = FakeFirebase()
        self.env.config.values.update(self.fake.config_values())
        self.cloud = ec.EvalCloud(self.env.db, self.env.config)
        self.cloud.sign_in("t@school.kr", "pw-123456", create=True)
        r = self.cloud.publish("에너지 평가", SHEET, count=2)
        self.eid, self.codes = r["eval_id"], r["new_codes"]
        evalseats._last_refresh.clear()

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def write_seat(self, code, saved, answer):
        d_ = self.fake.docs
        seat = ec.dec_fields(d_[f"evals/{self.eid}/seats/{code}"])
        seat.update(uid="anon1", status="writing", done=1, total=3, savedAt=saved)
        d_[f"evals/{self.eid}/seats/{code}"] = {k: (ts_doc(v) if k == "savedAt" else ec.enc(v)) for k, v in seat.items()}
        d_[f"evals/{self.eid}/seats/{code}/ans/q1"] = {"t": ec.enc(json.dumps(answer, ensure_ascii=False))}

    def test_refresh_reads_cloud_outside_db_lock(self):
        seen = []
        real = self.cloud.list
        self.cloud.list = lambda path: seen.append(lock_free(self.env.db)) or real(path)
        self.write_seat(self.codes[0], 1_700_000_000_000, "가온의 답")
        self.assertTrue(evalseats.Seats(self.env.db, self.cloud, None).refresh(self.eid, force=True))
        self.assertEqual(seen, [True])
        row = self.env.db.one("SELECT uid, status FROM eval_seat WHERE eval_id = ? AND code = ?", (self.eid, self.codes[0]))
        self.assertEqual((row["uid"], row["status"]), ("anon1", "writing"))

    def test_pull_keeps_seat_unsaved_when_answers_fail(self):
        a = self.codes[0]
        self.write_seat(a, 1_700_000_000_000, "가온의 답")
        real = self.cloud.list

        def broken(path):
            if path.endswith("/ans"):
                raise ec.EvalCloudError("인터넷 끊김")
            return real(path)
        self.cloud.list = broken
        with self.assertRaises(ec.EvalCloudError):
            self.cloud.pull(self.eid)
        self.assertFalse(self.env.db.one("SELECT saved_at FROM eval_seat WHERE eval_id = ? AND code = ?", (self.eid, a))["saved_at"])
        self.cloud.list = real   # 다음에 받으면 답을 다시 읽어 옴 (예전에는 자리만 저장돼 답을 영영 건너뜀)
        out = self.cloud.pull(self.eid)
        self.assertEqual((out["changed_seats"], out["answers"]), (1, 1))
        t = self.env.db.one("SELECT t FROM eval_answer WHERE eval_id = ? AND code = ?", (self.eid, a))["t"]
        self.assertEqual(json.loads(t), "가온의 답")


class GcalSpeedTests(unittest.TestCase):
    setUp, tearDown, add = test_gcal.SyncTests.setUp, test_gcal.SyncTests.tearDown, test_gcal.SyncTests.add

    def test_same_import_writes_nothing_but_shows_new_time(self):
        self.fake.ics = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:p\nDTSTART;VALUE=DATE:%s\nSUMMARY:이하늘 상담\nEND:VEVENT\nEND:VCALENDAR" % compact(d(1))
        self.g.import_now()
        before = self.env.db.conn.total_changes
        self.assertEqual(self.g.import_now(), {"count": 1})
        self.assertEqual(self.env.db.conn.total_changes, before)   # 드라이브 동기화가 '바뀜'으로 보지 않음
        self.assertTrue(self.g.status()["import"]["ok"])
        self.assertTrue(self.g.import_checked)
        self.fake.ics = self.fake.ics.replace("이하늘 상담", "김가온 상담")
        self.g.import_now()
        self.assertEqual([r["text"] for r in self.env.db.query("SELECT text FROM gcal_events")], ["김가온 상담"])
        self.g.clear_import()
        self.g.import_now()   # 지운 뒤에는 다시 넣음
        self.assertEqual(self.env.db.one("SELECT COUNT(*) AS n FROM gcal_events")["n"], 1)

    def test_background_plan_reused_until_db_changes(self):
        self.add(date=d(1), text="학년 협의회", category="회의")
        with mock.patch.object(self.g, "plan", wraps=self.g.plan) as plan:
            first = self.g.plan_quick()
            self.assertEqual(self.g.plan_quick(), first)
            self.assertEqual(plan.call_count, 1)
            self.add(date=d(2), text="교과 협의회", category="회의")
            self.assertEqual(len(self.g.plan_quick()[0]), 2)
            self.assertEqual(plan.call_count, 2)
        self.g.push_now()
        self.assertEqual(self.g.plan_quick(), ([], []))


class CloudLoopTests(unittest.TestCase):
    def test_unexpected_error_is_logged_and_shown(self):
        env = Env()
        try:
            sync = cloudsync.Sync(env.db, env.config)
            sync.mode = "ok"
            waits = iter([False, True])
            sync.stop_event.wait = lambda t: next(waits)
            with mock.patch.object(sync, "tick", side_effect=OSError("디스크 가득")), \
                    mock.patch("desk.applog.exception") as logged:
                sync.loop()
            self.assertEqual(sync.mode, "error")
            self.assertIn("OSError", sync.message)
            self.assertEqual(logged.call_count, 1)
            sync.mode = "readonly"   # 읽기 전용은 그대로 (쓰기 막힘을 풀지 않음)
            waits = iter([False, True])
            with mock.patch.object(sync, "tick", side_effect=OSError("x")), mock.patch("desk.applog.exception"):
                sync.loop()
            self.assertEqual(sync.mode, "readonly")
        finally:
            cloudsync._paused.clear()
            env.close()


class WatcherTests(unittest.TestCase):
    def test_same_order_and_cap_logged_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for sub in ("가", "나/다", ".숨김"):
                (root / sub).mkdir(parents=True)
                for i in range(3):
                    (root / sub / f"가짜{i}.hwp").write_text("x", encoding="utf-8")
            (root / "그림.png").write_text("x", encoding="utf-8")
            (root / "~$잠금.hwp").write_text("x", encoding="utf-8")
            old = []
            for r, dirs, names in os.walk(root):   # 예전 방식(os.walk + os.stat)과 같은 결과
                dirs[:] = [x for x in dirs if not x.startswith(".")]
                old += [os.path.join(r, n) for n in names if n.endswith(".hwp") and not n.startswith("~$")]
            self.assertEqual([p for p, _, _ in watcher._folder(str(root))], old)
            watcher.capped.discard(str(root))
            with mock.patch.object(watcher, "MAX_FILES", 4), mock.patch("desk.applog.event") as ev:
                self.assertEqual(len(watcher._folder(str(root))), 4)
                watcher._folder(str(root))
            self.assertEqual(ev.call_count, 1)


class CollectTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()

    def tearDown(self):
        self.env.close()

    def seen(self):
        return {Path(r["path"]).name for r in self.env.db.query("SELECT path FROM files_seen")}

    def test_forgets_gone_files_without_recollecting(self):
        e = self.env
        for i in range(4):
            (e.cool / f"안내{i}.txt").write_text(f"가짜 안내 {i} 김가온", encoding="utf-8")
        self.assertEqual(e.collector.run("manual")["items"], 4)
        e.db.execute("DELETE FROM items WHERE title LIKE '%1%'")   # 지운 항목: 파일이 있으면 기록이 남아 다시 들이지 않음
        (e.cool / "안내0.txt").unlink()
        self.assertEqual(e.collector.run("manual")["items"], 0)
        self.assertEqual(self.seen(), {"안내1.txt", "안내2.txt", "안내3.txt"})
        for i in (1, 2, 3):   # 절반 넘게 사라지면 이상하므로 지우지 않음
            (e.cool / f"안내{i}.txt").unlink()
        e.collector.run("manual")
        self.assertEqual(self.seen(), {"안내1.txt", "안내2.txt", "안내3.txt"})

    def test_no_forget_when_folder_walk_had_errors(self):
        e = self.env
        stats = {"items": 0, "events": 0, "deadlines": 0, "errors": [], "new_ids": []}
        e.db.execute("INSERT INTO files_seen(path, mtime, size) VALUES(?, 1, 1)", (str(e.cool / "없는.txt"),))
        (e.cool / "있는.txt").write_text("가짜 이하늘", encoding="utf-8")
        real = os.walk

        def walk(top, onerror=None, **kw):
            if onerror:
                onerror(OSError("읽기 막힘"))
            return real(top, **kw)
        with mock.patch("desk.collect.os.walk", walk):
            collect.scan_folder(e.db, "cool", e.cool, stats)
        self.assertIn("없는.txt", self.seen())

    def test_gone_paths_checks_disk_and_folder(self):
        # 실제 수집처럼 폴더와 파일 경로를 같은 방식(os.path)으로 만듦 — 윈도우는 구분자가 \\
        a, ab = os.path.join(os.sep, "a"), os.path.join(os.sep, "ab")
        x, y, z = (os.path.join(a, n) for n in ("x.txt", "y.txt", "z.txt"))
        w = os.path.join(ab, "w.txt")
        rows = {x: 1, y: 1, z: 1, w: 1}
        self.assertEqual(collectkeep.gone_paths(rows, {x, y}, a, exists=lambda p: False), [z])
        self.assertEqual(collectkeep.gone_paths(rows, {x, y}, a, exists=lambda p: True), [])

    def test_batch_writes_in_one_commit(self):
        db = self.env.db
        b = collectkeep.Batch(db, size=1000)
        for i in range(50):
            b.execute("INSERT INTO files_seen(path, mtime, size) VALUES(?, 1, 1)", (f"/가짜/{i}",))
        self.assertEqual(db.one("SELECT COUNT(*) AS n FROM files_seen")["n"], 0)
        sql = []
        db.conn.set_trace_callback(sql.append)
        b.flush()
        db.conn.set_trace_callback(None)
        self.assertEqual(sum(1 for x in sql if x.strip().upper().startswith("COMMIT")), 1)
        self.assertEqual(db.one("SELECT COUNT(*) AS n FROM files_seen")["n"], 50)

    def test_old_cool_fixes_stop_once_clean(self):
        e = self.env
        calls = []
        with mock.patch.object(collect.coolmsg, "resolve", return_value="/가짜/쿨.udb"), \
                mock.patch.object(collect.coolmsg, "read_new", return_value=(None, [], 0)), \
                mock.patch.object(collect, "scan_cool_sent"), \
                mock.patch.object(collect, "fill_missing_images", side_effect=lambda db, p: calls.append(p) or 0):
            for _ in range(3):
                collect.scan_cool_memo(e.db, "김가온", {"errors": []})
        self.assertEqual(len(calls), 1)
        self.assertEqual(e.db.get_meta("cool_old_fixed:/가짜/쿨.udb"), 1)

    def test_prune_runs_keeps_recent(self):
        db = self.env.db
        now = datetime(2026, 12, 11, 9, 0)
        for days in (200, 91, 10):
            db.execute("INSERT INTO runs(started_at, reason) VALUES(?, 'watch')", ((now - timedelta(days=days)).strftime("%Y-%m-%d %H:%M:%S"),))
        self.assertEqual(scheduler.prune_runs(db, now), 2)
        self.assertEqual(db.one("SELECT COUNT(*) AS n FROM runs")["n"], 1)


class AttachScanTests(unittest.TestCase):
    def test_handled_files_skip_item_lookup(self):
        env = Env()
        try:
            env.config.values.update(folderdoc_folder=str(Path(env.tmp.name) / "업무"), tidy_enabled=True)
            down = Path(env.tmp.name) / "받은 파일"
            down.mkdir()
            f = down / "가정통신문.hwp"
            f.write_bytes(b"x")
            st = f.stat()
            filer = attachfile.Filer(env.db, env.config, mock.Mock(), download_dir=lambda: str(down))
            attachfile.ensure_schema(env.db)
            env.db.execute("INSERT INTO attach_files(name, src, src_size, src_mtime, path, how) VALUES(?,?,?,?,?,?)",
                           (f.name, str(f), st.st_size, st.st_mtime, str(f), "받은 파일"))
            env.db.set_meta(attachfile.START_META, 0)
            with mock.patch("desk.attachfile.tidy_on", return_value=True), mock.patch.object(filer, "enabled", return_value=True), \
                    mock.patch.object(filer, "find_item") as find:
                self.assertEqual(filer.scan(now=st.st_mtime + 1000), 0)
            find.assert_not_called()
            done, failed = filer._seen([str(f), "/없는/파일.hwp"])
            self.assertEqual((len(done), len(failed)), (1, 0))
        finally:
            env.close()


if __name__ == "__main__":
    unittest.main()
