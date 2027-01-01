"""과목 세특 한 번에 쓰기(2026-12-16, desk/seteuk.py·seteuk_src.py): 수행평가 여럿 + 자기 평가서 → 학생마다 세특 한 편.
가짜 이름(김가온·이하늘·박나래)만. AI 는 가짜 ask 로 바꿔 끼워 보낸 글을 봄."""

import json
import tempfile
import unittest
from pathlib import Path

from desk import cliai, evaldash, evalplan, examstore, privacy, seteuk, seteuk_src, seteuk_text
from desk.db import DB

PAGES_A = [
    {"pid": "a1", "cls": "1반", "stu": {"id": "10101", "name": "김가온"},
     "res": {"q1": {"score": 4, "comment": "변인 통제를 스스로 설계함"}, "q2": {"score": 3}}},
    {"cls": "1반", "stu": {"id": "10102", "name": "이하늘"}, "absent": True},
]
SHEET_A = {"qs": [{"id": "q1", "pts": 5, "text": "실험 설계", "std": ["s1"]}, {"id": "q2", "pts": 5, "text": "결과 해석"}],
           "std": [{"id": "s1", "code": "[10통과01-01]", "text": "변인을 통제하여 실험을 설계한다"}],
           "pages": PAGES_A,
           "srk": 2, "sek": {"a1": {"t": "산과 염기 실험에서 지시약을 스스로 골라 김가온 학생이 탐구함."}},
           "srmemo": {"a1": "모둠 발표를 이끔"}}
PAGES_B = [{"pid": "b1", "cls": "1반", "stu": {"id": "10101", "name": "김가온"},
            "res": {"r1": {"score": 8, "elems": [{"no": 1, "lv": "상"}, {"no": 2, "lv": "중"}]}}}]
SHEET_B = {"qs": [{"id": "r1", "pts": 10, "type": "rubric", "text": "탐구 보고서", "rub": [{"name": "가설"}, {"name": "분석"}]}],
           "pages": PAGES_B,
           "srk": 2, "srep": [{"pid": "b1", "cls": "1반", "no": 1, "ai": {"acts": ["빛의 굴절을 측정함"], "learn": "오차를 줄이는 법을 앎",
                                                   "evid": [{"q": "세 번 재어 평균을 냈다"}]}}]}
SELF_SUBS = [
    {"cls": "1-1", "no": 1, "name": "김가온", "ar1": "물리", "fin": True,
     "a": {"a12": "운동량 보존을 새로 알게 됨", "a14": "하늘이와 함께 그래프를 그림", "a0": "과학이 재미있어졌다"}},
    {"cls": "1-1", "no": 1, "name": "김가온", "ar1": "물리", "fin": False, "a": {"a12": "옛 글"}},
    {"cls": "1-1", "no": 2, "name": "이하늘", "ar1": "화학", "a": {"a13": "자료 해석 능력"}},
]


class SeteukTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.db = DB(self.dir / "desk.db")
        self.sub = evalplan.save_subject(self.db, None, {"name": "통합과학", "grade": "1학년", "classes": "1~2반"})["id"]
        plan = evalplan.get_plan(self.db, self.sub, 2026, 2)
        add = lambda **b: evalplan.add_area(self.db, plan["id"], b)   # noqa: E731
        add(kind="perf", label="수행 A", title="산과 염기 실험", ratio=20)
        add(kind="perf", label="수행 B", title="빛 탐구 보고서", ratio=20)
        add(kind="perf", label="수행 C", title="발표", ratio=10)
        ids = {a["label"]: a["id"] for a in evalplan.areas(self.db, plan["id"])}
        self.a, self.b, self.c = ids["수행 A"], ids["수행 B"], ids["수행 C"]
        examstore.apply(self.db, self.dir, "essay-grader-ws", "k", [
            {"op": "put", "key": "S:wa", "value": SHEET_A}, {"op": "put", "key": "S:wb", "value": SHEET_B}])
        evaldash.link(self.db, self.a, "wa")
        evaldash.link(self.db, self.b, "wb")
        seteuk_src._store(self.db, self.sub, 2026, 2, "selfweb", "f1234567", "학기 자기 평가서",
                          seteuk_src.self_rows(SELF_SUBS, 1))
        self.sent = []

    def test_hand_score_tells_what_to_do(self):
        """점수만 고쳐 쓸 말이 적은 학생은 화면이 까닭과 할 일을 보여 줌(hand)."""
        self.assertTrue(seteuk._out(None, f"1번 5/5점 · {seteuk.HAND}", {})["hand"])
        self.assertFalse(seteuk._out(None, "1번 5/5점", {})["hand"])

    def test_hand_score_drops_old_level(self):
        """손으로 고친 점수와 어긋난 옛 '상' 판정·의견은 근거로 안 보냄(12-28 점검 145)."""
        q = {"id": "e1", "pts": 5, "rub": [{"name": "정리"}]}

        def lines(**r):
            el = [{"no": "[1]", "lv": "상", "got": 5, "max": 5}]
            return "\n".join(seteuk._exam_lines({"qs": [q]}, {"res": {"e1": {"elems": el, "comment": "[1]상(5)", **r}}}, None))
        self.assertIn("정리 상", lines(score=5))
        self.assertIn("정리 상", lines(score=5, tEdit=True))
        low = lines(score=2, tEdit=True)
        self.assertIn("2/5점 · 요소 수준 없음", low)
        self.assertNotIn("상", low)
        # 요소 단추로 수준을 바꾼 답안: 판정은 새것, 그 요소의 옛 의견은 뺌
        el = [{"no": "[1]", "lv": "하", "got": 1, "ai": 5, "max": 5, "why": "자기 말로 씀"}, {"no": "[2]", "lv": "상", "got": 5, "ai": 5, "max": 5, "why": "근거를 듦"}]
        out = lines(score=5, tEdit=True, elems=el, comment="[1]하(1) [2]상(5) — [1] 자기 말로 씀 / [2] 근거를 듦")
        self.assertIn("정리 하", out)
        self.assertNotIn("자기 말로 씀", out)
        self.assertIn("채점 의견: [2] 근거를 듦", out)

    def test_tablet_grading_links_itself(self):
        """태블릿 답을 넘겨받은 채점 평가는 ⋯ 로 잇지 않아도 근거로 나옴(12-25 전체 점검 53). 손으로 이은 것이 있으면 그것이 먼저."""
        page = {"pid": "t1", "cls": "1학년 2반", "stu": {"id": "10203", "name": "박나래"}, "tk": {"eval_id": "e", "code": "C", "serial": 3}, "res": {}}
        S = {"qs": [{"id": "e1", "pts": 5, "type": "rubric", "text": "발표", "rub": [{"name": "발표"}]}], "pages": [page], "srk": 2}
        put = lambda dbn, key, v: examstore.apply(self.db, self.dir, dbn, "k", [{"op": "put", "key": key, "value": v}])   # noqa: E731
        put("essay-grader", "WS", {"list": [{"id": "tk", "kind": "perf", "title": "발표", "draft": 77, "area": self.c}]})
        put("essay-grader-ws", "S:tk", S)
        src = lambda: seteuk.collect(self.db, self.sub, 2026, 2)["sources"][2]   # noqa: E731
        self.assertEqual((src()["ok"], src()["note"], src()["students"]), (True, "아직 채점한 학생이 없어요", {}))
        page["res"] = {"e1": {"score": 4, "comment": "차례를 지켜 말함"}}
        put("essay-grader-ws", "S:tk", S)
        got = src()
        self.assertEqual((got["note"], list(got["students"])), ("", [("1-2", 3)]))
        self.assertIn("차례를 지켜 말함", "\n".join(got["students"][("1-2", 3)]["lines"]))
        evaldash.link(self.db, self.c, "wa")
        self.assertEqual({k[0] for k in src()["students"]}, {"1-1"})

    def _lines(self, S):
        examstore.apply(self.db, self.dir, "essay-grader-ws", "k", [{"op": "put", "key": "S:wa", "value": S}])
        src = seteuk.collect(self.db, self.sub, 2026, 2)["sources"][0]
        return {no: "\n".join(v["lines"]) for (_c, no), v in src["students"].items()}, src["note"]

    def test_skipping_a_page_does_not_shift_records(self):
        """앞 답안지를 빼도 세특·메모·보고서가 다음 학생 근거로 가지 않음(12-24)."""
        pages = [{"pid": f"p{n}", "cls": "1반", "stu": {"id": f"1010{n}", "name": ""}, "res": {"q1": {"score": n}}} for n in (1, 2, 3)]
        S = {**SHEET_A, "pages": [{**pages[0], "skip": True}, *pages[1:]], "sek": {"p2": {"t": "둘째 글"}}, "srmemo": {"p3": "셋째 메모"},
             "srep": [{"cls": "1반", "no": 2, "pid": "p2", "text": "둘째 보고서"}]}
        got, note = self._lines(S)
        self.assertIn("둘째 글", got[2])
        self.assertIn("둘째 보고서", got[2])
        self.assertNotIn("둘째", got[3])
        self.assertIn("셋째 메모", got[3])
        self.assertEqual(note, "")
        old = {**S, "sek": {"1반#2": {"t": "옛 글"}}}
        del old["srk"]
        got, note = self._lines(old)   # 옛 차례 열쇠는 짐작해서 붙이지 않고 알림
        self.assertNotIn("옛 글", "".join(got.values()))
        self.assertIn("한 번 열면", note)
        self.assertIn("1건", self._lines({**S, "srold": [{"id": "x"}]})[1])

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def ask(self, answers):
        it = iter(answers)

        def f(prompt, system=""):
            self.sent.append(f"{system}\n\n{prompt}")
            return next(it), "가짜 모델"
        return f

    def test_board_lists_sources_and_students(self):
        b = seteuk.board(self.db, self.sub, 2026, 2)
        src = {s["title"]: s for s in b["sources"]}
        self.assertEqual(list(src), ["산과 염기 실험", "빛 탐구 보고서", "발표", "학기 자기 평가서"])
        self.assertTrue(src["산과 염기 실험"]["ok"])
        self.assertFalse(src["발표"]["ok"])
        self.assertIn("잇지 않았어요", src["발표"]["note"])
        self.assertEqual(src["학기 자기 평가서"]["count"], 2)
        st = {(s["cls"], s["no"]): s for s in b["students"]}
        self.assertEqual(list(st), [("1-1", 1), ("1-1", 2)])
        self.assertEqual(st[("1-1", 1)]["name"], "김가온")
        self.assertEqual(len(st[("1-1", 1)]["has"]), 3)   # 수행 A·B·자기 평가서
        self.assertEqual(st[("1-1", 1)]["text"], "")

    def test_evidence_has_all_sources_without_names(self):
        t = seteuk.preview(self.db, self.sub, 2026, 2, "1-1", 1)["text"]
        for want in ("산과 염기 실험", "빛 탐구 보고서", "변인 통제를 스스로 설계함", "점수 합 7/10점", "가설 상, 분석 중",
                     "지시약을 스스로 골라", "빛의 굴절을 측정함", "세 번 재어 평균을 냈다", "모둠 발표를 이끔",
                     "운동량 보존을 새로 알게 됨", "과학이 재미있어졌다", "변인을 통제하여 실험을 설계한다"):
            self.assertIn(want, t)
        for bad in ("김가온", "이하늘", "하늘이", "10101", "옛 글", "10통과01-01"):   # 성취기준 번호를 보내면 세특에 따라 씀(12-28)
            self.assertNotIn(bad, t)
        self.assertIn("(다른 학생)이와 함께", t)   # 협업 경험 속 친구 이름도 가림
        absent = seteuk.preview(self.db, self.sub, 2026, 2, "1-1", 2)["text"]
        self.assertIn("결시", absent)

    def test_only_absent_student_is_not_sent_to_ai(self):
        """근거가 '결시' 한 줄뿐인 학생은 AI 에 보내지 않음(하지 않은 활동을 지어낼 수 있음, 점검 2026-12-24 의 55)."""
        st = {s["no"]: s for s in seteuk.board(self.db, self.sub, 2026, 2)["students"]}
        self.assertFalse(st[2]["absent"])   # 자기 평가서가 있으면 쓸 수 있음
        off = [s["key"] for s in seteuk.board(self.db, self.sub, 2026, 2)["sources"] if s["key"] != f"perf:{self.a}"]
        seteuk.save_opts(self.db, self.sub, 2026, 2, {"off": off})
        st = {s["no"]: s for s in seteuk.board(self.db, self.sub, 2026, 2)["students"]}
        self.assertEqual((st[1]["absent"], st[2]["absent"]), (False, True))
        with self.assertRaisesRegex(seteuk.SeteukError, "결시"):
            seteuk.write(self.db, None, self.sub, 2026, 2, "1-1", 2, ask=self.ask([]))
        self.assertEqual(self.sent, [])
        seteuk.save_text(self.db, self.sub, 2026, 2, "1-1", 2, memo="보강 때 실험을 다시 함")
        seteuk.write(self.db, None, self.sub, 2026, 2, "1-1", 2, ask=self.ask(['{"t":"실험을 다시 수행함."}']))
        self.assertEqual(len(self.sent), 1)

    def test_csv_formula_guard_is_removed_when_read_back(self):
        got = seteuk_src._table("답.csv", "학번,답\n10101,'=1+1\n10102,'그냥'\n".encode())
        self.assertEqual([r[1] for r in got], ["답", "=1+1", "'그냥'"])

    def test_write_saves_one_paragraph_with_basis(self):
        ans = json.dumps({"t": "산과 염기 실험에서 변인을 통제하여\n실험을 설계함. 빛의 굴절을 세 번 재어 오차를 줄임.",
                          "basis": [{"src": 1, "note": "실험 설계"}, {"src": 3, "note": "소감"}]}, ensure_ascii=False)
        r = seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", 1, ask=self.ask([ans]))
        self.assertEqual(r["text"], "산과 염기 실험에서 변인을 통제하여 실험을 설계함. 빛의 굴절을 세 번 재어 오차를 줄임.")
        self.assertEqual([b["title"] for b in r["basis"]], ["산과 염기 실험", "학기 자기 평가서"])
        self.assertFalse(r["edited"])
        self.assertFalse(r["stale"])
        p = self.sent[0]
        self.assertIn("통합과학 (1학년) · 2026학년도 2학기", p)
        self.assertIn("500자", p)
        for bad in ("김가온", "이하늘", "10101"):
            self.assertNotIn(bad, p)

    # ---- 진짜 AI 시험에서 나온 것(12-28)
    def test_no_basis_answer_leaves_blank_not_json(self):
        none = '{"t":"","basis":[{"src":1,"note":"빈 답안이라 쓸 근거가 없음"}]}'
        for ans in (none, f"```json\n{none}\n```", '{"t":"평가할 근거가 부족함."}'):
            r = seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", 1, ask=self.ask([ans]))
            self.assertEqual((r["text"], r["none"], r["basis"], r["edited"]), ("", True, [], False), ans)
        r = seteuk.save_text(self.db, self.sub, 2026, 2, "1-1", 1, memo="발표를 이끔")
        self.assertFalse(r["none"])   # 자료·메모가 바뀌면 다시 쓸 학생
        self.assertFalse(self._st(2)["none"])   # 아직 안 쓴 학생
        seteuk.save_text(self.db, self.sub, 2026, 2, "1-1", 1, text="선생님이 쓴 글임.")
        with self.assertRaisesRegex(seteuk.SeteukError, "그대로"):
            seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", 1, ask=self.ask([none]))
        self.assertEqual(self._st(1)["text"], "선생님이 쓴 글임.")

    def test_old_saved_json_and_broken_answer(self):
        ev = seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", 1, ask=self.ask(['{"t":"글임."}']))
        self.assertEqual(ev["text"], "글임.")
        self.db.execute("UPDATE eval_seteuk SET text = ?", ('{"t":"","basis":[]}',))
        r = self._st(1)
        self.assertEqual((r["text"], r["chars"], r["none"]), ("", 0, True))
        for bad in ('{"t":"끊긴 글', '{"basis":[', ""):
            with self.assertRaisesRegex(seteuk.SeteukError, "읽지 못했"):
                seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", 1, ask=self.ask([bad]))
        self.assertEqual(seteuk.parse_answer('{"t":"온전한 글임.","basis":[{"src":'), ("온전한 글임.", []))

    def test_other_students_are_told_apart(self):
        names = ["김가온", "이하늘", "박하늘", "문이랑"]
        m = "김가온이 재고 문이랑 학생이 들음. 가온이는 하늘이와 그림. 박하늘과 1반 3번."
        self.assertEqual(seteuk.mask(m, names, "김가온"),
                         "(이 학생)이 재고 (다른 학생) 학생이 들음. (이 학생)이는 (다른 학생)이와 그림. (다른 학생)과 (반번호).")
        self.assertIn("(학생)이와", seteuk.mask(m, names, "이하늘"))   # 하늘이가 둘 → 누구인지 모름
        self.assertNotIn("가온", seteuk.mask("가온이가 함", [], "김가온"))
        self.assertEqual(seteuk.sig_of(seteuk.mask(m, names, "문이랑")), seteuk.sig_of(seteuk.mask(m, names)))   # 전에 쓴 글이 '자료 바뀜'이 되지 않게
        seteuk.save_text(self.db, self.sub, 2026, 2, "1-1", 1, memo="바퀴에 윤활제를 바름. 이하늘 학생이 다른 의견을 끝까지 들음.")
        seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", 1, ask=self.ask(['{"t":"글임."}']))
        self.assertIn("(다른 학생) 학생이 다른 의견을 끝까지 들음", self.sent[0])
        self.assertIn("다른 사람이 한 일", self.sent[0])

    def test_tidy_drops_codes_and_thin_evidence_talk(self):
        for t, want in (
                ("[12물리01-04]에 따라 운동량을 계산함.", "운동량을 계산함."),
                ("성취기준 [10통과1-01-01] 변인을 통제함(2회).", "변인을 통제함(2회)."),
                ("속도를 잼. 평가할 근거는 충분하지 않음.", "속도를 잼."),
                ("속도를 잼. 구체적인 역량을 기술하기 어려움. 표를 그림.", "속도를 잼. 표를 그림."),
                ("제출한 자료가 매우 적음.", ""),
                ("주장의 근거가 뚜렷하고 모순이 없음.", "주장의 근거가 뚜렷하고 모순이 없음."),
                ("판단할 때 근거가 부족하여 0.5초 간격으로 다시 잼.", "판단할 때 근거가 부족하여 0.5초 간격으로 다시 잼."),
                ("(이 학생)은 (다른 학생)과 함께 잼.", "다른 학생과 함께 잼.")):
            self.assertEqual(seteuk.tidy(t), want)

    def test_numbers_not_in_evidence_are_shown(self):
        n = seteuk.strange_nums
        src = "(1) 수행평가\n- q7번 4/5점 · 세 번 재어 평균 1.60 m/s², 1,500 g"
        self.assertEqual(n("3회 재어 1.6 m/s²를 얻고 1500 g 수레를 씀. CO2를 다룸.", src), [])
        self.assertEqual(n("7번 재어 0.35초, 5 N, 0.35초를 얻음.", src), ["7", "0.35", "5"])   # 문항 번호·점수는 근거로 안 침
        seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", 1, ask=self.ask(['{"t":"42초 간격으로 잼."}']))
        self.assertEqual(self._st(1)["nums"], ["42"])
        self.assertEqual(seteuk.save_text(self.db, self.sub, 2026, 2, "1-1", 1, text="일정한 간격으로 잼.")["nums"], [])
        self.assertEqual(seteuk.save_text(self.db, self.sub, 2026, 2, "1-1", 1, text="42초 간격으로 잼.", memo="42초마다 잼")["nums"], [])
        self.assertIn("제안만 적힌 일은", self.sent[0])

    def test_long_answer_is_shortened_once(self):
        long = "탐구함. " * 200
        r = seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", 1, ask=self.ask([long, "짧게 줄인 글임."]))
        self.assertEqual(r["text"], "짧게 줄인 글임.")
        self.assertEqual(len(self.sent), 2)
        self.assertIn("500자 안으로 줄여", self.sent[1])
        self.assertIn("'~함.'으로 바꿔 줄이지 마세요", self.sent[1])   # 줄이면서 말투가 되돌아가지 않게

    def test_observer_tone(self):
        """선생님 12-29 '~함. 보다는 ~하는 모습을 보임' — 한 번에 쓰기·줄이기·AI 채팅이 같은 말투."""
        seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", 1, ask=self.ask(['{"t":"글임."}']))
        self.assertIn(seteuk_text.TONE, self.sent[0])
        self.assertNotIn("'~함.', '~임.'", self.sent[0])
        for w in ("모습을 보임", "관찰됨", "잇달아 쓰지 마세요", "자료에 있는 일만", "'자기 평가서에 밝힘'", "적힌 만큼만", "학생 말을 받지 말고"):
            self.assertIn(w, seteuk_text.TONE)
        # '돋보임' 은 선생님 메모가 있을 때만: 1번은 채점 앱 메모가 있고, 그 자료를 끄면 없음, 관찰 메모를 적으면 다시 있음
        off = {"off": [f"perf:{self.a}"]}
        self.assertNotIn(seteuk_text.NO_MEMO, self.sent[0])
        seteuk.save_opts(self.db, self.sub, 2026, 2, off)
        seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", 1, ask=self.ask(['{"t":"글임."}']))
        self.assertIn(seteuk_text.NO_MEMO, self.sent[-1])
        seteuk.save_text(self.db, self.sub, 2026, 2, "1-1", 1, memo="질문이 날카로워 칭찬함")
        seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", 1, ask=self.ask(['{"t":"글임."}']))
        self.assertNotIn(seteuk_text.NO_MEMO, self.sent[-1])
        self.assertIn(seteuk_text.TONE, seteuk_text.chat_tone("이 학생 세특 써 줘"))
        self.assertIn(seteuk_text.TONE, seteuk_text.chat_tone("더 짧게", "세부능력 및 특기사항 초안 써 줘"))
        self.assertEqual(seteuk_text.chat_tone("내일 회의 언제야?", None), "")

    def test_rules_are_the_same_for_every_student(self):
        """캐시(12-29): 시스템 글은 학생이 바뀌어도 글자 하나까지 같고(이름을 가린 뒤에도), 학생 이야기는 들어가지 않음."""
        got = []

        def ask(prompt, system=seteuk.SYSTEM):
            masker = privacy.Masker(["김가온", "이하늘"], [])
            masker.rules(prompt + " 박별님 선생님 010-1234-5678 이하늘" * len(got))   # 학생마다 가릴 것의 수가 다름
            got.append((masker.rules(system), prompt))
            return '{"t":"글임."}', "가짜"
        seteuk.save_opts(self.db, self.sub, 2026, 2, {"off": [], "note": "탐구 과정 중심", "chars": 400})
        for no, memo in ((1, "도구를 정리함"), (2, "질문을 많이 함")):
            seteuk.save_text(self.db, self.sub, 2026, 2, "1-1", no, memo=memo)
            seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", no, ask=ask)
        self.assertEqual(got[0][0], got[1][0])
        self.assertNotEqual(got[0][1], got[1][1])
        self.assertGreaterEqual(len(got[0][0]), cliai.SYSTEM_CACHE_MIN)
        for mine in ("도구를 정리함", "질문을 많이", "탐구 과정 중심", seteuk_text.NO_MEMO):
            self.assertNotIn(mine, got[0][0])

    def test_shrink_does_not_carry_json_rules(self):
        """줄여 달라는 부탁에는 'JSON 으로만' 규칙이 따라가지 않음."""
        self.assertIn("JSON 하나로만", seteuk.rules({"chars": 500}))
        self.assertNotIn("JSON", seteuk.SYSTEM)
        self.sent.clear()
        seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", 1, ask=self.ask([json.dumps({"t": "실험을 설계하는 모습을 보임. " * 60}), "짧은 글임."]))
        self.assertNotIn("JSON", self.sent[1])

    def test_off_source_and_memo(self):
        seteuk.save_opts(self.db, self.sub, 2026, 2, {"off": [f"perf:{self.b}"], "note": "탐구 과정 중심", "chars": 400})
        seteuk.save_text(self.db, self.sub, 2026, 2, "1-1", 1, memo="실험 도구를 정리함 — 김가온")
        seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", 1, ask=self.ask(['{"t":"글임."}']))
        p = self.sent[0]
        self.assertNotIn("빛 탐구 보고서", p)
        self.assertIn("탐구 과정 중심", p)
        self.assertIn("400자", p)
        self.assertIn("실험 도구를 정리함 — (이 학생)", p)

    def test_teacher_edit_and_stale_after_source_change(self):
        seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", 1, ask=self.ask(['{"t":"처음 글임."}']))
        r = seteuk.save_text(self.db, self.sub, 2026, 2, "1-1", 1, text="선생님이 고친 글임.")
        self.assertTrue(r["edited"])
        self.assertEqual(r["bytes"], seteuk.neis_bytes("선생님이 고친 글임."))
        r = seteuk.save_text(self.db, self.sub, 2026, 2, "1-1", 1, text="처음 글임.", edited=False)   # 되돌리기
        self.assertFalse(r["edited"])
        seteuk_src._store(self.db, self.sub, 2026, 2, "selfweb", "f1234567", "학기 자기 평가서",
                          seteuk_src.self_rows([{**SELF_SUBS[0], "a": {"a0": "새로 쓴 소감"}}], 1))
        r = seteuk.student(self.db, self.sub, 2026, 2, "1-1", 1)
        self.assertTrue(r["stale"])

    def test_no_evidence_is_refused(self):
        with self.assertRaises(seteuk.SeteukError):
            seteuk.write(self.db, {}, self.sub, 2026, 2, "1-2", 9, ask=self.ask(["x"]))
        self.assertEqual(self.sent, [])

    def test_label_name_drops_number(self):
        for label, want in (("1 김가온", "김가온"), ("01번 김가온", "김가온"), ("김가온", "김가온"), ("12 이하늘", "12 이하늘"), (None, "")):
            self.assertEqual(seteuk._label_name(label, 1), want)

    # ---- 학번을 잘못 쓴 학생 글(12-25)
    def _put(self, subs):
        seteuk_src._store(self.db, self.sub, 2026, 2, "selfweb", "f1234567", "학기 자기 평가서", seteuk_src.self_rows(subs, 1))

    def _st(self, no, cls="1-1"):
        return seteuk.student(self.db, self.sub, 2026, 2, cls, no)

    def _text(self, no):
        return seteuk.preview(self.db, self.sub, 2026, 2, "1-1", no)["text"]

    def test_wrong_number_is_held_not_mixed(self):
        # 이하늘(2번)이 학번을 1번으로 잘못 쓰고 김가온보다 길게 다 냄 → 김가온 글은 남고 이하늘 글은 멈춤
        wrong = {"cls": "1-1", "no": 1, "name": "이 하늘", "ar1": "화학", "fin": True, "a": {"a12": "잘못 붙을 뻔한 긴 글 " * 20}}
        self._put([SELF_SUBS[0], wrong])
        s = self._st(1)
        self.assertEqual([h["name"] for h in s["held"]], ["이 하늘"])
        self.assertEqual(s["held"][0]["to"], {"cls": "1-1", "no": 2})   # 채점 앱 답안지 이름으로 원래 번호를 찾음
        self.assertIn("운동량 보존", self._text(1))
        self.assertNotIn("잘못 붙을 뻔한", self._text(1))
        src = seteuk.board(self.db, self.sub, 2026, 2)["sources"][-1]
        self.assertEqual((src["count"], src["held"]), (1, 1))
        # 선생님이 원래 학생에게 넣음 → 다시 불러와도 그대로 → 되돌리기
        hid = s["held"][0]["id"]
        seteuk.save_opts(self.db, self.sub, 2026, 2, {"who": {hid: "1-1|2"}})
        self._put([SELF_SUBS[0], wrong])
        self.assertIn("잘못 붙을 뻔한", self._text(2))
        self.assertEqual((self._st(1)["held"], [p["name"] for p in self._st(2)["put"]]), ([], ["이 하늘"]))
        self.assertNotIn("하늘", self._text(2))   # 넣은 글도 이름은 가림
        seteuk.save_opts(self.db, self.sub, 2026, 2, {"who": {hid: ""}})
        self.assertEqual(len(self._st(1)["held"]), 1)

    def test_only_wrong_name_is_shown_and_can_be_accepted(self):
        self._put([{"cls": "1-1", "no": 1, "name": "박나래", "a": {"a0": "박나래가 쓴 소감"}}])
        s = self._st(1)
        self.assertNotIn("박나래가 쓴 소감", self._text(1))
        self.assertIsNone(s["held"][0]["to"])
        seteuk.save_opts(self.db, self.sub, 2026, 2, {"who": {s["held"][0]["id"]: "1-1|1"}})
        self.assertIn("쓴 소감", self._text(1))

    def test_roster_name_wins_and_unknown_numbers(self):
        rows = [{"id": "10109", "g": 1, "ban": 1, "no": 9, "name": "박나래"}]
        examstore.apply(self.db, self.dir, "essay-grader", "k", [{"op": "put", "key": "ROSTER", "value": rows}])
        sub = lambda no, name, t: {"cls": "1-1", "no": no, "name": name, "a": {"a0": t}}   # noqa: E731
        self._put([sub(9, "김새별", "가"), sub(8, "정한결", "나"), sub(7, "한별", "다"), sub(7, "두별", "라"), sub(6, "", "마")])
        self.assertEqual(self._st(9)["name"], "박나래")
        self.assertEqual(len(self._st(9)["held"]), 1)          # 명렬과 다름
        self.assertEqual(len(self._st(8)["has"]), 1)           # 견줄 이름이 없고 하나뿐 → 그대로
        self.assertEqual((len(self._st(7)["held"]), self._st(7)["has"]), (2, []))   # 한 번호에 두 이름 → 모두 확인
        self.assertEqual(len(self._st(6)["has"]), 1)           # 이름을 안 적은 글은 전처럼
        with self.assertRaises(seteuk.SeteukError):
            seteuk.write(self.db, {}, self.sub, 2026, 2, "1-1", 7, ask=self.ask(["x"]))

    def test_neis_bytes(self):
        self.assertEqual(seteuk.neis_bytes("가나 a1."), 10)
        self.assertEqual(seteuk.neis_bytes("가\n나"), 8)


class FakeCloud:
    """평가 클라우드 대신(읽기만): selfs 서식 하나와 학생 문서."""
    def __init__(self, on=True):
        self.on, self.calls = on, []

    def connected(self):
        return self.on

    def get(self, rel):
        self.calls.append(("get", rel))
        return {"id": "f1234567", "title": "2학기 자기 평가서"} if rel == "selfs/f1234567" else None

    def list(self, rel):
        self.calls.append(("list", rel))
        if rel == "selfs":
            return [{"id": "f1234567", "title": "2학기 자기 평가서", "classes": ["1-1"], "status": "open", "createdAt": "2026-12-09"}]
        return SELF_SUBS if rel == "selfs/f1234567/subs" else []


class SelfWebTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = DB(Path(self.tmp.name) / "desk.db")
        self.sub = evalplan.save_subject(self.db, None, {"name": "통합과학", "grade": "1학년"})["id"]

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def test_pull_and_refresh_keep_one_source(self):
        cloud = FakeCloud()
        self.assertEqual(seteuk_src.self_forms(cloud)[0]["title"], "2학기 자기 평가서")
        sid, n = seteuk_src.add_selfweb(self.db, cloud, self.sub, 2026, 2, "f1234567")
        self.assertEqual(n, 2)
        self.assertEqual(seteuk_src.refresh(self.db, cloud, self.sub, sid), (sid, 2))
        b = seteuk.board(self.db, self.sub, 2026, 2)
        self.assertEqual([s["title"] for s in b["sources"]], ["2학기 자기 평가서"])
        self.assertEqual(len(b["students"]), 2)
        self.assertTrue(all(c[0] in ("get", "list") for c in cloud.calls))   # 클라우드는 읽기만
        seteuk_src.delete(self.db, self.sub, sid)
        self.assertEqual(seteuk.board(self.db, self.sub, 2026, 2)["sources"], [])

    def test_not_connected_or_bad_id(self):
        with self.assertRaises(seteuk_src.SrcError):
            seteuk_src.add_selfweb(self.db, FakeCloud(on=False), self.sub, 2026, 2, "f1234567")
        with self.assertRaises(seteuk_src.SrcError):
            seteuk_src.add_selfweb(self.db, FakeCloud(), self.sub, 2026, 2, "../evals")


class SrcTests(unittest.TestCase):
    def test_self_rows_picks_finished_doc(self):
        rows = {(r["cls"], r["no"]): r for r in seteuk_src.self_rows(SELF_SUBS, 1)}
        self.assertEqual(rows[("1-1", 1)]["lines"][0], ["물리 · 새로 알게 된 내용", "운동량 보존을 새로 알게 됨"])
        self.assertEqual(rows[("1-1", 1)]["lines"][-1], ["한 학기 수업 소감", "과학이 재미있어졌다"])

    def test_csv_from_self_web_app_merges_area_rows(self):
        head = "반,번호,이름,영역,새로 알게 된 내용,발전시킨 나의 능력,협업 경험,의미 있었던 경험,한 학기 수업 소감,다 냄,마지막 저장,같은 번호로 쓴 횟수,붙여넣기 막힘"
        body = ["1-1,1,김가온,물리,운동량,,,,재미있었다,예,2026-12-10 10:00,1,0",
                "1-1,1,김가온,화학,산화 환원,,,,재미있었다,예,2026-12-10 10:00,1,0",
                "1-1,2,이하늘,지구,,,,,,쓰는 중,,1,0"]
        data = ("﻿" + "\r\n".join([head, *body])).encode("utf-8")
        rows = seteuk_src.parse_table("자기평가서.csv", data, 1)
        self.assertEqual(len(rows), 2)
        a = rows[0]
        self.assertEqual((a["cls"], a["no"], a["name"]), ("1-1", 1, "김가온"))
        self.assertEqual(a["lines"], [["영역", "물리"], ["새로 알게 된 내용", "운동량"], ["한 학기 수업 소감", "재미있었다"],
                                      ["영역", "화학"], ["새로 알게 된 내용", "산화 환원"]])

    def test_csv_same_number_different_names_not_merged(self):
        data = "반,번호,이름,소감\n1-1,1,김가온,가\n1-1,1,이하늘,나\n".encode("utf-8")
        self.assertEqual([(r["name"], r["lines"]) for r in seteuk_src.parse_table("x.csv", data, 1)],
                         [("김가온", [["소감", "가"]]), ("이하늘", [["소감", "나"]])])

    def test_cp949_csv_with_student_id(self):
        data = "학번,성명,관찰 기록,점수\n10315,김가온,토의를 정리함,18\n,,빈 줄,\n".encode("cp949")
        rows = seteuk_src.parse_table("관찰.csv", data, None)
        self.assertEqual(rows, [{"cls": "1-3", "no": 15, "name": "김가온", "lines": [["관찰 기록", "토의를 정리함"], ["점수", "18"]]}])

    def test_table_without_student_column_is_refused(self):
        with self.assertRaises(seteuk_src.SrcError):
            seteuk_src.parse_table("x.csv", "가,나\n1,2\n".encode("utf-8"))
        with self.assertRaises(seteuk_src.SrcError):
            seteuk_src.parse_table("x.xls", b"abc")


if __name__ == "__main__":
    unittest.main()
