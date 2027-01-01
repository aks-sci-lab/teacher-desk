"""수행평가 클라우드 선생님 쪽(desk/evalcloud.py·desk/api/evalcloud.py) 시험: 가짜 Firebase 로 계정 연결·평가 올리기·답 받아 오기·지우기."""
import json
import unittest
from unittest import mock

from desk import evalcloud as ec
from desk.evalcloud import Ts, EvalCloudError
from tests import test_server
from tests.fake_firebase import API_ON, FakeFirebase, PROJECT
from tests.test_collect import Env

# pass/eval/js 의 tests/eval-student.test.mjs 'answerDocIds' 와 같은 문항·같은 기대값(두 쪽이 같은 이름을 쓰는지 맞춰 봄)
SAMPLE = {"v": 1, "title": "표본", "pages": [{"acts": [{"items": [
    {"id": "q1", "kind": "lines"}, {"id": "info1", "kind": "info"}, {"kind": "box"},
    {"id": "ph", "kind": "photo", "max": 3}, {"id": "ai1", "kind": "ai", "limit": 4, "qMin": 8, "qMax": 120},
    {"id": "q1", "kind": "choice"}, {"id": "weird", "kind": "nope"}, {"id": "sub", "kind": "submit"}]}]}]}
SAMPLE_IDS = ["q1", "q3", "ph", "ph-p0", "ph-p1", "ph-p2", "ai1", "q1_"]
SAMPLE_LIMITS = {"n": 4, "qMin": 8, "qMax": 120, "items": ["ai1"]}   # 학생 AI 한도(평가 전체, D5)


def ts_doc(ms):
    from datetime import datetime, timezone
    return {"timestampValue": datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")}


class CodecTests(unittest.TestCase):
    def test_round_trip(self):
        v = {"a": 1, "b": 2.5, "c": "글", "d": None, "e": True, "f": [1, "x"], "g": {"h": 3}}
        self.assertEqual(ec.dec_fields({k: ec.enc(x) for k, x in v.items()}), v)

    def test_timestamp(self):
        self.assertEqual(ec.dec(ec.enc(Ts(1_700_000_123_456))), 1_700_000_123_456)
        self.assertEqual(ec.dec({"timestampValue": "2026-12-05T01:02:03.123456789Z"}) % 1000, 123)   # 나노초도 받음
        self.assertEqual(ec.dec({"timestampValue": "2026-12-05T01:02:03Z"}) % 1000, 0)

    def test_make_write_marks_server_time_and_mask(self):
        w = ec.make_write("n", {"uid": "", "at": ec.SERVER}, merge=True, create=True)
        self.assertEqual(w["updateMask"], {"fieldPaths": ["uid"]})
        self.assertEqual(w["updateTransforms"], [{"fieldPath": "at", "setToServerValue": "REQUEST_TIME"}])
        self.assertEqual(w["currentDocument"], {"exists": False})


class SheetTests(unittest.TestCase):
    def test_ids_and_limits_match_student_page(self):
        clean, ids, limits = ec.analyze_sheet(SAMPLE)
        self.assertEqual(ids, SAMPLE_IDS)
        self.assertEqual(limits, SAMPLE_LIMITS)
        # 번호를 채워 올리므로 학생 쪽이 다시 매기지 않음
        got = [i["id"] for a in clean["pages"][0]["acts"] for i in a["items"]]
        self.assertEqual(got, ["q1", "info1", "q3", "ph", "ai1", "q1_", "weird", "sub"])
        self.assertNotIn("id", SAMPLE["pages"][0]["acts"][0]["items"][2])   # 원본은 안 건드림

    def test_number_clamps_like_javascript(self):
        _, ids, limits = ec.analyze_sheet({"v": 1, "pages": [{"acts": [{"items": [
            {"id": "a", "kind": "ai", "limit": 999, "qMin": 5000, "qMax": "40"}, {"id": "b", "kind": "ai", "limit": "x", "qMax": 5},
            {"id": "p", "kind": "photo", "max": 99}, {"id": "p2", "kind": "photo"}]}]}]})
        self.assertEqual(limits, {"n": 50, "qMin": 40, "qMax": 40, "items": ["a", "b"]})   # 옛 평가: 첫 AI 칸 값이 평가 전체 값
        self.assertEqual(len([i for i in ids if i.startswith("p-p")]), 6)
        self.assertIn("p2-p0", ids)
        self.assertNotIn("p2-p1", ids)

    def test_rejects_bad_sheets_in_easy_words(self):
        bad = [None, [], {"v": 2, "pages": []}, {"v": 1, "pages": []},
               {"v": 1, "pages": [{"acts": [{"items": [{"id": "한글", "kind": "lines"}]}]}]},
               {"v": 1, "pages": [{"acts": [{"items": [{"id": "a" * 31, "kind": "lines"}]}]}]},
               {"v": 1, "pages": [{"acts": [{"items": [{"id": "x-p1", "kind": "lines"}]}]}]},
               {"v": 1, "pages": [{"acts": [{"items": ["문자열"]}]}]}]
        for s in bad:
            with self.assertRaises(EvalCloudError, msg=str(s)[:60]):
                ec.analyze_sheet(s)

    def test_codes_are_unique_and_unambiguous(self):
        codes = ec.new_codes(100, taken=["AAAAAA"])
        self.assertEqual(len(set(codes)), 100)
        self.assertTrue(all(len(c) == 6 and not set(c) & set("01OIL") for c in codes))
        self.assertNotIn("AAAAAA", codes)


class CloudTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.fake = FakeFirebase()
        self.env.config.values.update({**self.fake.config_values(), **API_ON})
        self.ec = ec.EvalCloud(self.env.db, self.env.config)

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def connect(self):
        return self.ec.sign_in("t@school.kr", "pw-123456", create=True)

    def test_account_connect_keeps_key_not_password(self):
        self.assertFalse(self.ec.connected())
        with self.assertRaisesRegex(EvalCloudError, "이메일"):
            self.ec.sign_in("not-an-email", "pw-123456")
        with self.assertRaisesRegex(EvalCloudError, "6자"):
            self.ec.sign_in("t@school.kr", "12345")
        with self.assertRaisesRegex(EvalCloudError, "계정이 없어요"):
            self.ec.sign_in("t@school.kr", "pw-123456")
        st = self.connect()
        self.assertTrue(st["connected"])
        self.assertEqual(st["email"], "t@school.kr")
        self.assertNotIn("pw-123456", json.dumps(self.env.config.values))
        self.assertEqual(self.env.config["evalcloud_token"], "RT1")
        pub = self.env.config.public()
        self.assertNotIn("evalcloud_token", pub)
        self.assertTrue(pub["evalcloud_token_set"])
        with self.assertRaisesRegex(EvalCloudError, "맞지 않아요"):
            self.ec.sign_in("t@school.kr", "wrong-pass")
        with self.assertRaisesRegex(EvalCloudError, "이미 있는"):
            self.ec.sign_in("t@school.kr", "pw-123456", create=True)

    def test_console_not_ready_messages(self):
        self.fake.fail = "not_allowed"
        with self.assertRaisesRegex(EvalCloudError, "이메일/비밀번호.*켜"):
            self.ec.sign_in("t@school.kr", "pw-123456", create=True)
        self.fake.fail = "no_config"
        with self.assertRaisesRegex(EvalCloudError, "시작하기"):
            self.ec.sign_in("t@school.kr", "pw-123456", create=True)

    def test_rules_text_has_teacher_uid_only_after_connect(self):
        with self.assertRaises(EvalCloudError):
            self.ec.rules_text()
        self.connect()
        t = self.ec.rules_text()
        self.assertIn("request.auth.uid == 'uid1'", t)
        self.assertNotIn("__TEACHER_UID__", t)

    def test_sign_out_clears_key(self):
        self.connect()
        self.ec.sign_out()
        self.assertFalse(self.ec.connected())
        self.assertEqual(self.env.config["evalcloud_token"], "")
        with self.assertRaises(EvalCloudError):
            self.ec.publish("평가", SAMPLE, count=1)

    def test_publish_writes_cloud_and_local(self):
        self.connect()
        r = self.ec.publish("2학기 물리", SAMPLE, count=3)
        eid = r["eval_id"]
        self.assertRegex(eid, r"^[a-z0-9]{20}$")
        self.assertEqual(len(r["new_codes"]), 3)
        self.assertEqual(r["url"], f"https://aks-sci-lab.github.io/teacher-desk/eval/#{eid}")
        d = self.fake.docs
        meta = ec.dec_fields(d[f"evals/{eid}"])
        self.assertEqual((meta["title"], meta["status"], meta["ids"], meta["ai"]), ("2학기 물리", "draft", SAMPLE_IDS, SAMPLE_LIMITS))
        self.assertGreater(meta["closesAt"], 0)
        sheet = json.loads(ec.dec_fields(d[f"evals/{eid}/pub/sheet"])["json"])
        self.assertEqual(sheet["pages"][0]["acts"][0]["items"][2]["id"], "q3")
        for c in r["new_codes"]:
            seat = ec.dec_fields(d[f"evals/{eid}/seats/{c}"])
            self.assertEqual((seat["uid"], seat["status"], seat["done"]), ("", "new", 0))
        self.assertNotIn("이름", json.dumps(d, ensure_ascii=False))        # 클라우드에는 이름 칸이 없음
        self.assertEqual(len(self.env.db.query("SELECT * FROM eval_seat WHERE eval_id = ?", (eid,))), 3)
        # 같은 평가를 다시 올리면 문항만 바꾸고 자리는 늘리기만, 열림 상태는 그대로
        self.ec.set_status(eid, "open", 2)
        r2 = self.ec.publish("2학기 물리(고침)", SAMPLE, count=2, eval_id=eid)
        self.assertEqual(len(r2["codes"]), 5)
        self.assertEqual(len(set(r2["codes"])), 5)
        meta = ec.dec_fields(d[f"evals/{eid}"])
        self.assertEqual((meta["title"], meta["status"]), ("2학기 물리(고침)", "open"))
        self.assertEqual(len([k for k in d if "/seats/" in k and k.count("/") == 3]), 5)

    def test_publish_with_given_codes_and_limits(self):
        self.connect()
        r = self.ec.publish("평가", SAMPLE, codes=["ab12cd", "XY99"])
        self.assertEqual(sorted(r["codes"]), ["AB12CD", "XY99"])
        with self.assertRaises(EvalCloudError):
            self.ec.publish("평가", SAMPLE, codes=["AB12CD", "ab12cd"])
        with self.assertRaises(EvalCloudError):
            self.ec.publish("평가", SAMPLE, codes=["가나다라"])
        with self.assertRaises(EvalCloudError):
            self.ec.publish("평가", SAMPLE, count=ec.MAX_SEATS + 1)
        with self.assertRaises(EvalCloudError):
            self.ec.publish("", SAMPLE, count=1)
        with self.assertRaisesRegex(EvalCloudError, "너무 커요"):
            big = json.loads(json.dumps(SAMPLE))
            big["pages"][0]["acts"][0]["items"][0]["text"] = "x" * 950_000
            self.ec.publish("평가", big, count=1)

    def test_open_close_sets_cloud_status_and_deadline(self):
        self.connect()
        eid = self.ec.publish("평가", SAMPLE, count=1)["eval_id"]
        s = self.ec.set_status(eid, "open", 1.5)
        self.assertEqual(s["status"], "open")
        meta = ec.dec_fields(self.fake.docs[f"evals/{eid}"])
        self.assertEqual(meta["status"], "open")
        import time
        self.assertAlmostEqual(meta["closesAt"] / 1000, time.time() + 1.5 * 3600, delta=120)
        self.assertEqual(self.ec.set_status(eid, "closed")["status"], "closed")
        self.assertEqual(ec.dec_fields(self.fake.docs[f"evals/{eid}"])["status"], "closed")
        for bad in ({"status": "bogus"}, {"status": "open", "hours": 0}, {"status": "open", "hours": 9999}):
            with self.assertRaises(EvalCloudError):
                self.ec.set_status(eid, **bad)
        with self.assertRaises(EvalCloudError):
            self.ec.set_status("x" * 20, "open")

    def student_writes(self, eid, code, answers, status="writing", saved=1_700_000_000_000, uid="anon1"):
        """학생 기기가 클라우드에 남겼을 자료를 가짜 서버에 직접 넣음(규칙은 에뮬레이터 시험이 맡음)."""
        d = self.fake.docs
        seat = ec.dec_fields(d[f"evals/{eid}/seats/{code}"])
        seat.update(uid=uid, status=status, done=len(answers), total=3, savedAt=saved, trace={"away": 2, "awayMs": 5000, "pa": 1, "big": 0})
        d[f"evals/{eid}/seats/{code}"] = {k: (ts_doc(v) if k == "savedAt" else ec.enc(v)) for k, v in seat.items()}
        for item, t in answers.items():
            d[f"evals/{eid}/seats/{code}/ans/{item}"] = {"t": ec.enc(json.dumps(t, ensure_ascii=False)), "at": ts_doc(saved)}

    def test_pull_brings_answers_questions_and_reads_only_changed_seats(self):
        self.connect()
        r = self.ec.publish("평가", SAMPLE, count=3)
        eid, (a, b, c) = r["eval_id"], r["new_codes"]
        self.student_writes(eid, a, {"q1": "가온의 답", "ph": [{"w": 1, "h": 1}], "ph-p0": None})
        self.fake.docs[f"evals/{eid}/qs/{a}~1"] = {
            "n": ec.enc(1), "item": ec.enc("ai1"), "text": ec.enc("첫 질문"), "at": ts_doc(1_700_000_001_000), "ms": ec.enc(4000), "pa": ec.enc(0), "big": ec.enc(0),
            "st": ec.enc("answered"), "a": ec.enc("힌트"), "aAt": ts_doc(1_700_000_002_000)}
        out = self.ec.pull(eid)
        self.assertEqual((out["seats"], out["entered"], out["submitted"], out["changed_seats"]), (3, 1, 0, 1))
        rows = {x["item"]: x for x in self.env.db.query("SELECT * FROM eval_answer WHERE eval_id = ? AND code = ?", (eid, a))}
        self.assertEqual(json.loads(rows["q1"]["t"]), "가온의 답")
        seat = self.env.db.one("SELECT * FROM eval_seat WHERE eval_id = ? AND code = ?", (eid, a))
        self.assertEqual((seat["status"], seat["done"], seat["total"], seat["uid"]), ("writing", 3, 3, "anon1"))
        self.assertEqual(json.loads(seat["trace"])["away"], 2)
        q = self.env.db.one("SELECT * FROM eval_question WHERE eval_id = ?", (eid,))
        self.assertEqual((q["code"], q["item"], q["n"], q["text"], q["answer"], q["st"]), (a, "ai1", 1, "첫 질문", "힌트", "answered"))
        # 바뀐 것이 없으면 답 문서는 다시 읽지 않는다(자리 3 + 질문 1 읽기만)
        self.assertEqual(self.ec.pull(eid)["reads"], 3 + 1)
        # 한 명이 제출하면 그 자리의 답만 다시 읽는다
        self.student_writes(eid, a, {"q1": "고친 답"}, status="submitted", saved=1_700_000_100_000)
        out = self.ec.pull(eid)
        self.assertEqual((out["submitted"], out["changed_seats"]), (1, 1))
        self.assertEqual(json.loads(self.env.db.one("SELECT t FROM eval_answer WHERE eval_id = ? AND code = ? AND item = 'q1'", (eid, a))["t"]), "고친 답")

    def test_pull_still_reads_answers_after_seat_map_refresh(self):
        """2026-12-21 선생님 "응답한 답을 받아오지 못해": 자리표 새로 고침(30초마다)이 저장 시각을 먼저 적어 두면
        [답 받아 오기]가 '바뀐 것 없음'으로 보고 답을 영영 안 읽었음(입장 1·제출 1인데 답 0개)."""
        from desk import evalseats
        self.connect()
        r = self.ec.publish("평가", SAMPLE, count=2)
        eid, (a, _b) = r["eval_id"], r["new_codes"]
        self.student_writes(eid, a, {"q1": "가온의 답"}, status="submitted")
        evalseats.Seats(self.env.db, self.ec).refresh(eid, force=True)
        self.assertEqual(self.ec.summary(eid)["submitted"], 1)
        out = self.ec.pull(eid)
        self.assertEqual((out["changed_seats"], out["students_with_answers"]), (1, 1))
        self.assertEqual(json.loads(self.env.db.one("SELECT t FROM eval_answer WHERE eval_id = ? AND code = ? AND item = 'q1'", (eid, a))["t"]), "가온의 답")
        # 한 번 받은 뒤엔 다시 읽지 않음, 모인 학생 수는 그대로 알려 줌
        again = self.ec.pull(eid)
        self.assertEqual((again["changed_seats"], again["answers"], again["students_with_answers"]), (0, 0, 1))

    def test_pull_pages_through_long_lists(self):
        self.connect()
        self.fake.page_size = 2
        r = self.ec.publish("평가", SAMPLE, count=5)
        self.assertEqual(self.ec.pull(r["eval_id"])["seats"], 5)

    def test_release_seat_empties_owner_in_cloud_and_here(self):
        self.connect()
        r = self.ec.publish("평가", SAMPLE, count=1)
        eid, code = r["eval_id"], r["new_codes"][0]
        self.student_writes(eid, code, {"q1": "답"})
        self.ec.pull(eid)
        self.ec.release_seat(eid, code.lower())
        self.assertEqual(ec.dec_fields(self.fake.docs[f"evals/{eid}/seats/{code}"])["uid"], "")
        self.assertEqual(self.env.db.one("SELECT uid FROM eval_seat WHERE eval_id = ? AND code = ?", (eid, code))["uid"], "")
        self.assertIn(f"evals/{eid}/seats/{code}/ans/q1", self.fake.docs)      # 쓰던 답은 그대로
        with self.assertRaises(EvalCloudError):
            self.ec.release_seat(eid, "ZZZZZZ")

    def test_delete_cloud_removes_everything_but_keeps_pulled_answers(self):
        self.connect()
        r = self.ec.publish("평가", SAMPLE, count=2)
        eid, code = r["eval_id"], r["new_codes"][0]
        other = self.ec.publish("다른 평가", SAMPLE, count=1)["eval_id"]
        self.student_writes(eid, code, {"q1": "답"})
        self.fake.docs[f"evals/{eid}/members/anon1"] = {"code": ec.enc(code)}
        self.ec.pull(eid)
        out = self.ec.delete_cloud(eid)
        self.assertGreater(out["deleted"], 5)
        self.assertEqual([k for k in self.fake.docs if k.startswith(f"evals/{eid}")], [])
        self.assertTrue([k for k in self.fake.docs if k.startswith(f"evals/{other}")])
        self.assertEqual(self.env.db.one("SELECT status FROM eval_cloud WHERE eval_id = ?", (eid,))["status"], "deleted")
        self.assertEqual(len(self.env.db.query("SELECT * FROM eval_answer WHERE eval_id = ?", (eid,))), 1)
        self.assertEqual([e["eval_id"] for e in self.ec.list_evals()], [other])

    def test_purge_old_only_deletes_evals_older_than_183_days(self):
        self.connect()
        old = self.ec.publish("옛 평가", SAMPLE, count=1)["eval_id"]
        new = self.ec.publish("새 평가", SAMPLE, count=1)["eval_id"]
        self.env.db.execute("UPDATE eval_cloud SET created_at = '2020-01-01 00:00:00' WHERE eval_id = ?", (old,))
        self.assertEqual(self.ec.purge_old(), 0)               # 올린 지 오래돼도 마감 전이면 그대로(3월에 올려 두고 9월에 여는 평가)
        self.env.db.execute("UPDATE eval_cloud SET closes_at = '2020-01-08 00:00:00' WHERE eval_id = ?", (old,))
        self.assertEqual(self.ec.purge_old(), 0)               # 한 번도 안 연 평가는 저절로 지우지 않음(점검 147)
        self.env.db.execute("UPDATE eval_cloud SET status = 'closed' WHERE eval_id = ?", (old,))
        self.env.db.execute("INSERT INTO eval_sched (eval_id, opens_at, closes_at, created_at) VALUES (?, '2099-01-01 00:00:00', '2099-01-02 00:00:00', '2020-01-01 00:00:00')", (old,))
        self.assertEqual(self.ec.purge_old(), 0)               # 열기 예약이 있으면 그대로
        self.env.db.execute("DELETE FROM eval_sched")
        self.env.db.conn.commit()
        self.assertEqual(self.ec.purge_old(), 1)
        self.assertEqual([k for k in self.fake.docs if k.startswith(f"evals/{old}")], [])
        self.assertTrue([k for k in self.fake.docs if k.startswith(f"evals/{new}")])
        self.assertEqual(self.ec.purge_old(), 0)

    def test_purge_old_receives_answers_before_deleting(self):
        """코드 분석 리포트: 183일 정리가 받기 전에 지워, 마지막으로 받은 뒤 낸 답이 사라질 수 있었음."""
        self.connect()
        pub = self.ec.publish("옛 평가", SAMPLE, count=1)
        old, code = pub["eval_id"], pub["codes"][0]
        self.student_writes(old, code, {"q1": "받기 전에 낸 답"})   # 선생님이 [받기]를 누르지 않은 채 반년이 지남
        self.env.db.execute("UPDATE eval_cloud SET status = 'closed', created_at = '2020-01-01 00:00:00', closes_at = '2020-01-08 00:00:00' WHERE eval_id = ?", (old,))
        self.env.db.conn.commit()
        with mock.patch.object(self.ec, "pull", side_effect=EvalCloudError("끊김", "offline")):
            self.assertEqual(self.ec.purge_old(), 0)           # 받지 못하면 지우지 않음
        self.assertTrue(any("1개는 지우지 못함" in str(dict(r)) for r in self.env.db.query("SELECT * FROM logs")))   # 점검 148
        self.assertTrue([k for k in self.fake.docs if k.startswith(f"evals/{old}")])
        self.assertEqual(self.ec.purge_old(), 1)
        self.assertEqual([k for k in self.fake.docs if k.startswith(f"evals/{old}")], [])
        rows = self.env.db.query("SELECT * FROM eval_answer WHERE eval_id = ?", (old,))
        self.assertEqual(len(rows), 1)                         # 답은 이 PC 에 남음

    def _answered(self, title="평가"):
        pub = self.ec.publish(title, SAMPLE, count=1)
        eid, code = pub["eval_id"], pub["codes"][0]
        self.student_writes(eid, code, {"q1": "낸 답", "q3": [0]}, status="submitted")
        return eid, code

    def _stored(self, eid):
        return {r["item"]: json.loads(r["t"]) for r in self.env.db.query("SELECT item, t FROM eval_answer WHERE eval_id = ?", (eid,))}

    def test_web_page_instead_of_data_is_not_read_as_no_answers(self):
        """12-28 점검: 200 인데 웹 쪽(망 차단·로그인 안내)이 오면 '답 없음'으로 읽어 '받았음'으로 적고 클라우드에서 지웠음."""
        self.connect()
        eid, _code = self._answered()
        self.env.db.execute("UPDATE eval_cloud SET status = 'closed', created_at = '2020-01-01 00:00:00', closes_at = '2020-01-08 00:00:00'")
        self.env.db.conn.commit()
        before = dict(self.fake.docs)
        for where in ("/ans", "/seats", "/qs"):   # 답만·자리표부터·질문만 막힘
            self.fake.strange = lambda path, where=where: path.endswith(where)
            with self.assertRaisesRegex(EvalCloudError, "엉뚱한 답") as cm:
                self.ec.pull(eid)
            self.assertEqual(cm.exception.kind, "offline")
            self.assertEqual(self.ec.purge_old(), 0)
        self.fake.strange = lambda path: path.endswith(":commit")   # 지우기 요청만 막힘 → '지웠음'으로 적지 않음
        self.assertEqual(self.ec.purge_old(), 0)
        self.assertNotEqual(self.ec.summary(eid)["status"], "deleted")
        self.assertEqual(self.fake.docs, before)
        self.fake.strange = None
        self.ec.pull(eid)
        self.assertEqual(self._stored(eid), {"q1": "낸 답", "q3": [0]})
        self.assertEqual(self.ec.purge_old(), 1)

    def test_fewer_answers_than_written_is_not_marked_received(self):
        self.connect()
        eid, code = self._answered()
        lost = self.fake.docs.pop(f"evals/{eid}/seats/{code}/ans/q3")
        with self.assertRaisesRegex(EvalCloudError, "1명의 답을 다 받지 못했"):
            self.ec.pull(eid)
        self.assertEqual(self._stored(eid), {"q1": "낸 답"})     # 받은 것은 넣어 둠
        self.fake.docs[f"evals/{eid}/seats/{code}/ans/q3"] = lost
        self.assertEqual(self.ec.pull(eid)["changed_seats"], 1)   # 다음에 다시 받음
        self.assertEqual(self._stored(eid), {"q1": "낸 답", "q3": [0]})
        self.assertEqual(self.ec.pull(eid)["changed_seats"], 0)

    def test_seats_wrongly_marked_before_are_read_once_more(self):
        self.connect()
        eid, _code = self._answered()
        self.ec.pull(eid)
        self.env.db.execute("DELETE FROM eval_answer")            # 예전 판이 답을 못 받고도 '받았음'으로 적은 자리
        self.env.db.execute("DELETE FROM meta WHERE key = 'eval_pull_strict'")
        self.env.db.conn.commit()
        self.assertEqual(self.ec.pull(eid)["changed_seats"], 1)
        self.assertEqual(len(self._stored(eid)), 2)
        self.assertEqual(self.ec.pull(eid)["changed_seats"], 0)

    def test_error_shapes(self):
        from desk import cloudhttp
        err = lambda raw, code: cloudhttp.map_error(code, cloudhttp._json(raw, "error"))   # noqa: E731
        self.assertEqual(err(b'[{"error":{"code":403,"status":"PERMISSION_DENIED"}}]', 403).kind, "denied")   # 찾기 오류는 목록으로 옴
        self.assertEqual(err(b'{"error":{"code":404,"status":"NOT_FOUND"}}', 404).kind, "notfound")
        with self.assertRaisesRegex(EvalCloudError, "엉뚱한 답"):   # 망이 막은 403·404 쪽을 '규칙이 막음'·'없음'으로 읽지 않음
            err(b"<html>blocked</html>", 403)
        for bad in ({}, [{"error": {}}], None):
            with self.assertRaises(EvalCloudError):
                cloudhttp.rows(bad)

    def test_login_expired_and_offline_are_easy_errors(self):
        self.connect()
        self.fake.users["t@school.kr"]["refresh"] = "다른열쇠"
        self.ec._tok = None      # 출입증 기한이 지난 것으로
        with self.assertRaisesRegex(EvalCloudError, "다시 연결"):
            self.ec.publish("평가", SAMPLE, count=1)
        self.fake.users["t@school.kr"]["refresh"] = "RT1"
        self.fake.fail = "500"
        with self.assertRaises(EvalCloudError) as cm:
            self.ec.publish("평가", SAMPLE, count=1)
        self.assertEqual(cm.exception.kind, "offline")
        self.fake.fail = None
        self.env.config.values["evalcloud_fs_base"] = "http://127.0.0.1:9/fs/v1"
        self.ec._tok = None
        with self.assertRaisesRegex(EvalCloudError, "인터넷"):
            self.ec.publish("평가", SAMPLE, count=1)


class ApiTests(test_server.ServerTests):
    def test_connect_publish_open_pull_delete_over_api(self):
        fake = FakeFirebase()
        try:
            self.env.config.values.update(fake.config_values())
            st, r = self.req("GET", "/api/evalcloud")
            self.assertEqual((st, r["connected"], r["evals"]), (200, False, []))
            self.assertEqual(self.req("POST", "/api/evalcloud", {"action": "rules"})[0], 400)
            st, r = self.req("POST", "/api/evalcloud", {"action": "connect", "email": "a@b.kr", "password": "pw-123456"})
            self.assertEqual(st, 400)
            self.assertIn("계정이 없어요", r["error"])
            st, r = self.req("POST", "/api/evalcloud", {"action": "create", "email": "a@b.kr", "password": "pw-123456"})
            self.assertEqual((st, r["connected"], r["email"]), (200, True, "a@b.kr"))
            self.assertNotIn("RT1", json.dumps(self.req("GET", "/api/state")[1]))          # 열쇠는 화면으로 안 나감
            text = self.req("POST", "/api/evalcloud", {"action": "rules"})[1]["text"]
            self.assertIn("'uid1'", text)
            st, r = self.req("POST", "/api/evalcloud", {"action": "publish", "title": "시험", "sheet": SAMPLE, "count": 2})
            self.assertEqual(st, 200)
            eid = r["eval_id"]
            self.assertEqual(self.req("POST", "/api/evalcloud", {"action": "publish", "title": "시험", "sheet": {"v": 2}})[0], 400)
            st, r = self.req("POST", "/api/evalcloud", {"action": "open", "eval_id": eid, "hours": 2})
            self.assertEqual((st, r["status"]), (200, "open"))
            st, r = self.req("POST", "/api/evalcloud", {"action": "pull", "eval_id": eid})
            self.assertEqual((st, r["seats"]), (200, 2))
            self.assertEqual(self.req("GET", "/api/evalcloud")[1]["evals"][0]["seats"], 2)
            st, r = self.req("POST", "/api/evalcloud", {"action": "delete", "eval_id": eid})   # 학생이 답하는 중이면 막음
            self.assertEqual(st, 400)
            self.assertIn("[닫기]", r["error"])
            self.assertEqual(self.req("POST", "/api/evalcloud", {"action": "close", "eval_id": eid})[1]["status"], "closed")
            with mock.patch.object(ec.EvalCloud, "pull", side_effect=ec.EvalCloudError("인터넷에 연결되지 않았어요.", "offline")):
                self.assertEqual(self.req("POST", "/api/evalcloud", {"action": "delete", "eval_id": eid})[0], 502)   # 답을 못 받으면 안 지움
            self.assertEqual(len(self.req("GET", "/api/evalcloud")[1]["evals"]), 1)
            st, r = self.req("POST", "/api/evalcloud", {"action": "delete", "eval_id": eid})   # 지우기 전에 답을 한 번 더 받음
            self.assertEqual((st, r["students_with_answers"]), (200, 0))
            self.assertEqual(self.req("GET", "/api/evalcloud")[1]["evals"], [])
            self.assertEqual(self.req("POST", "/api/evalcloud", {"action": "bogus"})[0], 400)
            self.assertEqual(self.req("POST", "/api/evalcloud", {"action": "open", "eval_id": "없는평가"})[0], 400)
            self.assertEqual(self.req("POST", "/api/evalcloud", {"action": "disconnect"})[1]["connected"], False)
            self.assertEqual(self.req("GET", "/api/evalcloud", token=False)[0], 401)     # 데스크 열쇠 없이는 안 됨
        finally:
            fake.close()


if __name__ == "__main__":
    unittest.main()
