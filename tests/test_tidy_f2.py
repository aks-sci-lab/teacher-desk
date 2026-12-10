"""F2 유사도 (선생님 2026-12-08 "유사도를 측정해서", "그냥 tf idf 코사인으로", "파일 정리할때도 이 기준으로") 시험.

- desk/tidysim.py: 글자 두 개 조각 + 낱말 TF-IDF 코사인, 폴더 대표와 견줌, 까닭은 가장 닮은 파일
- tidydecide: 근거 없이 닮기만 하면 '비슷한 파일' (추천 칩엔 바로, 자동 정리·첨부 분류에선 정리 기다림), 닮은 곳이 있으면 AI 안 부름,
  근거가 있는 폴더는 닮은 만큼 더함, 오래된 문서·들어오는 자리는 빼기
가짜 자료만 씀 (가짜 이름 김가온·이하늘).
"""

import os
import time
import unittest
from pathlib import Path

from desk import attachfile, attachsuggest, fileorg, folderdoc, tidy, tidysim
from desk.server import fileorg_moved
from desk.tidydecide import AUTO_OK, SCORE, SIM_BONUS, Decider, needs_ask
from tests.test_collect import Env

FILES = {
    "2026 수행평가/채점기준표 1학기.hwp": "수행평가 채점기준표 루브릭 배점 실험 보고서 평가 요소 성취기준",
    "2026 수행평가/실험 보고서 루브릭.hwp": "실험 보고서 수행평가 루브릭 채점 배점 관찰 기록",
    "2026학년도/행사·체험학습/수학여행 계획서.hwp": "수학여행 버스 인솔 안전교육 숙소 일정 학부모 동의",
    "2026학년도/행사·체험학습/체육대회 안내.hwp": "체육대회 운동장 반별 경기 안전교육 일정 안내",
    "2026학년도/행사·체험학습/현장체험학습 참가 동의서.hwp": "현장체험학습 참가 동의서 학부모 서명 체험학습 장소 일정",
    "2026 교육과정/편제표.hwp": "교육과정 편제표 과목 학점 이수 선택 과목",
    "오래된 문서/2024 수행평가/옛 채점기준표.hwp": "수행평가 채점기준표 루브릭 배점 실험 보고서 평가 요소 성취기준",
}
NEW_TEXT = "2학기 수행평가 채점기준표와 루브릭 배점을 보내 드립니다. 실험 보고서 평가 요소 확인 바랍니다."


class FakeAI:
    def __init__(self, answer="1: 행사·체험학습"):
        self.answer, self.prompts = answer, []

    def __call__(self, prompt, system, max_tokens):
        self.prompts.append(prompt)
        return self.answer


class Base(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        self.db.replace_students([{"number": 1, "name": "김가온"}])
        tmp = Path(self.env.tmp.name).resolve()
        self.work = tmp / "업무"
        self.cool = self.work / "쿨메신저 받은파일"
        self.cool.mkdir(parents=True)
        self.env.config.values.update(folderdoc_folder=str(self.work), ai_enabled=True, tidy_use=True)
        self.org = fileorg.Organizer(self.db, self.env.config, tmp / "fo",
                                     on_moved=lambda root, pairs: fileorg_moved(self.db, self.env.config, root, pairs))
        self.ai = FakeAI()
        folderdoc.ensure_schema(self.db)
        attachfile.ensure_schema(self.db)
        tidysim._cache.clear()
        tidy._summary_cache.clear()
        for rel, text in FILES.items():
            self.put(rel)
            self.index(rel, text)

    def tearDown(self):
        self.env.close()

    def put(self, rel, data=b"x", age=10 * 86400):
        p = self.work / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
        t = time.time() - age
        os.utime(p, (t, t))
        return p

    def index(self, rel, text):
        self.db.execute("INSERT OR REPLACE INTO folder_files(path, folder, text, indexed_at) VALUES(?, ?, ?, '2026-12-08 10:00')",
                        (rel, folderdoc.index_key(self.work), text))

    def decider(self):
        return Decider(self.db, self.env.config, self.org, self.work, download_dir=self.cool)


class ModelTests(unittest.TestCase):
    def rows(self):
        return [(rel, rel.rsplit("/", 1)[0], tidysim.features(rel.rsplit("/", 1)[1], t)) for rel, t in FILES.items()]

    def test_folder_representative_and_reason(self):
        m = tidysim.Model(self.rows())
        got = m.query(tidysim.features("붙임1.hwp", NEW_TEXT), k=3)
        self.assertIn(got[0][0], ("2026 수행평가", "오래된 문서/2024 수행평가"))
        self.assertTrue(0 < got[0][1] <= 1)
        self.assertTrue(got[0][2].endswith(".hwp"))   # 까닭: 그 폴더에서 가장 닮은 파일

    def test_dir_filter_and_leave_one_out(self):
        m = tidysim.Model(self.rows())
        ok = lambda d: not d.startswith("오래된 문서")   # noqa: E731
        got = m.query(tidysim.features("붙임1.hwp", NEW_TEXT), k=0, dir_ok=ok)
        self.assertEqual(got[0][0], "2026 수행평가")
        self.assertTrue(all(ok(d) for d, _, _ in got))
        # 자기 자신을 빼면 그 파일은 까닭으로 나오지 않음
        me = "2026 수행평가/채점기준표 1학기.hwp"
        got = m.query(tidysim.features("채점기준표 1학기.hwp", FILES[me]), k=0, skip={me}, dir_ok=ok)
        self.assertEqual(got[0][0], "2026 수행평가")
        self.assertNotEqual(got[0][2], me)

    def test_josa_and_spacing_still_match(self):
        """조사·띄어쓰기가 달라도 (글자 두 개 조각) 닮음."""
        m = tidysim.Model(self.rows())
        got = m.query(tidysim.features("수행 평가를 위한 채점 기준.hwp"), k=1, dir_ok=lambda d: "오래된" not in d)
        self.assertEqual(got[0][0], "2026 수행평가")

    def test_unrelated_text_gives_nothing(self):
        m = tidysim.Model(self.rows())
        self.assertEqual(m.query(tidysim.features("zzqq.bin"), k=3), [])


class DeciderSimilarityTests(Base):
    def test_rank_shows_similar_file_and_skips_old_documents(self):
        got = self.decider().rank("붙임1.hwp", file_text=NEW_TEXT, limit=0)
        dirs = [c["dir"] for c in got]
        self.assertEqual(got[0]["dir"], "2026 수행평가")
        self.assertEqual(got[0]["how"], "비슷한 파일")
        self.assertTrue(got[0]["why"].startswith("비슷한 파일: "))
        self.assertLess(got[0]["score"], AUTO_OK)          # 닮기만 해서는 저절로 옮기지 않음
        self.assertFalse(any(d.startswith("오래된 문서") for d in dirs))

    def test_similar_beats_ai_and_waits(self):
        dec = self.decider()
        got = dec.place(["붙임1.hwp"], ask=self.ai, texts=[NEW_TEXT])
        self.assertEqual(got[0], ("2026 수행평가", "비슷한 파일"))
        self.assertTrue(needs_ask(got[0][1]))
        self.assertEqual(self.ai.prompts, [])               # 닮은 곳이 있으면 AI 안 부름

    def test_evidence_plus_similarity_adds_up(self):
        """근거(최근 저장한 곳)가 있는 폴더가 닮기도 하면 점수가 더해지고 까닭이 둘 다 보임."""
        got = self.decider().rank("붙임1.hwp", file_text=NEW_TEXT, recent=["2026 수행평가"], limit=0)
        top = got[0]
        self.assertEqual(top["dir"], "2026 수행평가")
        self.assertEqual(top["how"], "최근")
        self.assertGreater(top["score"], SCORE["최근"])
        self.assertLessEqual(top["score"], SCORE["최근"] + SIM_BONUS)
        self.assertIn("비슷한 파일: ", top["why"])

    def test_same_folder_twice_from_similarity(self):
        """12-10 점검 고-3: 닮은 파일이 같은 폴더에 둘이면(연도 폴더로 모이면) 정리 창 '예전부터 있던 파일'이 500 이던 것."""
        dec = self.decider()
        from unittest import mock
        with mock.patch.object(dec, "similar", lambda *a, **k: [("2026 수행평가", 0.6, "가.hwp"), ("2026 수행평가", 0.5, "나.hwp")]):
            got = dec.rank("붙임1.hwp", file_text=NEW_TEXT, limit=0)
        self.assertEqual(got[0]["dir"], "2026 수행평가")

    def test_no_work_index_no_similarity(self):
        self.env.config.values.update(folderdoc_folder="")
        dec = Decider(self.db, self.env.config, self.org, self.work, download_dir=self.cool)
        self.assertEqual(dec.similar("붙임1.hwp", file_text=NEW_TEXT), [])


class ChipTests(Base):
    def test_last_chip_is_the_folder_like_this_file(self):
        """쪽지 글은 첨부 모두에 같으니, 칩 셋 중 마지막은 이 파일과 닮은 폴더 (쪽지에 '수행평가'가 있어도 동의서는 체험학습 쪽)."""
        r = attachsuggest.suggest(self.db, self.env.config, self.org, name="체험학습 동의서.hwp",
                                  title="2학기 수행평가 채점기준표 보내 드립니다", body="수행평가 평가 자료입니다 (보낸 사람: 이하늘)")
        dirs = [s["dir"] for s in r["suggest"]]
        self.assertLessEqual(len(dirs), attachsuggest.MAX_SUGGEST)
        self.assertIn("2026학년도/행사·체험학습", dirs)
        like = next(s for s in r["suggest"] if s["dir"] == "2026학년도/행사·체험학습")
        self.assertIn("비슷한 파일: 현장체험학습 참가 동의서.hwp", like["why"])
        self.assertFalse(any(d.startswith("오래된 문서") for d in dirs + r["dirs"]))


class AutoTidySimilarityTests(Base):
    def test_top_level_file_waits_then_moves_with_label(self):
        auto = tidy.AutoTidy(self.db, self.env.config, self.org, ask_factory=lambda: self.ai, download_dir=lambda: self.cool)
        auto.scan()                                       # 기준 목록
        self.put("붙임1.hwp", age=600)
        self.index("붙임1.hwp", NEW_TEXT)
        auto.scan()
        pend = auto.pending()
        self.assertEqual([(p["src"], p["how"]) for p in pend], [("붙임1.hwp", "비슷한 파일")])
        self.assertTrue((self.work / "붙임1.hwp").exists())   # 묻기 전엔 그대로
        self.assertEqual(self.ai.prompts, [])
        self.assertEqual(auto.approve([pend[0]["id"]])["done"], 1)
        self.assertTrue((self.work / "2026 수행평가/붙임1.hwp").exists())
        self.assertEqual(auto.recent()[0]["how"], "비슷한 파일(승인)")


if __name__ == "__main__":
    unittest.main()
