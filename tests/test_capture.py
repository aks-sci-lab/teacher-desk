"""브라우저 단축키로 보낸 화면(/capture) 시험."""
import http.client
import json
import unittest
from datetime import datetime
from unittest import mock
from urllib.parse import urlencode

from desk import capture
from tests import test_server

EXT = "chrome-extension://abcdefghijklmnopabcdefghijklmnop"
PAGE = ("업무 안내\n제목: 2026학년도 학교폭력 예방 교육 실시 안내\n"
        "1. 일시: 2026. 11. 12.(목) 14:00\n2. 제출 기한: 2026. 11. 6.(금)까지 제출\n붙임 1부.  끝.")


class CleanTextTests(unittest.TestCase):
    def test_clean(self):
        raw = "가나다  \r\n\r\n\r\n\r\n라마바\n라마바\n라마바\n \n사아자\x00"
        self.assertEqual(capture.clean_text(raw), "가나다\n\n라마바\n\n사아자")

    def test_boilerplate_and_list_titles(self):
        self.assertEqual(capture.clean_text("접근성모드로 전환을 원하시면 컨트롤 + 스페이스 키를 입력하세요.\n결재 대기"), "결재 대기")
        when = datetime(2026, 11, 2, 9, 10)
        self.assertEqual(capture.list_title("https://klef.use.go.kr/bms/cz/cb/viw/retrieveSanctnWaitDocList.do", when),
                         "결재 대기 문서 목록 (11/02 09:10)")
        self.assertEqual(capture.list_title("https://klef.use.go.kr/bms/cz/cb/dbx/retrieveDocRegistRegstrList.do?x=1", when),
                         "문서등록대장 목록 (11/02 09:10)")
        self.assertEqual(capture.list_title("https://klef.use.go.kr/a/retrieveSomethingList.do", when), "에듀파인 목록 (11/02 09:10)")
        self.assertIsNone(capture.list_title("https://klef.use.go.kr/keris_ui/main.do", when))
        self.assertIsNone(capture.list_title("", when))

    def test_extension_origin(self):
        self.assertTrue(capture.is_extension_origin(EXT))
        self.assertTrue(capture.is_extension_origin("moz-extension://1234-abcd"))
        for bad in (None, "", "https://evil.example", "http://127.0.0.1:8770", "chrome-extension://", "file://"):
            self.assertFalse(capture.is_extension_origin(bad), bad)


class CaptureApiTests(unittest.TestCase):
    setUpClass = classmethod(test_server.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(test_server.ServerTests.tearDownClass.__func__)
    req = test_server.ServerTests.req

    def setUp(self):
        self.env.config.set_value("capture_key", "")

    def raw(self, method, path, body=None, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = {"Host": f"127.0.0.1:{self.port}", "Content-Type": "application/json"}
        h.update(headers or {})
        c.request(method, path, body=json.dumps(body) if body is not None else None, headers=h)
        r = c.getresponse()
        data = r.read()
        hdrs = dict(r.getheaders())
        c.close()
        return r.status, (json.loads(data) if data else None), hdrs

    def enable(self):
        status, body = self.req("POST", "/api/capture", {"action": "enable"})
        self.assertEqual(status, 200)
        self.assertTrue(body["enabled"])
        return body["key"]

    def test_read_only_pc_does_not_accept_captures(self):   # 0.5.96: 다른 PC 가 쓰는 중이면 받아도 버려지므로 받지 않음
        from desk import cloudsync
        key = self.enable()
        h = {"Origin": EXT, "X-Desk-Capture-Key": key}
        cloudsync._paused.set()
        try:
            status, body, _ = self.raw("POST", "/capture", {"text": PAGE}, h)
            self.assertEqual(status, 423)
            self.assertIn("다른 PC 에서 사용 중", body["error"])
            status, body, _ = self.raw("GET", "/capture/ping", headers=h)
            self.assertEqual((status, body["read_only"]), (200, True))   # 확장 프로그램 연결 확인은 됨
        finally:
            cloudsync._paused.clear()
        self.assertFalse(self.raw("GET", "/capture/ping", headers=h)[1]["read_only"])   # 풀리면 다시 받음

    def test_off_by_default_rejects_everything(self):
        status, body, _ = self.raw("POST", "/capture", {"text": PAGE}, {"Origin": EXT, "X-Desk-Capture-Key": "x"})
        self.assertEqual(status, 403)
        self.assertIn("연결", body["error"])
        self.assertEqual(self.raw("GET", "/capture/ping", headers={"Origin": EXT})[0], 403)

    def test_key_enable_renew_disable(self):
        self.assertFalse(self.req("GET", "/api/capture")[1]["enabled"])
        key = self.enable()
        self.assertGreaterEqual(len(key), 20)
        self.assertEqual(self.req("POST", "/api/capture", {"action": "enable"})[1]["key"], key)   # 다시 눌러도 그대로
        new = self.req("POST", "/api/capture", {"action": "renew"})[1]["key"]
        self.assertNotEqual(new, key)
        self.assertEqual(self.req("POST", "/api/capture", {"action": "disable"})[1]["enabled"], False)
        self.assertEqual(self.req("POST", "/api/capture", {"action": "bogus"})[0], 400)
        self.assertEqual(self.req("GET", "/api/capture", token=False)[0], 401)   # 설정 화면의 토큰 필요

    def test_key_not_in_public_settings(self):
        key = self.enable()
        status, state = self.req("GET", "/api/state")
        self.assertEqual(status, 200)
        self.assertNotIn(key, json.dumps(state))
        self.assertNotIn("capture_key", state["settings"])
        self.assertTrue(state["settings"]["capture_key_set"])

    def test_wrong_key_and_origin(self):
        key = self.enable()
        h = {"Origin": EXT}
        self.assertEqual(self.raw("POST", "/capture", {"text": PAGE}, {**h, "X-Desk-Capture-Key": "wrong-key"})[0], 401)
        self.assertEqual(self.raw("POST", "/capture", {"text": PAGE}, h)[0], 401)
        # 다른 웹사이트(키를 알아도)·다른 Host 는 거절
        self.assertEqual(self.raw("POST", "/capture", {"text": PAGE},
                                  {"Origin": "https://evil.example", "X-Desk-Capture-Key": key})[0], 403)
        self.assertEqual(self.raw("POST", "/capture", {"text": PAGE},
                                  {"Origin": EXT, "X-Desk-Capture-Key": key, "Host": "evil.example"})[0], 403)
        # 확장 프로그램 origin 도 /api 는 못 씀
        self.assertEqual(self.req("GET", "/api/state", headers={"Origin": EXT})[0], 403)

    def test_receive_into_inbox(self):
        key = self.enable()
        h = {"Origin": EXT, "X-Desk-Capture-Key": key}
        status, body, hdrs = self.raw("POST", "/capture",
                                      {"text": PAGE, "title": "K-에듀파인", "url": "https://klef.use.go.kr/keris_ui/main.do?x=비밀"}, h)
        self.assertEqual(status, 200, body)
        self.assertTrue(body["ok"])
        self.assertFalse(body["duplicate"])
        self.assertGreaterEqual(body["events"], 1)
        self.assertEqual(hdrs.get("Access-Control-Allow-Origin"), EXT)
        item = self.env.db.item(body["id"])
        self.assertEqual(item["source"], "edufine")
        self.assertIn("학교폭력 예방 교육", item["title"])      # 본문의 '제목' 줄이 제목
        self.assertTrue(any(e["date"] == "2026-11-06" for e in item["events"]))
        logs = " ".join(r["message"] for r in self.env.db.query("SELECT message FROM logs ORDER BY id DESC LIMIT 5"))
        self.assertIn("klef.use.go.kr", logs)
        self.assertNotIn("비밀", logs)                            # 주소의 검색어는 기록하지 않음
        # 같은 화면을 또 보내면 중복
        status, again, _ = self.raw("POST", "/capture", {"text": PAGE}, h)
        self.assertEqual((status, again["duplicate"]), (200, True))

    def test_list_capture_gets_list_title(self):
        key = self.enable()
        h = {"Origin": EXT, "X-Desk-Capture-Key": key}
        status, body, _ = self.raw("POST", "/capture", {
            "text": "열람\n여부\n게시일\n제목\n2026-11-02 현장체험학습 결과 보고 (목록 제목 시험)", "title": "K-에듀파인",
            "frame_url": "https://klef.use.go.kr/bms/cz/cb/viw/retrieveSanctnWaitDocList.do"}, h)
        self.assertEqual(status, 200, body)
        self.assertTrue(self.env.db.item(body["id"])["title"].startswith("결재 대기 문서 목록 ("))

    def test_list_rows_split_into_one_item_per_document(self):   # 0.6.114: 문서등록대장 표를 칸별로 → 공문 한 건씩
        key = self.enable()
        h = {"Origin": EXT, "X-Desk-Capture-Key": key}
        rows = [
            {"상태": "", "문서번호": "10231", "제목": "가짜 학교폭력 예방 교육 계획 12월 10일까지 제출", "기안/접수": "김가짜",
             "결재/담당": "이가짜", "등록일자": "2026-12-03", "수신/발신": "가짜교육지원청", "처리현황": "접수", "_id": "ABCDEFGH1234567890XY"},
            {"문서번호": "10230", "제목": "가짜 연수 안내", "등록일자": "2026-12-02", "처리현황": "공람"},
            {"문서번호": "", "제목": ""},   # 빈 줄은 건너뜀
        ]
        body = {"text": "목록 전체 글 " * 5, "title": "K-에듀파인", "rows": rows,
                "frame_url": "https://klef.use.go.kr/bms/cz/cb/dbx/retrieveDocRegistRegstrList.do"}
        status, res, _ = self.raw("POST", "/capture", body, h)
        self.assertEqual(status, 200, res)
        self.assertEqual((res["rows"], res["added"], res["duplicate"]), (2, 2, False))
        items = self.env.db.query("SELECT id, title, received_at, source FROM items WHERE title LIKE '가짜 %' ORDER BY received_at DESC")
        self.assertEqual([r["title"] for r in items], ["가짜 학교폭력 예방 교육 계획 12월 10일까지 제출", "가짜 연수 안내"])
        self.assertEqual(items[0]["received_at"], "2026-12-03 00:00:00")
        self.assertEqual(items[0]["source"], "edufine")
        self.assertGreaterEqual(res["deadlines"], 1)                 # 제목의 '까지' 마감을 찾음
        # 처리현황이 바뀌어도 같은 공문이면 중복 (자주 바뀌는 칸은 글에 넣지 않음)
        rows[0]["처리현황"] = "완료"
        status, again, _ = self.raw("POST", "/capture", body, h)
        self.assertEqual((again["rows"], again["added"], again["duplicate"]), (2, 0, True))
        self.assertEqual(len(self.env.db.query("SELECT id FROM items WHERE title LIKE '가짜 %' OR body LIKE '%목록 전체 글%'")), 2)   # 목록 전체 글은 따로 안 들어감

    def test_neis_screen_goes_to_direct_input_with_neis_title(self):
        key = self.enable()
        h = {"Origin": EXT, "X-Desk-Capture-Key": key}
        status, body, _ = self.raw("POST", "/capture", {
            "text": "학급 출결 현황 화면입니다. 11월 3일 결석 처리 확인 필요 (나이스 시험)", "title": "출결관리",
            "url": "https://use.neis.go.kr/jsp/main.jsp"}, h)
        self.assertEqual(status, 200, body)
        it = self.env.db.item(body["id"])
        self.assertEqual(it["source"], "paste")
        self.assertTrue(it["title"].startswith("나이스 · 출결관리 ("))
        self.assertTrue(capture.is_neis("https://neis.go.kr/x"))
        self.assertFalse(capture.is_neis("https://neis.go.kr.evil.example/x"))
        self.assertFalse(capture.is_neis("https://klef.use.go.kr/x"))

    def test_title_falls_back_to_page_title_and_short_text_rejected(self):
        key = self.enable()
        h = {"Origin": EXT, "X-Desk-Capture-Key": key}
        status, body, _ = self.raw("POST", "/capture",
                                   {"text": "안내문입니다. 아래 내용을 확인하세요 스무자이상.", "title": "받은 문서함"}, h)
        self.assertEqual(status, 200, body)
        self.assertEqual(self.env.db.item(body["id"])["title"], "받은 문서함")
        status, body, _ = self.raw("POST", "/capture", {"text": "  짧음 "}, h)
        self.assertEqual(status, 200)
        self.assertFalse(body["ok"])

    def test_seteuk_for_neis_extension(self):
        """확장이 연결 키로 읽는 [세특 쓰기] 글: 과목 이름 맞추기, AI 초안 가르기, 이름 모르는 학생 빼기."""
        from desk import evalplan, seteuk, seteuk_send
        self.assertEqual(len({seteuk_send.subject_key(x) for x in ("물리학Ⅰ", "물리학 I", "물리학1", "물리학Ⅰ(2)")}), 1)
        self.assertNotEqual(seteuk_send.subject_key("물리학Ⅰ"), seteuk_send.subject_key("물리학Ⅱ"))
        db = self.app.db
        sid = evalplan.save_subject(db, None, {"name": "과학탐구실험2", "grade": "1학년", "classes": "1반"})["id"]
        with mock.patch("desk.seteuk_who.evalroster.desk_rows", lambda *a: [{"g": 1, "ban": 1, "no": n, "name": nm} for n, nm in ((1, "김가온"), (2, "이하늘"))]):
            seteuk._save(db, sid, 2026, 2, "1-1", 1, text="고친 글", edited=1)
            seteuk._save(db, sid, 2026, 2, "1-1", 2, text="AI 초안", edited=0)
            seteuk._save(db, sid, 2026, 2, "1-1", 9, text="명렬에 없는 학생", edited=1)
            key = self.enable()
            url = "/capture/seteuk?" + urlencode({"name": "과학탐구실험2(1)", "grade": 1, "year": 2026, "term": 2})
            h = {"Origin": EXT, "X-Desk-Capture-Key": key}
            self.assertEqual(self.raw("GET", url, headers={**h, "X-Desk-Capture-Key": "x"})[0], 401)
            st, r, _ = self.raw("GET", url, headers=h)
            self.assertEqual((st, r["subject"]["name"], r["left"]), (200, "과학탐구실험2", 1))
            self.assertEqual(r["rows"], [{"classNo": "1/1", "name": "김가온", "text": "고친 글", "draft": False},
                                         {"classNo": "1/2", "name": "이하늘", "text": "AI 초안", "draft": True}])
            other = "/capture/seteuk?" + urlencode({"name": "없는 과목", "grade": 1, "year": 2026, "term": 2})
            st, r, _ = self.raw("GET", other, headers=h)
            self.assertEqual((r["subject"], [s["count"] for s in r["subjects"]]), (None, [3]))
            self.assertEqual(len(self.raw("GET", f"{other}&subject={sid}", headers=h)[1]["rows"]), 2)
            self.assertEqual(self.raw("GET", "/capture/seteuk?grade=9", headers=h)[0], 400)

    def test_attend_for_neis_extension(self):
        key = self.enable()
        h = {"Origin": EXT, "X-Desk-Capture-Key": key}
        self.assertEqual(self.raw("GET", "/capture/attend?date=2026-12-28&period=3", headers={**h, "X-Desk-Capture-Key": "x"})[0], 401)
        url = "/capture/attend?date=2026-12-28&period=3"
        old = {k: self.app.config[k] for k in ("grade", "class_no")}
        self.addCleanup(lambda: [self.app.config.set_value(k, v) for k, v in old.items()])
        self.app.config.set_value("class_no", "")
        self.assertEqual(self.raw("GET", url, headers=h)[0], 409)   # 우리 반을 안 적었으면 까닭을 말함
        for k in old:
            self.app.config.set_value(k, "1")
        st, r, _ = self.raw("GET", url, headers=h)
        self.assertEqual((st, r["rows"]), (200, []))
        for bad in ("date=2026-12-28", "date=2026-12-28&period=0", "date=어제&period=3"):
            self.assertEqual(self.raw("GET", "/capture/attend?" + urlencode(dict(x.split("=") for x in bad.split("&"))), headers=h)[0], 400, bad)

    def test_preflight(self):
        status, _, hdrs = self.raw("OPTIONS", "/capture", headers={
            "Origin": EXT, "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type,x-desk-capture-key"})
        self.assertEqual(status, 204)
        self.assertEqual(hdrs.get("Access-Control-Allow-Origin"), EXT)
        self.assertIn("x-desk-capture-key", hdrs.get("Access-Control-Allow-Headers", ""))
        # 다른 사이트·다른 경로의 사전 확인은 거절 (CORS 허용 머리글 없음)
        status, _, hdrs = self.raw("OPTIONS", "/capture", headers={"Origin": "https://evil.example"})
        self.assertEqual(status, 403)
        self.assertNotIn("Access-Control-Allow-Origin", hdrs)
        self.assertEqual(self.raw("OPTIONS", "/api/state", headers={"Origin": EXT})[0], 403)


if __name__ == "__main__":
    unittest.main()


class ExtLinkTests(unittest.TestCase):
    """확장 자동 연결(desk-link.json)과 화면 구조 자동 기록 (2026-12-09)."""

    def setUp(self):
        import tempfile
        from pathlib import Path
        from desk.config import Config
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        for d in ("browser-extension", "neis-work-auto"):
            (self.root / d).mkdir()
            (self.root / d / "manifest.json").write_text("{}", encoding="utf-8")
        self.cfg = Config(self.root / "config.json")
        self.app = type("A", (), {"config": self.cfg})()

    def tearDown(self):
        self.tmp.cleanup()

    def test_sync_writes_key_and_removes_when_off(self):
        from desk import extlink
        extlink.sync(self.app)
        key = self.cfg["capture_key"]
        self.assertTrue(key)
        for d in ("browser-extension", "neis-work-auto"):
            link = json.loads((self.root / d / "desk-link.json").read_text(encoding="utf-8"))
            self.assertEqual(link["key"], key)
            self.assertTrue(link["base"].startswith("http://127.0.0.1:"))
        self.cfg.set_value("capture_auto", False)
        self.cfg.set_value("capture_key", "")
        extlink.sync(self.app)
        self.assertFalse((self.root / "neis-work-auto" / "desk-link.json").exists())
        self.assertEqual(self.cfg["capture_key"], "", "끈 뒤에는 저절로 다시 만들지 않음")

    def test_save_structure_safe_name_and_scrub(self):
        from desk import extlink
        r = extlink.save_structure(self.app, {"site": "edufine", "screen": "../../A00_품의목록", "title": "t",
                                              "structure": {"x": "연락 010-1234-5678 a@b.kr"}})
        self.assertNotIn("/", r["screen"])
        f = self.cfg.data_dir / "structures" / "edufine" / f"{r['screen']}.json"
        self.assertTrue(f.is_file())
        text = f.read_text(encoding="utf-8")
        self.assertNotIn("010-1234-5678", text)
        self.assertNotIn("a@b.kr", text)
        idx = json.loads((f.parent / "index.json").read_text(encoding="utf-8"))
        self.assertIn(r["screen"], idx)
        with self.assertRaises(ValueError):
            extlink.save_structure(self.app, {"site": "neis", "screen": "a", "structure": "글"})


class CaptureStructureApiTests(unittest.TestCase):
    setUpClass = classmethod(test_server.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(test_server.ServerTests.tearDownClass.__func__)
    req = CaptureApiTests.req
    raw = CaptureApiTests.raw
    enable = CaptureApiTests.enable
    setUp = CaptureApiTests.setUp

    def test_structure_needs_key_and_saves(self):
        status, _, _ = self.raw("POST", "/capture/structure", {"site": "neis", "screen": "s", "structure": {}}, {"Origin": EXT})
        self.assertNotEqual(status, 200)
        self.enable()
        key = self.env.config["capture_key"]
        status, body, hdrs = self.raw("POST", "/capture/structure", {"site": "neis", "screen": "his_scrmc50_m00", "structure": {"apps": []}},
                                      {"Origin": EXT, "X-Desk-Capture-Key": key})
        self.assertEqual(status, 200, body)
        self.assertTrue((self.env.config.data_dir / "structures" / "neis" / "his_scrmc50_m00.json").is_file())
        status, _, _ = self.raw("POST", "/capture/structure", {"site": "neis", "screen": "x", "structure": {}},
                                {"Origin": "https://evil.example", "X-Desk-Capture-Key": key})
        self.assertEqual(status, 403)
