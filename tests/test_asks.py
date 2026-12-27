"""선생님께 여쭐 것(desk/asks.py): 문서에서 물음 읽기·답 저장이 이 PC 파일에만 되는지."""
import json
import tempfile
import unittest
from pathlib import Path

from desk import asks

CHECKS = """# 학교 PC 에서 아직 확인 못 한 것
머리 설명 줄 - 이건 항목 아님
- 제목 앞 줄도 항목 아님

## 지금 꼭 볼 것 (10개 이하)
1. **크롬 창**(0.6.180): 엣지 창을 닫고 켜면 크롬으로 열리는지.
2. **업데이트 서명**: 팝업이 한 번 뜨는지.
## 쿨메신저
- (묶음 대기) 새 쪽지 알림 한 장: 두세 통이 한 장으로 묶이는지.
- 0.6.198 첨부 받기 고르기: [받아서 열기]가 되는지.
- 첨부 자동 분류·G: 경로(0.6.36): 드라이브 글자 콜론은 제목을 자르지 않음.
### 그 밖
- 콜론 없이 아주 긴 설명만 있는 줄은 앞 예순 글자까지만 제목으로 잘라서 보여 주고 나머지는 설명으로 펼쳐 볼 수 있어야 합니다 그렇죠
"""

ASKS = """# 선생님께 여쭐 것
## 물음 넣기
      ## eval-x: 예시는 들여 써서 물음 아님
      - 가
      - 나
## 지금 여쭐 것
## eval-link: 채점을 **바로** 이을까요?
설명 한 줄.
- 바로 잇기 (권함)
- 지금처럼
## one-choice: 선택지 하나뿐이면 뺌
- 하나
"""


class AsksTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = Path(self.tmp.name)
        self.checks, self.asks, self.data = d / "PC-CHECKS.md", d / "ASKS.md", d / "data"
        self.checks.write_text(CHECKS, encoding="utf-8")
        self.asks.write_text(ASKS, encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def ls(self):
        return asks.listing(self.data, self.checks, self.asks)

    def ans(self, *a, **k):
        return asks.answer(self.data, *a, checks_path=self.checks, asks_path=self.asks, **k)

    def test_reads_checks(self):
        cs = asks.read_checks(self.checks)
        self.assertEqual([c["title"] for c in cs][:4], ["크롬 창(0.6.180)", "업데이트 서명", "새 쪽지 알림 한 장", "0.6.198 첨부 받기 고르기"])
        self.assertEqual(len(cs), 6)
        self.assertEqual(cs[4]["title"], "첨부 자동 분류·G: 경로(0.6.36)")
        cs = cs[:4] + cs[5:]
        self.assertEqual(cs[2]["tag"], "묶음 대기")
        self.assertEqual([c["urgent"] for c in cs], [True, True, False, False, False])
        self.assertEqual(cs[4]["section"], "쿨메신저 · 그 밖")
        self.assertTrue(cs[4]["title"].endswith("…"))
        self.assertLessEqual(len(cs[4]["title"]), asks.TITLE_MAX)
        self.assertNotIn("**", cs[0]["text"])
        self.assertEqual(cs[0]["text"], "엣지 창을 닫고 켜면 크롬으로 열리는지.")
        self.assertEqual(cs[2]["text"], "두세 통이 한 장으로 묶이는지.")
        self.assertEqual(len({c["id"] for c in cs}), 5)

    def test_ids_stable_when_detail_changes(self):
        before = asks.read_checks(self.checks)[0]
        self.checks.write_text(CHECKS.replace("크롬으로 열리는지", "크롬 전용 창으로 열리는지"), encoding="utf-8")
        after = asks.read_checks(self.checks)[0]
        self.assertEqual(before["id"], after["id"])
        self.assertNotEqual(before["hash"], after["hash"])

    def test_reads_decisions(self):
        ds = asks.read_decisions(self.asks)
        self.assertEqual([d["id"] for d in ds], ["d-eval-link"])
        self.assertEqual(ds[0]["question"], "채점을 바로 이을까요?")
        self.assertEqual(ds[0]["choices"], [{"label": "바로 잇기", "recommended": True}, {"label": "지금처럼", "recommended": False}])
        self.assertEqual(ds[0]["note"], "설명 한 줄.")

    def test_answer_check_saves_local_file_only(self):
        r = self.ls()
        self.assertEqual(r["counts"], {"urgent": 2, "checks": 6, "decisions": 1})
        cid = r["checks"][0]["id"]
        self.ans(cid, "fail", memo="  크롬이   아니라 엣지로 열림 " + "가" * 400)
        saved = json.loads((self.data / "asks-answers.json").read_text(encoding="utf-8"))
        a = saved["answers"][cid]
        self.assertEqual((a["kind"], a["status"], a["title"]), ("check", "fail", "크롬 창(0.6.180)"))
        self.assertTrue(a["memo"].startswith("크롬이 아니라 엣지로 열림"))
        self.assertLessEqual(len(a["memo"]), asks.MEMO_MAX)
        self.assertNotIn("text", a)        # 항목 긴 설명은 답 파일에 넣지 않음
        r = self.ls()
        self.assertEqual(r["counts"]["urgent"], 1)
        self.assertFalse(r["checks"][0]["todo"])

    def test_fail_then_line_changed_shows_again(self):
        cid = self.ls()["checks"][1]["id"]
        self.ans(cid, "fail")
        self.checks.write_text(CHECKS.replace("한 번 뜨는지", "한 번만 뜨는지(고침)"), encoding="utf-8")
        c = self.ls()["checks"][1]
        self.assertTrue(c["todo"] and c["changed"])
        # '됨' 은 글이 바뀌어도 다시 묻지 않음
        self.ans(cid, "ok")
        self.checks.write_text(CHECKS, encoding="utf-8")
        self.assertFalse(self.ls()["checks"][1]["todo"])

    def test_answer_decision_and_clear(self):
        self.ans("d-eval-link", choice=0, memo="좋아요")
        a = json.loads((self.data / "asks-answers.json").read_text(encoding="utf-8"))["answers"]["d-eval-link"]
        self.assertEqual((a["choice"], a["choice_text"], a["memo"]), (1, "바로 잇기", "좋아요"))
        self.assertEqual(self.ls()["counts"]["decisions"], 0)
        self.ans("d-eval-link", "clear")
        self.assertEqual(self.ls()["counts"]["decisions"], 1)

    def test_bad_answers(self):
        cid = self.ls()["checks"][0]["id"]
        for args, kw in [(("c-없는것", "ok"), {}), ((cid, "maybe"), {}), (("d-eval-link",), {"choice": 5}),
                         (("d-eval-link",), {"choice": "x"}), (("zzz", "ok"), {})]:
            with self.assertRaises(asks.AsksError):
                self.ans(*args, **kw)
        self.assertFalse((self.data / "asks-answers.json").exists())

    def test_broken_answer_file_is_ignored(self):
        self.data.mkdir()
        (self.data / "asks-answers.json").write_text("{깨진", encoding="utf-8")
        self.assertEqual(self.ls()["counts"]["checks"], 6)

    def test_real_docs_parse(self):
        cs = asks.read_checks()
        self.assertTrue(any(c["urgent"] for c in cs))
        self.assertEqual(len({c["id"] for c in cs}), len(cs))
        asks.read_decisions()
        # 12-11 따라 하는 순서: 진짜 문서의 줄은 모두 '① 누를 것 → 이렇게 보이면 됨' 모양, 개발 꼬리표 없이
        for c in cs:
            self.assertTrue(c["steps"], f"PC-CHECKS '{c['title']}' 에 ① ② 단계가 없음 — 줄 모양은 PC-CHECKS 맨 위")
            self.assertTrue(c["about"], f"PC-CHECKS '{c['title']}' 에 ① 앞 '어디서 — 무슨 기능' 한 줄이 없음 (12-11)")
            self.assertNotRegex(c["text"], r"#\d|0\.6\.\d|원격", f"PC-CHECKS '{c['title']}' 에 PR·판 번호·원격 기록")
        self.assertEqual([c["order"] for c in cs], list(range(1, len(cs) + 1)))

    def test_docs_only_pr_runs_the_real_docs_check(self):
        """.md 만 바꾼 PR 은 큰 시험이 안 돌아, 위 시험(진짜 문서 읽기)을 문서 지킴이(docs.yml)가 같이 돌려야 함."""
        from pathlib import Path
        wf_path = Path(__file__).resolve().parent.parent / ".github" / "workflows" / "docs.yml"
        if not wf_path.is_file():
            self.skipTest("윈도우 ZIP 안에는 .github 가 없음 (저장소 시험에서 확인)")
        wf = wf_path.read_text(encoding="utf-8")
        self.assertRegex(wf, r"(?m)^on:\n  pull_request:\n\n")   # 경로를 가리지 않고 모든 PR
        self.assertRegex(wf, r"run: python -m unittest [^\n]*\btests\.test_asks\b")

    def test_steps(self):
        st = asks.steps("① [평가] → [+ 과목] → 카드가 되면 됨 ② 확장 ↻ 다시 로드 → [세특] 탭 ③ 걸린 시간 → 메모에")
        self.assertEqual(st[0], {"do": "[평가] → [+ 과목]", "see": "카드가 되면 됨"})
        self.assertEqual(st[1], {"do": "확장 ↻ 다시 로드 → [세특] 탭", "see": ""})
        self.assertEqual(st[2]["see"], "메모에")
        self.assertEqual(asks.steps("동그라미 없는 옛 줄"), [])
        self.assertEqual([x["do"] for x in asks.steps("① 문서에서 ⑧ 표 · ⑨ 표를 봄 ② 저장")], ["문서에서 ⑧ 표 · ⑨ 표를 봄", "저장"])   # 점검 110

    def test_about(self):
        self.assertEqual(asks.about("💬 메신저 › 쪽지 창 — 첨부를 받을 때 쓰는 창. ① 누르기 → 되면 됨"),
                         "💬 메신저 › 쪽지 창 — 첨부를 받을 때 쓰는 창")
        self.assertEqual(asks.about("① 바로 단계"), "")
        self.assertEqual(asks.about("동그라미 없는 옛 줄"), "")


class AsksApiTest(unittest.TestCase):
    """개발자 모드에서만 답을 받음."""

    def test_dev_only(self):
        from desk.api import asks as api_asks
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)

        class Cfg(dict):
            data_dir = Path(tmp.name)

        class DB:
            def log(self, *a, **k):
                pass

        class App:
            config = Cfg(dev_mode=False)
            db = DB()

        self.assertTrue(api_asks.asks_list(App, {}, {})["off"])
        with self.assertRaises(Exception):
            api_asks.asks_answer(App, {}, {"id": "c-x", "status": "ok"})
        App.config = Cfg(dev_mode=True)
        self.assertFalse(api_asks.asks_list(App, {}, {}).get("off"))


if __name__ == "__main__":
    unittest.main()
