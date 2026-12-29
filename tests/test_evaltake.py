"""평가 앱 옮기기 M4-1: 태블릿 답 → 채점 앱 꾸러미(desk/evaltake.py)와 두 번째 문 /tablet/* · '수업 중' 503.
가짜 이름(김가온·이하늘·가짜셋·가짜다섯)만 씀. 진짜 평가 클라우드·AI 에는 닿지 않음."""

import base64
import http.client
import json
import tempfile
import threading
import unittest
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

from desk import evalplan, evaltake, evalterm, evalwb, examgate
from desk.db import DB

LV = lambda a, b, c: [{"lv": "상", "desc": "잘함", "pts": a}, {"lv": "중", "desc": "", "pts": b}, {"lv": "하", "desc": "", "pts": c}]   # noqa: E731
SHEET = {"title": "산과 염기 탐구", "mode": "tablet", "pages": [{"per": "", "acts": [{"t": "탐구", "items": [
    {"id": "q1", "kind": "lines", "ask": "실험 결과를 설명하세요", "el": [1]},
    {"id": "q2", "kind": "choice", "ask": "산성 용액은?", "opts": ["식초", "비눗물"], "ans": [0], "el": [2]},
    {"id": "q3", "kind": "table", "ask": "관찰 표", "cols": ["색"], "rows": ["리트머스"]},
    {"id": "q4", "kind": "ai", "ask": "AI 에게 물어보기", "goal": "질문 잘하기", "el": [2]},
    {"id": "q5", "kind": "draw", "ask": "모형 그리기", "el": [1]},
    {"id": "q6", "kind": "photo", "ask": "실험 사진", "max": 2, "el": [1]},
    {"id": "q7", "kind": "ai", "ask": "자유 질문"},
    {"id": "q8", "kind": "info", "text": "안내 글"}]}]}],
    "rubric": [{"name": "설명", "levels": LV(5, 3, 1)}, {"name": "질문", "levels": LV(4, 2, 1)}, {"name": "태도", "levels": LV(2, 1, 0)}]}
PNG = "data:image/png;base64," + base64.b64encode(b"PNGDATA").decode()
JPG = "data:image/jpeg;base64," + base64.b64encode(b"JPEGDATA").decode()
NOW = datetime(2027, 4, 28, 3, 0, tzinfo=timezone.utc)


def iso(dt):
    return dt.isoformat().replace("+00:00", "Z")


def make_world(db, sheet=None):
    """과목·계획서·영역 → 평가(작업대) → 반 다섯(닫힘·열림·마감 지남·지움·아직 안 엶) → 1학년 3반에 학생 다섯."""
    sub = evalplan.save_subject(db, None, {"name": "통합과학1", "grade": "1학년", "classes": "3~6반"})
    plan = evalplan.get_plan(db, sub["id"], 2027, 1)
    area = evalplan.add_area(db, plan["id"], {"kind": "perf", "label": "수행 A", "title": "탐구 보고서", "ratio": 20})
    d = evalwb.create_draft(db, "산과 염기 탐구", sheet=sheet or SHEET, area_id=area["id"], subject_id=sub["id"])
    student = json.dumps(evalwb.student_sheet(json.loads(db.one("SELECT sheet FROM eval_draft WHERE id = ?", (d["id"],))["sheet"]),
                                              "산과 염기 탐구"), ensure_ascii=False)
    for eid, name, st, closes in (("ev-1", "1학년 3반", "closed", None), ("ev-2", "1학년 4반", "open", iso(NOW + timedelta(minutes=20))),
                                  ("ev-3", "1학년 5반", "open", iso(NOW - timedelta(minutes=1))), ("ev-4", "1학년 6반", "deleted", None),
                                  ("ev-5", "1학년 7반", "draft", None)):
        db.execute("INSERT INTO eval_cloud (eval_id, title, sheet, status, closes_at, created_at) VALUES (?,?,?,?,?,?)",
                   (eid, "산과 염기 탐구", student, st, closes, "2027-04-28"))
        db.execute("INSERT INTO eval_class (draft_id, eval_id, name) VALUES (?,?,?)", (d["id"], eid, name))
    seat = "INSERT INTO eval_seat (eval_id, code, label, serial, uid, status, trace) VALUES (?,?,?,?,?,?,?)"
    db.execute(seat, ("ev-1", "AAA111", "1 김가온", 1, "u1", "submitted", json.dumps({"pa": 2})))
    db.execute(seat, ("ev-1", "BBB222", "2 이하늘", 2, "u2", "writing", "{}"))
    db.execute(seat, ("ev-1", "CCC333", "3 가짜셋", 3, None, "new", "{}"))
    db.execute(seat, ("ev-1", "DDD444", None, None, None, "new", "{}"))
    db.execute(seat, ("ev-1", "EEE555", "5 가짜다섯", 5, "u5", "writing", "{}"))
    answer(db, "AAA111", "q1", "산이 많아 붉게 변했다")
    answer(db, "AAA111", "q2", [0])
    answer(db, "AAA111", "q3", [["붉은색"]])
    answer(db, "AAA111", "q4", {"log": [{"r": "me", "t": "산성이 뭐야?", "n": 1}, {"r": "ai", "t": "힌트: " + "가" * 500, "n": 1}]})
    answer(db, "AAA111", "q5", {"strokes": [[1, 2]]}, p=PNG)
    answer(db, "AAA111", "q6", [{"w": 10, "h": 10}])
    db.execute("INSERT INTO eval_answer (eval_id, code, item, t) VALUES (?,?,?,?)", ("ev-1", "AAA111", "q6-p0", JPG))
    answer(db, "AAA111", "q7", {"log": [{"r": "me", "t": "딴 질문 하나", "n": 2}]})
    answer(db, "EEE555", "q1", "모르겠다")
    return d


def answer(db, code, item, v, p=None, eval_id="ev-1"):
    db.execute("INSERT INTO eval_answer (eval_id, code, item, t, p) VALUES (?,?,?,?,?) "
               "ON CONFLICT(eval_id, code, item) DO UPDATE SET t = excluded.t, p = excluded.p",
               (eval_id, code, item, json.dumps(v, ensure_ascii=False), p))


class PackTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = DB(Path(self.tmp.name) / "desk.db")
        self.d = make_world(self.db)

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def pack(self):
        return evaltake.pack(self.db, self.d["id"], now=NOW)

    def test_class_added_again_keeps_one_row_per_student(self):
        """점검 144: 답을 받은 반을 클라우드에서 지우고 다시 더하면 학생마다 한 줄 — 새 답이 있으면 새 답, 없으면 앞의 답."""
        self.db.execute("UPDATE eval_cloud SET status = 'deleted' WHERE eval_id = 'ev-1'")
        self.db.execute("INSERT INTO eval_cloud (eval_id, title, sheet, status, created_at) SELECT 'ev-9', title, sheet, 'closed', created_at FROM eval_cloud WHERE eval_id = 'ev-1'")
        self.db.execute("INSERT INTO eval_class (draft_id, eval_id, name) VALUES (?, 'ev-9', '1학년 3반')", (self.d["id"],))
        seat = "INSERT INTO eval_seat (eval_id, code, label, serial, uid, status, trace) VALUES ('ev-9',?,?,?,?,?,'{}')"
        self.db.execute(seat, ("N1", "1 김가온", 1, None, "new"))
        self.db.execute(seat, ("N5", "5 가짜다섯", 5, "u9", "submitted"))
        answer(self.db, "N5", "q1", "이제 알겠다", eval_id="ev-9")
        rows = [s for s in self.pack()["students"] if s["cls"] == "1학년 3반"]
        self.assertEqual(sorted(s["no"] for s in rows), [1, 2, 3, 5])
        by = {s["no"]: s for s in rows}
        self.assertEqual((by[1]["code"], by[1]["was"]), ("AAA111", [["ev-9", "N1"]]))
        self.assertEqual((by[5]["code"], by[5]["was"]), ("N5", [["ev-1", "EEE555"]]))

    def test_elements_from_rubric(self):
        p = self.pack()
        self.assertEqual((p["subj"], p["year"], p["sem"], p["area_label"]), ("통합과학1", 2027, 1, "수행 A"))
        self.assertEqual([e["id"] for e in p["els"]], ["e1", "e2", "e3"])
        e1, e2, e3 = p["els"]
        self.assertEqual((e1["max"], e1["rub"]["lv"][0]), (5, {"n": "상", "pts": 5, "d": "잘함"}))
        self.assertTrue(e1["fig"])           # 그림·사진 블록이 붙은 요소
        self.assertFalse(e2["fig"])
        self.assertEqual(e2["key"], ["산성 용액은? — 정답: 1번 식초"])
        self.assertTrue(e3["fig"])           # 아무 블록도 안 붙은 요소 → 모든 답 블록
        self.assertTrue(p["ready"])

    def test_classes_and_states(self):
        p = self.pack()
        self.assertEqual([(c["eval_id"], c["state"]) for c in p["classes"]],
                         [("ev-1", "closed"), ("ev-2", "open"), ("ev-3", "closed"), ("ev-4", "deleted")])   # 안 연 반은 뺌
        self.assertEqual({s["eval_id"] for s in p["students"]}, {"ev-1"})   # 열린 반 학생은 넣지 않음(마감 뒤에)
        st = {s["code"]: s for s in p["students"]}
        self.assertNotIn("DDD444", st)                                     # 이름 없고 입장 안 한 남는 코드
        self.assertEqual([st[c]["state"] for c in ("AAA111", "BBB222", "CCC333", "EEE555")], ["ok", "none", "absent", "ok"])
        self.assertEqual((st["AAA111"]["submitted"], st["EEE555"]["submitted"]), (True, False))   # 제출 안 눌러도 채점
        self.assertEqual((st["AAA111"]["no"], st["AAA111"]["name"], st["AAA111"]["sid"], st["AAA111"]["cls"]),
                         (1, "김가온", "10301", "1학년 3반"))
        self.assertEqual(st["AAA111"]["checks"], ["붙여넣기 시도 2번"])
        self.assertEqual((st["BBB222"]["texts"], st["CCC333"]["texts"]), ({}, {}))
        self.assertEqual([s["code"] for s in p["students"]], ["AAA111", "BBB222", "CCC333", "EEE555"])   # 명렬 차례

    def test_texts_follow_element_links(self):
        a = next(s for s in self.pack()["students"] if s["code"] == "AAA111")
        e1, e2, e3 = a["texts"]["e1"], a["texts"]["e2"], a["texts"]["e3"]
        self.assertIn("[실험 결과를 설명하세요]\n산이 많아 붉게 변했다", e1)
        self.assertIn("리트머스 · 색: 붉은색", e1)          # el 없는 표는 모든 요소에
        self.assertIn("그림(그림 참고)", e1)
        self.assertIn("사진 1장(그림 참고)", e1)
        self.assertNotIn("식초", e1)
        self.assertIn("1번 식초", e2)
        self.assertIn("학생 질문 1: 산성이 뭐야?", e2)       # AI 칸에 el 이 있으면 질문은 채점 글
        self.assertIn("(AI 답 참고) 힌트: ", e2)
        self.assertNotIn("가" * 300, e2)                     # AI 답은 앞 300자만
        for t in (e1, e2, e3):
            self.assertNotIn("딴 질문", t)                   # el 없는 AI 칸은 채점 글에 안 감
            self.assertNotIn("김가온", t)                    # 이름은 채점 글에 없음
        self.assertIn("산이 많아", e3)
        self.assertEqual([f["key"] for f in a["imgs"]["e1"]], ["q5", "q6-p0"])
        self.assertNotIn("e2", a["imgs"])
        self.assertEqual(a["trimmed"], [])
        e = next(s for s in self.pack()["students"] if s["code"] == "EEE555")
        self.assertIn("(답 없음)", e["texts"]["e2"])

    def test_long_text_trims_ai_reply_first(self):
        answer(self.db, "AAA111", "q4", {"log": [{"r": "me", "t": f"질문 {i}", "n": i} if i % 2 else {"r": "ai", "t": "가" * 290, "n": i}
                                                 for i in range(1, 41)]})
        a = next(s for s in self.pack()["students"] if s["code"] == "AAA111")
        self.assertLessEqual(len(a["texts"]["e2"]), evaltake.TEXT_LIMIT)
        self.assertIn("학생 질문 39: 질문 39", a["texts"]["e2"])   # 학생 질문은 다 남음
        self.assertEqual(a["trimmed"], [])
        answer(self.db, "AAA111", "q1", "아주 긴 글 " * 1500)
        a = next(s for s in self.pack()["students"] if s["code"] == "AAA111")
        self.assertIn("e1", a["trimmed"])
        self.assertTrue(a["texts"]["e1"].endswith("(뒤 줄임)"))

    def test_fingerprint_changes_only_with_answer(self):
        fp = lambda: next(s for s in self.pack()["students"] if s["code"] == "AAA111")["fp"]   # noqa: E731
        first = fp()
        self.assertEqual(first, fp())
        self.db.execute("UPDATE eval_answer SET t = ? WHERE code = 'AAA111' AND item = 'q6-p0'",
                        ("data:image/jpeg;base64," + base64.b64encode(b"OTHER").decode(),))
        self.assertNotEqual(first, fp())

    def test_stops_when_it_cannot_grade(self):
        with self.assertRaises(evaltake.TakeError) as e:
            evaltake.pack(self.db, 999)
        self.assertEqual(e.exception.status, 404)
        for mode, code in (("paper", "paper"), ("self", "self")):
            d = evalwb.create_draft(self.db, "x", sheet={**SHEET, "mode": mode})
            with self.assertRaises(evaltake.TakeError) as e:
                evaltake.pack(self.db, d["id"])
            self.assertEqual(e.exception.code, code)
        d = evalwb.create_draft(self.db, "기준 없음", sheet={**SHEET, "rubric": []})
        with self.assertRaises(evaltake.TakeError) as e:
            evaltake.pack(self.db, d["id"])
        self.assertEqual((e.exception.status, e.exception.code), (409, "norubric"))
        d = evalwb.create_draft(self.db, "반 없음", sheet=SHEET)
        with self.assertRaises(evaltake.TakeError) as e:
            evaltake.pack(self.db, d["id"])
        self.assertEqual(e.exception.code, "noclass")
        with self.assertRaises(evaltake.TakeError):
            evaltake.pack(self.db, "1; DROP")

    def test_student_id(self):
        self.assertEqual(evaltake.student_id("1학년 3반", 7), "10307")
        self.assertEqual(evaltake.student_id("2-11", 25), "21125")
        self.assertEqual(evaltake.student_id("3반", 4, "2학년"), "20304")
        self.assertEqual(evaltake.student_id("물리A", 4), "")
        self.assertEqual(evaltake.student_id("물리A", 20315), "20315")   # 명렬 번호가 학번이면 그대로
        self.assertEqual(evaltake.student_id("1-3", None), "")

    def test_image_only_from_this_draft(self):
        self.assertEqual(evaltake.image(self.db, self.d["id"], "ev-1", "AAA111", "q6-p0"), (b"JPEGDATA", "image/jpeg"))
        self.assertEqual(evaltake.image(self.db, self.d["id"], "ev-1", "AAA111", "q5"), (b"PNGDATA", "image/png"))
        other = evalwb.create_draft(self.db, "다른 평가", sheet=SHEET)
        for args in ((other["id"], "ev-1", "AAA111", "q5"), (self.d["id"], "ev-9", "AAA111", "q5"),
                     (self.d["id"], "ev-1", "AAA111", "q1"), (self.d["id"], "ev-1", "BBB222", "q5"),
                     (self.d["id"], "ev-5", "AAA111", "q5")):
            with self.assertRaises(evaltake.TakeError) as e:
                evaltake.image(self.db, *args)
            self.assertEqual(e.exception.status, 404)

    def test_busy_counts_open_evals_with_student_ai(self):
        b = evaltake.busy(self.db, now=NOW)
        self.assertEqual((b["open"], b["until"]), (1, (NOW + timedelta(minutes=20)).isoformat()))   # ev-3 은 마감 시각 지남
        self.assertEqual(b["retry"], evaltake.BUSY_RETRY)                                         # 20분 남음 → 5분 뒤 다시
        self.assertEqual(evaltake.busy(self.db, now=NOW + timedelta(minutes=19))["retry"], 65)
        self.assertEqual(evaltake.busy(self.db, now=NOW + timedelta(minutes=21))["open"], 0)
        no_ai = {**SHEET, "pages": [{"per": "", "acts": [{"t": "", "items": [{"id": "q1", "kind": "lines"}]}]}]}
        self.db.execute("UPDATE eval_cloud SET sheet = ? WHERE eval_id = 'ev-2'", (json.dumps(no_ai),))
        self.assertEqual(evaltake.busy(self.db, now=NOW), {"open": 0, "retry": 0, "until": ""})   # AI 칸 없는 평가는 안 셈
        self.db.execute("UPDATE eval_cloud SET sheet = (SELECT sheet FROM eval_cloud WHERE eval_id = 'ev-1'), closes_at = NULL "
                        "WHERE eval_id = 'ev-2'")
        self.assertEqual(evaltake.busy(self.db, now=NOW)["retry"], evaltake.BUSY_RETRY)          # 마감 시각 모름

    def test_excel_text_unchanged(self):
        from desk.evalseats import answer_text
        self.assertEqual(answer_text({"kind": "table"}, json.dumps([["붉은색"]])), "붉은색")   # 엑셀 칸 글은 그대로


class GateTabletTests(unittest.TestCase):
    TOKEN = "t" * 40

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.dir = Path(cls.tmp.name)
        cls.db = DB(cls.dir / "desk.db")
        cls.d = make_world(cls.db)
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

    def req(self, method, path, body=None, token=True, origin=None, host=None, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = {"Host": host or f"127.0.0.1:{self.port}", **(headers or {})}
        if token:
            h["Authorization"] = f"Bearer {self.TOKEN if token is True else token}"
        if origin:
            h["Origin"] = origin
        data = json.dumps(body).encode() if body is not None else None
        c.request(method, path, body=data, headers=h)
        r = c.getresponse()
        out = (r.status, r.read(), r.getheader("Content-Type"), r.getheader("Retry-After"))
        c.close()
        return out

    def test_pack_and_image_need_the_grading_token(self):
        st, raw, ctype, _ = self.req("GET", f"/tablet/pack?draft={self.d['id']}")
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(raw)["els"][0]["id"], "e1")
        st, raw, ctype, _ = self.req("GET", f"/tablet/img?draft={self.d['id']}&eval=ev-1&code=AAA111&key=q6-p0")
        self.assertEqual((st, raw, ctype), (200, b"JPEGDATA", "image/jpeg"))
        self.assertEqual(self.req("GET", f"/tablet/pack?draft={self.d['id']}", token=False)[0], 401)
        self.assertEqual(self.req("GET", f"/tablet/pack?draft={self.d['id']}", token="x" * 40)[0], 401)
        self.assertEqual(self.req("GET", f"/tablet/pack?draft={self.d['id']}", host="evil.example")[0], 403)
        self.assertEqual(self.req("GET", f"/tablet/pack?draft={self.d['id']}", origin="https://evil.example")[0], 403)
        st, raw, _, _ = self.req("GET", "/tablet/pack?draft=999")
        self.assertEqual((st, json.loads(raw)["error"]["code"]), (404, "notfound"))
        self.assertEqual(self.req("GET", f"/tablet/img?draft={self.d['id']}&eval=ev-1&code=AAA111&key=q1")[0], 404)
        self.assertEqual(self.req("GET", "/tablet/other")[0], 404)
        self.assertEqual(self.req("POST", f"/tablet/pack?draft={self.d['id']}", body={})[0], 405)   # 읽기만

    def test_desk_roster_for_grading_app(self):
        """12-15 전체 점검 어색 1: 채점 앱 명렬이 비면 데스크 우리 반 학생(가짜 이름)으로 — 암호·Host·Origin 검사."""
        self.db.execute("DELETE FROM students")
        self.db.execute("INSERT INTO students (number, name) VALUES (1, '김가온'), (2, '이하늘')")
        st, raw, _, _ = self.req("GET", "/desk/roster")
        self.assertEqual((st, json.loads(raw)), (200, {"rows": []}))   # 학년·반 설정 없음 → 빈 목록
        self.assertEqual(self.req("GET", "/desk/roster", token=False)[0], 401)
        self.assertEqual(self.req("GET", "/desk/roster", origin="https://evil.example")[0], 403)
        self.assertEqual(self.req("GET", "/desk/roster", host="evil.example")[0], 403)
        self.assertEqual(examgate.desk_roster(self.db, {"grade": "2학년", "class_no": "3"}), {"rows": [
            {"id": "20301", "g": 2, "ban": 3, "no": 1, "name": "김가온"},
            {"id": "20302", "g": 2, "ban": 3, "no": 2, "name": "이하늘"}]})

    def test_grading_app_reads_and_saves_roster_by_year(self):
        """12-28: 채점 앱은 연 평가의 학년도 명렬만 읽고, 올리면 그 학년만 그 학년도로(다른 창에서 올린 새 명렬을 덮지 않음)."""
        self.db.execute("DELETE FROM students")
        rows = lambda *names: [{"id": f"1010{i}", "g": 1, "ban": 1, "no": i, "name": n} for i, n in enumerate(names, 1)]   # noqa: E731
        post = lambda body, **k: (lambda r: (r[0], json.loads(r[1]) if r[1][:1] == b"{" else None))(self.req("POST", "/desk/roster", body=body, **k))   # noqa: E731
        names = lambda y: [r["name"] for r in json.loads(self.req("GET", f"/desk/roster?year={y}")[1])["rows"]]   # noqa: E731
        self.assertEqual(post({"rows": rows("김가온", "이하늘", "박나래"), "year": 2026}), (200, {"saved": [1]}))
        self.assertEqual(post({"rows": rows("최바다", "정새벽", "한여름"), "year": 2026}), (200, {"ask": [1]}))
        self.assertEqual(post({"rows": rows("최바다", "정새벽", "한여름"), "year": 2027}), (200, {"saved": [1]}))
        self.assertEqual((names(2026), names(2027), names(2025)), (["김가온", "이하늘", "박나래"], ["최바다", "정새벽", "한여름"], []))
        self.assertEqual(json.loads(self.req("GET", "/desk/roster")[1])["rows"][0]["y"], 2027)
        self.assertEqual(post({"clear": 1, "year": 2027}), (200, {"saved": []}))
        self.assertEqual((names(2026), names(2027)), (["김가온", "이하늘", "박나래"], []))
        for bad in ({"rows": []}, {"rows": [{"name": "김가온"}], "year": 2026}, {"rows": rows("김가온"), "year": "2026"}, {"clear": "1"}, []):
            self.assertEqual(post(bad)[0], 400, bad)
        self.assertEqual(post({"clear": 1}, token=False)[0], 401)
        self.assertEqual(post({"clear": 1}, origin="https://evil.example")[0], 403)

    def test_desk_subjects_for_new_exam_dialog(self):
        """12-28 업무 잇기 가3: 새 평가 창의 과목 후보 = [평가]의 그 학기 과목 — 같은 암호·Host·Origin 검사, 이상한 학기는 빈 목록."""
        sid = evalplan.save_subject(self.db, None, {"name": "가짜과학", "grade": "2"})["id"]
        evalterm.join(self.db, sid, 2031, 1)
        path = "/desk/subjects?year=2031&term=1"
        st, raw, _, _ = self.req("GET", path)
        self.assertEqual((st, json.loads(raw)), (200, {"rows": [{"name": "가짜과학", "grade": "2"}]}))
        for bad in ("/desk/subjects?year=2031&term=2", "/desk/subjects?year=abc&term=1", "/desk/subjects"):
            st, raw, _, _ = self.req("GET", bad)
            self.assertEqual((st, json.loads(raw)), (200, {"rows": []}), bad)
        self.assertEqual(self.req("GET", path, token=False)[0], 401)
        self.assertEqual(self.req("GET", path, origin="https://evil.example")[0], 403)
        self.assertEqual(self.req("GET", path, host="evil.example")[0], 403)

    def test_desk_exams_for_make_items_dialog(self):
        """12-29 [문항 출제] 창: 계획서의 지필 시험(1·2차, 공동 교사만 맡은 것은 뺌)과 계획서 파일의 성취기준 — 같은 암호·Host·Origin 검사."""
        from desk import evalmake
        sid = evalplan.save_subject(self.db, None, {"name": "가짜화학", "grade": "1학년"})["id"]
        evalterm.join(self.db, sid, 2033, 1)
        path = "/desk/exams?year=2033&term=1"
        got = json.loads(self.req("GET", path)[1])
        self.assertEqual([(r["subj"], r["grade"], [x["round"] for x in r["rounds"]]) for r in got["rows"]], [("가짜화학", "1", [1, 2])])   # 지필 줄이 없으면 빈 1·2차
        pid = evalplan.get_plan(self.db, sid, 2033, 1)["id"]
        for body in ({"kind": "written", "title": "중간고사", "method": "선택형 18"}, {"kind": "written", "title": "중간고사", "method": "서술형 4", "owner": "split", "my_items": "1~9번"},
                     {"kind": "written", "title": "기말고사", "owner": "other"}, {"kind": "perf", "title": "실험 보고서"}):
            aid = evalplan.add_area(self.db, pid, body)["id"]
            evalplan.save_area(self.db, aid, body)
        area = next(a["id"] for a in evalplan.areas(self.db, pid) if a["title"] == "중간고사")
        got = json.loads(self.req("GET", f"/desk/exams?area={area}")[1])   # 계획서 줄로 열면 그 줄의 학기
        self.assertEqual((got["year"], got["term"]), (2033, 1))
        one, = got["rows"][0]["rounds"]
        self.assertEqual((one["round"], one["method"], one["mine"], len(one["areas"])), (1, "선택형 18 · 서술형 4", "1~9번", 2))
        with mock.patch("desk.slideplan._from_file", return_value=[{"code": "10가짜01-01", "text": "가짜 성취기준"}]):
            self.assertEqual(evalmake.stds(self.db, None, pid)["rows"], [{"code": "[10가짜01-01]", "text": "가짜 성취기준"}])
        for bad in ("/desk/exams?area=99999", "/desk/exams?year=2033&term=9"):
            self.assertEqual(json.loads(self.req("GET", bad)[1])["rows"], [], bad)
        self.assertEqual(json.loads(self.req("GET", "/desk/exams?plan=99999")[1]), {"file": "", "rows": []})
        self.assertEqual(self.req("GET", path, token=False)[0], 401)
        self.assertEqual(self.req("GET", path, origin="https://evil.example")[0], 403)
        self.assertEqual(self.req("GET", path, host="evil.example")[0], 403)

    def test_auto_grading_waits_while_class_is_open(self):
        self.db.execute("UPDATE eval_cloud SET status = 'open', closes_at = NULL WHERE eval_id = 'ev-2'")
        body = {"model": "x", "messages": [{"role": "user", "content": "채점"}]}
        with mock.patch("desk.examai.chat", return_value="점수 3") as chat:
            st, raw, _, retry = self.req("POST", "/v1/chat/completions", body, headers={"X-Grade-Auto": "1"})
            self.assertEqual((st, json.loads(raw)["error"]["type"], retry), (503, "class_in_session", str(evaltake.BUSY_RETRY)))
            chat.assert_not_called()
            st, raw, _, _ = self.req("POST", "/v1/chat/completions", body)   # 선생님이 직접 누른 채점은 받음
            self.assertEqual((st, json.loads(raw)["choices"][0]["message"]["content"]), (200, "점수 3"))
            self.db.execute("UPDATE eval_cloud SET status = 'closed' WHERE eval_id IN ('ev-2', 'ev-3')")
            self.assertEqual(self.req("POST", "/v1/chat/completions", body, headers={"X-Grade-Auto": "1"})[0], 200)
        st, raw, _, _ = self.req("GET", "/tablet/busy")
        self.assertEqual((st, json.loads(raw)["open"]), (200, 0))


if __name__ == "__main__":
    unittest.main()
