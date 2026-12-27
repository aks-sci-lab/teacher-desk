"""평가 앱 옮기기 M3-1: 채점 자료 PC 쪽 저장(desk/examstore.py)·두 번째 문 /store/*·반별 시행 날짜(desk/evalrun.py)·꺼내기(desk/evalexport.py).
가짜 이름(김가온·이하늘)만 씀."""

import base64
import http.client
import json
import tempfile
import threading
import time
import unittest
from datetime import date, timedelta
from http.server import ThreadingHTTPServer
from pathlib import Path

from desk import evalexport, evalplan, evalrun, evalwb, examgate, examstore
from desk.db import DB


def b64(data):
    return base64.b64encode(data).decode()


class StoreTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.db = DB(self.dir / "desk.db")

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def test_put_get_delete_and_trash(self):
        examstore.apply(self.db, self.dir, "essay-grader", "k", [
            {"op": "put", "key": "WS", "value": {"list": [{"id": "w1", "year": 2027}], "last": "w1"}}])
        examstore.apply(self.db, self.dir, "essay-grader-ws", "k", [{"op": "put", "key": "S:w1", "value": {"qs": [], "pages": []}}])
        self.assertEqual(examstore.get(self.db, self.dir, "essay-grader-ws", "k", "S:w1"), ("json", {"qs": [], "pages": []}))
        self.assertEqual(self.db.one("SELECT year FROM exam_kv WHERE key = 'S:w1'")["year"], 2027)   # 학년도 칸
        examstore.apply(self.db, self.dir, "essay-grader-ws", "img", [
            {"op": "put", "key": "a", "blob": b64(b"\xff\xd8jpg1"), "type": "image/jpeg"},
            {"op": "put", "key": "b", "blob": b64(b"jpg2"), "type": "image/jpeg"}])
        kind, raw, mime = examstore.get(self.db, self.dir, "essay-grader-ws", "img", "a")
        self.assertEqual((kind, raw, mime), ("blob", b"\xff\xd8jpg1", "image/jpeg"))
        self.assertEqual(examstore.keys(self.db, "essay-grader-ws", "img"), ["a", "b"])
        files = list((self.dir / "exam-img").glob("*.bin"))
        self.assertEqual(len(files), 2)
        # 덮어쓰기·지우기 → 옛 파일은 .trash/오늘
        examstore.apply(self.db, self.dir, "essay-grader-ws", "img", [
            {"op": "put", "key": "a", "blob": b64(b"new"), "type": "image/jpeg"}, {"op": "delete", "key": "b"}])
        self.assertEqual(examstore.get(self.db, self.dir, "essay-grader-ws", "img", "a")[1], b"new")
        self.assertIsNone(examstore.get(self.db, self.dir, "essay-grader-ws", "img", "b"))
        trash = self.dir / "exam-img" / ".trash" / date.today().isoformat()
        self.assertEqual(len(list(trash.iterdir())), 2)
        self.assertEqual(len(list((self.dir / "exam-img").glob("*.bin"))), 1)
        # 7일 지나면 비움
        self.assertEqual(examstore.sweep(self.db, self.dir, date.today() + timedelta(days=7))["purged"], 1)
        self.assertFalse(trash.exists())
        # getAll: 그림은 표시만
        examstore.apply(self.db, self.dir, "essay-grader-ws", "k", [{"op": "put", "key": "F:w1", "blob": b64(b"hwpx"), "type": ""}])
        vals = examstore.get_all(self.db, "essay-grader-ws", "k")
        self.assertEqual(vals[0]["$blob"], "F:w1")
        examstore.apply(self.db, self.dir, "essay-grader-ws", "img", [{"op": "clear"}])
        self.assertEqual(examstore.keys(self.db, "essay-grader-ws", "img"), [])

    def test_one_request_is_one_transaction(self):
        examstore.apply(self.db, self.dir, "essay-grader", "img", [{"op": "put", "key": "keep", "blob": b64(b"1")}])
        with self.assertRaises(examstore.StoreError):
            examstore.apply(self.db, self.dir, "essay-grader", "img", [
                {"op": "put", "key": "x", "blob": b64(b"2")}, {"op": "delete", "key": "keep"}, {"op": "put", "key": "", "value": 1}])
        self.assertEqual(examstore.keys(self.db, "essay-grader", "img"), ["keep"])            # 반만 저장되지 않음
        self.assertEqual(len(list((self.dir / "exam-img").glob("*.bin"))), 1)                  # 새로 쓴 그림도 지움
        for bad in ([{"op": "drop"}], [], "x"):
            with self.assertRaises(examstore.StoreError):
                examstore.apply(self.db, self.dir, "essay-grader", "k", bad)
        with self.assertRaises(examstore.StoreError):
            examstore.apply(self.db, self.dir, "desk", "k", [{"op": "clear"}])                 # 다른 이름은 못 씀

    def test_orphan_files_go_to_trash(self):
        folder = self.dir / "exam-img"
        folder.mkdir()
        (folder / "lost.bin").write_bytes(b"x")
        (folder / "half.bin.tmp").write_bytes(b"x")
        r = examstore.sweep(self.db, self.dir)
        self.assertEqual(r["orphans"], 1)
        self.assertFalse((folder / "half.bin.tmp").exists())


    def test_no_cleanup_for_a_while_after_db_was_restored(self):
        """DB 를 옛 것으로 되살리면 그 뒤에 넣은 그림은 '표에 없는 그림' → 정리가 지웠음 (코드 분석 리포트 '그다음으로 볼 것')."""
        folder = self.dir / "exam-img"
        folder.mkdir()
        (folder / "after-backup.bin").write_bytes(b"x")                        # 되살린 DB 가 모르는 그림
        old = folder / ".trash" / (date.today() - timedelta(days=9)).isoformat()
        old.mkdir(parents=True)
        (old / "gone.bin").write_bytes(b"y")
        examstore.hold(self.dir)
        self.assertTrue(examstore.on_hold(self.dir, date.today() + timedelta(days=examstore.HOLD_DAYS)))
        r = examstore.sweep(self.db, self.dir, date.today() + timedelta(days=examstore.HOLD_DAYS))
        self.assertEqual((r["orphans"], r["purged"], r["hold"]), (0, 0, True))
        self.assertTrue((folder / "after-backup.bin").exists() and (old / "gone.bin").exists())
        r = examstore.sweep(self.db, self.dir, date.today() + timedelta(days=examstore.HOLD_DAYS + 1))   # 멈춤이 끝나면 예전처럼
        self.assertEqual((r["orphans"], r["purged"]), (1, 1))
        self.assertFalse((folder / "after-backup.bin").exists())
        (folder / examstore.HOLD_FILE).write_text("엉뚱한 글", encoding="utf-8")   # 읽지 못할 표시는 없는 것으로
        self.assertFalse(examstore.on_hold(self.dir))

    def test_images_the_db_points_to_come_back_from_trash(self):
        put = lambda key, raw: examstore.apply(self.db, self.dir, "essay-grader-ws", "img", [   # noqa: E731
            {"op": "put", "key": key, "blob": b64(raw), "type": "image/jpeg"}])
        put("a", b"jpg-a")
        put("b", b"jpg-b")
        rows = [dict(r) for r in self.db.query("SELECT * FROM exam_kv WHERE store = 'img'")]
        examstore.apply(self.db, self.dir, "essay-grader-ws", "img", [{"op": "delete", "key": "a"}, {"op": "delete", "key": "b"}])
        self.assertEqual(len(list((self.dir / "exam-img").glob("*.bin"))), 0)   # 둘 다 휴지통
        self.assertEqual(examstore.bring_back(self.db, self.dir), 0)             # 표가 가리키지 않으면 그대로 둠
        a = next(r for r in rows if r["key"] == "a")                             # 옛 DB 를 되살린 것처럼 'a' 줄만 다시 넣음
        with self.db.lock, self.db.conn:
            self.db.conn.execute(f"INSERT INTO exam_kv ({', '.join(a)}) VALUES ({', '.join('?' * len(a))})", list(a.values()))
        self.assertIsNone(examstore.get(self.db, self.dir, "essay-grader-ws", "img", "a"))   # 줄은 있는데 파일이 없음
        self.assertEqual(examstore.sweep(self.db, self.dir)["back"], 1)                       # 켤 때 정리가 돌려놓음
        self.assertEqual(examstore.get(self.db, self.dir, "essay-grader-ws", "img", "a")[1], b"jpg-a")
        self.assertEqual(len(list((self.dir / "exam-img").glob("*.bin"))), 1)                 # 'b' 는 휴지통에 그대로


class GateStoreTests(unittest.TestCase):
    TOKEN = "s" * 40

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.dir = Path(cls.tmp.name)
        cls.db = DB(cls.dir / "desk.db")
        for _ in range(20):
            probe = ThreadingHTTPServer(("127.0.0.1", 0), None)
            desk = probe.server_address[1]
            probe.server_close()
            try:
                cls.httpd = ThreadingHTTPServer(("127.0.0.1", desk + 1), examgate.make_handler(
                    desk, {"ai_enabled": True}, cls.TOKEN, db=cls.db, data_dir=cls.dir))
                break
            except OSError:
                continue
        cls.port = desk + 1
        threading.Thread(target=cls.httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.db.close()
        cls.tmp.cleanup()

    def req(self, method, path, body=None, token=True, origin=None, host=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = {"Host": host or f"127.0.0.1:{self.port}"}
        if token:
            h["Authorization"] = f"Bearer {self.TOKEN if token is True else token}"
        if origin:
            h["Origin"] = origin
        data = json.dumps(body).encode() if body is not None else None
        if data is not None:
            h["Content-Type"] = "application/json"
        c.request(method, path, body=data, headers=h)
        r = c.getresponse()
        out = (r.status, r.read(), r.getheader("Content-Type"))
        c.close()
        return out

    def test_store_round_trip_and_guards(self):
        st, raw, _ = self.req("POST", "/store/tx", {"db": "essay-grader-ws", "store": "img", "ops": [
            {"op": "put", "key": "p1", "blob": b64(b"JPEG"), "type": "image/jpeg"}]}, origin=f"http://127.0.0.1:{self.port}")
        self.assertEqual((st, json.loads(raw)["ok"]), (200, True))
        st, raw, ctype = self.req("GET", "/store/blob?db=essay-grader-ws&store=img&key=p1")
        self.assertEqual((st, raw, ctype), (200, b"JPEG", "image/jpeg"))
        self.req("POST", "/store/tx", {"db": "essay-grader", "store": "k", "ops": [{"op": "put", "key": "STD", "value": [1, 2]}]})
        st, raw, _ = self.req("POST", "/store/read", {"db": "essay-grader", "store": "k", "op": "get", "key": "STD"})
        self.assertEqual(json.loads(raw), {"found": True, "value": [1, 2]})
        self.assertEqual(json.loads(self.req("POST", "/store/read", {"db": "essay-grader", "store": "k", "op": "keys"})[1])["keys"], ["STD"])
        # 암호 없음·틀림·다른 주인·다른 Host·모르는 저장 이름은 막힘
        self.assertEqual(self.req("POST", "/store/tx", {"db": "essay-grader", "store": "k", "ops": [{"op": "clear"}]}, token=False)[0], 401)
        self.assertEqual(self.req("GET", "/store/blob?db=essay-grader-ws&store=img&key=p1", token="x" * 40)[0], 401)
        self.assertEqual(self.req("POST", "/store/tx", {"db": "essay-grader", "store": "k", "ops": [{"op": "clear"}]},
                                  origin="https://evil.example")[0], 403)
        self.assertEqual(self.req("POST", "/store/read", {"db": "essay-grader", "store": "k", "op": "keys"}, host="evil.example")[0], 403)
        self.assertEqual(self.req("POST", "/store/read", {"db": "desk", "store": "k", "op": "keys"})[0], 400)
        self.assertEqual(json.loads(self.req("POST", "/store/read", {"db": "essay-grader", "store": "k", "op": "keys"})[1])["keys"], ["STD"])

    def test_page_tells_app_store_is_on(self):
        st, raw, _ = self.req("GET", "/exam/", token=False)
        self.assertIn(b'"store": true', raw)


class RunAndExportTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.db = DB(self.dir / "desk.db")
        self.sub = evalplan.save_subject(self.db, None, {"name": "통합과학1", "grade": "1학년", "classes": "1~3반"})
        self.plan = evalplan.get_plan(self.db, self.sub["id"], 2027, 1)
        self.area = evalplan.add_area(self.db, self.plan["id"], {"kind": "perf", "label": "수행 A", "title": "탐구 보고서", "ratio": 20,
                                                                  "my_classes": "1~2반"})

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def test_class_names(self):
        n = evalrun.norm_class
        self.assertEqual([n(x) for x in ("1학년 3반", "1-3", "1 - 3", "103", "1학년3반")], ["1-3"] * 5)
        self.assertEqual((n("3반"), n("3반", 2), n("3반", "1학년"), n("물리A")), ("3반", "2-3", "1-3", "물리A"))
        self.assertEqual(evalrun.expand("1~3반, 5반", 1), ["1-1", "1-2", "1-3", "1-5"])
        self.assertEqual(evalrun.expand("2학년 6-7반"), ["2-6", "2-7"])
        self.assertEqual(evalrun.expand("물리A·화학B"), ["물리A", "화학B"])
        for text in ("1,2,3반", "1·2·3반", "1 2 3반", "1반~3반", "1-1~1-3", "1-1, 1-2, 1-3", "1-1반, 1-2반, 1-3반", "1학년 1~3반", "1-3반", "1 ~ 3 반"):   # 점검 1
            self.assertEqual((evalrun.expand(text, 1), evalplan.parse_classes(text)), (["1-1", "1-2", "1-3"], [1, 2, 3]), text)
        self.assertEqual(evalrun.expand("2-1, 2-3", 2), ["2-1", "2-3"])
        self.assertEqual(evalplan.parse_classes("2-1, 2-3"), [1, 3])
        self.assertEqual(evalrun.expand("물리 A반, 3반", 2), ["물리 A반", "2-3"])

    def test_runs_per_class(self):
        aid = self.area["id"]
        r = evalrun.runs(self.db, aid)
        self.assertEqual([c["cls"] for c in r["classes"]], ["1-1", "1-2"])
        evalrun.set_run(self.db, aid, "1학년 2반", planned="2027-04-28", period="3")
        evalrun.set_run(self.db, aid, "1-2", done="2027-04-29")
        c2 = evalrun.runs(self.db, aid)["classes"][1]
        self.assertEqual((c2["planned"], c2["done"], c2["period"]), ("2027-04-28", "2027-04-29", "3"))
        with self.assertRaises(evalrun.RunError):
            evalrun.set_run(self.db, aid, "1-1", done="4월 28일")
        # 태블릿 평가를 연 날: 빈 반만 채움
        self.assertEqual(evalrun.mark_opened(self.db, aid, "1반", date(2027, 5, 1))["done"], "2027-05-01")
        self.assertIsNone(evalrun.mark_opened(self.db, aid, "2반", date(2027, 5, 1)))
        d = evalwb.create_draft(self.db, "보고서", area_id=aid, subject_id=self.sub["id"])
        self.db.execute("INSERT INTO eval_class (draft_id, eval_id, name) VALUES (?,?,?)", (d["id"], "ev-3", "1학년 3반"))
        self.assertEqual(evalrun.opened_eval(self.db, "ev-3")["cls"], "1-3")

    def test_export_scores_absent_seteuk(self):
        examstore.apply(self.db, self.dir, "essay-grader", "k", [{"op": "put", "key": "WS", "value": {"list": [
            {"id": "w1", "kind": "perf", "title": "탐구 보고서", "year": 2027, "sem": 1}]}}])
        S = {"qs": [{"id": "1", "pts": 10}, {"id": "2", "pts": 5.5}],
             "pages": [{"cls": "1반", "file": "1반.pdf", "pid": "g1", "stu": {"id": "10101", "name": "김가온"},
                        "res": {"1": {"score": 8}, "2": {"score": 4.5}}},
                       {"cls": "1반", "file": "1반.pdf", "skip": True, "res": {}},
                       {"cls": "1반", "file": "1반.pdf", "stu": {"id": "10102", "name": "이하늘"}, "absent": True, "res": {}}],
             "srk": 2, "sek": {"g1": {"t": "탐구를 끝까지 함", "at": "2027-05-02T10:00"}}}
        examstore.apply(self.db, self.dir, "essay-grader-ws", "k", [{"op": "put", "key": "S:w1", "value": S}])
        evalrun.set_run(self.db, self.area["id"], "1-1", done="2027-04-28")
        out = evalexport.export(self.db, "w1", self.area["id"])
        self.assertEqual((out["eval"]["subject"], out["eval"]["year"], out["max"], out["decimals"]), ("통합과학1", 2027, 15.5, 1))
        self.assertEqual(out["area"]["label"], "수행 A")
        self.assertEqual(out["runs"][0]["done"], "2027-04-28")
        a, b = out["students"]
        self.assertEqual((a["cls"], a["no"], a["name"], a["total"], a["absent"]), ("1-1", 1, "김가온", 12.5, False))
        self.assertEqual(a["seteuk"]["text"], "탐구를 끝까지 함")
        self.assertEqual((b["no"], b["absent"], b["seteuk"]), (2, True, None))
        self.assertEqual(evalexport.list_evals(self.db)[0]["title"], "탐구 보고서")
        with self.assertRaises(evalexport.ExportError):
            evalexport.export(self.db, "없음")

    def test_export_seteuk_stays_when_earlier_page_is_skipped(self):
        """나이스로 넘기는 자료: 앞 답안지를 빼도 세특이 다음 학생에게 안 감, 옛 차례 열쇠는 안 넘김(12-24)."""
        examstore.apply(self.db, self.dir, "essay-grader", "k", [{"op": "put", "key": "WS", "value": {"list": [{"id": "w1", "kind": "perf"}]}}])
        pages = [{"pid": f"p{n}", "cls": "1반", "stu": {"id": f"1010{n}"}, "res": {}} for n in (1, 2, 3)]
        S = {"qs": [], "pages": [{**pages[0], "skip": True}, *pages[1:]], "srk": 2, "sek": {"p2": {"t": "둘째 글"}}}

        def got(sheet):
            examstore.apply(self.db, self.dir, "essay-grader-ws", "k", [{"op": "put", "key": "S:w1", "value": sheet}])
            out = evalexport.export(self.db, "w1", self.area["id"])
            return [(s["no"], (s["seteuk"] or {}).get("text")) for s in out["students"]], out["unsure"]
        self.assertEqual(got(S), ([(2, "둘째 글"), (3, None)], ""))
        rows, note = got({**S, "srk": None, "sek": {"1반#2": {"t": "옛 글"}}})
        self.assertEqual(rows, [(2, None), (3, None)])
        self.assertIn("한 번 열면", note)


if __name__ == "__main__":
    unittest.main()


from tests import test_server  # noqa: E402


class RunApiTests(test_server.ServerTests):
    def test_run_and_export_api(self):
        s = evalplan.save_subject(self.app.db, None, {"name": "물리학", "grade": "2학년", "classes": "1~2반"})
        p = evalplan.get_plan(self.app.db, s["id"], 2027, 1)
        a = evalplan.add_area(self.app.db, p["id"], {"kind": "perf", "label": "수행 A", "ratio": 20})
        st, r = self.req("GET", f"/api/evalrun?area={a['id']}")
        self.assertEqual((st, [c["cls"] for c in r["classes"]]), (200, ["2-1", "2-2"]))
        st, r = self.req("PUT", "/api/evalrun", {"area_id": a["id"], "cls": "2학년 1반", "done": "2027-04-28"})
        self.assertEqual((st, r["cls"], r["done"]), (200, "2-1", "2027-04-28"))
        self.assertEqual(self.req("PUT", "/api/evalrun", {"area_id": a["id"], "cls": "1반", "done": "어제"})[0], 400)
        self.assertEqual(self.req("GET", "/api/evalrun")[0], 400)
        st, r = self.req("GET", "/api/evalexport")
        self.assertEqual((st, r), (200, {"evals": []}))
        self.assertEqual(self.req("GET", "/api/evalexport?ws=nope")[0], 400)
        self.assertEqual(self.req("GET", "/api/evalexport", token=False)[0], 401)   # 데스크 토큰 없으면 못 읽음
