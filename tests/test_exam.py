"""0.6.121 수행평가 채점 앱(EvalAI) 내장: 가져오기 도구 · 두 번째 문(포트+1) · 데스크 문의 막기."""

import hashlib
import http.client
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

from desk import examgate
from tools import sync_exam

FAKE = ('<!doctype html><html><head><meta charset="utf-8"><meta name="evalai-ver" content="9.1">\n'
        '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; connect-src https://api.anthropic.com">\n'
        '<title>가짜 채점 앱</title></head><body>채점</body></html>')


def fake_repo(root, html=FAKE, ver="9.1", sha=None):
    app = Path(root) / "app"
    app.mkdir(parents=True)
    (app / "index.html").write_text(html, encoding="utf-8", newline="\n")
    digest = sha or hashlib.sha256(html.encode("utf-8")).hexdigest()
    (app / "version.json").write_text(json.dumps({"app": ver, "sha256": digest}), encoding="utf-8")
    return Path(root)


class SyncTests(unittest.TestCase):
    def test_copies_and_removes_app_csp(self):
        with tempfile.TemporaryDirectory() as t:
            src, dest = fake_repo(Path(t) / "src"), Path(t) / "out"
            info = sync_exam.sync(src, dest)
            out = (dest / "index.html").read_text(encoding="utf-8")
            self.assertNotIn("Content-Security-Policy", out)
            self.assertNotIn("api.anthropic.com", out)
            self.assertIn("가짜 채점 앱", out)
            self.assertEqual(info["evalai"], "9.1")
            self.assertEqual(json.loads((dest / "version.json").read_text(encoding="utf-8"))["evalai"], "9.1")

    def test_stops_when_fingerprint_differs(self):
        with tempfile.TemporaryDirectory() as t:
            src = fake_repo(Path(t) / "src", sha="0" * 64)
            with self.assertRaises(sync_exam.SyncError):
                sync_exam.sync(src, Path(t) / "out")
            self.assertFalse((Path(t) / "out").exists())

    def test_stops_when_patch_place_missing(self):
        html = FAKE.replace('<meta http-equiv="Content-Security-Policy"', '<meta name="x"')
        with tempfile.TemporaryDirectory() as t:
            with self.assertRaises(sync_exam.SyncError):
                sync_exam.sync(fake_repo(Path(t) / "src", html=html), Path(t) / "out")

    def test_shipped_copy_matches_its_version_file(self):
        root = Path(__file__).resolve().parents[1] / "web" / "exam"
        body = (root / "index.html").read_bytes()
        info = json.loads((root / "version.json").read_text(encoding="utf-8"))
        self.assertEqual(hashlib.sha256(body).hexdigest(), info["sha256"])
        self.assertNotIn(b'http-equiv="Content-Security-Policy"', body)


class GateTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        for _ in range(20):   # 붙어 있는 빈 포트 두 개(데스크, 데스크+1) 찾기
            probe = ThreadingHTTPServer(("127.0.0.1", 0), None)
            desk = probe.server_address[1]
            probe.server_close()
            try:
                cls.httpd = ThreadingHTTPServer(("127.0.0.1", desk + 1), examgate.make_handler(desk))
                break
            except OSError:
                continue
        cls.desk, cls.port = desk, desk + 1
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def get(self, path, host=None, method="GET"):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request(method, path, headers={"Host": host or f"127.0.0.1:{self.port}"})
        r = c.getresponse()
        body = r.read()
        c.close()
        return r, body

    def test_serves_exam_with_narrow_csp(self):
        for p in ("/exam/", "/exam/index.html", "/"):
            r, body = self.get(p)
            self.assertEqual(r.status, 200, p)
            csp = r.getheader("Content-Security-Policy")
            self.assertIn(f"frame-ancestors http://127.0.0.1:{self.desk} http://localhost:{self.desk}", csp)
            self.assertIn("connect-src 'self' data: blob: https://cdn.jsdelivr.net;", csp)
            for outside in ("anthropic", "googleapis", "ntruss", "script.google", "127.0.0.1:*"):
                self.assertNotIn(outside, csp)

    def test_refuses_other_hosts_paths_and_writes(self):
        self.assertEqual(self.get("/exam/", host="evil.example")[0].status, 403)
        self.assertEqual(self.get("/exam/", host=f"127.0.0.1:{self.desk}")[0].status, 403)
        self.assertEqual(self.get("/api/state")[0].status, 404)
        self.assertEqual(self.get("/index.html")[0].status, 404)
        self.assertEqual(self.get("/exam/../desk.py")[0].status, 404)
        self.assertEqual(self.get("/exam/%2e%2e/config.json")[0].status, 404)
        self.assertEqual(self.get("/exam/", method="POST")[0].status, 405)

    def test_desk_csp_allows_only_exam_frame(self):
        from desk.server import desk_csp
        csp = desk_csp(self.desk)
        self.assertIn(f"frame-src 'self' blob: http://127.0.0.1:{self.port} http://localhost:{self.port};", csp)
        self.assertIn("frame-ancestors 'none'", csp)


class DeskDoorTests(unittest.TestCase):
    """데스크 문(같은 주소)으로는 채점 화면을 주지 않음 — version.json 만."""

    def test_main_server_blocks_exam_page(self):
        from tests.test_server import ServerTests
        ServerTests.setUpClass()
        try:
            t = ServerTests("test_state_hides_secrets")
            self.assertEqual(t.req("GET", "/exam/index.html", token=False)[0], 404)
            self.assertEqual(t.req("GET", "/exam/", token=False)[0], 404)
            status, data = t.req("GET", "/exam/version.json", token=False)
            self.assertEqual(status, 200)
            self.assertIn("evalai", data)
        finally:
            ServerTests.tearDownClass()
