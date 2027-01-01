"""🧾 품의 바구니 E1a (desk/pumui.py, desk/api/pumui.py, window.open_normal).

물건 더하기·고치기·지우기(되돌리기), 배송비는 판매처마다 한 번, 엑셀 표 붙여 넣기, 표 복사, 새 품의·되돌리기,
링크는 평소 크롬으로만(데스크가 쇼핑몰에 접속하지 않음), 남이 쓴 글은 글자로만·길이 자르기. 쇼핑몰 접속 없음.
"""

import http.client
import json
import unittest
from datetime import datetime
from unittest import mock

from desk import pumui, window
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env
from tests import test_server
from tests.test_xlswrite import read_xls
from tests.test_neisfill import EXT

PASTE = "번호\t품명\t규격\t단위\t수량\t단가\t금액\n1\t비커\t500mL\t개\t10\t3,200\t32,000\n2\t온도계\t알코올 100℃\t개\t5\t\t12,500\n\t합계\t\t\t\t\t44,500"


class PumuiLogicTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db

    def tearDown(self):
        self.env.close()

    def test_current_made_once_when_called_together(self):
        """12-15 고-2: 처음 열 때 두 요청이 함께 와도 빈 품의는 하나만."""
        import threading
        errs = []
        def go():
            try:
                pumui.current(self.db)
            except Exception as e:   # 시험 실패를 알리려고 모음
                errs.append(e)
        ts = [threading.Thread(target=go) for _ in range(6)]
        for t in ts: t.start()
        for t in ts: t.join()
        self.assertEqual(errs, [])
        self.assertEqual(self.db.one("SELECT COUNT(*) AS n FROM pumui_drafts WHERE state = 'open'")["n"], 1)

    def test_add_and_totals_ship_once_per_seller(self):
        pumui.add(self.db, {"name": "비커", "qty": 10, "price": "3,200원", "ship": 3000, "url": "https://item.gmarket.co.kr/Item?goodscode=1"})
        pumui.add(self.db, {"name": "스포이트", "qty": 20, "price": 500, "ship": 2500, "url": "https://www.gmarket.co.kr/x"})
        pumui.add(self.db, {"name": "과학 도감", "price": 18000, "ship": 0, "url": "https://www.yes24.com/Product/Goods/1"})
        pumui.add(self.db, {"name": "자", "price": 1000, "ship": 1500})
        st = pumui.state(self.db)
        self.assertEqual([i["seller"] for i in st["items"]], ["G마켓", "G마켓", "예스24", ""])
        s = st["sum"]
        self.assertEqual(s["sub"], 32000 + 10000 + 18000 + 1000)
        self.assertEqual(s["ship"], 3000 + 1500)   # G마켓은 큰 것 하나, 판매처 모르는 물건은 따로
        self.assertEqual(s["total"], s["sub"] + s["ship"])
        self.assertEqual(st["items"][0]["amount"], 32000)

    def test_clean_text_and_url(self):
        iid = pumui.add(self.db, {"name": "<b>비커</b>\n" + "가" * 300, "url": "javascript:alert(1)", "qty": -3, "price": "abc"})
        row = self.db.one("SELECT * FROM pumui_items WHERE id = ?", (iid,))
        self.assertEqual(len(row["name"]), 120)
        self.assertNotIn("\n", row["name"])
        self.assertEqual(row["url"], "")
        self.assertEqual(row["qty"], 1)
        self.assertEqual(row["price"], 0)
        with self.assertRaises(ValueError):
            pumui.add(self.db, {"name": "  "})

    def test_update_delete_undo_and_price_time(self):
        iid = pumui.add(self.db, {"name": "비커", "price": 3000})
        self.db.execute("UPDATE pumui_items SET price_at = '2026-11-01 08:00:00' WHERE id = ?", (iid,))
        self.assertTrue(pumui.state(self.db)["items"][0]["old"])
        pumui.update(self.db, iid, {"price": 3300, "qty": 4})
        it = pumui.state(self.db)["items"][0]
        self.assertEqual((it["price"], it["qty"], it["old"]), (3300, 4, False))
        pumui.update(self.db, iid, {"deleted": True})
        self.assertEqual(pumui.state(self.db)["items"], [])
        pumui.update(self.db, iid, {"deleted": False})
        self.assertEqual(len(pumui.state(self.db)["items"]), 1)

    def test_sort(self):
        a = pumui.add(self.db, {"name": "가"})
        b = pumui.add(self.db, {"name": "나"})
        pumui.update(self.db, b, {"sort": 0.5})
        self.assertEqual([i["id"] for i in pumui.state(self.db)["items"]], [b, a])

    def test_new_draft_and_reopen(self):
        pumui.set_draft(self.db, {"title": "과학실 실험 물품 구입", "budget": "과학교육 운영"})
        pumui.add(self.db, {"name": "비커"})
        old = pumui.new_draft(self.db)
        st = pumui.state(self.db)
        self.assertEqual((st["draft"]["title"], st["items"]), ("", []))
        self.assertIsNone(pumui.new_draft(self.db))   # 빈 품의는 그대로
        pumui.reopen(self.db, old)
        st = pumui.state(self.db)
        self.assertEqual(st["draft"]["title"], "과학실 실험 물품 구입")
        self.assertEqual(len(st["items"]), 1)
        self.assertEqual(self.db.one("SELECT COUNT(*) AS n FROM pumui_drafts WHERE state = 'open'")["n"], 1)

    def test_parse_table_with_head(self):
        rows = pumui.parse_table(PASTE)
        self.assertEqual([r["name"] for r in rows], ["비커", "온도계"])   # 합계 줄은 뺌
        self.assertEqual((rows[0]["spec"], rows[0]["qty"], rows[0]["price"]), ("500mL", 10, 3200))
        self.assertEqual(rows[1]["price"], 2500)   # 단가 없으면 금액 ÷ 수량

    def test_parse_book_list_keeps_publisher(self):
        """12-10 가상 부장 점검 어-20: 도서 목록의 출판사 칸이 말없이 빠지던 것 → 규격에, 단위는 권."""
        rows = pumui.parse_table("도서명\t출판사\t저자\t수량\t단가\n질문이 있는 교실\t가짜출판사\t김가온\t5\t17,000")
        self.assertEqual([(r["name"], r["spec"], r["unit"], r["qty"], r["price"]) for r in rows],
                         [("질문이 있는 교실", "가짜출판사, 김가온", "권", 5, 17000)])
        rows = pumui.parse_table("품명\t규격\t제조사\t수량\t단가\n비커\t500mL\t가짜과학\t2\t3000")
        self.assertEqual((rows[0]["spec"], rows[0]["unit"]), ("500mL, 가짜과학", "개"))

    def test_budget_left(self):
        """12-10 가상 부장 점검 '사': 예산 칸의 남은 금액과 합계를 견줌('원'·'만' 붙은 수만)."""
        self.assertEqual(pumui.budget_left("도서구입비 잔액 60,000원"), 60000)
        self.assertEqual(pumui.budget_left("6만원 남음"), 60000)
        self.assertEqual(pumui.budget_left("2026 교과 운영 3-1"), 0)
        pumui.add(self.db, {"name": "질문이 있는 교실", "qty": 5, "price": 17000})
        pumui.set_draft(self.db, {"budget": "도서구입비 잔액 60,000원"})
        sm = pumui.state(self.db)["sum"]
        self.assertEqual((sm["left"], sm["over"]), (60000, 25000))
        pumui.set_draft(self.db, {"budget": "도서구입비"})
        self.assertEqual(pumui.state(self.db)["sum"]["over"], 0)

    def test_parse_table_without_head(self):
        rows = pumui.parse_table("비커\t500mL\t10\t3200\n시험관  18mm  50  300")
        self.assertEqual([(r["name"], r["spec"], r["qty"], r["price"]) for r in rows],
                         [("비커", "500mL", 10, 3200), ("시험관", "18mm", 50, 300)])
        rows = pumui.parse_table("| 품목 | 수량 | 가격 | 링크 |\n|---|---|---|---|\n| 자석 | 3 | 1.2만 | https://www.11st.co.kr/p/1 |")
        self.assertEqual((rows[0]["name"], rows[0]["qty"], rows[0]["price"], rows[0]["url"]),
                         ("자석", 3, 12000, "https://www.11st.co.kr/p/1"))
        self.assertEqual(pumui.parse_table("  \n"), [])

    def test_parse_table_cell_with_line_break(self):
        rows = pumui.parse_table('품명\t규격\t수량\t단가\n비커\t"500mL\n눈금 있음"\t2\t3000\n자석\t\t1\t500')
        self.assertEqual([(r["name"], r["qty"]) for r in rows], [("비커", 2), ("자석", 1)])
        self.assertEqual(rows[0]["spec"], "500mL 눈금 있음")

    def test_table_text(self):
        pumui.add(self.db, {"name": "비커", "spec": "500mL", "qty": 2, "price": 3000, "ship": 3000, "seller": "G마켓"})
        t = pumui.table_text(pumui.state(self.db)).split("\n")
        self.assertEqual(t[0].split("\t")[:7], ["번호", "품명", "규격", "단위", "수량", "단가", "금액"])
        self.assertEqual(t[1].split("\t")[:7], ["1", "비커", "500mL", "개", "2", "3000", "6000"])
        self.assertEqual(t[2].split("\t")[1:7], ["배송비(G마켓)", "", "식", "1", "3000", "3000"])
        self.assertEqual(t[3].split("\t")[1], "합계")
        self.assertEqual(t[3].split("\t")[6], "9000")

    def test_edufine_xls_matches_upload_form(self):
        """에듀파인 품목 [파일] 올리기 양식(품목내역통합.xls): 옛 엑셀, 시트 '품목내역', 1줄 머리 5칸, 2줄부터 물건."""
        pumui.add(self.db, {"name": "비커", "spec": "500mL", "qty": 2, "price": 3000, "ship": 3000, "seller": "G마켓"})
        pumui.add(self.db, {"name": "과학 도감", "unit": "권", "price": 18000})
        st = pumui.state(self.db)
        self.assertEqual(pumui.EDUFINE_HEAD, ["내용", "규격", "단위", "수량", "예상단가"])
        self.assertEqual(pumui.edufine_rows(st), [["비커", "500mL", "개", 2, 3000], ["과학 도감", "", "권", 1, 18000],
                                                 ["배송비(G마켓)", "", "식", 1, 3000]])
        data = pumui.edufine_xls(st)
        self.assertEqual(data[:8], bytes.fromhex("D0CF11E0A1B11AE1"))   # 옛 엑셀 통 파일
        self.assertEqual(read_xls(data), ("품목내역", [pumui.EDUFINE_HEAD, ["비커", "500mL", "개", 2, 3000],
                                                 ["과학 도감", "", "권", 1, 18000], ["배송비(G마켓)", "", "식", 1, 3000]]))

    def test_typed_text_stays_in_its_own_draft(self):
        """12-28 3차 점검 6: 앞 품의 개요를 쓰는 사이 새 품의가 열려도 쓰던 글은 앞 품의에."""
        pumui.set_draft(self.db, {"title": "앞 품의"})
        old = pumui.new_draft(self.db)
        pumui.set_draft(self.db, {"id": old, "summary": "앞 품의 개요"})
        self.assertEqual(pumui.current(self.db)["summary"], "")
        self.assertEqual(self.db.one("SELECT summary FROM pumui_drafts WHERE id = ?", (old,))["summary"], "앞 품의 개요")
        with self.assertRaises(ValueError):
            pumui.set_draft(self.db, {"id": 99999, "title": "없음"})

    def test_rev_due_and_fingerprint(self):
        """E3-0: 고칠 때마다 판 +1, 지문 = 번호-판-합계, 엑셀을 받은 뒤 고치면 '다시 받기'."""
        st = pumui.state(self.db)
        self.assertEqual(st["draft"]["due"], "")
        self.assertEqual(len(st["draft"]["due_default"]), 10)
        r0 = st["draft"]["rev"]
        iid = pumui.add(self.db, {"name": "비커", "qty": 2, "price": 3000})
        pumui.set_draft(self.db, {"title": "실험 물품", "due": "2026-12-23"})
        pumui.set_draft(self.db, {"title": "실험 물품"})   # 같은 값은 판을 올리지 않음
        d = pumui.state(self.db)["draft"]
        self.assertEqual((d["rev"], d["due"]), (r0 + 2, "2026-12-23"))
        self.assertEqual(d["fp"], f"{d['id']}-{d['rev']}-6000")
        with self.assertRaises(ValueError):
            pumui.set_draft(self.db, {"due": "12월 23일"})
        pumui.mark_xlsx(self.db, "에듀파인_품목_실험물품_1209-2250.xlsx")
        v = pumui.capture_view(self.db)
        self.assertEqual((v["xlsx_stale"], v["due"], v["total"]), (False, "2026-12-23", 6000))
        self.assertEqual(v["rows"], [{"name": "비커", "spec": "", "qty": 2, "unit": "개", "price": 3000, "amount": 6000}])
        self.assertNotIn("url", str(v["rows"]))
        pumui.update(self.db, iid, {"qty": 3})
        v2 = pumui.capture_view(self.db)
        self.assertTrue(v2["xlsx_stale"])
        with self.assertRaises(ValueError):          # 옛 지문으로 넣었다고 하면 거절
            pumui.mark_inserted(self.db, v["fp"])
        self.assertTrue(pumui.mark_inserted(self.db, v2["fp"])["ok"])
        self.assertEqual(pumui.capture_view(self.db)["edufine_fp"], v2["fp"])

    def test_old_db_gets_new_columns(self):
        from desk.db_pumui import migrate_pumui, NEW_DRAFT_COLS
        import sqlite3
        c = sqlite3.connect(":memory:")
        c.execute("CREATE TABLE pumui_drafts (id INTEGER PRIMARY KEY, title TEXT, state TEXT)")
        c.execute("INSERT INTO pumui_drafts(title, state) VALUES ('옛 품의', 'open')")
        migrate_pumui(c)
        migrate_pumui(c)   # 두 번 불러도 됨
        cols = {r[1] for r in c.execute("PRAGMA table_info(pumui_drafts)")}
        self.assertTrue(set(NEW_DRAFT_COLS) <= cols)
        self.assertEqual(c.execute("SELECT rev, due FROM pumui_drafts").fetchone(), (1, ""))

    def test_to_int(self):
        self.assertEqual([pumui.to_int(x) for x in ("12,300원", "1.2만", 12300.4, "", None, True)], [12300, 12000, 12300, 0, 0, 0])


class OpenNormalTests(unittest.TestCase):
    def test_opens_chrome_without_profile(self):
        popen = mock.Mock()
        ok = window.open_normal("https://www.yes24.com/Product/Goods/1", find=lambda: "/opt/chrome/chrome", popen=popen, web=mock.Mock())
        self.assertTrue(ok)
        cmd = popen.call_args[0][0]
        self.assertEqual(cmd, ["/opt/chrome/chrome", "https://www.yes24.com/Product/Goods/1"])
        self.assertFalse(any("user-data-dir" in c for c in cmd))

    def test_edge_or_none_uses_default_browser(self):
        web = mock.Mock(return_value=True)
        self.assertTrue(window.open_normal("https://a.kr/", find=lambda: r"C:\Edge\msedge.exe", popen=mock.Mock(), web=web))
        web.assert_called_once()

    def test_rejects_non_web(self):
        for bad in ("file:///C:/x", "javascript:alert(1)", "https://a.kr/ x", "", None, "https://a.kr/\n"):
            self.assertFalse(window.open_normal(bad, find=lambda: "/c", popen=mock.Mock(), web=mock.Mock()), bad)


class PumuiApiTests(ApiBase):
    def test_flow(self):
        s, r = self.req("GET", "/api/pumui")
        self.assertEqual((s, r["items"]), (200, []))
        s, r = self.req("POST", "/api/pumui/items", {"name": "비커", "qty": 2, "price": 3000})
        self.assertEqual(s, 200)
        iid = r["id"]
        s, r = self.req("PATCH", f"/api/pumui/items/{iid}", {"qty": 3})
        self.assertEqual(r["sum"]["sub"], 9000)
        s, r = self.req("PATCH", "/api/pumui", {"title": "실험 물품 구입"})
        self.assertEqual(r["draft"]["title"], "실험 물품 구입")
        s, r = self.req("POST", "/api/pumui/paste", {"text": PASTE, "preview": True})
        self.assertEqual(len(r["rows"]), 2)
        self.assertEqual(len(self.req("GET", "/api/pumui")[1]["items"]), 1)   # 미리 보기는 넣지 않음
        s, r = self.req("POST", "/api/pumui/paste", {"text": PASTE})
        self.assertEqual(len(r["items"]), 3)
        s, r = self.req("GET", "/api/pumui/table")
        self.assertIn("비커", r["text"])
        s, r = self.req("POST", "/api/pumui/new", {})
        self.assertEqual(r["items"], [])
        s, r = self.req("POST", "/api/pumui/reopen", {"id": r["undo"]})
        self.assertEqual(len(r["items"]), 3)

    def test_memo_paste_opens_new_draft_when_already_sent(self):
        # 쪽지 [품의로]: 이미 결재 올린 품의에 더하지 않고 새 품의로 (12-23 눌러 보기)
        s, r = self.req("POST", "/api/pumui/items", {"name": "비커", "qty": 2, "price": 3000})
        first = r["draft"]["id"]
        s, r = self.req("POST", "/api/pumui/paste", {"text": PASTE, "fresh": True})
        self.assertEqual((r["draft"]["id"], len(r["items"]), r["started"]), (first, 3, None))    # 쓰는 중이면 그대로 더함
        with self.app.db.lock, self.app.db.conn:
            self.app.db.conn.execute("UPDATE pumui_drafts SET stage = 'approval' WHERE id = ?", (first,))
        s, r = self.req("POST", "/api/pumui/paste", {"text": PASTE, "fresh": True, "preview": True})
        self.assertTrue(r["fresh"])
        self.assertEqual(self.req("GET", "/api/pumui")[1]["draft"]["id"], first)                 # 미리 보기는 새로 열지 않음
        s, r = self.req("POST", "/api/pumui/paste", {"text": PASTE, "fresh": True})
        self.assertNotEqual(r["draft"]["id"], first)
        self.assertEqual((len(r["items"]), r["started"]), (2, first))

    def test_edufine_xlsx(self):
        self.assertEqual(self.req("POST", "/api/pumui/edufine-xlsx", {})[0], 400)   # 빈 품의
        self.req("POST", "/api/pumui/items", {"name": "비커", "qty": 2, "price": 3000})
        self.req("PATCH", "/api/pumui", {"title": "과학실 실험: 물품 구입"})
        with mock.patch.object(pumui, "datetime") as dt:
            dt.now.return_value = datetime(2026, 12, 9, 22, 50)
            dt.strptime = datetime.strptime
            s, r = self.req("POST", "/api/pumui/edufine-xlsx", {})
            s, r2 = self.req("POST", "/api/pumui/edufine-xlsx", {})
        self.assertEqual((s, r["output"], r["rows"], r["total"]), (200, "에듀파인_품목_과학실실험물품구입_1209-2250.xls", 1, 6000))
        self.assertEqual(r2["output"], "에듀파인_품목_과학실실험물품구입_1209-2250_2.xls")   # 겹치지 않게

    def test_errors(self):
        self.assertEqual(self.req("PATCH", "/api/pumui", {"due": "내일"})[0], 400)
        self.assertEqual(self.req("POST", "/api/pumui/items", {"name": ""})[0], 400)
        self.assertEqual(self.req("PATCH", "/api/pumui/items/999", {"qty": 1})[0], 404)
        self.assertEqual(self.req("POST", "/api/pumui/paste", {"text": "\n"})[0], 400)
        self.assertEqual(self.req("POST", "/api/pumui/open", {"url": "file:///C:/Windows"})[0], 400)

    def test_open_uses_normal_browser(self):
        with mock.patch.object(window, "open_normal", return_value=True) as op:
            s, r = self.req("POST", "/api/pumui/open", {"url": "https://www.11st.co.kr/products/1"})
        self.assertEqual(s, 200)
        op.assert_called_once_with("https://www.11st.co.kr/products/1")


if __name__ == "__main__":
    unittest.main()


class PumuiCaptureTests(unittest.TestCase):
    """확장이 연결 키로만 지금 품의를 읽고, 넣은 기록을 남김 (E3-0)."""
    setUpClass = classmethod(test_server.ServerTests.setUpClass.__func__)
    tearDownClass = classmethod(test_server.ServerTests.tearDownClass.__func__)
    req = test_server.ServerTests.req

    def ext(self, method, path, body=None, key=True):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = {"Host": f"127.0.0.1:{self.port}", "Origin": EXT, "Content-Type": "application/json"}
        if key:
            h["X-Desk-Capture-Key"] = self.env.config["capture_key"]
        c.request(method, path, body=json.dumps(body) if body is not None else None, headers=h)
        r = c.getresponse()
        data = json.loads(r.read() or b"{}")
        c.close()
        return r.status, data

    def test_capture_pumui(self):
        self.req("POST", "/api/capture", {"action": "enable"})
        try:
            self.req("POST", "/api/pumui/new", {})   # 같은 서버를 쓰는 다른 시험과 섞이지 않게 빈 품의로
            self.req("POST", "/api/pumui/items", {"name": "비커", "qty": 2, "price": 3000})
            self.assertEqual(self.ext("GET", "/capture/pumui", key=False)[0], 401)
            st, v = self.ext("GET", "/capture/pumui")
            self.assertEqual((st, v["total"], len(v["rows"])), (200, 6000, 1))
            self.assertEqual(self.ext("POST", "/capture/pumui/done", {"fp": "0-0-0"})[0], 409)
            st, r = self.ext("POST", "/capture/pumui/done", {"fp": v["fp"]})
            self.assertEqual(st, 200)
            self.assertEqual(self.req("GET", "/api/pumui")[1]["draft"]["edufine_fp"], v["fp"])
        finally:
            self.req("POST", "/api/capture", {"action": "disable"})

    def test_capture_item(self):
        """🧾 품의에 담기(E1b): 확장이 보낸 물건 하나를 지금 품의에 (판매처는 주소로, 남이 쓴 글은 걸러서)."""
        self.req("POST", "/api/capture", {"action": "enable"})
        try:
            body = {"name": "<b>비커</b>\n500mL", "spec": "BK-500", "qty": 2, "price": "3,200원", "ship": 3000,
                    "url": "https://item.gmarket.co.kr/Item?goodscode=1", "seller": "가짜", "note": "배송지"}
            self.assertEqual(self.ext("POST", "/capture/item", body, key=False)[0], 401)
            st, r = self.ext("POST", "/capture/item", body)
            self.assertEqual(st, 200, r)
            self.assertEqual(r["title"], self.req("GET", "/api/pumui")[1]["draft"]["title"])   # EF1 확장 알림에 품의 제목
            it = next(i for i in self.req("GET", "/api/pumui")[1]["items"] if i["id"] == r["id"])
            self.assertEqual((it["seller"], it["price"], it["qty"], it["source"], it["note"]), ("G마켓", 3200, 2, "확장", ""))
            self.assertNotIn("\n", it["name"])
            logs = lambda: [x["message"] for x in self.req("GET", "/api/logs")[1] if x["message"].startswith("쇼핑몰")]
            self.req("PATCH", f"/api/pumui/items/{r['id']}", {"qty": 3})   # 수량은 고쳐도 잘못 읽은 것이 아님
            self.assertEqual(logs(), ["쇼핑몰에서 물건 1개 담음"])
            self.req("PATCH", f"/api/pumui/items/{r['id']}", {"price": 2900})
            self.assertEqual(logs()[-1], "쇼핑몰에서 담은 물건을 고쳐 쓰심")
            self.assertEqual(self.ext("POST", "/capture/item", {"name": ""})[0], 400)
        finally:
            self.req("POST", "/api/capture", {"action": "disable"})
