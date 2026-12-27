"""수행평가 작업대(desk/evalwb.py·desk/api/evalwb.py, D3) 시험: 블록 JSON 정리·AI 답 읽기·저장·평가 올리기(가짜 Firebase)."""
import json
import unittest
from unittest.mock import patch

from desk import evaltake, evalterm, evalwb
from desk.evalwb import WbError
from tests import test_server
from tests.fake_firebase import FakeFirebase

SHEET = {
    "v": 1, "title": "에너지 수행평가", "subject": "에너지", "intro": "안내", "extra": "버림",
    "pages": [{"per": "1차시", "acts": [
        {"t": "1. AI 대화", "items": [{"id": "p1", "kind": "ai", "ask": "AI 에게", "limit": 99, "qMax": 5, "el": [1, 9], "goal": "목표"}]},
        {"t": "2. 고르기", "items": [{"id": "p1", "kind": "choice", "opts": ["가", "나", "다"], "ans": [2, 7], "note": "정답은 다", "el": [2]},
                                    {"id": "bad id!", "kind": "nope", "text": "x"}, {"kind": "box"}]},
    ]}],
    "rubric": [{"name": "질문", "levels": [{"lv": "상", "desc": "예시 발화", "pts": 5}, {"pts": 3}]}, {"name": "선택"}],
}


class SheetTests(unittest.TestCase):
    def test_clean_keeps_teacher_fields_and_fixes_ids(self):
        s = evalwb.clean_sheet(SHEET)
        items = [it for a in s["pages"][0]["acts"] for it in a["items"]]
        self.assertEqual([i["id"] for i in items], ["p1", "q2", "q3", "q4"])      # 겹친 번호·틀린 번호는 새로
        self.assertEqual([i["kind"] for i in items], ["ai", "choice", "info", "draw"])
        self.assertNotIn("limit", items[0])                                     # 학생 AI 값은 블록이 아니라 평가 전체(sheet.ai)로 옮김
        self.assertEqual((s["ai"]["n"], s["ai"]["qMax"]), (50, 20))
        self.assertEqual(items[0]["el"], [1])                                   # 기준표에 없는 9번은 뺌
        self.assertEqual(items[1]["ans"], [2])
        self.assertEqual(items[1]["note"], "정답은 다")
        self.assertNotIn("extra", s)
        self.assertEqual([r["n"] for r in s["rubric"]], [1, 2])
        self.assertEqual(s["rubric"][1]["levels"][0]["lv"], "상")               # 단계가 없으면 상·중·하 기본
        self.assertEqual(s["rubric"][0]["levels"][1]["lv"], "중")

    def test_decimal_level_points_are_kept(self):
        """2.5점을 2점으로 바꿔 저장하던 것(점검 2026-12-24 의 32)."""
        levels = [{"pts": v} for v in (6, 2.5, "3.5", 0.5, 1.256, 200)]
        got = [lv["pts"] for lv in evalwb.clean_rubric([{"name": "가", "levels": levels}])[0]["levels"]]
        self.assertEqual(got, [6, 2.5, 3.5, 0.5, 1.26, 100])
        self.assertIsInstance(got[0], int)
        bad = [{"pts": v} for v in (None, "가", float("nan"), -1)]
        self.assertEqual([lv["pts"] for lv in evalwb.clean_rubric([{"levels": bad}])[0]["levels"]], [0, 0, 0, 0])
        s = evalwb.clean_sheet({"rubric": [{"name": "가", "levels": [{"lv": "상", "pts": 2.5}, {"lv": "하", "pts": 1}]}]})
        self.assertEqual(evaltake.elements(s)[0]["max"], 2.5)

    def test_student_ai_settings_whole_eval_and_off_blocks(self):
        """학생 AI 모듈(D5): 설정은 평가 전체 하나, 블록은 켬·끔만. 꺼 둔 AI 칸은 학생에게 안 보냄."""
        raw = {"ai": {"n": 7, "minAsk": 2, "qMin": 5, "qMax": 150, "guard": False}, "pages": [{"acts": [{"items": [
            {"id": "a1", "kind": "ai", "goal": "목표", "role": "옛 역할", "limit": 3}, {"id": "a2", "kind": "ai", "off": True}]}]}]}
        s = evalwb.clean_sheet(raw)
        self.assertEqual(s["ai"], {"n": 7, "minAsk": 2, "qMin": 5, "qMax": 150, "guard": False})
        a1, a2 = s["pages"][0]["acts"][0]["items"]
        self.assertEqual(a1, {"id": "a1", "kind": "ai", "goal": "목표"})
        self.assertNotIn("role", a1)
        self.assertTrue(a2["off"])
        st = evalwb.student_sheet(raw, "이름")
        self.assertEqual([i["id"] for i in st["pages"][0]["acts"][0]["items"]], ["a1"])
        self.assertEqual(evalwb.clean_sheet({"pages": []})["ai"], {"n": 5, "minAsk": 0, "qMin": 0, "qMax": 300, "guard": True})

    def test_student_sheet_drops_rubric_answer_and_note(self):
        s = evalwb.student_sheet(SHEET, "이름")
        text = json.dumps(s, ensure_ascii=False)
        self.assertNotIn("rubric", s)
        self.assertNotIn('"ans"', text)
        self.assertNotIn("정답은 다", text)
        self.assertNotIn("예시 발화", text)
        self.assertIn('"el"', text)                                             # 채점 요소 번호는 남김

    def test_parse_answer(self):
        reply, s = evalwb.parse_answer('```json\n{"reply": "만들었어요", "sheet": ' + json.dumps(SHEET) + "}\n```")
        self.assertEqual(reply, "만들었어요")
        self.assertEqual(evalwb.count_blocks(s), 4)
        reply, s = evalwb.parse_answer("앞 군말 " + json.dumps(SHEET))           # sheet 만 줘도 읽음
        self.assertIsNotNone(s)
        reply, s = evalwb.parse_answer('{"reply": "고칠 것 없어요", "sheet": null}')
        self.assertEqual((reply, s), ("고칠 것 없어요", None))
        reply, s = evalwb.parse_answer("그냥 글")
        self.assertEqual((reply, s), ("그냥 글", None))
        reply, s = evalwb.parse_answer("{깨진")
        self.assertIsNone(s)
        # 12-10 점검 고-3: 길어서 끊긴 답은 JSON 원문 대신 말만
        reply, s = evalwb.parse_answer('{"reply": "✅ 사실 오류 없음\\n⚠ 기준 모호", "sheet": {"pages": [{"acts": [')
        self.assertIsNone(s)
        self.assertNotIn('"sheet"', reply)
        self.assertIn("⚠ 기준 모호", reply)

    def test_prompt_clips_plan_and_includes_sheet(self):
        p = evalwb.build_prompt("draft", "", evalwb.clean_sheet(SHEET), "계획.hwp", "가" * (evalwb.PLAN_CHARS + 50),
                                [{"q": "앞 질문", "a": "앞 답"}])
        self.assertIn("[평가계획서: 계획.hwp]", p)
        self.assertIn("…(이하 생략)", p)
        self.assertIn("[지금 평가]", p)
        self.assertIn("교사: 앞 질문", p)
        self.assertNotIn("[지금 평가]", evalwb.build_prompt("draft", "", evalwb.blank_sheet()))   # 빈 평가는 안 보냄

    def test_ask_keeps_teacher_student_ai_settings_unless_ai_gives_them(self):
        cfg = {"ai_enabled": True, "ai_base": "http://x"}
        cur = {**SHEET, "ai": {"n": 9, "qMax": 120}}
        reply_sheet = {k: v for k, v in SHEET.items() if k != "ai"}
        with patch.object(evalwb.ai, "work_provider", return_value="claude_cli"), patch.object(evalwb.ai, "pick_model", return_value="m"), \
                patch.object(evalwb.ai, "model_label", return_value="M"), \
                patch.object(evalwb.ai, "ask", return_value=json.dumps({"reply": "됨", "sheet": reply_sheet})):
            r = evalwb.ask(None, cfg, "edit", question="2번 고쳐 줘", sheet=cur)
        self.assertEqual((r["sheet"]["ai"]["n"], r["sheet"]["ai"]["qMax"]), (9, 120))
        self.assertNotIn("_no_ai", r["sheet"])
        with patch.object(evalwb.ai, "work_provider", return_value="claude_cli"), patch.object(evalwb.ai, "pick_model", return_value="m"), \
                patch.object(evalwb.ai, "model_label", return_value="M"), \
                patch.object(evalwb.ai, "ask", return_value=json.dumps({"reply": "됨", "sheet": {**reply_sheet, "ai": {"n": 10}}})):
            r = evalwb.ask(None, cfg, "edit", question="질문 10번으로", sheet=cur)
        self.assertEqual(r["sheet"]["ai"]["n"], 10)

    def test_ask_uses_desk_ai_setting(self):
        cfg = {"ai_enabled": True, "ai_base": "http://x"}
        with patch.object(evalwb.ai, "work_provider", return_value="claude_cli"), \
                patch.object(evalwb.ai, "pick_model", return_value="cli:claude_cli:m"), \
                patch.object(evalwb.ai, "model_label", return_value="Claude"), \
                patch.object(evalwb.ai, "ask", return_value=json.dumps({"reply": "됐어요", "sheet": SHEET})) as ask:
            r = evalwb.ask(None, cfg, "draft", plan_name="계획.hwp", plan_text="성취기준 [10통과08-02]")
        self.assertEqual((r["reply"], r["model"]), ("됐어요", "Claude"))
        self.assertIn("[10통과08-02]", ask.call_args.args[2])
        self.assertEqual(ask.call_args.args[1], "cli:claude_cli:m")
        with self.assertRaises(WbError):
            evalwb.ask(None, {"ai_enabled": False, "ai_base": ""}, "review", sheet=SHEET)
        with self.assertRaises(WbError):
            evalwb.ask(None, cfg, "edit", question=" ")
        with self.assertRaises(WbError):
            evalwb.ask(None, cfg, "draft")


class ModeTests(unittest.TestCase):
    """0.6.147 D3b 치르는 방식(tablet·paper)."""
    def test_mode_kept_and_defaults_to_tablet(self):
        self.assertEqual(evalwb.clean_sheet(SHEET)["mode"], "tablet")          # 옛 평가 = 태블릿
        self.assertEqual(evalwb.clean_sheet({**SHEET, "mode": "paper"})["mode"], "paper")
        self.assertEqual(evalwb.clean_sheet({**SHEET, "mode": "hack"})["mode"], "tablet")
        self.assertEqual(evalwb.paper_conflicts(evalwb.clean_sheet(SHEET)), 1)   # AI 대화 블록 하나

    def test_prompt_tells_mode_and_ai_keeps_teacher_mode(self):
        paper = evalwb.blank_sheet("종이", "paper")
        self.assertIn("종이 활동지", evalwb.build_prompt("draft", "", paper, "활동지.hwpx", "1. 다음을 쓰시오"))
        self.assertIn("[치르는 방식] 태블릿", evalwb.build_prompt("draft", "", evalwb.blank_sheet(), "a", "b"))
        cfg = {"ai_enabled": True, "ai_base": "http://x"}
        with patch.object(evalwb.ai, "work_provider", return_value="claude_cli"), \
                patch.object(evalwb.ai, "pick_model", return_value="m"), patch.object(evalwb.ai, "model_label", return_value="M"), \
                patch.object(evalwb.ai, "ask", return_value=json.dumps({"reply": "됨", "sheet": {**SHEET, "mode": "tablet"}})) as ask:
            r = evalwb.ask(None, cfg, "draft", plan_name="활동지.hwpx", plan_text="문항", eval_mode="paper")
        self.assertIn("종이 활동지", ask.call_args.args[2])
        self.assertEqual(r["sheet"]["mode"], "paper")       # AI 가 바꾸지 못함

    def test_self_eval_template_scale_and_prompt(self):
        """0.6.167 학생 자기 평가서: 기본 틀(척도 + 글쓰기), 기준표 없음, 척도 블록 정리, AI 에게 '자기 평가서' 알림."""
        s = evalwb.self_template("과학 자기 평가")
        self.assertEqual((s["mode"], s["rubric"]), ("self", []))
        kinds = [it["kind"] for a in s["pages"][0]["acts"] for it in a["items"]]
        # 2026-12-09 선생님: 학기에 한 번 — 소감·새로 알게 된 내용·발전시킨 능력·협업·의미 있었던 경험(세특 참고)
        self.assertEqual(kinds, ["lines"] * 5)
        self.assertEqual([a["t"] for a in s["pages"][0]["acts"]],
                         [f"{n}. {t}" for n, (t, _) in enumerate(evalwb.SELF_ITEMS, 1)])
        self.assertIn("협업 경험", s["pages"][0]["acts"][3]["t"])
        used = set()
        it = evalwb.clean_item({"kind": "scale", "rows": "가\n나", "lv": ["예"]}, used)
        self.assertEqual((it["rows"], it["lv"]), (["가", "나"], list(evalwb.SCALE_LEVELS)))
        self.assertEqual(evalwb.clean_item({"kind": "scale", "lv": ["좋음", "나쁨"]}, used)["lv"], ["좋음", "나쁨"])
        self.assertIn("자기 평가서", evalwb.build_prompt("edit", "문항 하나 더", s))
        self.assertNotIn("rubric", evalwb.student_sheet(s, "t"))

    def test_attach_src(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            evalwb.attach_src(d, 3, "활동지.hwpx", b"PK..")
            self.assertEqual(evalwb.src_file(d, 3).name, "3.hwpx")
            evalwb.attach_src(d, 3, "다시.docx", b"PK..")       # 바꾸면 앞 것은 지움
            self.assertEqual(evalwb.src_file(d, 3).name, "3.docx")
            with self.assertRaises(WbError):
                evalwb.attach_src(d, 3, "그림.png", b"x")
            evalwb.drop_src(d, 3)
            self.assertIsNone(evalwb.src_file(d, 3))


class ApiTests(test_server.ServerTests):
    def raw(self, path, data, meta):
        import http.client
        from urllib.parse import quote
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=15)
        c.request("POST", path, body=data, headers={
            "Host": f"127.0.0.1:{self.port}", "X-Desk-Token": self.app.token,
            "Content-Type": "application/octet-stream",
            "X-Desk-Meta": quote(json.dumps(meta, ensure_ascii=False))})
        res = c.getresponse()
        body = json.loads(res.read().decode("utf-8"))
        c.close()
        return res.status, body

    def test_new_eval_mode_and_send_doc(self):
        st, d = self.req("POST", "/api/evalwb", {"title": "종이 평가", "mode": "paper"})
        self.assertEqual((st, d["sheet"]["mode"]), (200, "paper"))
        self.assertEqual(self.req("POST", "/api/evalwb", {"mode": "hack"})[0], 400)
        self.assertIn("paper", [x["mode"] for x in self.req("GET", "/api/evalwb")[1]["drafts"]])

        text = "1. 재생에너지의 장점을 쓰시오.\n2. 한계를 쓰시오.\n".encode("utf-8")
        self.assertEqual(self.raw("/api/evalwb/from-doc", text, {"name": "에너지 활동지.txt"})[0], 400)   # 방식 안 고름
        st, r = self.raw("/api/evalwb/from-doc", text, {"name": "에너지 활동지_고침.txt", "mode": "tablet"})
        self.assertEqual(st, 200)
        self.assertIn("재생에너지", r["text"])
        self.assertTrue(r["src"])
        did = r["draft"]["id"]
        self.assertEqual((r["draft"]["title"], r["draft"]["plan_name"], r["draft"]["sheet"]["mode"]), ("에너지 활동지", "에너지 활동지_고침.txt", "tablet"))
        self.assertTrue(self.req("GET", f"/api/evalwb/{did}")[1]["src"])
        src = evalwb.src_file(self.app.config.data_dir, did)
        self.assertEqual(src.read_bytes(), text)
        self.assertEqual(self.req("DELETE", f"/api/evalwb/{did}")[0], 200)
        self.assertFalse(src.exists())                       # 평가를 지우면 붙인 원본도
        self.assertNotEqual(self.raw("/api/evalwb/from-doc", b"", {"name": "a.txt", "mode": "paper"})[0], 200)

        with patch("desk.evalwb.ask", return_value={"reply": "됨", "sheet": None, "model": "가짜"}) as ask:
            self.req("POST", "/api/evalwb/ai", {"mode": "draft", "plan_text": "문항", "eval_mode": "paper"})
        self.assertEqual(ask.call_args.args[-2], "paper")

    def test_new_self_eval(self):
        st, d = self.req("POST", "/api/evalwb", {"mode": "self"})
        self.assertEqual((st, d["title"], d["sheet"]["mode"]), (200, "자기 평가서", "self"))
        self.assertEqual(d["sheet"]["pages"][0]["acts"][0]["items"][0]["kind"], "lines")
        self.assertIn("self", [x["mode"] for x in self.req("GET", "/api/evalwb")[1]["drafts"]])

    def test_draft_crud_ai_and_publish(self):
        st, d = self.req("POST", "/api/evalwb", {"title": "새 수행평가"})
        self.assertEqual(st, 200)
        did = d["id"]
        self.assertEqual(self.req("GET", "/api/evalwb")[1]["drafts"][0]["id"], did)
        st, d = self.req("PUT", f"/api/evalwb/{did}", {"title": "에너지", "sheet": SHEET, "plan_name": "계획.hwp"})
        self.assertEqual((st, d["title"], d["plan_name"]), (200, "에너지", "계획.hwp"))
        self.assertEqual(self.req("PUT", f"/api/evalwb/{did}", {"title": ""})[0], 400)
        st, d = self.req("GET", f"/api/evalwb/{did}")
        self.assertEqual((st, d["cloud"], d["cloud_eval"]), (200, False, None))
        self.assertEqual(evalwb.count_blocks(d["sheet"]), 4)

        with patch("desk.evalwb.ask", return_value={"reply": "검토했어요", "sheet": None, "model": "가짜"}) as ask:
            st, r = self.req("POST", "/api/evalwb/ai", {"mode": "review", "sheet": d["sheet"], "history": [{"q": "a", "a": "b"}]})
        self.assertEqual((st, r["reply"]), (200, "검토했어요"))
        self.assertEqual(ask.call_args.args[2], "review")
        self.assertEqual(self.req("POST", "/api/evalwb/ai", {"mode": "nope"})[0], 400)

        # 클라우드 연결 전에는 올리지 못함
        self.assertEqual(self.req("POST", f"/api/evalwb/{did}/publish", {"count": 3})[0], 400)
        fake = FakeFirebase()
        try:
            self.env.config.values.update(fake.config_values())
            self.req("POST", "/api/evalcloud", {"action": "create", "email": "a@b.kr", "password": "pw-123456"})
            st, r = self.req("POST", f"/api/evalwb/{did}/publish", {"count": 3})
            self.assertEqual(st, 200)
            self.assertEqual(len(r["seats"]), 3)
            self.assertEqual(r["cloud_eval"]["status"], "draft")
            pub = json.dumps(fake.docs[f"evals/{r['eval_id']}/pub/sheet"], ensure_ascii=False)
            self.assertNotIn("예시 발화", pub)       # 기준표는 클라우드로 안 감
            self.assertNotIn("정답은 다", pub)
            st, d = self.req("GET", f"/api/evalwb/{did}")
            self.assertEqual((d["eval_id"], len(d["seats"])), (r["eval_id"], 3))
            self.assertNotIn("uid", d["seats"][0])
            # 다시 올리면 같은 평가, 자리는 늘리기만
            st, r2 = self.req("POST", f"/api/evalwb/{did}/publish", {"count": 2})
            self.assertEqual((st, r2["eval_id"], len(r2["seats"])), (200, r["eval_id"], 5))
            self.assertEqual(self.req("POST", f"/api/evalwb/{did}/publish", {"count": "x"})[0], 400)
        finally:
            self.req("POST", "/api/evalcloud", {"action": "disconnect"})
            fake.close()

        # 빈 평가는 올리지 않음
        st, e = self.req("POST", "/api/evalwb", {"title": "빈 것"})
        self.assertEqual(self.req("DELETE", f"/api/evalwb/{e['id']}")[0], 200)
        self.assertEqual(self.req("GET", f"/api/evalwb/{e['id']}")[0], 400)
        self.assertEqual(self.req("DELETE", f"/api/evalwb/{did}")[0], 200)
        self.assertEqual(self.req("GET", "/api/evalwb", token=False)[0], 401)


if __name__ == "__main__":
    unittest.main()

    def test_eval_home_plan_api(self):
        st, s = self.req("POST", "/api/evalplan/subject", {"name": "물리학", "grade": "2학년", "classes": "1~3반"})
        self.assertEqual(st, 200)
        self.assertEqual(self.req("POST", "/api/evalplan/subject", {"name": ""})[0], 400)
        st, h = self.req("GET", f"/api/evalhome?subject={s['id']}&year=2027&term=1")
        self.assertEqual((st, h["subject"]["name"], h["areas"]), (200, "물리학", []))
        pid = h["plan"]["id"]
        st, a = self.req("POST", f"/api/evalplan/plan/{pid}/area", {"kind": "perf", "label": "수행 A", "title": "운동 실험", "ratio": 40})
        self.assertEqual((st, a["ratio"]), (200, 40))
        self.assertEqual(self.req("POST", f"/api/evalplan/plan/{pid}/area", {"kind": "nope"})[0], 400)
        self.assertEqual(self.req("PUT", f"/api/evalplan/plan/{pid}", {"status": "done", "note": "결시생은 인정점"})[1]["status"], "done")
        st, d = self.req("POST", "/api/evalwb", {"title": "운동 실험", "mode": "tablet", "area_id": a["id"]})
        self.assertEqual((st, d["area_id"], d["subject_id"]), (200, a["id"], s["id"]))
        self.assertEqual(self.req("POST", "/api/evalwb", {"area_id": 99999})[0], 400)
        h = self.req("GET", f"/api/evalhome?subject={s['id']}&year=2027&term=1")[1]
        self.assertEqual(h["areas"][0]["drafts"][0]["id"], d["id"])
        self.assertIn(s["id"], h["in_term"])   # 계획서에 줄이 있으면 그 학기 과목(과목 칩, 12-22 학기 구분)
        self.assertNotIn(s["id"], self.req("GET", f"/api/evalhome?subject={s['id']}&year=2030&term=2")[1]["in_term"])
        st, d2 = self.req("POST", "/api/evalwb", {"title": "옛 평가"})
        self.assertEqual(self.req("PUT", f"/api/evalwb/{d2['id']}/link", {"area_id": a["id"]})[0], 200)
        self.assertEqual(self.req("PUT", f"/api/evalplan/area/{a['id']}", {"ratio": 100})[1]["ratio"], 100)
        self.assertEqual(self.req("POST", f"/api/evalplan/plan/{pid}/order", {"ids": [a["id"]]})[0], 200)
        self.assertEqual(self.req("POST", f"/api/evalplan/plan/{pid}/order", {"ids": [1, 2, 3]})[0], 400)
        self.assertEqual(self.req("DELETE", f"/api/evalplan/area/{a['id']}")[0], 200)
        st, u = self.req("GET", f"/api/evalterm/usage?subject={s['id']}")
        self.assertEqual((st, u["drafts"], u["open"]), (200, 2, []))
        st, gone = self.req("DELETE", f"/api/evalplan/subject/{s['id']}")
        self.assertEqual(st, 200)
        loose = {x["id"] for x in self.req("GET", "/api/evalhome")[1]["loose"]}
        self.assertTrue({d["id"], d2["id"]} <= loose)              # 평가는 지우지 않음
        self.assertEqual(self.req("POST", "/api/evalterm/restore", {"id": gone["trash_id"]})[0], 200)   # 30일 안엔 되돌리기
        self.assertEqual(self.req("GET", "/api/evalhome")[1]["subjects"][0]["name"], "물리학")
        self.assertEqual(self.req("POST", "/api/evalterm/leave", {"subject": s["id"]})[0], 400)   # 학기 없이 빼기 안 됨
        self.assertEqual(self.req("GET", "/api/evalhome?subject=x")[0], 400)


class PlanTests(unittest.TestCase):
    """V1 평가 홈: 과목 → 학기 계획서 → 영역 줄, 내 담당만 평가, 옛 평가 잇기 (desk/evalplan.py)."""

    def setUp(self):
        import tempfile
        from pathlib import Path
        from desk.db import DB
        self.tmp = tempfile.TemporaryDirectory()
        self.db = DB(Path(self.tmp.name) / "desk.db")

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def test_ai_draft_knows_its_plan_row(self):
        """12-10 점검 고-1: 수행 C 카드에서 만든 평가는 AI 에 그 줄(이름·비율·방법)이 같이 가서 맨 앞 수행 A 로 만들지 않음. 파일 없이도 초안."""
        from desk import evalplan
        s = evalplan.save_subject(self.db, None, {"name": "통합과학1", "grade": "1학년", "classes": "1~2반"})
        pid = evalplan.home(self.db, s["id"], 2026, 2)["plan"]["id"]
        evalplan.add_area(self.db, pid, {"kind": "perf", "label": "수행 A", "title": "산과 염기 탐구 보고서", "ratio": 20})
        c = evalplan.add_area(self.db, pid, {"kind": "perf", "label": "수행 C", "title": "기후 변화 자료 해석 토론", "ratio": 15, "method": "토론·보고서"})
        d = evalwb.create_draft(self.db, "기후 변화 자료 해석 토론", area_id=c["id"], subject_id=s["id"])
        t = evalwb.target_text(self.db, d["id"])
        self.assertIn("과목: 통합과학1 · 1학년 학생", t)   # 점검 30
        self.assertIn("수행 C · 기후 변화 자료 해석 토론 · 반영 15%", t)
        self.assertIn("방법 토론·보고서", t)
        p = evalwb.build_prompt("draft", "", evalwb.blank_sheet(), "계획.hwp", "수행 A 산과 염기…", (), t)
        self.assertIn("[이 평가]", p)
        seen = []
        config = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1"}
        with patch.object(evalwb.ai, "work_provider", lambda c: "api"), patch.object(evalwb.ai, "pick_model", lambda c: "m"), \
                patch.object(evalwb.ai, "model_label", lambda m: m), \
                patch.object(evalwb.ai, "ask", lambda *a, **k: seen.append(a[2]) or '{"reply": "됐어요", "sheet": null}'):
            evalwb.ask(self.db, config, "draft", draft_id=d["id"])   # 파일·요청 없이 줄만으로
        self.assertIn("기후 변화 자료 해석 토론", seen[0])

    def test_term_and_classes(self):
        from datetime import date
        from desk import evalplan
        self.assertEqual(evalplan.current_term(date(2026, 12, 7)), (2026, 2))
        self.assertEqual(evalplan.current_term(date(2027, 2, 1)), (2026, 2))
        self.assertEqual(evalplan.current_term(date(2027, 3, 2)), (2027, 1))
        self.assertEqual(evalplan.parse_classes("1~5반, 7반"), [1, 2, 3, 4, 5, 7])
        self.assertEqual(evalplan.parse_classes("6-10반"), [6, 7, 8, 9, 10])
        self.assertEqual(evalplan.parse_classes(""), [])

    def test_term_self_eval_one_per_subject_term(self):
        """2026-12-09: 자기 평가서는 과목·학기에 하나 — 홈 카드, 다시 눌러도 같은 것, 다른 학기에는 안 보임."""
        from desk import evalplan
        s = evalplan.save_subject(self.db, None, {"name": "통합과학1", "grade": "1학년", "classes": "1~2반"})
        h = evalplan.home(self.db, s["id"], 2027, 1)
        self.assertIsNone(h["self"])
        d = evalplan.make_self(self.db, h["plan"]["id"])
        self.assertEqual((d["title"], d["sheet"]["mode"]), ("통합과학1 1학기 자기 평가서", "self"))
        self.assertEqual(evalplan.make_self(self.db, h["plan"]["id"])["id"], d["id"])
        h = evalplan.home(self.db, s["id"], 2027, 1)
        self.assertEqual(h["self"]["id"], d["id"])
        self.assertEqual(h["extra"], [])                     # 점수 없는 활동 칸에 겹쳐 나오지 않음
        h2 = evalplan.home(self.db, s["id"], 2027, 2)
        self.assertIsNone(h2["self"])
        self.assertEqual(h2["extra"], [])                    # 1학기 것은 2학기에 안 보임
        evalterm.delete_draft(self.db, d["id"])
        self.assertIsNone(evalplan.home(self.db, s["id"], 2027, 1)["self"])
        self.assertNotEqual(evalplan.make_self(self.db, h["plan"]["id"])["id"], d["id"])

    def test_plan_areas_checks_and_cards(self):
        from desk import evalplan
        from desk.evalplan import PlanError
        old = evalwb.create_draft(self.db, "옛 평가")                       # V1 전 평가 = 어디에도 안 붙음
        s = evalplan.save_subject(self.db, None, {"name": "통합과학1", "grade": "1학년", "classes": "1~10반", "teachers": "강이든"})
        h = evalplan.home(self.db, None, 2027, 1)
        self.assertEqual(h["subject"]["id"], s["id"])
        self.assertEqual([d["id"] for d in h["loose"]], [old["id"]])
        pid = h["plan"]["id"]
        self.assertIn("영역 줄이 없어요", h["checks"][0])
        evalplan.add_starter(self.db, pid)
        with self.assertRaises(PlanError):
            evalplan.add_starter(self.db, pid)
        rows = evalplan.areas(self.db, pid)
        self.assertEqual([r["ratio"] for r in rows], [30, 30, 20, 20])
        evalplan.save_area(self.db, rows[1]["id"], {"owner": "other", "teacher": "강이든", "when_text": "7/6"})
        evalplan.save_area(self.db, rows[2]["id"], {"owner": "split", "my_classes": "1~5반", "teacher": "강이든", "ratio": 25})
        with self.assertRaises(PlanError):
            evalplan.save_area(self.db, rows[0]["id"], {"owner": "hack"})
        h = evalplan.home(self.db, s["id"], 2027, 1)
        self.assertTrue(any("105%" in c for c in h["checks"]))
        self.assertTrue(any("유의점" in c for c in h["checks"]))
        self.assertEqual(h["areas"][2]["target"], 5)                        # 내 몫 반 수
        self.assertEqual(h["areas"][3]["target"], 10)                       # 내가 다 = 과목 반 전체
        # 영역 줄에서 평가 만들기 → 그 줄·과목에 붙음, 4단계 상태
        d = evalwb.create_draft(self.db, "탐구 보고서", None, "tablet", "", rows[2]["id"], s["id"])
        h = evalplan.home(self.db, s["id"], 2027, 1)
        card = h["areas"][2]["drafts"][0]
        self.assertEqual(card["id"], d["id"])
        self.assertEqual([x["id"] for x in card["steps"]], ["plan", "build", "run", "grade"])
        self.assertEqual(card["now"], "plan")
        evalwb.save_draft(self.db, d["id"], sheet=SHEET)
        card = evalplan.home(self.db, s["id"], 2027, 1)["areas"][2]["drafts"][0]
        self.assertEqual((card["steps"][0]["state"], card["now"]), ("done", "build"))
        # 다른 학기에는 안 보이고, 옛 평가는 과목에 붙이면 '계획서에 안 붙은' 에서 빠짐
        self.assertEqual(evalplan.home(self.db, s["id"], 2027, 2)["extra"], [])
        evalplan.link_draft(self.db, old["id"], None, s["id"])
        h = evalplan.home(self.db, s["id"], 2027, 1)
        self.assertEqual((h["loose"], [x["id"] for x in h["extra"]]), ([], [old["id"]]))
        # 줄을 지워도 평가는 남음, 과목을 지우면 평가는 다시 '안 붙은' 으로
        evalplan.delete_area(self.db, rows[2]["id"])
        self.assertEqual(evalwb.get_draft(self.db, d["id"])["area_id"], None)
        evalplan.delete_subject(self.db, s["id"])
        self.assertEqual(sorted(x["id"] for x in evalplan.home(self.db)["loose"]), sorted([old["id"], d["id"]]))

    def test_self_and_paper_stages(self):
        from desk import evalplan
        d = evalwb.create_draft(self.db, "자기 평가서", None, "self")
        r = self.db.one("SELECT * FROM eval_draft WHERE id = ?", (d["id"],))
        st = evalplan.stages(self.db, r)
        self.assertEqual([x["state"] for x in st["steps"]][0], "none")
        self.assertEqual((st["now"], st["next"]), ("build", "문항 고치기"))
        p = evalwb.create_draft(self.db, "종이", SHEET, "paper")
        st = evalplan.stages(self.db, self.db.one("SELECT * FROM eval_draft WHERE id = ?", (p["id"],)))
        self.assertEqual(st["now"], "run")

    def test_old_db_gets_link_columns(self):
        import sqlite3
        import tempfile
        from pathlib import Path
        from desk.db import DB
        with tempfile.TemporaryDirectory() as t:
            path = Path(t) / "old.db"
            c = sqlite3.connect(str(path))
            c.execute("CREATE TABLE eval_draft (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, sheet TEXT NOT NULL, "
                      "plan_name TEXT NOT NULL DEFAULT '', eval_id TEXT, updated_at TEXT NOT NULL)")
            c.execute("INSERT INTO eval_draft (title, sheet, updated_at) VALUES ('옛', '{}', '2026-12-01 10:00:00')")
            c.commit()
            c.close()
            db = DB(path)
            self.assertEqual(evalwb.list_drafts(db)[0]["area_id"], None)
            db.close()
