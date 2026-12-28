"""학교 전체 명렬 한 곳(desk/api/roster.py·desk/evalroster.py, 2026-12-16 선생님 "앱 자체에 명렬 업로드 기능을 만들고 필요하면 명렬을 읽어 오도록").
가짜 이름만(김가온·이하늘…), 가짜 Firebase."""
import base64
import json
import unittest

from desk import evalroster, schoolyear, server, xlsxedit
from tests import test_server
from tests.fake_firebase import FakeFirebase


class ParseTests(unittest.TestCase):
    def test_parse_forms(self):
        rows = evalroster.parse_whole(evalroster.text_rows(
            "학번\t이름\n10101\t김가온\n1 2 3 박나래\n2\t5\t최바다\n10101\t김가온\n\n이름만"), grade=2)
        self.assertEqual([(r["g"], r["ban"], r["no"], r["name"]) for r in rows],
                         [(1, 1, 1, "김가온"), (1, 2, 3, "박나래"), (2, 2, 5, "최바다")])   # 겹친 줄·학번 없는 줄은 뺌
        self.assertEqual(evalroster.parse_whole([["10101.0", "김가온"]])[0]["id"], "10101")   # 엑셀 숫자


    def test_numbered_names_and_total_line(self):
        rows = server.parse_roster("번호 이름 연락처\n5번 가온이 010-1111-2222\n6. 하늘이\n7\t계수민\n합계 25\n총원\t24명")
        self.assertEqual([(r["number"], r["name"]) for r in rows], [(5, "가온이"), (6, "하늘이"), (7, "계수민")])


class ApiTests(test_server.ServerTests):
    def roster(self):
        row = self.app.db.one("SELECT value FROM exam_kv WHERE dbn = 'essay-grader' AND store = 'k' AND key = 'ROSTER'")
        return json.loads(row["value"]) if row else []

    def test_whole_roster_upload_migrate_and_refill(self):
        # 처음 한 번: 우리 반 명단(1학년 3반)을 전체 명렬로 옮김 — 요약에는 이름이 없음
        self.env.config.values.update({"grade": "1", "class_no": "3"})
        self.app.db.replace_students([{"number": 1, "name": "김가온"}, {"number": 2, "name": "이하늘"}])
        st, r = self.req("GET", "/api/roster")
        self.assertEqual((st, r["grades"]), (200, {"1": {"students": 2, "classes": 1, "year": schoolyear.of(), "mine": False}}))
        self.assertNotIn("김가온", json.dumps(r, ensure_ascii=False))
        self.assertEqual(len(self.roster()), 2)
        self.req("GET", "/api/roster")
        self.assertEqual(len(self.roster()), 2)   # 두 번 옮기지 않음
        # 교육과정 창이 읽는 한 학년 명렬(점검 96): 이 PC 안에서만, 학년을 꼭 적어야 함
        self.assertEqual(self.req("GET", "/api/roster/names?grade=1")[1]["students"][0], {"grade": "1", "classroom": "3", "number": "1", "name": "김가온"})
        self.assertEqual(self.req("GET", "/api/roster/names?grade=2")[1]["students"], [])
        self.assertEqual(self.req("GET", "/api/roster/names")[0], 400)
        # 붙여 넣기·CSV(CP949)·엑셀 — 올린 학년만 바뀜
        self.assertEqual(self.req("POST", "/api/roster", {"text": "아무 글"})[0], 400)
        self.assertEqual(self.req("POST", "/api/roster", {})[0], 400)
        st, r = self.req("POST", "/api/roster", {"text": "20101\t박나래\n20102\t최바다"})
        self.assertEqual((st, r["saved"], r["saved_grades"]), (200, 2, [2]))
        self.assertEqual(r["grades"]["1"]["students"], 2)   # 1학년은 그대로
        csv = "반,번호,이름\n1,1,김가온\n1,2,이하늘\n2,1,정새벽\n".encode("cp949")
        st, r = self.req("POST", "/api/roster", {"file": base64.b64encode(csv).decode(), "name": "명렬.csv", "grade": 1})
        self.assertEqual((st, r["grades"]["1"]), (200, {"students": 3, "classes": 2, "year": schoolyear.of(), "mine": False}))   # 1학년을 통째로 바꿈(옛 3반 줄 빠짐)
        book = xlsxedit.write_blank([{"name": "명렬", "rows": [["학번", "이름"], ["10101", "김가온"], ["10102", "이하늘"], ["10103", "박나래"]]}])
        st, r = self.req("POST", "/api/roster", {"file": base64.b64encode(book).decode(), "name": "명렬.xlsx"})
        self.assertEqual((st, r["saved"]), (200, 3))
        self.assertEqual(self.req("POST", "/api/roster", {"file": base64.b64encode(b"x").decode(), "name": "명렬.xls"})[0], 400)
        logs = json.dumps([dict(x) for x in self.app.db.query("SELECT * FROM logs")], ensure_ascii=False)
        self.assertNotIn("김가온", logs)   # 기록에는 이름을 남기지 않음
        # 평가: 명렬 없이 35자리로 먼저 만든 반 → 전체 명렬을 올린 뒤 [refill] 로 채우고 남는 코드는 지움
        st, d = self.req("POST", "/api/evalwb", {"mode": "self"})
        d["sheet"]["mode"] = "tablet"   # 인증코드 길은 태블릿 평가로 시험(설문은 공통 QR — tests/test_selfseat.py)
        self.req("PUT", f"/api/evalwb/{d['id']}", {"sheet": d["sheet"]})
        did = d["id"]
        fake = FakeFirebase()
        try:
            self.env.config.values.update(fake.config_values())
            self.req("POST", "/api/evalcloud", {"action": "create", "email": "a@b.kr", "password": "pw-123456"})
            self.req("POST", f"/api/evalwb/{did}/publish", {"count": 35, "class_name": "1-4"})   # 1-4 는 명렬에 없음
            self.assertEqual(self.req("GET", f"/api/evalwb/{did}")[1]["classes"][0]["seats"], 35)
            self.req("POST", "/api/roster", {"text": "10401\t김가온\n10402\t이하늘"})
            st, r = self.req("POST", f"/api/evalwb/{did}/classes", {"action": "refill"})
            self.assertEqual((st, r["filled"]), (200, 1))
            c = r["classes"][0]
            self.assertEqual((c["seats"], c["named"]), (2, 2))
        finally:
            self.req("POST", "/api/evalcloud", {"action": "disconnect"})
            fake.close()


if __name__ == "__main__":
    unittest.main()
