"""0.6.124 수행평가 채점 앱 내장: 데스크 사본 · 두 번째 문(포트+1) · 데스크 문의 막기."""

import http.client
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

from desk import examgate

class ShippedCopyTests(unittest.TestCase):
    """2026-12-08: 채점 앱은 데스크에서 직접 고침(가져오기 도구·판 지문 없음)."""

    def test_no_app_csp_and_name_mask_check(self):
        body = (Path(__file__).resolve().parents[1] / "web" / "exam" / "index.html").read_text(encoding="utf-8")
        self.assertNotIn('http-equiv="Content-Security-Policy"', body)   # 보안 규칙은 두 번째 문(examgate)이 보냄
        self.assertNotIn("api.anthropic.com", body.split("</head>")[0])
        # 활동지 양식 저장 전 '가린 모습' 확인(예전 exam_manage #38)
        self.assertIn("가린 모습 보기", body)
        self.assertIn("if(E.masks.length&&!E.ok){E.pv=1;E.ask=1;", body)
        self.assertIn("✓ 이름이 안 보여요 · 저장", body)

    def test_old_sync_files_gone(self):
        root = Path(__file__).resolve().parents[1]
        self.assertFalse((root / "tools" / "sync_exam.py").exists())
        self.assertFalse((root / "web" / "exam" / "version.json").exists())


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
    """데스크 문(같은 주소)으로는 /exam/ 을 하나도 주지 않음."""

    def test_main_server_blocks_exam_page(self):
        from tests.test_server import ServerTests
        ServerTests.setUpClass()
        try:
            t = ServerTests("test_state_hides_secrets")
            self.assertEqual(t.req("GET", "/exam/index.html", token=False)[0], 404)
            self.assertEqual(t.req("GET", "/exam/", token=False)[0], 404)
            self.assertEqual(t.req("GET", "/exam/version.json", token=False)[0], 404)
        finally:
            ServerTests.tearDownClass()
