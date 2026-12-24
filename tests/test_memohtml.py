"""쪽지를 원문처럼 (선생님 2026-12-09 "원문처럼 보이게", "링크도 깨졌어"): 원문 HTML 을 허용 목록으로 거름. 가짜 쪽지만."""

import faulthandler
import os
import re
import sys
import time
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

from desk import memohtml
from desk.collect import Collector
from tests.test_collect import Env
from tests.test_coolmsg import comp, make_udb
from tests import test_server  # ServerTests 를 이름으로 가져오면 그 시험이 여기서 또 돔

# 쿨메신저 연수 안내 쪽지 모양 (표·칸 합치기·칸 색·굵게·밑줄·링크) + 위험한 것들
MEMO = """<html><head><style>p{color:red}</style><script>alert(1)</script></head><body onload="x()">
<p><b>「2027년 민주시민교육 역량강화 직무연수」</b></p>
<p>연수기간: 2027. 1. 20.(수)~1. 29.(금)</p>
<table border="1" cellspacing="0" style="border-collapse:collapse;position:absolute"><tr><th>기수</th><th>인원</th></tr>
<tr><td rowspan="2" bgcolor="#e8dff5" style="background:url(http://track.example/a.png);border-top:solid #000 0.4pt" onclick="evil()">1기</td><td>20명</td></tr></table>
<p><u><b>1) 신청기간: 2026. 12. 14.(월) 08:30~12. 17.(목) 16:00까지</b></u></p>
<p><font color="#0000ff" face="굴림" size="3">파란 글</font> <span style="color:#c00;font-family:Gulim">빨간 글</span></p>
<a href="https://uen.go.kr/apply?no=1&amp;gi=1">1기 신청</a> <a href="javascript:alert(1)">나쁜 링크</a>
<a href=" HTTPS://uen.go.kr/b ">2기 신청</a> <img src="http://track.example/x.gif"><iframe src="https://x"></iframe>
<form action="https://x"><input name="q">폼 안 글</form><!-- 주석 --><svg><script>alert(2)</script></svg>
</body></html>"""


class SafeHtmlTests(unittest.TestCase):
    def test_broken_memo_ends_soon(self):
        """모양이 깨진 쪽지 하나가 쪽지 받기를 멈추지 않게 (파이썬 3.12 의 HTMLParser 는 '<a <a …' 에서 멈췄음)."""
        faulthandler.dump_traceback_later(120, exit=True, file=sys.__stderr__)
        self.addCleanup(faulthandler.cancel_dump_traceback_later)
        for h, tail in (("<a ", ""), ("<!--", ""), ("</a ", ""), ('<a b="', ""), ("<b>", "</i>"), ("<script>", "")):
            began = time.monotonic()
            memohtml.safe_html("<p>안내</p>" + h * (900_000 // len(h)) + tail * 200_000)
            self.assertLess(time.monotonic() - began, 15, h)

    def test_outside_html_never_uses_htmlparser(self):
        for f in sorted((Path(memohtml.__file__).parent).rglob("*.py")):
            self.assertIsNone(re.search(r"^\s*(from html\.parser|import html\.parser)", f.read_text(encoding="utf-8"), re.M),
                              f"{f.name}: 깨진 HTML 에서 멈출 수 있어요. desk/htmlscan.py 의 Scanner 를 쓰세요")

    def test_keeps_look_and_removes_danger(self):
        out = memohtml.safe_html(MEMO)
        for keep in ("<table", "<th>기수</th>", 'rowspan="2"', 'bgcolor="#e8dff5"', "<u><b>1) 신청기간",
                     'border-top: solid #000 0.4pt', '<font color="#0000ff" size="3">', "color: #c00",
                     'href="https://uen.go.kr/apply?no=1&amp;gi=1"', 'target="_blank" rel="noopener noreferrer"',
                     'href="HTTPS://uen.go.kr/b"', "폼 안 글", "border-collapse: collapse"):
            self.assertIn(keep, out)
        low = out.lower()
        for gone in ("<script", "alert", "onload", "onclick", "evil", "javascript", "url(", "track.example", "<img",
                     "<iframe", "<form", "<input", "<style", "주석", "font-family", "face=", "position", "<svg"):
            self.assertNotIn(gone, low)
        self.assertIn("<a>나쁜 링크</a>", out)   # 나쁜 주소는 빼고 글자만

    def test_not_html_or_broken(self):
        self.assertEqual(memohtml.safe_html("그냥 글 쪽지"), "")
        self.assertEqual(memohtml.safe_html(r"{\rtf1 <b>x</b>}"), "")
        self.assertEqual(memohtml.safe_html(None), "")
        self.assertEqual(memohtml.safe_html('<img src="https://sticker.example/a.png">'), "")   # 스티커만 → 글 보기
        self.assertEqual(memohtml.safe_html("<p>" * 5 + "안 닫힌 글"), "<p><p><p><p><p>안 닫힌 글</p></p></p></p></p>")
        self.assertEqual(memohtml.safe_html("<b>굵게 <i>기울</b> 끝"), "<b>굵게 <i>기울</i></b> 끝")
        self.assertEqual(memohtml.safe_html('<p style="margin-left:-9999px;color:red">x</p>'), '<p style="color: red">x</p>')

    def test_style_filter(self):
        self.assertEqual(memohtml.clean_style("color:red; behavior:url(x.htc); width:expression(alert(1)); font-weight:bold"),
                         "color: red; font-weight: bold")
        self.assertEqual(memohtml.clean_style("background:#fff; background: url(a)"), "background: #fff")


class CollectHtmlTests(unittest.TestCase):
    def test_collect_saves_safe_html_and_fills_old_memos(self):
        env = Env()
        local = Path(env.tmp.name) / "local"
        memo = local / "CoolMessenger" / "Memo"
        memo.mkdir(parents=True)
        recent = (datetime.now() - timedelta(hours=3)).strftime("%Y-%m-%d %H:%M:%S")
        path = memo / "홍길동.udb"
        make_udb(path, "a", [("교무부", "민주시민교육 연수", comp(MEMO), recent), ("행정실", "글 쪽지", "그냥 글입니다", recent)])
        env.config.values.update(coolmessenger_name="홍길동", coolmessenger_folder="", edufine_folder="")
        try:
            with patch.dict(os.environ, {"LOCALAPPDATA": str(local)}):
                self.assertEqual(Collector(env.db, env.config).run("manual")["errors"], [])
                rows = {r["title"]: r for r in env.db.query("SELECT title, body, body_html FROM items")}
                html = rows["민주시민교육 연수"]["body_html"]
                self.assertIn('<a href="https://uen.go.kr/apply?no=1&amp;gi=1"', html)
                self.assertNotIn("script", html)
                self.assertNotIn("<", rows["민주시민교육 연수"]["body"])   # AI·텔레그램은 지금처럼 글만
                self.assertEqual(rows["글 쪽지"]["body_html"], "")
                # 예전에 받은 쪽지(칸이 비어 있음)도 다음 수집 때 한 번 채움
                env.db.execute("UPDATE items SET body_html = NULL")
                env.db.execute("DELETE FROM meta WHERE key LIKE 'cool_old_fixed:%'")   # 예전 DB 에는 '고칠 것 없음' 표시가 없음
                Collector(env.db, env.config).run("manual")
                self.assertIn("<table", env.db.one("SELECT body_html FROM items WHERE title = '민주시민교육 연수'")["body_html"])
        finally:
            env.close()

    def test_old_db_gets_column(self):
        env = Env()
        try:
            self.assertNotIn("body_html", {r["name"] for r in env.db.query("PRAGMA table_info(items)")})
            memohtml.ensure_column(env.db)
            memohtml.ensure_column(env.db)   # 두 번 불러도 됨
            self.assertIn("body_html", {r["name"] for r in env.db.query("PRAGMA table_info(items)")})
        finally:
            env.close()


class ItemApiHtmlTests(unittest.TestCase):
    setUpClass = classmethod(test_server.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(test_server.ServerTests.tearDownClass.__func__)
    req = test_server.ServerTests.req

    def test_item_api_returns_body_html(self):
        from desk.collect import add_text_item
        it = add_text_item(self.env.db, "cool", "1기 신청", title="연수", received_at="2026-12-09 09:00:00",
                           file_path="C:/가짜.udb#77")
        memohtml.save(self.env.db, it["id"], MEMO)
        got = self.req("GET", f"/api/items/{it['id']}")[1]
        self.assertIn('href="https://uen.go.kr/apply?no=1&amp;gi=1"', got["body_html"])


if __name__ == "__main__":
    unittest.main()
