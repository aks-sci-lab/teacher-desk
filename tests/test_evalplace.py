"""문서로 수행평가 만들기: 어느 평가에 쓸지 짐작·빈 평가에만 채우기 (desk/evalplace.py, 2026-12-28)."""
import json
import unittest

from desk import evalplace, evalplan, evalterm, evalwb
from tests.test_evalwb import ApiTests as _Base


class PlaceTests(_Base):
    def setUp(self):
        super().setUp()
        db = self.app.db
        for table in ("eval_draft", "eval_area", "eval_plan", "eval_subject"):   # 서버 하나를 시험끼리 같이 씀
            db.execute(f"DELETE FROM {table}")
        y, t = evalplan.current_term()
        self.sci = evalplan.save_subject(db, None, {"name": "통합과학2", "grade": "1학년", "classes": "1~4반"})
        self.phy = evalplan.save_subject(db, None, {"name": "물리학1", "grade": "2학년", "classes": "1~3반"})
        self.adv = evalplan.save_subject(db, None, {"name": "고급물리학", "grade": "3학년"})
        for s in (self.sci, self.phy, self.adv):
            evalterm.join(db, s["id"], y, t)
        add = lambda s, **v: evalplan.add_area(db, evalplan.get_plan(db, s["id"], y, t)["id"], v)  # noqa: E731
        self.energy = add(self.sci, kind="perf", label="수행 A", title="신재생 에너지 탐구")
        self.gene = add(self.sci, kind="perf", label="수행 B", title="유전자 발표")
        self.wave = add(self.phy, kind="perf", label="수행 A", title="파동 실험 보고서")
        add(self.phy, kind="perf", label="수행 B", title="남의 몫", owner="other")
        add(self.phy, kind="written", label="지필 1차", title="중간고사")

    def pick(self, name, text=""):
        st, r = self.req("POST", "/api/evalwb/places", {"name": name, "text": text})
        self.assertEqual(st, 200)
        return r["pick"] and (r["pick"]["area_id"] or -r["pick"]["subject_id"]), r["places"]

    def send(self, name="활동지.txt", **meta):
        return self.raw("/api/evalwb/from-doc", "1. 장점을 쓰시오.".encode(), {"name": name, "mode": "paper", **meta})

    def test_places_only_my_perf_rows(self):
        _, rows = self.pick("x.hwpx")
        self.assertEqual({r["title"] for r in rows}, {"신재생 에너지 탐구", "유전자 발표", "파동 실험 보고서", ""})
        self.assertEqual([r["subject"] for r in rows if not r["area_id"]], ["고급물리학"])   # 줄이 없는 과목은 과목에만

    def test_guess(self):
        self.assertEqual(self.pick("신재생에너지 탐구 활동지.hwpx")[0], self.energy["id"])
        self.assertEqual(self.pick("활동지.hwpx", "물리학Ⅰ 수행평가\n파동 실험 결과를 쓰시오")[0], self.wave["id"])
        self.assertEqual(self.pick("고급물리학 해설지.hwpx")[0], -self.adv["id"])
        self.assertIsNone(self.pick("통합과학2 수행평가.hwpx")[0])      # 같은 과목 줄이 둘이라 뚜렷하지 않음
        self.assertIsNone(self.pick("가정통신문.hwpx", "학부모 상담 주간 안내")[0])

    def test_area_doc_fills_empty_then_adds(self):
        did = self.req("POST", "/api/evalwb", {"title": "신재생 에너지 탐구", "mode": "tablet", "area_id": self.energy["id"]})[1]["id"]
        st, r = self.send(area_id=self.energy["id"])
        self.assertEqual((st, r["draft"]["id"], r["draft"]["title"], r["draft"]["sheet"]["mode"]), (200, did, "신재생 에너지 탐구", "paper"))
        self.assertTrue(r["src"])
        self.assertEqual((r["draft"]["area_id"], r["draft"]["subject_id"]), (self.energy["id"], self.sci["id"]))
        st, r2 = self.send("둘째 활동지.txt", area_id=self.energy["id"])      # 이미 문서를 넣은 평가는 그대로 두고 하나 더
        self.assertEqual((st, r2["draft"]["title"]), (200, "둘째 활동지"))
        self.assertNotEqual(r2["draft"]["id"], did)
        self.assertEqual(evalwb.get_draft(self.app.db, did)["plan_name"], "활동지.txt")
        self.assertTrue(self.req("GET", f"/api/evalwb/docs?area={self.energy['id']}")[1]["used"])
        self.assertFalse(self.req("GET", f"/api/evalwb/docs?area={self.gene['id']}")[1]["used"])

    def test_never_overwrites(self):
        sheet = {"pages": [{"acts": [{"t": "가", "items": [{"id": "a", "kind": "lines", "ask": "쓰기"}]}]}]}
        d = self.req("POST", "/api/evalwb", {"title": "쓰던 평가", "mode": "tablet", "area_id": self.gene["id"], "sheet": sheet})[1]
        before = json.dumps(evalwb.get_draft(self.app.db, d["id"])["sheet"])
        self.assertEqual(self.send(draft_id=d["id"])[0], 400)
        self.assertNotEqual(self.send(area_id=self.gene["id"])[1]["draft"]["id"], d["id"])
        self.assertEqual(json.dumps(evalwb.get_draft(self.app.db, d["id"])["sheet"]), before)

    def test_subject_only_and_bad_file(self):
        r = self.send(subject_id=self.adv["id"])[1]
        self.assertEqual((r["draft"]["area_id"], r["draft"]["subject_id"]), (None, self.adv["id"]))
        n = len(evalwb.list_drafts(self.app.db))
        self.assertEqual(self.send("표.xlsx")[0], 400)
        self.assertEqual(len(evalwb.list_drafts(self.app.db)), n)   # 못 쓰는 파일이면 빈 평가를 남기지 않음

    def test_made_docs(self):
        outs = [{"name": "가정통신문.hwpx", "at": ""}, {"name": "표.xlsx", "at": ""}, {"name": "유전자 활동지.hwpx", "at": ""}]
        self.assertEqual([o["name"] for o in evalplace.made_docs(outs, self.gene)], ["유전자 활동지.hwpx", "가정통신문.hwpx"])


for _n in [n for n in dir(_Base) if n.startswith("test_")]:   # 바탕 시험은 test_evalwb 에서 돎
    if _n not in PlaceTests.__dict__:
        setattr(PlaceTests, _n, None)
del _Base

if __name__ == "__main__":
    unittest.main()
