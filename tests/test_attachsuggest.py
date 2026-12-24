"""📁 쪽지 첨부를 어디에 저장할지 추천 (0.6.181, 선생님 2026-12-07 안 B "추천 폴더에 한 번").

AI 없이 규칙만으로 고르는지, 까닭이 사람이 읽을 말인지, 새 폴더 만들어 저장·추천 API 가 도는지 봅니다.
F2(12-08): 추천은 정하는 법 하나(tidy.Decider.rank)로 — 업무 폴더의 실제 폴더로 추천하므로 가짜 업무 폴더에 파일을 둠.
"""

import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from desk import attachsuggest, folderdoc
from desk.api import messenger
from desk.collect import add_text_item
from desk.server import ApiError
from tests.test_collect import Env

RULES = "평가: 수행평가, 지필\n학년부: 방학, 학년\n"


def index(db, paths):
    """색인에 파일이 있는 것처럼 (요약 없이 경로만)."""
    folderdoc.ensure_schema(db)
    for p in paths:
        db.execute("INSERT OR REPLACE INTO folder_files(path, folder, indexed_at) VALUES(?, '/w', '2026-12-04 10:00')", (p,))


def make(root, paths):
    """가짜 업무 폴더에 파일을 만듦 (정하는 법은 실제 폴더를 봄)."""
    for rel in paths:
        f = Path(root) / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b"x")
    return Path(root)


class SuggestTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        self.tmp = tempfile.TemporaryDirectory()
        self.root = make(self.tmp.name, ["2026학년도/학년부/지난 계획서.hwpx", "2026학년도/평가/문항정보표.hwpx",
                                          "2026학년도/담임·학급/상담.xlsx", "2025학년도/학년부/작년.hwpx"])
        self.env.config.update({"folderdoc_folder": str(self.root)})
        self.org = SimpleNamespace(ai_settings=lambda: {"folders": RULES, "by_year": True})
        self.now = 1796515200.0   # 2026-12-06 (2026학년도)

    def tearDown(self):
        self.tmp.cleanup()
        self.env.close()

    def ask(self, **kw):
        return attachsuggest.suggest(self.db, self.env.config, self.org, now=self.now, **kw)

    def test_folder_name_in_memo_text_wins(self):
        r = self.ask(name="겨울방학_계획서_양식.hwpx", title="학급별 겨울방학 계획서 제출 요청",
                     body="학년부로 제출해 주세요.", sender="윤가람")
        self.assertEqual(r["best"]["dir"], "2026학년도/학년부")
        self.assertIn("학년부", r["best"]["why"])
        self.assertTrue(all(s["dir"] != s.get("why") for s in r["suggest"]))
        self.assertIn("2026학년도/평가", r["dirs"])
        self.assertTrue(r["dirs"].index("2026학년도/평가") < r["dirs"].index("2025학년도/학년부"))   # 올해가 먼저

    def test_keyword_rule_when_memo_has_no_folder_name(self):
        r = self.ask(name="2학년 지필 자료.hwp", title="자료 보냅니다", body="참고하세요.", sender="김바다")
        self.assertEqual(r["best"]["dir"], "2026학년도/평가")
        self.assertIn("낱말", r["best"]["why"])

    def test_sender_and_recent_places(self):
        from desk import attachfile
        attachfile.ensure_schema(self.db)
        it = add_text_item(self.db, "cool", "자료\n(첨부 파일: 전.hwp)\n\n(보낸 사람: 장새벽)",
                           title="자료", received_at="2026-12-01 09:00:00", file_path="C:\\가짜.udb#3")["id"]
        p = make(self.root, ["2026학년도/담임·학급/전.hwp"]) / "2026학년도/담임·학급/전.hwp"
        self.db.execute("INSERT INTO attach_files(item_id, name, path, category, how, at) VALUES(?, '전.hwp', ?, ?, '직접', '2026-12-01 09:10')",
                        (it, str(p), "2026학년도/담임·학급"))
        r = self.ask(name="사진.jpg", title="사진 공유", body="올렸습니다.", sender="장새벽")
        self.assertEqual(r["best"]["dir"], "2026학년도/담임·학급")
        self.assertIn("장새벽", r["best"]["why"])
        self.assertEqual(r["recent"], ["2026학년도/담임·학급"])
        # 보낸 사람이 다르면 '최근 저장한 곳' 으로만 (까닭도 그렇게)
        r2 = self.ask(name="사진.jpg", title="사진", body="", sender="임보라")
        self.assertEqual(r2["best"]["why"], "최근 저장한 곳")

    def test_no_clue_gives_nothing(self):
        r = self.ask(name="사진.jpg", title="안내", body="확인 바랍니다.")
        self.assertIsNone(r["best"])
        self.assertEqual(r["suggest"], [])

    def test_old_documents_and_year_only_folders_not_suggested(self):
        # 12-08 학교 PC "너무 이질적인데": '오래된 문서 › 쿨메신저 받은파일 › …' 와 이름이 '2026' 뿐인 폴더가 추천에 나왔음
        old = ["오래된 문서/쿨메신저 받은파일/2023학년도/1학년/옛.hwp", "2022학년도/학년부/아주옛.hwp",
               "2026 교육과정/편제표/2026/편제.hwp", "2026학년도/이전 판/옛판.hwp"]
        make(self.root, old)   # F2: 추천·목록은 업무 폴더의 실제 폴더로
        index(self.db, old)
        r = self.ask(name="2026학년도 1학년 일과운영표.hwp", title="2026학년도 1학년 일과 안내",
                     body="1학년 담임 선생님들께 2026학년도 일과를 보냅니다.")
        dirs = [s["dir"] for s in r["suggest"]] + r["dirs"]
        self.assertFalse([d for d in dirs if d.startswith(("오래된 문서", "2022학년도"))], dirs)
        self.assertNotIn("2026 교육과정/편제표/2026", [s["dir"] for s in r["suggest"]])   # '2026' 만으로 맞추지 않음
        self.assertNotIn("2026학년도/이전 판", r["dirs"])
        self.assertIn("2026 교육과정/편제표/2026", r["dirs"])   # 목록에서는 고를 수 있음

    def test_broken_rules_do_not_break_suggestion(self):
        self.org.ai_settings = lambda: {"folders": "평가: 수행평가\n나쁜/이름: 가, 나\n", "by_year": True}
        r = self.ask(name="수행평가 계획.hwp", title="평가 계획", body="")
        self.assertEqual(r["best"]["dir"], "2026학년도/평가")   # 규칙이 잘못돼도 다른 까닭으로

    def test_teacher_folder_and_chips(self):
        # F2 정할 것 ①: 선생님이 만든 '2025 수행평가' 를 배워 올해 '2026 수행평가' 로 (분류 이름 '평가' 보다 먼저)
        make(self.root, ["2025 수행평가/수행평가 채점기준표.hwp"])
        r = self.ask(name="수행평가 채점기준표(수정).hwp", title="채점 기준", body="")
        self.assertEqual(r["best"]["dir"], "2026 수행평가")
        self.assertIn("같은 문서", r["best"]["why"])
        self.assertIn("2026학년도/평가", [s["dir"] for s in r["suggest"]])   # 낱말 규칙 자리도 칩으로
        self.assertLessEqual(len(r["suggest"]), 3)
        self.assertTrue(r["best"].get("new"))                        # 올해 폴더는 아직 없음 → 만들어 저장 칩
        self.assertNotIn("new", next(x for x in r["suggest"] if x["dir"] == "2026학년도/평가"))   # 있는 폴더는 그냥 칩

    def test_official_memo_attachment_suggests_existing_official_folder(self):
        # 선생님 12-11 "추천 내용도 공문으로 분류되지 않음": 공문(번호·'공문' 제목)에서 온 첨부는 지금 있는 공문 폴더를 추천
        make(self.root, ["2026학년도/공문·안내/지난 안내.hwpx"])
        it = add_text_item(self.db, "cool", "연수 강사 안내\n(첨부 파일: 연수 강사.xlsx)", title="[공문] 연수 강사 모집 안내",
                           received_at="2026-12-04 11:00:00", file_path="C:\\가짜.udb#2")["id"]
        r = self.ask(name="연수 강사.xlsx", title="[공문] 연수 강사 모집 안내", body="", item_id=it)
        self.assertEqual(r["best"]["dir"], "2026학년도/공문·안내")
        plain = add_text_item(self.db, "cool", "점심 먹자", title="점심", received_at="2026-12-04 12:00:00", file_path="C:\\가짜.udb#3")["id"]
        r2 = self.ask(name="메뉴.xlsx", title="점심", body="", item_id=plain)
        self.assertNotIn("2026학년도/공문·안내", [x["dir"] for x in r2["suggest"]][:1])

    def test_cool_inbox_folder_not_suggested_even_without_registry(self):
        # 가상 교사 점검 378-2: 첫 칩이 그 파일이 이미 있는 '쿨메신저 받은 파일' 이었음 (리눅스·레지스트리 못 읽음)
        make(self.root, ["쿨메신저 받은 파일/겨울방학_계획서_양식.hwpx", "쿨메신저 받은파일/2026학년도/01 시험·평가/옛.hwp"])
        r = self.ask(name="겨울방학_계획서_양식.hwpx", title="겨울방학 계획서", body="학년부로 내 주세요.")
        dirs = [s["dir"] for s in r["suggest"]] + r["dirs"]
        self.assertFalse([d for d in dirs if d.startswith("쿨메신저")], dirs)
        self.assertEqual(r["best"]["dir"], "2026학년도/학년부")

    def test_rule_only_folder_that_does_not_exist_is_not_a_chip(self):
        # 가상 교사 점검 378-3: 업무 폴더에 없는 분류 이름('행사')이 칩으로 나왔음
        self.org.ai_settings = lambda: {"folders": RULES + "행사: 체험학습\n", "by_year": True}
        r = self.ask(name="체험학습 안내.hwp", title="체험학습", body="학년부로 내 주세요.")
        self.assertNotIn("2026학년도/행사", [s["dir"] for s in r["suggest"]])
        self.assertEqual(r["best"]["dir"], "2026학년도/학년부")
        # 칩이 하나도 없을 때(새로 깐 PC)만 첫 추천을 새 폴더 칩으로
        r = self.ask(name="체험학습 안내.hwp", title="안내", body="")
        self.assertEqual(r["suggest"], [{"dir": "2026학년도/행사", "why": "'행사' 낱말", "new": True}])

    def test_no_work_folder_gives_empty(self):
        self.env.config.update({"folderdoc_folder": ""})
        self.assertEqual(self.ask(name="수행평가 계획.hwp"), {"best": None, "suggest": [], "recent": [], "dirs": []})


class SuggestApiTests(unittest.TestCase):
    """/api/messenger/attach-suggest 와 [＋ 새 폴더 만들어 저장]"""

    def setUp(self):
        self.env = Env()
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / "2026학년도/평가").mkdir(parents=True)
        (self.root / "받은 파일").mkdir()
        (self.root / "받은 파일/수행평가 자료.hwp").write_bytes(b"x")
        self.env.config.update({"folderdoc_folder": str(self.root)})
        self.app = SimpleNamespace(db=self.env.db, config=self.env.config,
                                   fileorg=SimpleNamespace(ai_settings=lambda: {"folders": RULES, "by_year": True},
                                                           _moved=lambda root, pairs: None))
        index(self.env.db, ["2026학년도/평가/문항정보표.hwpx"])
        from desk import attachfile
        attachfile.ensure_schema(self.env.db)
        self.it = add_text_item(self.env.db, "cool", "자료\n(첨부 파일: 수행평가 자료.hwp)\n\n(보낸 사람: 김가온)",
                                title="수행평가 자료", received_at="2026-12-04 11:00:00", file_path="C:\\가짜.udb#1")["id"]
        self.env.db.execute("INSERT INTO attach_files(item_id, name, path, category, how, at) VALUES(?, '수행평가 자료.hwp', ?, '', '받은 파일', '2026-12-04 11:01')",
                            (self.it, str(self.root / "받은 파일/수행평가 자료.hwp")))

    def tearDown(self):
        self.tmp.cleanup()
        self.env.close()

    def test_api_suggests_and_rejects_other_memo(self):
        r = messenger.messenger_attach_suggest(self.app, {}, {"item_id": self.it, "name": "수행평가 자료.hwp"})
        self.assertEqual(r["best"]["dir"], "2026학년도/평가")
        with self.assertRaises(ApiError):
            messenger.messenger_attach_suggest(self.app, {}, {"item_id": self.it, "name": "다른 파일.hwp"})

    def test_new_folder_is_made_under_this_school_year(self):
        r = messenger.messenger_save_attach(self.app, {}, {"item_id": self.it, "name": "수행평가 자료.hwp", "new_name": "겨울방학"})
        year = r["path"].split("/")[0]
        self.assertRegex(year, r"^20\d\d학년도$")
        self.assertEqual(r["path"], f"{year}/겨울방학/수행평가 자료.hwp")
        self.assertTrue((self.root / r["path"]).is_file())
        for bad in ("../밖", "가/나", "이름:안됨"):
            with self.assertRaises(ApiError):
                messenger.messenger_save_attach(self.app, {}, {"item_id": self.it, "name": "수행평가 자료.hwp", "new_name": bad})

    def test_new_chip_makes_folder_only_when_asked(self):
        """추천 칩 '+ 새 폴더'(가상 교사 점검 378-3): make 면 없는 폴더를 만들어 저장, make 없으면 예전처럼 거절."""
        with self.assertRaises(ApiError):
            messenger.messenger_save_attach(self.app, {}, {"item_id": self.it, "name": "수행평가 자료.hwp", "dir": "2026학년도/행사"})
        self.assertFalse((self.root / "2026학년도/행사").exists())
        r = messenger.messenger_save_attach(self.app, {}, {"item_id": self.it, "name": "수행평가 자료.hwp",
                                                           "dir": "2026학년도/행사", "make": True})
        self.assertEqual(r["path"], "2026학년도/행사/수행평가 자료.hwp")
        self.assertTrue((self.root / r["path"]).is_file())
        for bad in ("../밖", "2026학년도/이름:안됨", "가/나/다/라/마", "2026학년도/ /빈칸"):
            with self.assertRaises(ApiError, msg=bad):
                messenger.messenger_save_attach(self.app, {}, {"item_id": self.it, "name": "수행평가 자료.hwp", "dir": bad, "make": True})
        self.assertFalse((self.root.parent / "밖").exists())

    def test_recent_people_newest_first(self):
        add_text_item(self.env.db, "cool_sent", "보냄\n\n(받는 사람: 이하람)", title="보냄",
                      received_at="2026-12-05 10:00:00", file_path="C:\\가짜.udb#sent:1")
        self.assertEqual(messenger.recent_people(self.env.db), ["이하람", "김가온"])
        self.assertEqual(messenger.messenger_people(self.app, {}, {})["recent"], ["이하람", "김가온"])

    def test_recent_people_are_plain_names(self):
        """12-24 '최근 쪽지를 주고받은 분'을 누르면 조직도와 이름이 안 맞아 안 보내지던 고장."""
        for i, tail in enumerate(["(받는 사람: 이하람(이하람); 서마루(교무부) 외 3명)", "(보낸 사람: (윤가람)1234(2-1, 담임))"]):
            add_text_item(self.env.db, "cool_sent" if i == 0 else "cool", f"글{i}\n\n{tail}", title=f"글{i}",
                          received_at=f"2026-12-0{6 + i} 10:00:00", file_path=f"C:\\가짜.udb#x:{i}")
        self.assertEqual(messenger.recent_people(self.env.db)[:3], ["윤가람", "이하람", "서마루"])


if __name__ == "__main__":
    unittest.main()


class DirsByYearTests(unittest.TestCase):
    def test_current_school_year_first_old_year_last(self):
        # 선생님 12-11 "현재 학년도 위주로 뜨게": 2026 으로 박지 않고 날짜로 계산한 학년도
        from desk import tidywait
        dirs = ["2025학년도/평가", "2026 공문모음/고교", "2026학년도/평가", "양식", "2027학년도/평가"]
        dec = 1796515200.0   # 2026-12-06 → 2026학년도
        self.assertEqual(tidywait._dirs_by_year(dirs, dec),
                         ["2026 공문모음/고교", "2026학년도/평가", "양식", "2025학년도/평가", "2027학년도/평가"])
        later = 1805000000.0   # 2027-03 이후 → 2027학년도
        self.assertEqual(tidywait._dirs_by_year(dirs, later)[:1], ["2027학년도/평가"])
