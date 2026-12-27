"""교육과정 웹 수강신청 클라우드(desk/coursecloud.py·desk/api/coursecloud.py, C2-1) 시험: 가짜 Firebase 로
만들기(이름 안 받음)·바뀐 자리만 받기·그룹 검사·교사 대신 고르기·코드 다시 주기·다음 차수·결과 파일 먼저 남기고 지우기.
학생 쪽 쓰기는 규칙이 지키므로 여기서는 가짜 문서를 직접 바꿔 흉내(규칙 자체는 tests/course-rules.test.mjs)."""
import json
import unittest
from pathlib import Path
from unittest import mock

from desk import coursecloud as cc
from desk import evalcloud as ec
from desk.evalcloud import EvalCloudError, Ts
from tests import test_server
from tests.fake_firebase import FakeFirebase
from tests.test_collect import Env

SETUP = {"title": "2027 2학년 선택과목", "year": "2027", "round": 1,
         "subjects": {"2": ["물리학", "화학", "생명과학", "지구과학", "경제", "정치와 법"]},
         "groups": [{"id": "g1", "name": "과학 탐구", "grade": 2, "semester": "", "courses": ["물리학", "화학", "생명과학", "지구과학"], "count": 2},
                    {"id": "g2", "name": "사회 탐구", "grade": "2", "semester": "1", "courses": ["경제", "정치와 법"], "count": 1}],
         "seats": [{"grade": 2, "classroom": 1, "number": 1}, {"grade": 2, "classroom": 1, "number": 2}, {"grade": 2, "classroom": 3, "number": 7}],
         "days": 7}


class CleanTests(unittest.TestCase):
    def test_names_and_student_ids_are_refused(self):
        for extra in ({"name": "김가온"}, {"student_id": "20101"}, {"studentNo": "1"}):
            bad = json.loads(json.dumps(SETUP))
            bad["seats"][0].update(extra)
            with self.assertRaises(EvalCloudError) as c:
                cc.clean_setup(bad)
            self.assertIn("이름", str(c.exception))

    def test_shape_checks(self):
        s = cc.clean_setup(SETUP)
        self.assertEqual(s["groups"][0]["grade"], "2")
        self.assertEqual(s["seats"][2], {"grade": "2", "classroom": 3, "number": 7})
        for mut in (lambda d: d["seats"].append(dict(d["seats"][0])),                 # 같은 자리 두 번
                    lambda d: d["groups"][0]["courses"].append("없는과목"),
                    lambda d: d["subjects"].update({"4": ["가"]}),
                    lambda d: d.update(year="27"),
                    lambda d: d["groups"][0].update(count=9),
                    lambda d: d["subjects"]["2"].append("화학")):
            bad = json.loads(json.dumps(SETUP))
            mut(bad)
            with self.assertRaises(EvalCloudError):
                cc.clean_setup(bad)

    def test_group_check(self):
        groups = cc.clean_setup(SETUP)["groups"]
        self.assertEqual(cc.check_groups(groups, "2", ["물리학", "화학", "경제"]), [])
        self.assertEqual(cc.check_groups(groups, "2", ["물리학", "경제"]), ["과학 탐구"])
        self.assertEqual(cc.check_groups(groups, "2", ["물리학", "화학"]), ["사회 탐구"])

    def test_course_info_and_checks(self):
        d = json.loads(json.dumps(SETUP))
        d["courses"] = {"2": [{"subject": "물리학", "credit": "4", "semester": "1", "label": "물리학(일반)", "area": "과학", "family": "과학",
                               "core": False, "requires": [{"name": "통합과학", "options": [], "prior": "elective"}], "fill": "#fff", "name": "몰래"},
                              {"subject": "경제", "credit": 3.5, "semester": "0"}]}
        d["groups"][0]["checks"] = {"v": 1, "grade": "2", "semesters": {"1": {"label": "2-1", "designated": 20, "target": 29}}}
        s = cc.clean_setup(d)
        self.assertEqual(s["courses"]["2"][0], {"subject": "물리학", "credit": 4, "semester": "1", "label": "물리학(일반)", "area": "과학",
                                                "family": "과학", "core": False, "requires": [{"name": "통합과학", "options": [], "prior": "elective"}]})
        self.assertEqual(s["courses"]["2"][1]["credit"], 3.5)
        self.assertEqual(s["groups"][0]["checks"]["v"], 1)
        for mut in (lambda x: x["courses"]["2"].append({"subject": "없는과목"}),
                    lambda x: x["courses"]["2"][0].update(credit="많이"),
                    lambda x: x["courses"]["2"][0].update(semester="3"),
                    lambda x: x["groups"][0].update(checks={"big": "가" * 9000})):
            bad = json.loads(json.dumps(d))
            mut(bad)
            with self.assertRaises(EvalCloudError):
                cc.clean_setup(bad)

    def test_codes(self):
        codes = cc.new_codes(300)
        self.assertEqual(len(set(codes)), 300)
        self.assertTrue(all(cc.CODE_RE.fullmatch(c) for c in codes))


class CloudTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.fake = FakeFirebase()
        self.env.config.values.update(self.fake.config_values())
        self.env.config.values["pass_page_url"] = "https://example.test/teacher-desk/"
        self.ec = ec.EvalCloud(self.env.db, self.env.config)
        self.ec.sign_in("t@school.kr", "pw-123456", create=True)
        self.cc = cc.CourseCloud(self.ec, self.env.config)

    def tearDown(self):
        self.fake.close()
        self.env.close()

    def seat(self, cid, code):
        return ec.dec_fields(self.fake.docs[f"courses/{cid}/seats/{code}"])

    def student(self, cid, code, sel, uid="anon1", at=None):
        """학생 페이지가 규칙 안에서 쓰는 모양을 흉내(prev = 옛 sel, n+1, by=student, 서버 시각)."""
        key = f"courses/{cid}/seats/{code}"
        old = ec.dec_fields(self.fake.docs[key])
        new = {**old, "uid": uid, "sel": sel, "prev": old["sel"], "n": old["n"] + 1, "by": "student",
               "updatedAt": Ts(at or cc.now_ms()), "submittedAt": Ts(old["submittedAt"] or at or cc.now_ms())}
        self.fake.docs[key] = {k: ec.enc(v) for k, v in new.items()}

    def test_create_uploads_no_names_and_keeps_pc_record(self):
        r = self.cc.create(SETUP, "open")
        cid = r["id"]
        self.assertEqual(len(r["codes"]), 3)
        self.assertTrue(r["codes"][0]["url"].startswith("https://example.test/teacher-desk/course/#p=td-eval-test&k=KEY&e=" + cid + "&c="))
        for k, v in self.fake.docs.items():
            if "/seats/" in k:
                self.assertFalse({"name", "studentId", "student_id"} & set(v))   # 자리에 이름·학번 칸 없음
        meta = ec.dec_fields(self.fake.docs[f"courses/{cid}"])
        self.assertEqual((meta["status"], meta["round"], meta["subjects"]["2"][0]), ("open", 1, "물리학"))
        s = self.seat(cid, r["codes"][0]["code"])
        self.assertEqual((s["uid"], s["sel"], s["n"], s["canChange"]), ("", [], 0, True))
        self.assertEqual(set(s), {"grade", "classroom", "number", "uid", "sel", "prev", "n", "by", "keep", "canChange", "updatedAt", "submittedAt"})
        f = Path(self.env.config.data_dir) / "course-results" / f"{cid}.json"
        self.assertTrue(f.is_file())
        self.assertEqual(self.cc.list_courses()[0]["seats"], 3)

    def test_pull_reads_only_changed_seats_and_flags_groups(self):
        r = self.cc.create(SETUP, "open")
        cid, codes = r["id"], [c["code"] for c in r["codes"]]
        key = f"courses/{cid}/seats/{codes[2]}"
        self.fake.docs[key] = {**self.fake.docs[key], "updatedAt": ec.enc(Ts(cc.now_ms() - 60_000))}   # 오래 안 바뀐 자리
        first = self.cc.pull(cid)
        self.assertEqual(first["read"], 3)
        self.student(cid, codes[0], ["물리학", "화학", "경제"], at=cc.now_ms() + 60_000)
        self.student(cid, codes[1], ["물리학", "경제"], at=cc.now_ms() + 60_000)
        p = self.cc.pull(cid)
        self.assertEqual((p["read"], p["changed"], p["submitted"], p["entered"]), (2, 2, 2, 2))   # 바뀐 두 자리만 읽음
        rows = {x["code"]: x for x in self.cc.results(cid)["rows"]}
        self.assertEqual(rows[codes[0]]["check"], [])
        self.assertEqual(rows[codes[1]]["check"], ["과학 탐구"])
        self.assertEqual(rows[codes[2]]["submitted"], False)
        self.assertNotIn("name", rows[codes[0]])

    def test_teacher_select_release_reissue(self):
        r = self.cc.create(SETUP, "open")
        cid, code = r["id"], r["codes"][0]["code"]
        self.student(cid, code, ["물리학", "경제"])
        self.cc.teacher_select(cid, code, ["물리학", "화학", "경제"])
        s = self.seat(cid, code)
        self.assertEqual((s["by"], s["n"], s["prev"], s["sel"]), ("teacher", 2, ["물리학", "경제"], ["물리학", "화학", "경제"]))
        with self.assertRaises(EvalCloudError):
            self.cc.teacher_select(cid, code, ["물리학", "없는과목"])
        self.cc.release(cid, code)
        self.assertEqual(self.seat(cid, code)["uid"], "")
        new = self.cc.reissue(cid, code)
        self.assertNotIn(f"courses/{cid}/seats/{code}", self.fake.docs)
        s = self.seat(cid, new["code"])
        self.assertEqual((s["sel"], s["n"], s["by"], s["uid"]), (["물리학", "화학", "경제"], 2, "teacher", ""))
        self.assertTrue(new["url"].endswith("&c=" + new["code"]))
        with self.assertRaises(EvalCloudError):
            self.cc.release(cid, code)          # 옛 코드는 없음

    def test_next_round_locks_kept_courses(self):
        r = self.cc.create(SETUP, "open")
        cid, codes = r["id"], [c["code"] for c in r["codes"]]
        self.student(cid, codes[0], ["물리학", "화학", "경제"])
        self.student(cid, codes[1], ["생명과학", "지구과학", "경제"])
        n = self.cc.next_round(cid, ["화학"])
        nid = n["id"]
        self.assertEqual(n["round"], 2)
        self.assertEqual([c["number"] for c in n["codes"]], [1, 7])   # 화학 고른 학생·안 낸 학생만 다시 고름(쪽지 인쇄)
        meta = ec.dec_fields(self.fake.docs[f"courses/{nid}"])
        self.assertNotIn("화학", meta["subjects"]["2"])
        self.assertEqual(meta["groups"][0]["courses"], ["물리학", "생명과학", "지구과학"])
        seats = {(s["classroom"], s["number"]): s for s in (ec.dec_fields(v) for k, v in self.fake.docs.items() if k.startswith(f"courses/{nid}/seats/"))}
        self.assertEqual((seats[(1, 1)]["keep"], seats[(1, 1)]["sel"], seats[(1, 1)]["canChange"]), (["물리학", "경제"], ["물리학", "경제"], True))
        self.assertEqual(seats[(1, 2)]["canChange"], False)
        self.assertEqual(self.cc.summary(nid)["prev_id"], cid)
        self.assertTrue(seats[(1, 2)]["submittedAt"])           # 그대로인 학생은 낸 것으로 남음
        self.cc.pull(nid, full=True)
        rows = {(r["classroom"], r["number"]): r for r in self.cc.results(nid)["rows"]}
        self.assertEqual((rows[(1, 2)]["submitted"], rows[(1, 2)]["sel"]), (True, ["생명과학", "지구과학", "경제"]))
        a = self.cc.next_round(cid, ["화학"], mode="all")
        self.assertEqual(len(a["codes"]), 3)                    # 전체 다시 고르기: 모두 코드
        aseats = [ec.dec_fields(v) for k, v in self.fake.docs.items() if k.startswith(f"courses/{a['id']}/seats/")]
        self.assertTrue(all(x["keep"] == [] for x in aseats))
        with self.assertRaises(EvalCloudError):
            self.cc.next_round(cid, ["화학"], mode="몰라")

    def test_next_round_ignores_other_grade_and_already_removed(self):
        """두 학년을 함께 받거나 3차를 만들 때: 목록에 없는 폐강은 빼고 만듦. 같은 이름은 폐강한 학년에서만 뺌(12-24 점검 133)."""
        setup = json.loads(json.dumps(SETUP))
        setup["title"] = "2027 선택과목 1차 신청"
        setup["subjects"]["3"] = ["화학", "기하", "경제수학"]
        setup["seats"].append({"grade": 3, "classroom": 1, "number": 1})
        r = self.cc.create(setup, "open")
        cid, codes = r["id"], [c["code"] for c in r["codes"]]
        self.student(cid, codes[0], ["물리학", "화학", "경제"])
        self.student(cid, codes[1], ["생명과학", "지구과학", "경제"])
        self.student(cid, codes[2], ["생명과학", "지구과학", "경제"])
        self.student(cid, codes[3], ["화학", "기하"])
        n = self.cc.next_round(cid, {"2": ["화학", "사회와 문화"], "3": ["없는과목"]})
        self.assertEqual([(c["grade"], c["number"]) for c in n["codes"]], [("2", 1)])          # 3학년 화학은 그대로
        self.assertEqual((n["title"], n["round"], n["cancelled"]), ("2027 선택과목 2차 신청", 2, ["화학"]))
        self.assertIn("화학", n["subjects"]["3"])
        self.assertNotIn("화학", n["subjects"]["2"])
        third = self.cc.next_round(n["id"], {"2": ["화학", "경제"]})                            # 화학은 2차에 이미 없음
        self.assertEqual((third["title"], third["round"], third["cancelled"]), ("2027 선택과목 3차 신청", 3, ["경제"]))
        before = len(self.fake.docs)
        for none in ({"2": ["화학"]}, {}, [], {"3": ["화학", "기하", "경제수학"]}):
            with self.assertRaises(EvalCloudError):
                self.cc.next_round(third["id"], none)
        self.assertEqual(len(self.fake.docs), before)                                         # 못 만들면 아무것도 안 올림

    def test_next_title(self):
        for title, rnd, want in (("2027 2학년 선택과목", 2, "2027 2학년 선택과목 2차"), ("제1차 수강신청", 2, "제2차 수강신청"),
                                 ("수강신청 (1 차)", 2, "수강신청 (2 차)"), ("수강신청 1차", 3, "수강신청 3차"), ("11차시 특강 1차", 2, "11차시 특강 2차"),
                                 ("1차 조사 뒤 2차 신청", 3, "1차 조사 뒤 3차 신청"), ("가" * 79, 2, "가" * 79)):
            self.assertEqual(cc.next_title(title, rnd), want)

    def test_delete_saves_results_first(self):
        r = self.cc.create(SETUP, "open")
        cid, code = r["id"], r["codes"][0]["code"]
        self.student(cid, code, ["물리학", "화학", "경제"])
        out = self.cc.delete_cloud(cid)
        self.assertEqual(out["deleted"], 4)
        self.assertEqual([k for k in self.fake.docs if k.startswith(f"courses/{cid}")], [])
        rec = json.loads((Path(self.env.config.data_dir) / "course-results" / f"{cid}.json").read_text(encoding="utf-8"))
        self.assertEqual(rec["seats"][code]["sel"], ["물리학", "화학", "경제"])     # 결과 원본은 PC 에 남음
        self.assertTrue(rec["deleted"])
        self.assertEqual(self.cc.results(cid)["rows"][0]["sel"], ["물리학", "화학", "경제"])

    def test_web_page_instead_of_results_does_not_delete(self):
        """12-28 점검: 200 인데 웹 쪽이 오면 '고른 학생 없음'으로 읽고 지울 수 있었음."""
        cid = self.cc.create(SETUP, "open")["id"]
        before = dict(self.fake.docs)
        for end in (":runQuery", "/seats", ":commit"):
            self.fake.strange = lambda path, end=end: path.endswith(end)
            with self.assertRaisesRegex(EvalCloudError, "엉뚱한 답"):
                self.cc.delete_cloud(cid)
            self.assertFalse(self.cc._load(cid)["deleted"])
        self.assertEqual(self.fake.docs, before)

    def test_delete_stops_when_pull_fails(self):
        cid = self.cc.create(SETUP, "open")["id"]
        self.fake.fail = "500"
        with self.assertRaises(EvalCloudError):
            self.cc.delete_cloud(cid)
        self.fake.fail = None
        self.assertIn(f"courses/{cid}", self.fake.docs)    # 받지 못했으면 지우지 않음

    def test_purge_30_days_after_deadline(self):
        old = self.cc.create(SETUP, "open")["id"]
        new = self.cc.create(SETUP, "open")["id"]
        rec = self.cc._load(old)
        rec["closes_at"] = cc.now_ms() - 31 * 86400_000
        self.cc._save(rec)
        self.assertEqual(self.cc.purge_old(), 1)
        self.assertNotIn(f"courses/{old}", self.fake.docs)
        self.assertIn(f"courses/{new}", self.fake.docs)

    def test_daily_purge_also_runs_for_courses(self):
        from desk import studentai
        ans = studentai.Answerer(self.env.db, self.env.config, self.ec)
        ans.course = self.cc
        cid = self.cc.create(SETUP, "open")["id"]
        rec = self.cc._load(cid)
        rec["closes_at"] = cc.now_ms() - 31 * 86400_000
        self.cc._save(rec)
        self.assertEqual(ans.purge_daily(now=10**10), 1)
        self.assertNotIn(f"courses/{cid}", self.fake.docs)
        with mock.patch.object(self.cc, "purge_old", side_effect=EvalCloudError("끊김", "offline")):
            self.assertEqual(ans.purge_daily(now=10**10 + 86400), 0)    # 수강신청 쪽이 실패해도 평가 쪽은 그대로

    def test_rules_ok(self):
        self.assertTrue(self.cc.rules_ok())                  # _rules/c2 없음 = 새 규칙(읽기는 허락됨)
        with mock.patch.object(self.ec, "get", side_effect=EvalCloudError("막힘", "denied")):
            self.assertFalse(self.cc.rules_ok())

    def test_open_close(self):
        cid = self.cc.create(SETUP)["id"]
        self.assertEqual(self.cc.summary(cid)["status"], "draft")
        self.assertEqual(self.cc.set_status(cid, "open", 3)["status"], "open")
        self.assertEqual(ec.dec_fields(self.fake.docs[f"courses/{cid}"])["status"], "open")
        self.assertEqual(self.cc.set_status(cid, "closed")["status"], "closed")
        with self.assertRaises(EvalCloudError):
            self.cc._load("../../etc")


class ApiTests(test_server.ServerTests):
    def test_course_api(self):
        fake = FakeFirebase()
        try:
            self.env.config.values.update(fake.config_values())
            st, r = self.req("GET", "/api/coursecloud")
            self.assertEqual((st, r["connected"], r["courses"]), (200, False, []))
            self.assertEqual(self.req("POST", "/api/coursecloud", {"action": "create", "setup": SETUP})[0], 400)   # 연결 먼저
            self.req("POST", "/api/evalcloud", {"action": "create", "email": "a@b.kr", "password": "pw-123456"})
            self.assertEqual(self.req("GET", "/api/coursecloud")[1]["rules_ok"], True)
            st, r = self.req("POST", "/api/coursecloud", {"action": "create", "setup": SETUP, "status": "open"})
            self.assertEqual((st, len(r["codes"])), (200, 3))
            cid = r["id"]
            bad = json.loads(json.dumps(SETUP))
            bad["seats"][0]["name"] = "이하늘"
            st, r = self.req("POST", "/api/coursecloud", {"action": "create", "setup": bad})
            self.assertEqual(st, 400)
            self.assertNotIn("이하늘", json.dumps(fake.docs, ensure_ascii=False))
            self.assertEqual(self.req("POST", "/api/coursecloud", {"action": "pull", "id": cid})[0], 200)
            self.assertEqual(len(self.req("POST", "/api/coursecloud", {"action": "results", "id": cid})[1]["rows"]), 3)
            self.assertEqual(self.req("POST", "/api/coursecloud", {"action": "close", "id": cid})[1]["status"], "closed")
            self.assertEqual(self.req("POST", "/api/coursecloud", {"action": "delete", "id": cid})[0], 200)
            self.assertEqual(self.req("POST", "/api/coursecloud", {"action": "bogus", "id": cid})[0], 400)
            self.assertEqual(self.req("GET", "/api/coursecloud", token=False)[0], 401)
        finally:
            fake.close()


if __name__ == "__main__":
    unittest.main()
