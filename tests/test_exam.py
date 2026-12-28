"""0.6.124 수행평가 채점 앱 내장: 데스크 사본 · 두 번째 문(포트+1) · 데스크 문의 막기."""

import http.client
import re
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

from desk import examgate

EXAM = Path(__file__).resolve().parents[1] / "web" / "exam"
SCRIPT = re.compile(r'<script src="/exam/js/([0-9a-z-]+\.js)"></script>')


def exam_source():
    """채점 앱 전체 글(틀 + 프로그램 파일을 불러오는 차례대로). M1 에서 한 파일을 나눔."""
    html = (EXAM / "index.html").read_text(encoding="utf-8")
    return html + "".join((EXAM / "js" / n).read_text(encoding="utf-8") for n in SCRIPT.findall(html))


class ShippedCopyTests(unittest.TestCase):
    """2026-12-08: 채점 앱은 데스크에서 직접 고침(가져오기 도구·판 지문 없음)."""

    def test_no_app_csp_and_name_mask_check(self):
        body = exam_source()
        self.assertNotIn('http-equiv="Content-Security-Policy"', body)   # 보안 규칙은 두 번째 문(examgate)이 보냄
        self.assertNotIn("api.anthropic.com", body.split("</head>")[0])
        # 활동지 양식 저장 전 '가린 모습' 확인(예전 exam_manage #38)
        self.assertIn("가린 모습 보기", body)
        self.assertIn("if(E.masks.length&&!E.ok&&!up){E.pv=1;E.ask=1;", body)
        self.assertIn("✓ 이름이 안 보여요 · 저장", body)
        # 학생이 있으면 모두의 가린 모습을 보고 확인(23-mask-pages.js)
        self.assertIn("🙈 이름이 다 가려졌나요?", body)

    def test_split_files_load_in_order_like_one_script(self):
        """M1: 원래 스크립트 자리에 평범한 <script src>(defer·async·module 없이)를 차례로 → 한 스크립트일 때와 같은 차례로 돎."""
        html = (EXAM / "index.html").read_text(encoding="utf-8")
        names = SCRIPT.findall(html)
        self.assertEqual(names, sorted(p.name for p in (EXAM / "js").glob("*.js")))   # 빠진 파일·남는 파일 없음, 번호 차례
        self.assertGreaterEqual(len(names), 10)
        self.assertNotRegex(html, r"<script[^>]*(defer|async|type=\"module\")")
        self.assertNotIn("<script>", html)                    # 인라인 스크립트가 남지 않음
        self.assertNotIn("<style>", html.split("</head>")[0])
        self.assertIn('<link rel="stylesheet" href="/exam/css/app-1.css">\n<link rel="stylesheet" href="/exam/css/app-2.css">', html)
        # 켜는 코드(마지막 파일)는 body 끝, 모든 dialog 마크업 뒤
        self.assertLess(html.rfind("</dialog>"), html.find('<script src="/exam/js/'))
        for f in list((EXAM / "js").glob("*.js")) + list((EXAM / "css").glob("*.css")) + [EXAM / "index.html"]:
            self.assertLessEqual(len(f.read_text(encoding="utf-8").splitlines()), 600, f.name)   # AGENTS: 600줄 넘으면 나눔

    def test_old_sync_files_gone(self):
        root = Path(__file__).resolve().parents[1]
        self.assertFalse((root / "tools" / "sync_exam.py").exists())
        self.assertFalse((root / "web" / "exam" / "version.json").exists())

    def test_m2_one_ai_from_desk(self):
        """M2: 채점 앱의 AI 는 업무 데스크 설정 하나. 따로 업데이트·CLI 설치·클로바·주소 칸은 뺌."""
        src = exam_source()
        for gone in ("function cxSplit(", "id=\"cvd\"", "upubadge", "evalai-ver", "localhost:8787",
                     "function clovaOcr", "UPU={", "ocrEng"):
            self.assertFalse(gone in src, gone)
        self.assertIn('id="deskAiNow"', src)
        self.assertIn("function deskAiOpen()", src)
        self.assertIn("td-exam-open-ai-settings", src)
        self.assertIn('<div id="deskKeep" hidden>', src)   # 예전 칸은 숨겨 두고 값만 씀(코드가 그 칸을 읽음)
        root = Path(__file__).resolve().parents[1]
        view = (root / "web" / "js" / "views" / "exam.js").read_text(encoding="utf-8")
        self.assertIn("e.origin !== examOrigin()", view)   # 채점 주소에서 온 알림만
        self.assertIn("openSettings('ai')", view)
        # 채점이 도는 동안 다른 메뉴로 가도 화면을 지우지 않게 알림(12-28)
        self.assertIn("{type:'td-exam-busy',busy:on,ask}", src)
        self.assertIn("RUN.begin=function(...a){tell();", src)   # 누르고 곧장 다른 메뉴로 가도 끊기지 않게
        self.assertIn("setBusy(!!e.data.busy, !!e.data.ask)", view)
        self.assertIn("'td-exam-busy'", view)
        self.assertIn("keep: () =>", view)


class NewEvalFormTests(unittest.TestCase):
    """새 평가 창: 빠진 칸은 알림 창을 겹치지 않고 창 안에 적음 (2026-12-28)."""

    def test_missing_fields_shown_inside_the_form(self):
        web = Path(__file__).resolve().parents[1] / "web"
        js = (web / "exam/js/09-home.js").read_text(encoding="utf-8")
        self.assertIn("wsWarn('수행평가 제목을 입력하세요.','wsn')", js)
        self.assertNotIn("appAlert('수행평가 제목을", js)
        html = (web / "exam/index.html").read_text(encoding="utf-8")
        self.assertIn('id="wse" role="alert"', html)
        self.assertIn('rel="icon"', html)
        self.assertIn('rel="icon"', (web / "neis-practice.html").read_text(encoding="utf-8"))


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
        threading.Thread(target=cls.httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()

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

    def test_serves_split_files_with_types(self):
        r, body = self.get("/exam/js/01-core.js")
        self.assertEqual((r.status, r.getheader("Content-Type")), (200, "text/javascript; charset=utf-8"))
        self.assertIn(b"document.querySelector", body)
        self.assertIsNone(r.getheader("Content-Security-Policy"))   # 보안 규칙은 화면(html)에
        r, _ = self.get("/exam/css/app-1.css")
        self.assertEqual((r.status, r.getheader("Content-Type")), (200, "text/css; charset=utf-8"))
        self.assertEqual(self.get("/exam/js/../../../desk/config.py")[0].status, 404)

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
