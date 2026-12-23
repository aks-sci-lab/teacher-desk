"""문서 재료 고르기·길 때 골라 읽기·본문의 AI 말 빼기 (2026-12-24 학교 PC 점검 2·3·6번). 가짜 자료만 씁니다."""

import unittest
from unittest.mock import patch

from desk import docdraft, docfit, docmaterials, docmeta, docput, docrelate
from tests.test_docdraft import Base, fake_ai
from tests.test_docsource import DAY, NOW, index


class PickTests(Base):
    def pick(self, task, **kw):
        return docmaterials.pick(self.db, self.env.config, task, **kw)

    def test_nothing_when_unrelated(self):
        """관계없는 자료뿐이면 1등이라도 고르지 않음."""
        index(self.db, [("2026학년도/교무/급식 운영 계획.hwpx", NOW, "2026학년도 급식 운영 계획\n안전한 급식 점검"),
                        ("2026학년도/교무/동아리 운영 결과.hwpx", NOW, "동아리 운영 결과\n점검 사항"),
                        ("2026학년도/체육/체육대회 계획.hwpx", NOW, "체육대회 안전 계획")])
        self.assertEqual(self.pick("과학실 안전 점검 계획서"), [])

    def test_final_before_draft_and_this_year_first(self):
        body = "교육과정위원회 과목 편성 심의\n안건 1 과목 신설\n교육과정위원회 위원"
        index(self.db, [
            ("2026학년도/교무/교육과정위원회 안건(안).hwpx", NOW, "2026학년도 " + body),
            ("2026학년도/교무/교육과정위원회 협의록.hwpx", NOW - 5 * DAY, "2026학년도 " + body + "\n결정: 원안 가결"),
            ("2025학년도/교무/교육과정위원회 협의록.hwpx", NOW - 370 * DAY, "2025학년도 " + body),
            ("2026학년도/중복의심/교육과정위원회 자료.hwpx", NOW, "2026학년도 " + body)])
        got = self.pick("교육과정위원회 결과 요약")
        self.assertEqual(got[0], "2026학년도/교무/교육과정위원회 협의록.hwpx")
        self.assertNotIn("2026학년도/중복의심/교육과정위원회 자료.hwpx", got[:1])
        t = docmaterials.text(self.db, self.env.config, ["2026학년도/교무/교육과정위원회 안건(안).hwpx"], "교육과정위원회")
        self.assertIn("확정 전 '안'", t)

    def test_stage_words(self):
        for name, want in (("2학기 편성안.hwp", "안"), ("회의록(안).hwp", "안"), ("가정통신문 안내.hwp", ""), ("개선 방안.hwp", ""), ("제안서.hwp", ""), ("위원회 협의록.hwp", "확정")):
            self.assertEqual(docrelate.stage(name), want, name)

    def test_words_drop_common(self):
        self.assertEqual(docrelate.words("과학실 안전 점검 계획서 작성"), ["과학실", "안전"])
        self.assertTrue(docrelate.words("회의록"))


class FitTests(unittest.TestCase):
    LONG = "교육과정 협의록\n일시 2026. 12. 3.\n" + "\n".join(
        f"안건 {i}. 과목 {i} 검토\n" + "일반적인 설명을 길게 적은 줄입니다.\n" * 40 + f"결정 사항: 과목 {i} 원안 가결" for i in range(1, 9))

    def test_short_is_whole(self):
        self.assertEqual(docfit.fit("짧은 글", "글", 100), ("짧은 글", 4, 4))

    def test_late_results_survive_and_cut_is_told(self):
        t, sent, total = docfit.fit(self.LONG, "교육과정 위원회 결과 요약", 4000)
        self.assertLessEqual(len(t), 4000)
        self.assertLess(sent, total)
        self.assertIn(docfit.GAP, t)
        for i in range(1, 9):
            self.assertIn(f"과목 {i} 원안 가결", t)   # 뒤쪽 안건의 결정도
        self.assertLess(t.index("과목 2 원안"), t.index("과목 7 원안"))

    def test_one_huge_line(self):
        t, sent, total = docfit.fit("낱말 " * 5000, "낱말", 1000)
        self.assertTrue(0 < len(t) <= 1000 and sent < total)


class CutNoticeTests(Base):
    def test_draft_reports_cut(self):
        index(self.db, [("2026학년도/교무/교육과정 협의록.hwpx", NOW, FitTests.LONG * 4)])
        r, prompt = self.run_ai("# 요약\n- 내용", lambda: docdraft.write(
            self.db, self.env.config, self.out, "교육과정 협의 결과 요약", src={"kind": "폴더", "title": "교무", "body": "옛 글"},
            files=["2026학년도/교무/교육과정 협의록.hwpx"]))
        self.assertLess(r["refs"][0]["sent"], r["refs"][0]["total"])
        self.assertIn("없다고 단정하지 않는다", prompt)
        self.assertNotIn("옛 글", prompt)

    def test_whole_file_is_not_flagged(self):
        index(self.db, [("가/짧은 협의록.hwpx", NOW, "결정 사항 1")])
        r, prompt = self.run_ai("# 요약", lambda: docdraft.write(self.db, self.env.config, self.out, "협의 요약", files=["가/짧은 협의록.hwpx"]))
        self.assertEqual(r["refs"], [{"path": "가/짧은 협의록.hwpx", "name": "짧은 협의록.hwpx"}])
        self.assertNotIn("단정하지", prompt)


class MetaTests(Base):
    def test_strip_doc(self):
        t, said = docmeta.strip_doc("# 계획\n## 예산\n- 제공된 참고 자료에는 예산 내역이 없어 별도 확인이 필요함\n## 일정\n- 12월 점검 실시\n"
                                    "| 항목 | 내용 |\n|---|---|\n| 장소 | 주어진 자료에서 확인되지 않음 |\n- 점검을 실시함. 첨부된 자료에는 담당자가 없음")
        self.assertNotIn("자료", t)
        self.assertIn("## 예산\n- (확인 필요)\n## 일정\n- 12월 점검 실시", t)
        self.assertIn("| 장소 | (확인 필요) |", t)
        self.assertIn("- 점검을 실시함", t)
        self.assertEqual(len(said), 3)

    def test_normal_school_text_stays(self):
        for t in ("- 참고 자료는 과학실에 비치함", "- 제출 자료를 기한 안에 내지 않으면 미제출 처리함", "- 이상 없음", "- 해당 자료가 없는 경우 '해당 없음' 으로 적음", "- 인공지능(AI) 활용 수업 자료 개발"):
            self.assertEqual(docmeta.strip_doc(t), (t, []), t)

    def test_draft_and_form(self):
        r, _ = self.run_ai("# 계획\n## 예산\n- 제공된 자료에는 예산이 없음", lambda: docdraft.write(self.db, self.env.config, self.out, "계획", files=[]))
        self.assertNotIn("제공된", r["text"])
        self.assertEqual(r["said"], ["제공된 자료에는 예산이 없음"])
        ps = fake_ai('{"items": [{"id": 1, "kind": "blank", "text": "주어진 자료에는 장소가 없습니다"}], "note": ""}')
        with ps[0], ps[1], ps[2], ps[3]:
            p = docput.plan(self.db, self.env.config, "양식.hwpx", "", "", "#1 = (빈칸)", [1], mode="fill", files=[])
        self.assertEqual(p["items"][0]["text"], "(확인 필요)")
        self.assertIn("장소가 없습니다", p["note"])


if __name__ == "__main__":
    unittest.main()
