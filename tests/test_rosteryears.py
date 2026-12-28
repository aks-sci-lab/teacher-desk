"""전체 명렬의 학년도(desk/rosteryears.py): 새 명렬을 올려도 지난 평가의 이름은 그대로인지. 가짜 이름·가짜 Firebase 만."""
import json
import unittest

from desk import evaldash, evalmissing, evalroster, evalselfseat, examstore, privacynames, rosteryears, schoolyear, seteuk_who
from tests import test_server
from tests.fake_firebase import FakeFirebase

Y = schoolyear.of()
OLD = "10101\t김가온\n10102\t이하늘\n10103\t박나래"
NEW = "10101\t최바다\n10102\t정새벽\n10103\t한여름"
WHERE = rosteryears.WHERE


class RosterYearTests(test_server.ServerTests):
    def setUp(self):
        super().setUp()
        self.app.db.execute("DELETE FROM roster_past")
        self.app.db.execute("DELETE FROM exam_kv")
        self.app.db.set_meta("roster_whole_migrated", "1")
        self.env.config.values.update({"grade": "", "class_no": ""})   # 우리 반 명단이 대신 들어오지 않게

    def names(self, year=None, g=1, ban=1):
        return [r["name"] for r in rosteryears.rows(self.app.db, self.env.config, year) if (r["g"], r["ban"]) == (g, ban)]

    def up(self, text, year=Y, **k):
        st, r = self.req("POST", "/api/roster", {"text": text, "year": year, **k})
        self.assertEqual(st, 200, r)
        return r

    def put_unknown(self, rows):
        """학년도를 적기 전 판에서 올린 명렬."""
        self.app.db.execute("DELETE FROM exam_kv WHERE " + WHERE)
        self.app.db.execute("INSERT INTO exam_kv (dbn, store, key, kind, value, updated_at) VALUES ('essay-grader','k','ROSTER','json',?,date('now'))",
                            (json.dumps(rows, ensure_ascii=False),))

    old_rows = [{"id": "10101", "g": 1, "ban": 1, "no": 1, "name": "김가온"}, {"id": "10102", "g": 1, "ban": 1, "no": 2, "name": "이하늘"},
                {"id": "10103", "g": 1, "ban": 1, "no": 3, "name": "박나래"}]

    def test_new_roster_keeps_past_evaluations(self):
        """올해 명렬로 자기 평가 → 새 학년도 명렬 올리기 → 지난 평가의 이름표·반 현황·미제출이 그대로."""
        self.up(OLD)
        st, d = self.req("POST", "/api/evalwb", {"mode": "self"})
        did, fake = d["id"], FakeFirebase()
        try:
            self.env.config.values.update(fake.config_values())
            self.req("POST", "/api/evalcloud", {"action": "create", "email": "a@b.kr", "password": "pw-123456"})
            eid = self.req("POST", f"/api/evalwb/{did}/publish", {"count": 35, "class_name": "1-1"})[1]["eval_id"]

            def seat(code, sid, name):
                fake.docs[f"evals/{eid}/seats/{code}"] = {"uid": {"stringValue": "u" + code}, "status": {"stringValue": "submitted"},
                                                          "sid": {"stringValue": sid}, "nh": {"stringValue": evalselfseat.name_hash(eid, sid, name)}}
            pull = lambda: self.assertEqual(self.req("POST", "/api/evalcloud", {"action": "pull", "eval_id": eid})[0], 200)   # noqa: E731
            label = lambda c: self.app.db.one("SELECT label FROM eval_seat WHERE eval_id = ? AND code = ?", (eid, c))["label"]   # noqa: E731
            seat("AAAAAAAAAAAAA1", "10101", "김가온")
            pull()
            board = evalselfseat.class_board(self.app.db, self.env.config, eid, "1-1")
            r = self.up(NEW, Y + 1)
            self.assertEqual((r["grades"]["1"]["year"], [(x["year"], x["students"]) for x in r["past"]]), (Y + 1, [(Y, 3)]))
            seat("AAAAAAAAAAAAA2", "10102", "이하늘")   # 새 명렬을 올린 뒤에 받아 온 답도
            pull()
            self.assertEqual((label("AAAAAAAAAAAAA1"), label("AAAAAAAAAAAAA2")), ("1 김가온", "2 이하늘"))
            after = evalselfseat.class_board(self.app.db, self.env.config, eid, "1-1")
            self.assertEqual([x["name"] for x in after], [x["name"] for x in board])
            text = json.dumps(evalmissing.report(self.app.db, self.env.config, draft_id=did), ensure_ascii=False)
            self.assertIn("박나래", text)
            self.assertNotIn("한여름", text)
            self.assertEqual([r["name"] for r in evalroster.for_eval(self.app.db, self.env.config, eid, "1-1")], ["김가온", "이하늘", "박나래"])
            rosteryears.clear(self.app.db, self.env.config.data_dir, 1, Y)   # 그 학년도 명렬이 없어져도 이미 붙은 이름은(지문이 맞으면) 그대로
            pull()
            self.assertEqual((label("AAAAAAAAAAAAA1"), label("AAAAAAAAAAAAA2")), ("1 김가온", "2 이하늘"))
        finally:
            self.req("POST", "/api/evalcloud", {"action": "disconnect"})
            fake.close()

    def test_clear_and_undo(self):
        """그 학년 명렬을 지웠다가 되돌리기."""
        self.up(OLD)
        rosteryears.clear(self.app.db, self.env.config.data_dir, 1)
        self.assertEqual(self.names(), [])
        self.assertEqual(self.req("POST", "/api/roster/undo", {"id": self.req("GET", "/api/roster")[1]["undo"][0]["id"]})[0], 200)
        self.assertEqual(self.names(), ["김가온", "이하늘", "박나래"])

    def test_paper_missing_students_and_seteuk(self):
        self.up(OLD)
        self.up(NEW, Y + 1)
        examstore.apply(self.app.db, self.env.config.data_dir, "essay-grader-ws", "k", [{"op": "put", "key": "S:w1", "value": {
            "qs": [{"id": "q1"}], "pages": [{"cls": "1-1", "stu": {"id": f"1010{n}"}, "res": {"q1": {"score": 3}}} for n in (1, 3)]}}])
        missing = lambda y: evaldash._grading(self.app.db, "w1", 1, self.env.config, y)["1-1"]["absent"]   # noqa: E731
        self.assertEqual((missing(Y), missing(Y + 1)), ([("r:1-1:2", 2, "이하늘")], [("r:1-1:2", 2, "정새벽")]))
        refs = lambda y: seteuk_who.refs(self.app.db, self.env.config, [], y)[("1-1", 2)]   # noqa: E731
        self.assertEqual((refs(Y), refs(Y + 1)), ("이하늘", "정새벽"))

    def test_unknown_year_is_not_guessed(self):
        """학년도 없는 옛 명렬: 짐작으로 적지 않고 올해까지의 평가에만. 선생님이 고르면 그 학년도로."""
        self.put_unknown(self.old_rows)
        st, r = self.req("GET", "/api/roster")
        self.assertIsNone(r["grades"]["1"]["year"])
        self.assertEqual((self.names(Y - 1), self.names(Y), self.names(Y + 1)), (["김가온", "이하늘", "박나래"],) * 2 + ([],))
        r = self.up(NEW, Y + 1)
        self.assertEqual([(x["year"], x["until"]) for x in r["past"]], [(None, Y)])
        self.assertEqual((self.names(Y), self.names(Y + 1)), (["김가온", "이하늘", "박나래"], ["최바다", "정새벽", "한여름"]))
        # 고르기: 내용은 그대로, 지난 명렬이 더 생기지 않음
        self.put_unknown(self.old_rows)
        self.app.db.execute("DELETE FROM roster_past")
        st, r = self.req("POST", "/api/roster/year", {"grade": 1, "year": Y})
        self.assertEqual((st, r["grades"]["1"]["year"], r["past"], r["undo"]), (200, Y, [], []))
        self.assertEqual((self.names(Y - 1), self.names(Y)), ([], ["김가온", "이하늘", "박나래"]))
        self.assertEqual(self.req("POST", "/api/roster/year", {"grade": 2, "year": Y})[0], 400)
        self.assertEqual(self.req("POST", "/api/roster/year", {"grade": 1, "year": "2026"})[0], 400)

    def test_asks_when_same_year_but_other_students(self):
        self.up(OLD)
        r = self.up(NEW)
        self.assertEqual((r, self.names()), ({"ask": [1], "year": Y}, ["김가온", "이하늘", "박나래"]))   # 저장하지 않고 되물음
        self.up(OLD + "\n10104\t오로라")   # 전입 한 명은 안 물음
        self.up(NEW, ok=True)
        self.assertEqual(self.names(Y), ["최바다", "정새벽", "한여름"])
        st, r = self.req("GET", "/api/roster")
        self.assertEqual([x["students"] for x in r["undo"]], [4, 3])
        self.assertNotIn("김가온", json.dumps(r, ensure_ascii=False))
        self.assertEqual(self.req("POST", "/api/roster/undo", {"id": r["undo"][0]["id"]})[0], 200)
        self.assertEqual(self.names(Y), ["김가온", "이하늘", "박나래", "오로라"])
        self.assertEqual(self.req("POST", "/api/roster/undo", {"id": 9999})[0], 400)
        self.assertEqual(self.req("POST", "/api/roster", {"text": OLD, "year": "올해"})[0], 400)

    def test_older_roster_goes_to_past(self):
        """지금 명렬이 있는데 지난 학년도 것을 올리면 지금 것은 두고 지난 명렬로."""
        self.up(NEW)
        self.up(OLD, Y - 1)
        self.assertEqual((self.names(), self.names(Y), self.names(Y - 1)), (["최바다", "정새벽", "한여름"],) * 2 + (["김가온", "이하늘", "박나래"],))

    def test_old_app_overwrite_is_kept(self):
        """학년도를 모르는 옛 화면이 'ROSTER' 를 통째로 덮어써도 앞 명렬은 남고 학년도를 지어내지 않음."""
        self.up(OLD)
        new = [{"id": "10101", "g": 1, "ban": 1, "no": 1, "name": "최바다"}]
        examstore.apply(self.app.db, self.env.config.data_dir, "essay-grader", "k", [{"op": "put", "key": "ROSTER", "value": new}])
        self.assertEqual(self.names(Y), ["김가온", "이하늘", "박나래"])
        self.assertIsNone(self.req("GET", "/api/roster")[1]["grades"]["1"]["year"])
        examstore.apply(self.app.db, self.env.config.data_dir, "essay-grader", "k", [{"op": "delete", "key": "ROSTER"}])
        self.assertEqual(self.names(Y), ["김가온", "이하늘", "박나래"])

    def test_past_names_are_masked_and_deleted_with_the_year(self):
        self.up(OLD)
        self.up(NEW, Y + 1)
        k = privacynames.known(self.app.db, self.env.config)
        self.assertTrue({"김가온", "최바다"} <= k.names)
        self.assertEqual(rosteryears.count_past(self.app.db, Y + 1), {Y: 1})
        with self.app.db.lock, self.app.db.conn:
            rosteryears.drop_year(self.app.db.conn, Y)
        self.assertEqual((self.names(Y), self.names(Y + 1)), ([], ["최바다", "정새벽", "한여름"]))

    def test_class_roster_of_last_year(self):
        """전체 명렬 없이 우리 반 명단만 쓰는 선생님: 새 학년도로 넘기면 앞 명단은 지난 학년도 평가가 읽음."""
        db, cfg = self.app.db, self.env.config
        cfg.values.update({"grade": "1", "class_no": "1"})
        db.replace_students([{"number": 1, "name": "김가온"}])
        db.set_meta(rosteryears.CLASS_META, None)
        rosteryears.mark_class(db, cfg)
        with db.lock, db.conn:
            meta = rosteryears.class_saved(db, cfg, Y + 1)
        db.set_meta(rosteryears.CLASS_META, meta)
        db.replace_students([{"number": 1, "name": "최바다"}])
        self.assertEqual((self.names(Y), self.names(Y + 1), self.names()), (["김가온"], ["최바다"], ["최바다"]))


if __name__ == "__main__":
    unittest.main()
