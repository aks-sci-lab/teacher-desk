"""내 자료 관리 서버 길 시험 (0.6.152, 가짜 학생만): 용량·백업 내려받기·되살리기(파일 그대로)·비밀값 지우기."""
import http.client
import json
import time
from urllib.parse import quote

from tests.test_classroom_api import ApiBase


class MyDataApiTests(ApiBase):
    def call(self, method, path, data=None, raw=False):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
        h = {"Host": f"127.0.0.1:{self.port}", "X-Desk-Token": self.app.token}
        if raw:
            h.update({"Content-Type": "application/octet-stream", "X-Desk-Meta": quote("{}")})
        c.request(method, path, body=data, headers=h)
        r = c.getresponse()
        body = r.read()
        c.close()
        return r.status, body, r.getheader("Content-Disposition")

    def assert_no_tmp(self):
        """받은 파일은 서버가 답을 보낸 바로 뒤에 지우므로(webguard 의 finally) 지워질 때까지 잠깐 기다려 본다."""
        left = lambda: list(self.env.config.data_dir.glob("*.tmp"))
        until = time.monotonic() + 5
        while left() and time.monotonic() < until:
            time.sleep(0.02)
        self.assertEqual(left(), [])

    def test_summary_needs_token_and_counts_students(self):
        st, r = self.req("GET", "/api/mydata")
        self.assertEqual(st, 200)
        self.assertEqual(r["counts"]["학생"], 12)

    def test_backup_download_then_restore_round_trip(self):
        st, data, disp = self.call("GET", "/api/mydata/backup")
        self.assertEqual(st, 200)
        self.assertIn("attachment", disp)
        self.assertIn(".zip", disp)
        self.assertTrue(data.startswith(b"PK"))
        self.env.db.replace_students([{"number": 1, "name": "이하늘"}])
        st, body, _ = self.call("POST", "/api/mydata/restore", data, raw=True)
        self.assertEqual(st, 200, body)
        self.assertEqual(len(self.env.db.query("SELECT 1 FROM students")), 12)
        self.assert_no_tmp()   # 만든 파일·받은 파일이 남지 않음

    def test_restore_rejects_junk(self):
        st, body, _ = self.call("POST", "/api/mydata/restore", b"not a database", raw=True)
        self.assertEqual(st, 400)
        self.assert_no_tmp()
        self.assertEqual(len(self.env.db.query("SELECT 1 FROM students")), 12)

    def test_clear_secrets(self):
        self.env.config.set_value("telegram_token", "TEST:TOKEN")
        st, r = self.req("POST", "/api/mydata/clear-secrets", {})
        self.assertEqual(st, 200)
        self.assertEqual(r["cleared"], ["telegram_token"])
        self.assertEqual(self.env.config["telegram_token"], "")
        self.assertEqual(self.req("POST", "/api/mydata/clear-secrets", {"keys": "x"})[0], 400)

    def test_clean_year_and_restore_saved(self):
        with self.env.db.lock, self.env.db.conn:
            self.env.db.conn.execute("INSERT INTO passes (serial, kind, student_name, date, created_at) "
                                     "VALUES ('1', 'early', '김가온', '2020-05-01', 'x')")
        st, r = self.req("GET", "/api/mydata")
        self.assertIn(2020, [y["year"] for y in r["years"]])
        self.assertIn("folder", r)
        st, r = self.req("POST", "/api/mydata/clean-year", {"year": 2020})
        self.assertEqual(st, 200, r)
        self.assertEqual(r["deleted"], {"조퇴·외출증": 1})
        self.assertEqual(self.req("POST", "/api/mydata/clean-year", {"year": "2020"})[0], 400)
        self.assertEqual(self.req("POST", "/api/mydata/restore-saved", {"name": "../desk.db"})[0], 400)
        st, r2 = self.req("POST", "/api/mydata/restore-saved", {"name": r["kept"]})
        self.assertEqual(st, 200, r2)
        self.assertEqual(len(self.env.db.query("SELECT 1 FROM passes WHERE date = '2020-05-01'")), 1)
