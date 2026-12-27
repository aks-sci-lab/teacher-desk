import http.client
import json
import threading
import unittest
from datetime import date, timedelta
from unittest.mock import patch
from urllib.parse import quote

from desk import printing
from desk.server import App, make_handler, parse_roster
from desk.telegram import Bot
from http.server import ThreadingHTTPServer
from tests.test_collect import Env


class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.env = Env()
        bot = Bot(cls.env.db, cls.env.config, cls.env.collector)
        cls.app = App(cls.env.db, cls.env.config, cls.env.collector, bot)
        # 빈 포트를 먼저 잡은 뒤 그 포트로 Host 검사 설정
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), None)
        cls.port = cls.httpd.server_address[1]
        cls.env.config.values["port"] = cls.port
        cls.httpd.RequestHandlerClass = make_handler(cls.app)
        threading.Thread(target=cls.httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.env.close()

    def req(self, method, path, body=None, token=True, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = {"Host": f"127.0.0.1:{self.port}"}
        if token:
            h["X-Desk-Token"] = self.app.token
        if body is not None:
            h["Content-Type"] = "application/json"
        h.update(headers or {})
        c.request(method, path, body=json.dumps(body) if body is not None else None, headers=h)
        r = c.getresponse()
        data = r.read()
        c.close()
        try:
            return r.status, json.loads(data)
        except ValueError:
            return r.status, data

    def test_same_event_is_not_added_twice_and_repeat(self):
        """12-28 점검 A31·A32 (AI 채팅 카드가 보내는 모양)."""
        ev = {"date": "2027-02-22", "time": "15:00", "text": "교과 회의", "same_ok": False}
        first = self.req("POST", "/api/events", ev)[1]
        again = self.req("POST", "/api/events", {**ev, "text": "교과회의"})[1]
        self.assertEqual((again["id"], again["already"]), (first["id"], True))
        self.assertNotIn("already", self.req("POST", "/api/events", {**ev, "time": "16:00"})[1])
        st, many = self.req("POST", "/api/events", {**ev, "repeat": {"days": 7, "until": "2027-03-08"}})
        self.assertEqual((st, len(many["ids"]), many["date"], many["last"], many["skipped"]), (200, 1, "2027-03-08", "2027-03-08", 1))   # 2/22 이미 있음, 3/1 삼일절
        self.assertEqual(self.req("POST", "/api/events", {**ev, "repeat": {"days": 7, "until": "2027-02-01"}})[0], 400)
        self.assertEqual(self.req("POST", "/api/events", {**ev, "repeat": {"days": 1, "until": "2028-02-20"}})[0], 400)

    def test_client_disconnect_during_response_is_quiet(self):
        """답을 쓰는 중 연결이 끊겨도(WinError 10053 등) 오류 기록을 남기지 않는다."""
        import time
        from desk import applog
        with patch.object(applog, "exception") as exc, patch.object(applog, "event") as ev, \
                patch("http.server.BaseHTTPRequestHandler.end_headers", side_effect=ConnectionAbortedError(10053, "abort")):
            try:
                self.req("GET", "/api/state")
            except Exception:
                pass   # 시험용 클라이언트는 답을 못 받아도 됨
            time.sleep(0.3)
        exc.assert_not_called()
        self.assertFalse([c for c in ev.call_args_list if "error" in c.args[2:3]])

    # ---- 보안 ----
    def test_token_host_origin(self):
        self.assertEqual(self.req("GET", "/api/state", token=False)[0], 401)
        self.assertEqual(self.req("GET", "/api/state", headers={"Host": "evil.example"})[0], 403)
        self.assertEqual(self.req("POST", "/api/collect", {}, headers={"Origin": "https://evil.example"})[0], 403)
        self.assertEqual(self.req("GET", "/api/state")[0], 200)

    def test_holidays_api_validates_dates_and_range(self):
        status, result = self.req("GET", "/api/holidays?from=2026-03-01&to=2026-03-02")
        self.assertEqual(status, 200, result)
        self.assertEqual(result, {
            "2026-03-01": "삼일절",
            "2026-03-02": "대체공휴일(삼일절)",
        })
        self.assertEqual(self.req(
            "GET", "/api/holidays?from=2026-01-01&to=2027-02-05",
        )[0], 200)
        self.assertEqual(self.req(
            "GET", "/api/holidays?from=9999-12-31&to=9999-12-31",
        ), (200, {}))
        for path in (
            "/api/holidays?from=2026-02-30&to=2026-03-02",
            "/api/holidays?from=2026-03-02&to=2026-03-01",
            "/api/holidays?from=2026-01-01&to=2027-02-06",
            "/api/holidays?from=2026-03-01",
        ):
            with self.subTest(path=path):
                self.assertEqual(self.req("GET", path)[0], 400)

    def test_static_files_and_traversal(self):
        status, body = self.req("GET", "/", token=False)
        self.assertEqual(status, 200)
        self.assertIn(self.app.token.encode(), body)
        self.assertEqual(self.req("GET", "/js/main.js", token=False)[0], 200)
        self.assertEqual(self.req("GET", "/pass/pass-codec.js", token=False)[0], 200)
        self.assertEqual(self.req("GET", "/../desk.py", token=False)[0], 404)
        self.assertEqual(self.req("GET", "/pass/../teacher-desk/config.json", token=False)[0], 404)
        self.assertEqual(self.req("GET", "/%2e%2e/desk.py", token=False)[0], 404)

    def test_script_type_does_not_follow_windows_registry(self):
        """일부 학교 PC 의 등록부는 .js 를 text/plain 으로 알려 줌 → 그대로 주면 화면 모듈(ES 모듈)이 막혀 빈 화면."""
        import mimetypes

        def ctype(path):
            c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
            c.request("GET", path, headers={"Host": f"127.0.0.1:{self.port}"})
            r = c.getresponse()
            r.read()
            c.close()
            return r.status, r.getheader("Content-Type")

        with patch.object(mimetypes, "guess_type", return_value=("text/plain", None)):   # 그런 PC 흉내
            self.assertEqual(ctype("/js/main.js"), (200, "text/javascript; charset=utf-8"))
            self.assertEqual(ctype("/css/tokens.css"), (200, "text/css; charset=utf-8"))
            self.assertEqual(ctype("/pass/pass-codec.js"), (200, "text/javascript; charset=utf-8"))
            self.assertEqual(ctype("/curriculum/index.html")[1], "text/html; charset=utf-8")
        self.assertEqual(ctype("/js/main.js"), (200, "text/javascript; charset=utf-8"))

    def test_curriculum_static_and_csp(self):
        """0.6.79 교육과정 관리(web/curriculum/) 정적 서빙과 전용 CSP·SAMEORIGIN 헤더 검증."""
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        try:
            # 1) 메인 / 은 여전히 X-Frame-Options DENY, connect-src 에 Supabase 없음, frame-src 'self' 허용
            c.request("GET", "/", headers={"Host": f"127.0.0.1:{self.port}"})
            r = c.getresponse()
            r.read()
            self.assertEqual(r.status, 200)
            self.assertEqual(r.getheader("X-Frame-Options"), "DENY")
            main_csp = r.getheader("Content-Security-Policy") or ""
            self.assertIn("frame-src 'self'", main_csp)
            self.assertIn("frame-ancestors 'none'", main_csp)
            self.assertNotIn("supabase.co", main_csp)

            # 2) /curriculum, /curriculum/, /curriculum/index.html 모두 200 + 전용 CSP(데스크·공식 웹 화면 안에서만, 바깥 주소 없음 — C2-4·C2-5)
            for p in ("/curriculum", "/curriculum/", "/curriculum/index.html"):
                c.request("GET", p, headers={"Host": f"127.0.0.1:{self.port}"})
                r = c.getresponse()
                body = r.read()
                self.assertEqual(r.status, 200, p)
                self.assertIn(b"desk-course.js", body)
                self.assertNotIn(b"supabase-client.js", body)
                self.assertIsNone(r.getheader("X-Frame-Options"))   # C2-5: 끼울 곳은 frame-ancestors 로만
                csp = r.getheader("Content-Security-Policy") or ""
                self.assertIn("script-src 'self'", csp)
                self.assertIn("frame-ancestors 'self' https://ssaem-easy.web.app;", csp)
                self.assertIn("connect-src 'self';", csp)
                self.assertNotIn("supabase", csp)

            # 3) 정적 스크립트·버전 파일 응답 및 경로 탈출 차단
            for p in ("/curriculum/app.js", "/curriculum/desk-course.js", "/curriculum/version.json"):
                c.request("GET", p, headers={"Host": f"127.0.0.1:{self.port}"})
                r = c.getresponse()
                r.read()
                self.assertEqual(r.status, 200, p)
            c.request("GET", "/curriculum/../../desk.py", headers={"Host": f"127.0.0.1:{self.port}"})
            r = c.getresponse()
            r.read()
            self.assertEqual(r.status, 404)
        finally:
            c.close()

    def test_state_hides_secrets(self):
        self.env.config.values["telegram_token"] = "SECRET:123"
        try:
            status, s = self.req("GET", "/api/state")
            self.assertNotIn("SECRET", json.dumps(s))
            self.assertTrue(s["settings"]["telegram_token_set"])
        finally:
            self.env.config.values["telegram_token"] = ""

    # ---- 조퇴증·외출증 ----
    def test_pass_flow(self):
        today = date.today().isoformat()
        st, p1 = self.req("POST", "/api/passes", {"kind": "early", "student_name": "김가온", "student_number": 1,
                                                    "date": today, "time_out": "13:20", "reason": "병원"})
        self.assertEqual(st, 200, p1)
        st, p2 = self.req("POST", "/api/passes", {"kind": "out", "student_name": "나하늘", "date": today,
                                                    "time_out": "12:00", "time_return": "13:00"})
        self.assertEqual(p2["serial"][-2:], str(int(p1["serial"][-2:]) + 1).zfill(2))
        st, p2 = self.req("PATCH", f"/api/passes/{p2['id']}", {"status": "returned"})
        self.assertEqual(p2["status"], "returned")
        self.assertTrue(p2["returned_at"])
        self.assertEqual(self.req("POST", "/api/passes", {"kind": "x", "student_name": "a", "date": today})[0], 400)
        self.assertEqual(self.req("POST", "/api/passes", {"kind": "early", "student_name": "", "date": today})[0], 400)
        self.assertEqual(self.req("POST", "/api/passes", {"kind": "early", "student_name": "a", "date": "2026-02-30"})[0], 400)
        self.assertEqual(self.req("POST", "/api/passes", {"kind": "early", "student_name": "a", "date": today,
                                                           "time_out": "25:00"})[0], 400)
        st, rows = self.req("GET", f"/api/passes?date={today}")
        self.assertGreaterEqual(len(rows), 2)

    def test_absence_flow(self):
        body = {
            "student_name": "김가온", "student_number": 1,
            "start_date": "2026-10-29", "end_date": "2026-10-30",
            "absence_type": "질병", "reason": "감기", "guardian_name": "보호자",
        }
        status, saved = self.req("POST", "/api/absences", body)
        self.assertEqual(status, 200, saved)
        self.assertEqual(saved["serial"], "20261029-01")
        status, rows = self.req("GET", "/api/absences?date=2026-10-30")
        self.assertEqual(status, 200)
        self.assertEqual([r["id"] for r in rows], [saved["id"]])
        status, changed = self.req("PATCH", f"/api/absences/{saved['id']}", {"reason": "독감"})
        self.assertEqual((status, changed["reason"]), (200, "독감"))
        self.assertEqual(self.req("POST", "/api/absences", {
            **body, "start_date": "2026-10-31", "end_date": "2026-10-30",
        })[0], 400)
        self.assertEqual(self.req("POST", "/api/absences", {**body, "absence_type": "잘못된 종류"})[0], 400)
        self.assertEqual(self.req("POST", "/api/absences", {**body, "student_number": True})[0], 400)

    def test_attendance_month_summary_counts_weekdays_and_excludes_cancelled_passes(self):
        month_start = date(2099, 2, 1)
        status, disease = self.req("POST", "/api/absences", {
            "student_name": "통계학생", "student_number": 73,
            "start_date": "2099-01-30", "end_date": "2099-02-02",
            "absence_type": "질병", "reason": "시험 자료",
        })
        self.assertEqual(status, 200, disease)
        saturday = month_start + timedelta(days=(5 - month_start.weekday()) % 7)
        sunday = saturday + timedelta(days=1)
        status, weekend = self.req("POST", "/api/absences", {
            "student_name": "통계학생", "student_number": 73,
            "start_date": saturday.isoformat(), "end_date": sunday.isoformat(),
            "absence_type": "기타", "reason": "시험 자료",
        })
        self.assertEqual(status, 200, weekend)
        status, early = self.req("POST", "/api/passes", {
            "kind": "early", "student_name": "통계학생", "student_number": 73,
            "date": "2099-02-03", "time_out": "13:00",
        })
        self.assertEqual(status, 200, early)
        self.assertEqual(self.req("PATCH", f"/api/passes/{early['id']}", {"status": "cancelled"})[0], 200)
        status, out = self.req("POST", "/api/passes", {
            "kind": "out", "student_name": "통계학생", "student_number": 73,
            "date": "2099-02-04", "time_out": "13:00",
        })
        self.assertEqual(status, 200, out)
        self.assertEqual(self.req("PATCH", f"/api/passes/{out['id']}", {"status": "returned"})[0], 200)

        status, report = self.req("GET", "/api/attendance/month?month=2099-02")
        self.assertEqual(status, 200, report)
        student = next(row for row in report["rows"] if row["student_number"] == 73)
        expected_disease_days = sum(
            (month_start + timedelta(days=offset)).weekday() < 5
            for offset in range(2))
        self.assertEqual(student["absence_forms"], 2)
        self.assertEqual(student["absence_days"], {"질병": expected_disease_days, "출석인정": 0, "기타": 0, "미인정": 0, "미정": 0})
        self.assertEqual(student["total_absence_days"], expected_disease_days)
        self.assertEqual((student["early_count"], student["out_count"]), (0, 1))
        self.assertEqual(report["totals"]["out_count"], 1)
        self.assertEqual(len(student["details"]["absence_days"]), expected_disease_days)
        self.assertEqual(student["details"]["absence_days"][0]["reason"], "시험 자료")
        self.assertEqual(student["details"]["out_count"][0]["date"], "2099-02-04")
        self.assertEqual(student["details"]["early_count"], [])
        self.assertEqual(self.req("GET", "/api/attendance/month?month=2099-02", token=False)[0], 401)
        self.assertEqual(self.req("GET", "/api/attendance/month?month=2026-1")[0], 400)
        self.assertEqual(self.req("GET", "/api/attendance/month?month=0000-01")[0], 400)

    def test_shutdown_requires_authentication_and_stops_server_callback(self):
        from threading import Event
        stopped = Event()
        with patch.object(self.app, "shutdown", stopped.set):
            self.assertEqual(self.req("POST", "/api/shutdown", {}, token=False)[0], 401)
            self.assertFalse(stopped.is_set())
            self.assertEqual(self.req("POST", "/api/shutdown", {})[0], 200)
            self.assertTrue(stopped.wait(1))

    def test_absence_days_and_month_details_use_same_school_calendar(self):
        from desk import schoolcal
        schoolcal.save(self.env.db, 2026, [
            {"date": "2026-05-05", "end_date": None, "text": "어린이날", "kind": "event", "category": "학사"},
        ], "나이스")
        status, saved = self.req("POST", "/api/absences", {
            "student_name": "통계확인", "student_number": 88,
            "start_date": "2026-05-04", "end_date": "2026-05-06",
            "absence_type": "미인정", "reason": "시험 사유",
        })
        self.assertEqual(status, 200, saved)
        self.assertEqual(saved["dates"], ["2026-05-04", "2026-05-06"])
        status, preview = self.req("POST", "/api/absences/preview", {
            "start_date": "2026-05-04", "end_date": "2026-05-06",
        })
        self.assertEqual((status, preview["dates"]), (200, saved["dates"]))
        status, report = self.req("GET", "/api/attendance/month?month=2026-05")
        student = next(row for row in report["rows"] if row["student_number"] == 88)
        self.assertEqual(student["absence_days"]["미인정"], 2)
        self.assertEqual([entry["date"] for entry in student["details"]["absence_days"]], saved["dates"])
        self.assertEqual({entry["reason"] for entry in student["details"]["absence_days"]}, {"시험 사유"})

    def test_telegram_print_queue_is_local_and_acknowledged(self):
        today = date.today().isoformat()
        status, p = self.req("POST", "/api/passes", {
            "kind": "early", "student_name": "김가온", "student_number": 1,
            "date": today, "time_out": "13:20",
        })
        self.assertEqual(status, 200, p)
        printing.enqueue(self.env.db, p["id"])
        status, state = self.req("GET", "/api/state")
        self.assertEqual(status, 200)
        self.assertEqual(state["print_requests"][0]["id"], p["id"])
        self.assertEqual(self.req("POST", f"/api/print-requests/{p['id']}/complete", {})[0], 200)
        self.assertEqual(self.req("GET", "/api/state")[1]["print_requests"], [])

    def test_telegram_print_request_starts_silent_print_only_when_queued(self):
        today = date.today().isoformat()
        status, p = self.req("POST", "/api/passes", {
            "kind": "out", "student_name": "나하늘", "student_number": 2,
            "date": today, "time_out": "12:00", "time_return": "13:00",
        })
        self.assertEqual(status, 200, p)
        self.assertEqual(self.req("POST", f"/api/print-requests/{p['id']}/print", {})[0], 404)
        printing.enqueue(self.env.db, p["id"])
        with patch("desk.server.printing.start_silent_pass", return_value=True) as start_print:
            status, result = self.req("POST", f"/api/print-requests/{p['id']}/print", {})
        self.assertEqual((status, result["started"]), (200, True))
        start_print.assert_called_once_with(self.env.config, p["id"])

    def test_roster(self):
        rows = parse_roster("번호\t이름\n1\t김가온\n2\t나하늘\n\n3  도윤서\n박지민")
        none = {"parent_phone": None, "parent_phone2": None}
        self.assertEqual(rows, [{"number": 1, "name": "김가온", **none}, {"number": 2, "name": "나하늘", **none},
                                {"number": 3, "name": "도윤서", **none}, {"number": 4, "name": "박지민", **none}])
        st, saved = self.req("PUT", "/api/students", {"rows": rows})
        self.assertEqual(len(saved), 4)
        # 학년·반·번호·이름·성별 표: 머리줄이 있든 없든 번호는 번호 칸, '남'·'3반' 은 이름이 아님 (12-28)
        table = "1\t3\t5\t김가온\t남\n1\t3\t6\t이하늘\t여\n총 2명"
        want = [(5, "김가온"), (6, "이하늘")]
        for text in (table, "학년\t반\t번호\t이름\t성별\n" + table, "번호\t성별\t성명\t반\n5\t남\t김가온\t3\n6\t여\t이하늘\t3",
                     "학년 반 번호 이름 성별\n1학년 3반 5번 김가온 남\n1학년 3반 6번 이하늘 여", "이름\t번호\n김가온\t5\n이하늘\t6"):
            with self.subTest(text=text):
                self.assertEqual([(r["number"], r["name"]) for r in parse_roster(text)], want)
        for text, want in (("20301 김가온\n20305 이하늘", [(1, "김가온"), (5, "이하늘")]), ("학번\t이름\n20305\t이하늘", [(5, "이하늘")]),
                           ("2 3 1 김가온 남", [(1, "김가온")]), ("1 남 김가온", [(1, "김가온")]), ("번호 성명 성별\n1 김가온 남", [(1, "김가온")]),
                           ("2 이  솔", [(2, "이 솔")]), ("2\t이  솔\t남", [(2, "이 솔")]), ("3 이 솔 여", [(3, "이 솔")]), ("4 John Smith", [(4, "John Smith")]),
                           # 반과 번호를 붙여 적은 칸, 표 위의 제목 줄, 한 글자 이름이 성별과 같은 학생 (12-28 7차 점검)
                           ("3-05 김가온\n3-07 이하늘", [(5, "김가온"), (7, "이하늘")]), ("반-번호\t이름\n3-05\t김가온", [(5, "김가온")]),
                           ("2-3-05\t김가온\t남", [(5, "김가온")]), ("2학년 3반 명렬표\n번호\t이름\n1\t김가온", [(1, "김가온")]),
                           ("2026학년도 2학년 3반 학생 명단 (25명)\n3 김가온", [(3, "김가온")]), ("5 도 남 남\n6 김명단", [(5, "도 남"), (6, "김명단")]),
                           # 비고가 '…명단'인 학생은 제목 줄이 아니고, 생일은 번호가 아님 (12-28 8차 점검)
                           ("1\t김가온\t\n2\t이하늘\t급식 지원 명단", [(1, "김가온"), (2, "이하늘")]), ("10-03-15 김가온", [(1, "김가온")])):
            with self.subTest(text=text):
                self.assertEqual([(r["number"], r["name"]) for r in parse_roster(text)], want)
        # 학부모 연락처: 붙여넣기에서 읽고, 비워 다시 저장해도 예전 연락처를 이어 받음
        with_phone = parse_roster("1\t김가온\t01012345678\n2\t나하늘\t010-2345-6789\n3\t도윤서\t전화 몰라")
        self.assertEqual([r["parent_phone"] for r in with_phone], ["010-1234-5678", "010-2345-6789", None])
        self.req("PUT", "/api/students", {"rows": with_phone})
        st, again = self.req("PUT", "/api/students", {"rows": rows})
        self.assertEqual([r["parent_phone"] for r in again][:2], ["010-1234-5678", "010-2345-6789"])
        self.assertEqual(self.req("PUT", "/api/students", {"rows": [{"number": 1, "name": "x", "parent_phone": "abc"}]})[0], 400)
        self.assertEqual(self.req("PUT", "/api/students", {"rows": [{"number": "1", "name": "x"}]})[0], 400)

    # ---- 수신함·일정 ----
    def test_state_signals_manually_added_events_so_screens_refresh(self):
        """텔레그램 '일정 추가'(따로 넣은 일정)가 더해지거나 취소되면 화면이 알아채고 새로 고침. 신호는 늘 증가하는 변경 번호라
        가장 큰 번호의 일정을 지우고 다시 넣어 번호가 재사용돼도 이전 값으로 돌아가지 않음. 수집한 자료의 일정은 세지 않음."""
        sig = lambda: self.req("GET", "/api/state")[1]["counts"]["manual_events"]
        seen = [sig()]
        st, ev = self.req("POST", "/api/events", {"date": "2099-01-05", "text": "학년 협의회"})
        self.assertEqual(st, 200)
        seen.append(sig())
        self.assertEqual(self.req("DELETE", f"/api/events/{ev['id']}")[0], 200)
        seen.append(sig())
        st, ev2 = self.req("POST", "/api/events", {"date": "2099-01-05", "text": "학년 협의회"})   # 같은 번호·같은 내용으로 다시
        self.assertEqual(ev2["id"], ev["id"])
        seen.append(sig())
        self.assertEqual(len(set(seen)), 4)                                              # 매번 다른 값 (개수·마지막 번호만으로는 같아짐)
        self.assertEqual(seen, sorted(seen))
        self.req("POST", "/api/items", {"text": "협의록 제출\n2099년 1월 5일(월)까지 제출 바랍니다", "source": "paste"})
        self.assertEqual(sig(), seen[-1])                                                # 항목에 딸린 일정은 세지 않음
        self.req("DELETE", f"/api/events/{ev2['id']}")

    def test_deleting_an_event_also_drops_its_telegram_undo_entry(self):
        """화면에서 지운 번호를 새 일정이 이어받아도 텔레그램의 옛 [방금 등록 취소] 가 그것을 지우지 못하게 목록에서 뺌."""
        st, ev = self.req("POST", "/api/events", {"date": "2099-01-06", "text": "취소 단추 시험"})
        self.assertEqual(st, 200)
        self.env.db.set_meta("telegram_added_events", [{"id": ev["id"], "date": "2099-01-06", "key": "취소 단추 시험"},
                                                       {"id": 424242, "date": "2099-01-07", "key": "다른 일정"}, ev["id"]])
        self.assertEqual(self.req("DELETE", f"/api/events/{ev['id']}")[0], 200)
        self.assertEqual(self.env.db.get_meta("telegram_added_events"), [{"id": 424242, "date": "2099-01-07", "key": "다른 일정"}])
        self.assertEqual(self.req("DELETE", "/api/events/999999")[0], 200)              # 없는 번호를 지워도 오류 없음

    def test_items_events_ics(self):
        st, it = self.req("POST", "/api/items", {"text": "협의록 제출\n2099년 1월 5일(월)까지 제출 바랍니다", "source": "paste"})
        self.assertEqual(st, 200, it)
        self.assertEqual(it["events"][0]["kind"], "deadline")
        self.assertEqual(self.req("POST", "/api/items", {"text": "협의록 제출\n2099년 1월 5일(월)까지 제출 바랍니다"})[0], 409)
        self.assertEqual(self.req("POST", "/api/items", {"text": "x", "source": "evil"})[0], 400)
        ev = it["events"][0]
        st, ev2 = self.req("PATCH", f"/api/events/{ev['id']}", {"done": True, "time": "17:00"})
        self.assertEqual((ev2["done"], ev2["time"]), (1, "17:00"))
        self.assertEqual(self.req("PATCH", f"/api/events/{ev['id']}", {"date": "2099-01-05", "end_date": "2099-01-01"})[0], 400)
        st, ics = self.req("GET", "/api/calendar.ics")
        self.assertEqual(st, 200)
        self.assertIn(b"BEGIN:VCALENDAR", ics)
        st, found = self.req("GET", "/api/search?q=" + quote("협의록"))
        self.assertTrue(found["items"])
        st, item = self.req("GET", f"/api/items/{it['id']}")
        self.assertEqual(item["status"], "read")
        self.assertEqual(self.req("PATCH", f"/api/items/{it['id']}", {"category": "없는분류"})[0], 400)
        self.assertEqual(self.req("DELETE", f"/api/items/{it['id']}")[0], 200)
        self.assertEqual(self.req("GET", f"/api/items/{it['id']}")[0], 404)
        # 항목을 지우면 일정도 함께 지워짐
        self.assertIsNone(self.env.db.one("SELECT id FROM events WHERE id = ?", (ev["id"],)))

    def test_settings_validation(self):
        self.assertEqual(self.req("PUT", "/api/settings", {"collect_times": ["25:00"]})[0], 400)
        st, r = self.req("PUT", "/api/settings", {"collect_times": ["9:00", "15:00", "12:00"], "port": 1})
        self.assertEqual(r["settings"]["collect_times"], ["09:00", "12:00", "15:00"])
        self.assertEqual(r["settings"]["port"], self.port)  # 포트는 화면에서 못 바꿈

    def test_settings_bad_times(self):
        for v in ("아홉시", 9, {"a": 1}):
            st, r = self.req("PUT", "/api/settings", {"collect_times": v})
            self.assertEqual(st, 400, (v, r))

    def test_bad_content_length(self):
        for length in ("-1", "abc"):
            c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
            c.putrequest("POST", "/api/items", skip_host=True)
            c.putheader("Host", f"127.0.0.1:{self.port}")
            c.putheader("X-Desk-Token", self.app.token)
            c.putheader("Content-Length", length)
            c.endheaders()
            self.assertEqual(c.getresponse().status, 400, length)  # 기다리지 않고 바로 거절
            c.close()

    def test_bad_json(self):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request("POST", "/api/items", body=b"{not json", headers={
            "Host": f"127.0.0.1:{self.port}", "X-Desk-Token": self.app.token, "Content-Type": "application/json"})
        self.assertEqual(c.getresponse().status, 400)
        c.close()


if __name__ == "__main__":
    unittest.main()
