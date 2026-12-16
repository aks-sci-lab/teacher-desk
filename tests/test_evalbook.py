"""모든 반 답을 엑셀 하나로(desk/evalbook.py, /api/evalwb/<id>/answers-all, 2026-12-16) 시험 — 가짜 Firebase·가짜 학생(김가온·이하늘)."""
import json
import unittest

from desk import evalbook, xlsx
from desk.api.evalseats import _seats
from tests import test_server
from tests.fake_firebase import FakeFirebase


class AnswersAllTests(test_server.ServerTests):
    def test_one_book_all_classes(self):
        st, d = self.req("POST", "/api/evalwb", {"mode": "self"})
        d["sheet"]["mode"] = "tablet"   # 인증코드 길은 태블릿 평가로 시험(설문은 공통 QR — tests/test_selfseat.py)
        self.req("PUT", f"/api/evalwb/{d['id']}", {"sheet": d["sheet"]})
        did = d["id"]
        fake = FakeFirebase()
        try:
            self.env.config.values.update(fake.config_values())
            self.req("POST", "/api/evalcloud", {"action": "create", "email": "a@b.kr", "password": "pw-123456"})
            first = self.req("POST", f"/api/evalwb/{did}/publish", {"count": 2, "class_name": "2학년 1반"})[1]["eval_id"]
            r = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "add", "name": "2학년 2반", "count": 1})[1]
            second = r["classes"][-1]["eval_id"]
            item = self.req("GET", f"/api/evalwb/{did}")[1]["sheet"]["pages"][0]["acts"][0]["items"][0]["id"]
            # 받아 온 답(이 PC 에 가짜로): 1반 한 명은 '=' 로 시작하는 글 → 수식이 되면 안 됨
            for eid, label, text in ((first, "1 김가온", "=HYPERLINK(\"x\")"), (second, "1 이하늘", "실험이 재미있었다")):
                code = self.app.db.one("SELECT code FROM eval_seat WHERE eval_id = ? ORDER BY rowid", (eid,))["code"]
                self.app.db.execute("UPDATE eval_seat SET label = ?, serial = 1, status = 'submitted' WHERE eval_id = ? AND code = ?", (label, eid, code))
                self.app.db.execute("INSERT INTO eval_answer (eval_id, code, item, t) VALUES (?,?,?,?)", (eid, code, item, json.dumps(text)))

            st, data = self.req("GET", f"/api/evalwb/{did}/answers-all")
            self.assertEqual(st, 200)
            book = xlsx.read(data)
            self.assertEqual([s["name"] for s in book], ["전체", "2-1", "2-2"])   # 반 이름은 한 양식(12-16)
            whole = book[0]["rows"]
            self.assertEqual(whole[0][:3], ["반", "일련번호", "학생"])
            self.assertEqual(len(whole), 1 + 3)   # 1반 2자리 + 2반 1자리
            self.assertEqual([r[0] for r in whole[1:]], ["2-1", "2-1", "2-2"])
            flat = json.dumps(whole, ensure_ascii=False)
            self.assertIn("이하늘", flat)
            self.assertIn('=HYPERLINK', flat)
            self.assertNotIn("<f>", __import__("zipfile").ZipFile(__import__("io").BytesIO(data)).read("xl/worksheets/sheet1.xml").decode())
            self.assertEqual(len(book[1]["rows"]), 1 + 2)
            self.assertEqual(book[1]["rows"][0][0], "일련번호")

            # 열린 반은 먼저 받아 오고, 받아 오지 못해도 이 PC 의 답으로 만듦
            self.app.db.execute("UPDATE eval_cloud SET status = 'open' WHERE eval_id = ?", (second,))
            fake.fail = "500"
            data, info = evalbook.build(self.app.db, self.app.evalcloud, _seats(self.app), did, first)
            self.assertEqual(info["pull_failed"], ["2-2"])
            self.assertIn("이하늘", json.dumps(xlsx.read(data)[0]["rows"], ensure_ascii=False))
            fake.fail = None
        finally:
            self.req("POST", "/api/evalcloud", {"action": "disconnect"})
            fake.close()

    def test_needs_published_eval(self):
        st, d = self.req("POST", "/api/evalwb", {"mode": "self"})
        d["sheet"]["mode"] = "tablet"   # 인증코드 길은 태블릿 평가로 시험(설문은 공통 QR — tests/test_selfseat.py)
        self.req("PUT", f"/api/evalwb/{d['id']}", {"sheet": d["sheet"]})
        self.assertEqual(self.req("GET", f"/api/evalwb/{d['id']}/answers-all")[0], 400)


if __name__ == "__main__":
    unittest.main()
