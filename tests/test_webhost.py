"""웹 게시 H1: 공식 웹 주소 화면만 도우미에 말을 걸 수 있는지 (desk/webhost.py · server.py)."""
import http.client
import json
import threading
import unittest
from http.server import ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from desk import VERSION, examgate, webhost
from desk.server import App, make_handler
from desk.telegram import Bot
from tests.test_collect import Env

WEB = webhost.OFFICIAL_ORIGIN


class WebOriginTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.env = Env()
        bot = Bot(cls.env.db, cls.env.config, cls.env.collector)
        cls.app = App(cls.env.db, cls.env.config, cls.env.collector, bot)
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

    def req(self, method, path, origin=None, token=True, host=None, headers=None, body=None):
        """(상태, 머리글 dict(소문자), 본문)"""
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = {"Host": host or f"127.0.0.1:{self.port}"}
        if origin:
            h["Origin"] = origin
        if token:
            h["X-Desk-Token"] = self.app.token
        if body is not None:
            h["Content-Type"] = "application/json"
        h.update(headers or {})
        c.request(method, path, body=json.dumps(body) if body is not None else None, headers=h)
        r = c.getresponse()
        data = r.read()
        hdrs = {k.lower(): v for k, v in r.getheaders()}
        c.close()
        try:
            data = json.loads(data)
        except ValueError:
            pass
        return r.status, hdrs, data

    def test_official_web_screen_can_use_api_with_token(self):
        st, h, body = self.req("GET", "/api/state", origin=WEB)
        self.assertEqual(st, 200)
        self.assertEqual(h.get("access-control-allow-origin"), WEB)   # 웹 화면이 답을 읽을 수 있음
        self.assertIn("Origin", h.get("vary", ""))
        st, h, _ = self.req("GET", "/api/state", origin=WEB, token=False)
        self.assertEqual(st, 401)                                         # 토큰 없이는 여전히 안 됨
        self.assertEqual(h.get("access-control-allow-origin"), WEB)       # (화면이 '다시 짝 맺기'를 알 수 있게 답은 읽힘)

    def test_other_sites_and_lookalikes_are_refused(self):
        site = webhost.SITE
        for bad in ("https://evil.example", f"http://{site}.web.app", f"https://{site}.web.app.evil.example",
                    f"https://{site}--pr1-abc.web.app", f"https://{site}.firebaseapp.com", "https://aks-sci-lab.github.io", "null"):
            st, h, _ = self.req("GET", "/api/state", origin=bad)
            self.assertEqual(st, 403, bad)
            self.assertNotIn("access-control-allow-origin", h)
            st, _, _ = self.req("OPTIONS", "/api/state", origin=bad,
                                headers={"Access-Control-Request-Method": "POST"})
            self.assertEqual(st, 403, bad)

    def test_host_check_stays_even_for_official_origin(self):
        st, _, _ = self.req("GET", "/api/state", origin=WEB, host="td-desk.example:80")
        self.assertEqual(st, 403)   # 주소 속이기(DNS rebinding) 막기는 그대로

    def test_preflight_for_official_origin_only_on_api(self):
        st, h, _ = self.req("OPTIONS", "/api/settings", origin=WEB, token=False,
                            headers={"Access-Control-Request-Method": "POST",
                                     "Access-Control-Request-Headers": "content-type,x-desk-token,x-desk-client"})
        self.assertEqual(st, 204)
        self.assertEqual(h["access-control-allow-origin"], WEB)
        for name in ("x-desk-token", "x-desk-client", "x-desk-active", "x-desk-meta", "content-type"):
            self.assertIn(name, h["access-control-allow-headers"])
        self.assertIn("POST", h["access-control-allow-methods"])
        # 화면 파일·확장 프로그램 주소는 웹 화면에 열어 주지 않음
        self.assertEqual(self.req("OPTIONS", "/capture", origin=WEB, token=False,
                                  headers={"Access-Control-Request-Method": "POST"})[0], 403)
        self.assertEqual(self.req("GET", "/capture/ping", origin=WEB, token=False)[0], 403)
        st, h, _ = self.req("GET", "/", origin=WEB, token=False)
        self.assertEqual(st, 403)                                         # 토큰이 든 화면 HTML 은 웹 주소로 안 줌

    def test_files_from_api_carry_cors_only_for_web_screen(self):
        st, h, _ = self.req("GET", "/api/calendar.ics", origin=WEB)
        self.assertEqual(st, 200)
        self.assertEqual(h.get("access-control-allow-origin"), WEB)
        st, h, _ = self.req("GET", "/api/calendar.ics")                            # PC 화면(같은 주소)에는 필요 없음
        self.assertEqual(st, 200)
        self.assertNotIn("access-control-allow-origin", h)
        st, h, _ = self.req("GET", "/css/tokens.css", token=False)
        self.assertNotIn("access-control-allow-origin", h)

    def test_hello_needs_no_token_and_tells_only_version(self):
        st, h, body = self.req("GET", "/api/hello", origin=WEB, token=False)
        self.assertEqual(st, 200)
        self.assertEqual(h.get("access-control-allow-origin"), WEB)
        self.assertEqual(body, {"app": "teacher-desk", "version": VERSION, "api": webhost.API_LEVEL,
                                "port": self.port, "web": WEB, "path": f"/v/{VERSION}/"})
        self.assertEqual(self.req("GET", "/api/hello", origin="https://evil.example", token=False)[0], 403)
        self.assertEqual(self.req("POST", "/api/hello", origin=WEB, token=False, body={})[0], 401)  # 인사는 읽기만

    def test_open_sends_token_only_to_official_address(self):
        st, h, _ = self.req("GET", "/open", token=False)
        self.assertEqual(st, 303)
        loc = urlparse(h["location"])
        self.assertEqual(f"{loc.scheme}://{loc.netloc}", WEB)
        self.assertEqual(loc.path, f"/v/{VERSION}/")                     # H3: 늘 이 도우미와 같은 판 화면으로
        self.assertEqual(loc.query, "")                                   # 토큰은 '#' 뒤에만 (웹 서버로 안 감)
        frag = parse_qs(loc.fragment)
        self.assertEqual(frag["desk-token"], [self.app.token])
        self.assertEqual(frag["desk-port"], [str(self.port)])
        self.assertNotIn("desk-home", frag)                              # 손으로 연 /open 은 '업무 데스크 창' 표시 없음
        self.assertEqual(h.get("cache-control"), "no-store")
        # H4: 업무 데스크가 스스로 연 창(/open?home=1)이면 '#' 뒤에 표시를 더함 (교육과정·채점 자료가 있는 브라우저)
        st, h, _ = self.req("GET", "/open?home=1", token=False)
        frag = parse_qs(urlparse(h["location"]).fragment)
        self.assertEqual((frag["desk-home"], frag["desk-token"]), (["1"], [self.app.token]))
        st, h, _ = self.req("GET", "/open?home=yes", token=False)
        self.assertNotIn("desk-home", parse_qs(urlparse(h["location"]).fragment))
        self.assertEqual(h.get("referrer-policy"), "no-referrer")
        # 돌아갈 경로는 공식 주소 안에서만, 다른 판 화면에서 왔어도 이 도우미의 판으로
        here = f"{WEB}/v/{VERSION}"
        st, h, _ = self.req("GET", "/open?next=/v/0.6.1/", token=False)
        self.assertTrue(h["location"].startswith(here + "/#"))
        st, h, _ = self.req("GET", "/open?next=/v/0.6.1/neis-practice.html", token=False)
        self.assertTrue(h["location"].startswith(here + "/neis-practice.html#"))
        st, h, _ = self.req("GET", "/open?next=/v/0.6.1", token=False)
        self.assertTrue(h["location"].startswith(here + "/#"))
        for bad in ("//evil.example/", "https://evil.example/", "@evil.example", "/../x", "/a b", "javascript:alert(1)"):
            st, h, _ = self.req("GET", "/open?next=" + bad.replace(" ", "%20"), token=False)
            self.assertTrue(h["location"].startswith(here + "/#"), bad)
        # 다른 사이트가 자료로 부르거나 주소를 속이면 거절
        self.assertEqual(self.req("GET", "/open", origin="https://evil.example", token=False)[0], 403)
        self.assertEqual(self.req("GET", "/open", host="evil.example", token=False)[0], 403)


class WebhostUnitTests(unittest.TestCase):
    def test_hosted_path_is_always_this_version(self):
        self.assertEqual(webhost.hosted_path(), f"/v/{VERSION}/")
        self.assertEqual(webhost.hosted_path("/v/9.9.9/index.html"), f"/v/{VERSION}/index.html")
        self.assertEqual(webhost.hosted_path("/index.html"), f"/v/{VERSION}/index.html")
        self.assertEqual(webhost.hosted_path("/v/x/"), f"/v/{VERSION}/v/x/")       # 판 번호 모양이 아니면 떼지 않음
        self.assertEqual(webhost.hosted_path(".."), f"/v/{VERSION}/")

    def test_origin_is_fixed_https_and_unique(self):
        self.assertTrue(WEB.startswith("https://"))
        self.assertTrue(WEB.endswith(".web.app"))                           # 다른 페이지와 같이 쓰지 않는 전용 주소
        self.assertNotIn("github.io", WEB)
        self.assertFalse(webhost.is_web_origin(None))
        self.assertFalse(webhost.is_web_origin(WEB + "/"))

    def test_exam_app_can_sit_inside_web_screen(self):
        csp = examgate.exam_csp(8770)
        self.assertIn(f"frame-ancestors http://127.0.0.1:8770 http://localhost:8770 {WEB};", csp)


if __name__ == "__main__":
    unittest.main()
