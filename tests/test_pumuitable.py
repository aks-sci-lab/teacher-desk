"""🧾 품의에 붙인 표 읽기 (desk/pumuitable.py): 물건이 말없이 빠지거나 단가가 틀리지 않게, 결재 올린 품의는 그대로 (12-24 기능 검증)."""

import unittest

from desk import pumui
from tests.test_classroom_api import ApiBase
from tests.test_pumui import PumuiCaptureTests as _Capture


def short(rows):
    return [(r["name"], r["unit"], r["qty"], r["price"]) for r in rows]


class ReadTableTests(unittest.TestCase):
    def test_only_sum_lines_are_left_out_and_shown(self):
        r = pumui.read_table("품명\t규격\t수량\t단가\n계산기\t공학용\t2\t15,000\n계량컵\t\t3\t2,000\n계면활성제\t1L\t1\t9,000\n배송비\t\t\t3,000\n합계\t\t\t48,000")
        self.assertEqual(short(r["rows"]), [("계산기", "개", 2, 15000), ("계량컵", "개", 3, 2000), ("계면활성제", "개", 1, 9000), ("배송비", "식", 1, 3000)])
        self.assertEqual([x["why"] for x in r["skipped"]], ["합계 줄"])
        self.assertEqual((r["warn"], r["ask"]), ([], []))
        for word in ("계", "총 계", "합계(부가세 포함)", "소계: 3건", "총합계", "합계 3건"):
            r = pumui.read_table(f"품명\t수량\t단가\n자석\t1\t500\n{word}\t\t")
            self.assertEqual((len(r["rows"]), len(r["skipped"])), (1, 1), word)
        for name in ("계측기", "합계표 용지", "배송비 포함 비커", "총계정원장"):
            self.assertEqual(pumui.read_table(f"품명\t수량\t단가\n{name}\t1\t500")["rows"][0]["name"], name)

    def test_total_mismatch_and_odd_lines_are_told(self):
        r = pumui.read_table("품명\t수량\t단가\n비커\t한 개\t2000\n자석\t0\t100\n할인\t1\t-500\n\t2\t300\n합계\t\t9,999")
        self.assertEqual([x["why"] for x in r["skipped"]], ["합계 줄", "수량이 0", "빼는 금액(할인)은 담지 못해요", "품명이 빈 줄"])
        self.assertIn("한 개", r["rows"][0]["check"])
        self.assertIn("9,999원", r["warn"][0])
        self.assertIn("10,000원", pumui.read_table("품명\t수량\t금액\n연필\t3\t10,000")["rows"][0]["check"])

    def test_heads(self):
        r = pumui.read_table("내용\t규격\t단위\t수량\t예상단가\n비커\t500mL\t개\t30\t3200")   # 에듀파인 양식
        self.assertEqual((short(r["rows"]), r["ask"]), ([("비커", "개", 30, 3200)], []))
        r = pumui.read_table("품명\t수량\t정가\t할인가\t금액\n자석\t3\t1,000\t900\t2,700")   # 금액으로 할인가인 줄 앎
        self.assertEqual(short(r["rows"]), [("자석", "개", 3, 900)])
        self.assertEqual(short(pumui.read_table("품명\t수량\t단가\n자석\t3\t₩1,200")["rows"]), [("자석", "개", 3, 1200)])

    def test_tax_column_goes_into_price(self):
        """세액이 따로 적힌 견적서: 세액이 빠진 금액으로 말없이 담기던 것 (12-25 검증)."""
        r = pumui.read_table("품명\t규격\t수량\t공급가액\t세액\t합계\n비커\t250mL\t2\t10,000\t1,000\t11,000\n온도계\t알코올\t4\t20,000\t2,000\t22,000\n합계\t\t\t30,000\t3,000\t33,000")
        self.assertEqual(short(r["rows"]), [("비커", "개", 2, 5500), ("온도계", "개", 4, 5500)])
        self.assertEqual(len(r["warn"]), 1)
        self.assertIn("세액 3,000원", r["warn"][0])
        r = pumui.read_table("번호\t품명\t규격\t단위\t수량\t단가\t공급가액\t세액\n1\t비커\t250mL\t개\t2\t5,000\t10,000\t1,000\n합계\t\t\t\t\t\t10,000\t1,000")
        self.assertEqual((short(r["rows"]), len(r["warn"]), r["ask"]), ([("비커", "개", 2, 5500)], 1, []))
        r = pumui.read_table("품명\t수량\t단가\t금액\t세액\n비커\t3\t1,000\t3,000\t100")   # 나누어떨어지지 않으면 확인 표시
        self.assertIn("3,100원", r["rows"][0]["check"])
        r = pumui.read_table("품명\t수량\t단가\t세액\t합계\n비커\t2\t5,500\t1,000\t11,000")   # 단가가 이미 세금 포함
        self.assertEqual((short(r["rows"]), r["warn"]), ([("비커", "개", 2, 5500)], []))
        r = pumui.read_table("품명\t수량\t단가\t공급가액\t세액\n책\t2\t5,000\t10,000\t0")   # 면세
        self.assertEqual((short(r["rows"]), r["warn"]), ([("책", "개", 2, 5000)], []))
        self.assertIn("부가세", pumui.read_table("품명\t수량\t단가\n비커\t1\t1000\n부 가 세\t\t100")["rows"][1]["check"])

    def test_unknown_columns_are_asked_not_guessed(self):
        text = "품명\t수량\t정가\t할인가\n자석\t3\t1,000\t900"
        r = pumui.read_table(text)
        self.assertEqual([a["f"] for a in r["ask"]], ["price"])
        self.assertIn("할인가", r["cols"][3]["name"])
        r = pumui.read_table(text, {"price": 3})
        self.assertEqual((short(r["rows"]), r["ask"]), ([("자석", "개", 3, 900)], []))
        text = "제품\t종류\t몇 개\t얼마\n비커\t유리\t3\t2000"
        self.assertEqual([a["f"] for a in pumui.read_table(text)["ask"]], ["name", "qty", "price"])
        r = pumui.read_table(text, {"name": 0, "qty": 2, "price": -1})
        self.assertEqual((short(r["rows"]), r["ask"]), ([("비커", "개", 3, 0)], []))

    def test_no_head(self):
        r = pumui.read_table("비커\t500mL\t개\t30\t3200\n자석\t대\t개\t2\t500")
        self.assertEqual((short(r["rows"]), r["ask"]), ([("비커", "개", 30, 3200), ("자석", "개", 2, 500)], []))
        self.assertEqual(len(pumui.read_table("비커\t10\t20\t30\n자석\t1\t2\t3")["ask"]), 3)   # 무슨 숫자인지 모름


class PasteApiTests(ApiBase):
    def stage(self, did, name):
        with self.app.db.lock, self.app.db.conn:
            self.app.db.conn.execute("UPDATE pumui_drafts SET stage = ? WHERE id = ?", (name, did))

    def test_ask_blocks_saving(self):
        text = "품명\t수량\t정가\t할인가\n자석\t3\t1,000\t900"
        self.assertEqual(self.req("POST", "/api/pumui/paste", {"text": text})[0], 400)
        s, r = self.req("POST", "/api/pumui/paste", {"text": text, "pick": {"price": 3}})
        self.assertEqual((s, r["items"][-1]["price"]), (200, 900))
        big = "품명\t수량\t단가\n" + "\n".join(f"자석{i}\t1\t10" for i in range(pumui.MAX_ITEMS))
        n = len(r["items"])
        self.assertEqual(self.req("POST", "/api/pumui/paste", {"text": big})[0], 400)
        self.assertEqual(len(self.req("GET", "/api/pumui")[1]["items"]), n)   # 앞쪽만 담기지 않음

    def test_locked_draft_is_left_alone(self):
        for name in pumui.LOCKED:
            s, r = self.req("POST", "/api/pumui/items", {"name": "비커", "qty": 2, "price": 3000, "fresh": True})
            first, n = r["draft"]["id"], len(r["items"])
            self.stage(first, name)
            self.assertEqual(self.req("POST", "/api/pumui/items", {"name": "자석", "price": 500})[0], 409)
            self.assertEqual(self.req("POST", "/api/pumui/items", {"name": " ", "fresh": True})[0], 400)
            self.assertEqual(self.req("GET", "/api/pumui")[1]["draft"]["id"], first)   # 품명이 없으면 새로 열지 않음
            s, r = self.req("POST", "/api/pumui/paste", {"text": "품명\t수량\t단가\n자석\t1\t500"})
            self.assertEqual((s, r["started"], len(r["items"])), (200, first, 1))
            self.stage(r["draft"]["id"], name)
            s, r = self.req("POST", "/api/pumui/items", {"name": "자석", "price": 500, "fresh": True})
            self.assertEqual((s, len(r["items"])), (200, 1))
            self.assertEqual(self.app.db.one("SELECT COUNT(*) AS n FROM pumui_items WHERE draft_id = ?", (first,))["n"], n)


class CaptureLockedTests(unittest.TestCase):
    setUpClass = classmethod(_Capture.setUpClass.__func__)
    tearDownClass = classmethod(_Capture.tearDownClass.__func__)
    req, ext = _Capture.req, _Capture.ext

    def test_extension_item_goes_to_new_draft(self):
        self.req("POST", "/api/capture", {"action": "enable"})
        s, r = self.req("POST", "/api/pumui/items", {"name": "비커", "qty": 2, "price": 3000})
        first = r["draft"]["id"]
        with self.app.db.lock, self.app.db.conn:
            self.app.db.conn.execute("UPDATE pumui_drafts SET stage = 'approval' WHERE id = ?", (first,))
        s, r = self.ext("POST", "/capture/item", {"name": "자석", "qty": 1, "price": 500})
        self.assertEqual((s, r["count"], r["total"]), (200, 1, 500))
        self.assertIn("새 품의", r["title"])
        now = self.req("GET", "/api/pumui")[1]
        self.assertNotEqual(now["draft"]["id"], first)
        s, r = self.ext("POST", "/capture/item", {"name": "집게", "qty": 1, "price": 500})
        self.assertEqual(r["count"], 2)   # 다음 물건은 같은 새 품의에


if __name__ == "__main__":
    unittest.main()
