"""0.6.37 파일 태그·파일 탐색기·AI 채팅창 '○○ 양식 찾아줘'·업무 폴더 참고 시험 (가짜 자료만)."""

import os
from datetime import date
import time
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import quote

from desk import ai, filetags, folderdoc, sidechat
from tests.test_classroom_api import ApiBase
from tests.test_collect import Env

FAKE = [{"number": 1, "name": "가짜하나"}]
Y2025 = time.mktime((2025, 10, 15, 12, 0, 0, 0, 0, -1))
Y2026 = time.mktime((2026, 10, 15, 12, 0, 0, 0, 0, -1))
WORK_SUMMARY = ("한 줄 요약: 교과협의회 회의 기록\n업무 이름: {y}학년도 2학기 교과협의회\n날짜·기한: 없음\n대상: 과학과\n"
                "제출처: 교무부\n할 일: 회의록 제출\n핵심어: 실험실 안전, 수행평가 기준")


def put(root, rel, text, ts):
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")
    os.utime(p, (ts, ts))
    return p


def make_folder(root):
    put(root, "2026학년도/과학과·협의회/2학기 협의회 회의록.txt",
        "2학기 과학과 교과협의회 회의록\n수행평가 기준을 정함. 수행평가 채점은 11월까지.\n실험 안전 점검", Y2026)
    put(root, "2025학년도/과학과·협의회/협의회 회의록.txt",
        "2025 2학기 교과협의회\n수행평가 반영 비율 논의", Y2025)
    put(root, "2026학년도/행사·체험학습/현장체험학습 계획서.txt",
        "현장체험학습 계획\n버스 2대, 안전교육 실시\n안전교육 자료 배부, 안전교육 확인서", Y2026)
    put(root, "양식/협의회 회의록 서식.txt", "교과협의회 회의록\n일시:\n장소:\n참석자:", Y2026)
    put(root, "메모.txt", "가정통신문 초안 가정통신문 회신", Y2026)


class TagTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        self.db.replace_students(FAKE)
        self.root = Path(self.env.tmp.name) / "업무"
        make_folder(self.root)
        folderdoc.index_folder(self.db, self.root)

    def tearDown(self):
        self.env.close()

    def tags(self, path):
        return {r["tag"]: r["kind"] for r in self.db.query("SELECT tag, kind FROM file_tags WHERE path = ? AND hidden = 0", (path,))}

    def test_auto_tags_from_path_and_content(self):
        st = filetags.retag(self.db)
        self.assertEqual(st["files"], 5)
        t = self.tags("2026학년도/행사·체험학습/현장체험학습 계획서.txt")
        self.assertEqual(t["2026학년도"], "year")
        self.assertEqual(t["행사·체험학습"], "category")
        self.assertIn("현장체험학습", t)            # 이름에 있음
        self.assertIn("안전교육", t)                # 내용에 여러 번
        self.assertNotIn("체험학습", t)             # 긴 낱말(현장체험학습)과 겹치면 한 번만
        self.assertIn("가정통신문", self.tags("메모.txt"))   # 이름에는 없고 내용에만
        # 바뀐 것이 없으면 다시 계산하지 않음
        self.assertEqual(filetags.retag(self.db)["tagged"], 0)

    def test_ai_work_name_links_years(self):
        for y, rel in ((2026, "2026학년도/과학과·협의회/2학기 협의회 회의록.txt"), (2025, "2025학년도/과학과·협의회/협의회 회의록.txt")):
            self.db.execute("UPDATE folder_files SET summary = ? WHERE path = ?", (WORK_SUMMARY.format(y=y), rel))
        filetags.retag(self.db)
        t = self.tags("2026학년도/과학과·협의회/2학기 협의회 회의록.txt")
        self.assertEqual(t["2학기 교과협의회"], "work")    # 앞의 학년도는 빼서 해마다 같은 태그
        self.assertIn("실험실 안전", t)                      # AI 핵심어
        d = filetags.detail(self.db, "2026학년도/과학과·협의회/2학기 협의회 회의록.txt")
        last = [f for f in d["related"] if f["path"] == "2025학년도/과학과·협의회/협의회 회의록.txt"]
        self.assertTrue(last and last[0]["past_same_work"])
        # 0.6.78 비슷한 파일은 관련도순 (같은 업무·작년 파일이 맨 앞), 연관 태그도 함께
        scores = [f["score"] for f in d["related"]]
        self.assertEqual(scores, sorted(scores, reverse=True))
        self.assertEqual(d["related"][0]["path"], "2025학년도/과학과·협의회/협의회 회의록.txt")
        self.assertIn("2학기 교과협의회", [t["tag"] for t in d["related_tags"]])
        self.assertNotIn("year", {t["kind"] for t in d["related_tags"]})
        allr = filetags.related_all(self.db, "2026학년도/과학과·협의회/2학기 협의회 회의록.txt")
        self.assertEqual(allr["total"], len(allr["files"]))
        self.assertTrue(all(f["tags"] for f in allr["files"]))   # 목록 줄에 쓸 태그가 붙어 있음

    def test_related_filters_out_generic_and_broad_matches(self):
        """0.6.78: 받은 파일·같은 폴더·공문/계획서/흔한 태그 하나만 겹치는 무관한 파일은 제외하고 진짜 관련 파일만."""
        # 25개 파일이 있는 현실적인 업무 폴더 시뮬레이션
        put(self.root, "2026학년도/과학과/2026 과학탐구대회 운영계획서.txt",
            "2026 과학탐구대회 운영 계획서 공문 안내. 과학탐구 실험 출품 안내.", Y2026)
        put(self.root, "2025학년도/과학과/2025 과학탐구대회 결과보고서.txt",
            "2025 과학탐구대회 결과보고. 과학탐구 입상 명단 정리.", Y2025)
        put(self.root, "2026학년도/과학과/과학실 물품 구입 품의서.txt",
            "과학실 물품 구입 품의서 예산 정산 공문 계획서", Y2026)
        put(self.root, "2026학년도/받은 파일/급식 위생 점검 계획서.txt",
            "급식 위생 점검 공문 계획서 보고서 교육과정 안내", Y2026)
        put(self.root, "2026학년도/받은 파일/보건실 감염병 예방 공문.txt",
            "보건 감염병 예방 공문 계획서 보고서 교육과정 안내", Y2026)
        # 전체의 30% 이상에 걸쳐 있는 너무 흔한 태그('교육과정')와 흔한 '공문'·'계획서'를 가진 무관한 파일 20개
        for i in range(20):
            put(self.root, f"2026학년도/받은 파일/일반행정_{i:02d}_계획서.txt",
                f"일반 행정 공문 계획서 보고서 교육과정 교육과정 교육과정 문서 {i}", Y2026)
        folderdoc.index_folder(self.db, self.root)
        filetags.retag(self.db)

        d = filetags.detail(self.db, "2026학년도/과학과/2026 과학탐구대회 운영계획서.txt")
        rel_paths = [f["path"] for f in d["related"]]
        self.assertEqual(rel_paths, ["2025학년도/과학과/2025 과학탐구대회 결과보고서.txt"])
        self.assertTrue(d["related"][0]["past_same_work"])
        # 같은 '과학과' 폴더에 있어도 주제가 다른 품의서나, '계획서'·'공문'만 겹친 받은 파일은 빠짐
        self.assertNotIn("2026학년도/과학과/과학실 물품 구입 품의서.txt", rel_paths)
        self.assertNotIn("2026학년도/받은 파일/급식 위생 점검 계획서.txt", rel_paths)

        # 받은 파일 안의 무관한 두 파일은 폴더('받은 파일')·'공문'·'계획서'·흔한 '교육과정'만 겹치므로 묶이지 않음
        d_recv = filetags.detail(self.db, "2026학년도/받은 파일/급식 위생 점검 계획서.txt")
        self.assertEqual(d_recv["related"], [])

        # 사용자가 직접 같은 태그를 달면 관련 파일로 연결됨
        filetags.add_tag(self.db, "2026학년도/받은 파일/급식 위생 점검 계획서.txt", "학교점검단")
        filetags.add_tag(self.db, "2026학년도/받은 파일/보건실 감염병 예방 공문.txt", "학교점검단")
        d_user = filetags.detail(self.db, "2026학년도/받은 파일/급식 위생 점검 계획서.txt")
        self.assertEqual([f["path"] for f in d_user["related"]], ["2026학년도/받은 파일/보건실 감염병 예방 공문.txt"])

    def test_user_tags_add_remove_and_hidden(self):
        filetags.retag(self.db)
        rel = "2026학년도/행사·체험학습/현장체험학습 계획서.txt"
        self.assertEqual(filetags.add_tag(self.db, rel, " #버스 "), "버스")
        self.assertEqual(self.tags(rel)["버스"], "user")
        # 선생님이 만든 태그는 내용에 그 말이 있는 다른 파일에도 (다음 계산 때)
        filetags.retag(self.db)
        filetags.remove_tag(self.db, rel, "안전교육")          # 자동 태그 빼기 → 다시 계산해도 안 붙음
        self.db.execute("UPDATE folder_files SET hash = 'x' WHERE path = ?", (rel,))
        filetags.retag(self.db)
        self.assertNotIn("안전교육", self.tags(rel))
        self.assertIn("안전교육", filetags.detail(self.db, rel)["hidden"])
        filetags.add_tag(self.db, rel, "안전교육")             # 다시 적으면 되살아남
        self.assertIn("안전교육", self.tags(rel))
        filetags.remove_tag(self.db, rel, "버스")
        self.assertNotIn("버스", self.tags(rel))
        with self.assertRaises(filetags.TagError):
            filetags.add_tag(self.db, rel, "가" * 30)
        with self.assertRaises(filetags.TagError):
            filetags.add_tag(self.db, "없는 파일.txt", "태그")

    def test_files_and_near_tags(self):
        filetags.retag(self.db)
        r = filetags.files(self.db, ["과학과·협의회"])
        self.assertEqual(r["total"], 2)
        r = filetags.files(self.db, ["과학과·협의회", "2025학년도"])
        self.assertEqual([f["name"] for f in r["files"]], ["협의회 회의록.txt"])
        self.assertEqual(filetags.files(self.db, [], q="계획서")["total"], 1)
        near = [n["tag"] for n in filetags.files(self.db, ["과학과·협의회"])["near"]]
        self.assertIn("수행평가", near)
        self.assertNotIn("2026학년도", near)   # 학년도·분류는 왼쪽 폴더 나무로 (0.6.41)
        tl = {t["tag"]: t for t in filetags.tag_list(self.db)}
        self.assertEqual(tl["2026학년도"]["n"], 4)

    def test_folder_tree_and_folder_files(self):
        filetags.retag(self.db)
        t = filetags.folder_tree(self.db)
        self.assertEqual(t["total"], 5)
        self.assertEqual(t["loose"], 1)   # 메모.txt
        self.assertEqual([f["name"] for f in t["folders"]], ["2026학년도", "2025학년도", "양식"])
        y26 = t["folders"][0]
        self.assertEqual(y26["n"], 2)
        self.assertEqual({c["name"] for c in y26["children"]}, {"과학과·협의회", "행사·체험학습"})
        r = filetags.files(self.db, folder="2026학년도/과학과·협의회")
        self.assertEqual([f["name"] for f in r["files"]], ["2학기 협의회 회의록.txt"])
        self.assertEqual(r["past"]["folder"], "2025학년도/과학과·협의회")   # 작년 같은 폴더
        self.assertEqual([f["name"] for f in r["past"]["files"]], ["협의회 회의록.txt"])
        self.assertIn("수행평가", [x["tag"] for x in r["top_tags"]])
        self.assertIsNone(filetags.files(self.db, folder="양식")["past"])
        self.assertEqual(filetags.files(self.db, folder="2026학년도")["total"], 2)
        self.assertEqual(filetags.files(self.db, folder="2026")["total"], 0)   # 폴더 이름 앞부분만 같은 것은 아님
        # 내용으로 찾기 (이름·요약에 없는 말)
        self.assertEqual([f["name"] for f in filetags.files(self.db, q="버스")["files"]], ["현장체험학습 계획서.txt"])
        self.assertEqual(filetags.files(self.db, q="TXT")["total"], 5)          # 대소문자 무시
        r = filetags.files(self.db, limit=1, include="메모.txt")   # 고른 파일은 개수 밖이어도 포함
        self.assertIn("메모.txt", [f["path"] for f in r["files"]])
        self.assertEqual(filetags.files(self.db, q="수행 평가 기준")["total"], 1)  # 띄어쓰기 무시

    def test_sort(self):
        """0.6.63 정렬: 이름·수정한 날짜·종류·크기, 오름/내림 (자르기 전에 정렬)."""
        filetags.retag(self.db)
        names = lambda r: [f["name"] for f in r["files"]]
        byname = filetags.files(self.db, sort="name", desc=False)
        self.assertEqual(names(byname), sorted(names(byname), key=str.lower))
        self.assertEqual(names(filetags.files(self.db, sort="name", desc=True)), names(byname)[::-1])
        old_first = filetags.files(self.db, sort="mtime", desc=False)["files"]
        self.assertLessEqual(old_first[0]["mtime"], old_first[-1]["mtime"])
        big = filetags.files(self.db, sort="size", desc=True)["files"]
        self.assertEqual([f["size"] for f in big], sorted((f["size"] for f in big), reverse=True))
        self.assertTrue(all(f["size"] for f in big))
        self.assertEqual(len(filetags.files(self.db, sort="name", desc=False, limit=2)["files"]), 2)
        self.assertEqual(filetags.files(self.db, sort="name", desc=False, limit=2)["files"][0]["name"], names(byname)[0])
        # 숫자는 크기대로: '2' 가 '10' 보다 앞
        rows = [{"path": "a/10학기.txt", "mtime": 1}, {"path": "a/2학기.txt", "mtime": 1}]
        self.assertEqual([r["path"] for r in filetags._sort_rows(rows, "name", False)], ["a/2학기.txt", "a/10학기.txt"])
        self.assertEqual(filetags.files(self.db, sort="이상한값")["total"], 5)   # 모르는 값은 기본(최근 것부터)

    def test_moved_file_keeps_tags_and_deleted_file_drops(self):
        filetags.retag(self.db)
        rel = "메모.txt"
        filetags.add_tag(self.db, rel, "내꺼")
        (self.root / rel).rename(self.root / "옮긴 메모.txt")
        folderdoc.index_folder(self.db, self.root)
        filetags.retag(self.db)
        self.assertEqual(self.tags("옮긴 메모.txt").get("내꺼"), "user")
        (self.root / "옮긴 메모.txt").unlink()
        folderdoc.index_folder(self.db, self.root)
        filetags.retag(self.db)
        self.assertEqual(self.tags("옮긴 메모.txt"), {})

    def test_folder_change_clears_tags(self):
        filetags.retag(self.db)
        filetags.add_tag(self.db, "메모.txt", "내꺼")
        other = Path(self.env.tmp.name) / "다른업무"
        put(other, "메모.txt", "다른 폴더 메모", Y2026)
        folderdoc.index_folder(self.db, other)
        filetags.retag(self.db)
        self.assertNotIn("내꺼", self.tags("메모.txt"))

    def test_file_path_stays_in_folder(self):
        filetags.retag(self.db)
        p = filetags.file_path(self.db, str(self.root), "메모.txt")
        self.assertEqual(p.name, "메모.txt")
        self.db.execute("INSERT INTO folder_files(path, folder) VALUES(?, ?)", ("../밖.txt", str(self.root)))
        with self.assertRaises(filetags.TagError):
            filetags.file_path(self.db, str(self.root), "../밖.txt")
        with self.assertRaises(filetags.TagError):
            filetags.file_path(self.db, str(self.root / "다른"), "메모.txt")   # 폴더를 바꾼 뒤

    def test_find_from_chat(self):
        filetags.retag(self.db)
        self.assertTrue(filetags.is_find("협의회 회의록 양식 찾아줘"))
        self.assertTrue(filetags.is_find("작년 현장체험학습 계획서 어디 있어?"))
        self.assertFalse(filetags.is_find("이 화면 세 줄로 요약해 줘"))
        self.assertFalse(filetags.is_find("이 공문에서 내가 할 일은?"))
        r = filetags.find(self.db, "협의회 회의록 양식 찾아줘", today_year=2026)
        self.assertTrue(r["form"])
        self.assertEqual(r["files"][0]["path"], "양식/협의회 회의록 서식.txt")   # 양식 폴더 먼저
        r = filetags.find(self.db, "작년 협의회 회의록 찾아줘", today_year=2026)
        self.assertEqual(r["year"], 2025)
        self.assertEqual([f["path"] for f in r["files"]], ["2025학년도/과학과·협의회/협의회 회의록.txt"])
        r = filetags.find(self.db, "양식 찾아줘", today_year=2026)
        self.assertEqual([f["path"] for f in r["files"]], ["양식/협의회 회의록 서식.txt"])

    def test_summary_and_snippet_fallback(self):
        filetags.retag(self.db)
        rel_sum = "2026학년도/과학과·협의회/2학기 협의회 회의록.txt"
        rel_raw = "2025학년도/과학과·협의회/협의회 회의록.txt"
        self.db.execute("UPDATE folder_files SET summary = ? WHERE path = ?", ("한 줄 요약: 2학기 과학과 협의회 안건 정리", rel_sum))
        self.db.execute("UPDATE folder_files SET summary = '' WHERE path = ?", (rel_raw,))
        d_sum = filetags.detail(self.db, rel_sum)
        self.assertEqual(d_sum["summary"], "2학기 과학과 협의회 안건 정리")
        self.assertNotIn("snippet", d_sum)
        d_raw = filetags.detail(self.db, rel_raw)
        self.assertEqual(d_raw["summary"], "")
        self.assertTrue(d_raw.get("snippet"))
        found = filetags.find(self.db, "작년 협의회 회의록 찾아줘", today_year=2026)
        self.assertEqual(found["files"][0]["path"], rel_raw)
        self.assertTrue(found["files"][0].get("snippet"))
        brief = filetags.brief_sources(self.db, [rel_sum, rel_raw])
        self.assertEqual(brief[0]["summary"], "2학기 과학과 협의회 안건 정리")
        self.assertTrue(brief[1].get("snippet"))
        self.assertTrue(d_raw.get("body_preview"))
        listed = filetags.files(self.db, folder="2025학년도")
        hit = next(f for f in listed["files"] if f["path"] == rel_raw)
        self.assertTrue(hit.get("snippet"))

    def test_chat_folder_context(self):
        self.assertEqual(sidechat.folder_context(self.db, "현장체험학습 안전교육 준비"), ("", []))   # 폴더 설정 없음
        self.assertEqual(sidechat.folder_context(self.db, "현장체험학습 안전교육 준비", str(self.root / "다른")), ("", []))
        text, paths = sidechat.folder_context(self.db, "현장체험학습 안전교육 준비", str(self.root), this_year=2026)
        self.assertIn("2026학년도/행사·체험학습/현장체험학습 계획서.txt", paths)
        self.assertIn("안전교육", text)
        self.assertLessEqual(len(text), sidechat.FOLDER_CHARS + 200)
        prompt = sidechat.build_prompt("질문", folder=text)
        self.assertIn("[업무 폴더에서 찾은 관련 파일", prompt)

    def test_low_priority_is_safe_everywhere(self):
        with folderdoc.low_priority():
            pass


class ChatFolderAskTests(unittest.TestCase):
    def test_ask_sends_folder_lines_masked(self):
        env = Env()
        try:
            env.db.replace_students(FAKE)
            root = Path(env.tmp.name) / "업무"
            put(root, "상담 기록.txt", "가짜하나 학생 상담 기록\n진로 상담 진로 희망 조사", Y2026)
            folderdoc.index_folder(env.db, root)
            cfg = {"ai_enabled": True, "ai_base": "http://127.0.0.1:1234/v1", "ai_work_provider": "local",
                   "folderdoc_folder": str(root)}
            sent = {}

            def fake_ask(base, model, prompt, **kw):
                sent["prompt"] = prompt
                return "답"
            with patch.object(ai, "check_local"), patch.object(ai, "pick_model", return_value="m"), \
                    patch.object(ai, "ask", side_effect=fake_ask), patch.object(ai, "work_provider", return_value="local"):
                text, _, paths = sidechat.ask(env.db, cfg, "진로 상담 기록 정리", use_folder=True, today=date(2026, 12, 7))
                self.assertEqual(paths, ["상담 기록.txt"])
                self.assertIn("진로", sent["prompt"])
                self.assertNotIn("가짜하나", sent["prompt"])
                sidechat.ask(env.db, cfg, "진로 상담 기록 정리")
                self.assertNotIn("업무 폴더에서 찾은", sent["prompt"])   # 끄면 안 보냄
        finally:
            env.close()


class FileTagsApiTests(ApiBase):
    def setUp(self):
        super().setUp()
        self.root = Path(self.env.tmp.name) / "업무"
        make_folder(self.root)
        self.env.config.values["folderdoc_folder"] = str(self.root)
        folderdoc.index_folder(self.env.db, self.root)

    def test_chat_api_cited_sources_and_listed(self):
        """0.6.176 답에 쓴 파일만 sources 로, 파일마다 학년도·고른 까닭 · 화면 파일 목록(listed)은 프롬프트로."""
        real = folderdoc.school_year
        self.env.config.values.update(ai_enabled=True, ai_work_provider="local")
        sent = {}

        def fake_ask(base, model, prompt, **kw):
            sent["prompt"] = prompt
            return "버스 2대, 안전교육 실시\n참고: 현장체험학습 계획서"
        with patch.object(folderdoc, "school_year", side_effect=lambda ts=None: real(ts) if ts else 2026), \
                patch.object(ai, "check_local"), patch.object(ai, "pick_model", return_value="m"), \
                patch.object(ai, "ask", side_effect=fake_ask):
            st, r = self.req("POST", "/api/ai/chat", {"question": "현장체험학습 안전교육 준비", "screen": "", "folder": True,
                                                      "listed": [{"path": "메모.txt", "why": "이름"}]})
        self.assertEqual(st, 200, r)
        self.assertEqual([f["path"] for f in r["sources"]], ["2026학년도/행사·체험학습/현장체험학습 계획서.txt"])
        self.assertEqual(r["sources"][0]["year"], 2026)
        self.assertTrue(r["sources"][0]["why"])
        self.assertGreaterEqual(r["folder"]["read"], 1)
        self.assertIn("1. 메모.txt", sent["prompt"])

    def test_api(self):
        st, r = self.req("GET", "/api/filetags")
        self.assertEqual(st, 200)
        self.assertTrue(any(t["tag"] == "2026학년도" for t in r["tags"]))
        self.assertFalse(r["folder_changed"])
        st, r = self.req("GET", "/api/filetags/folders")
        self.assertEqual(r["total"], 5)
        st, r = self.req("GET", "/api/filetags/files?folder=" + quote("2026학년도"))
        self.assertEqual(r["total"], 2)
        st, r = self.req("GET", "/api/filetags/files?tags=" + quote("과학과·협의회"))
        self.assertEqual(r["total"], 2)
        st, r = self.req("GET", "/api/filetags/files?sort=name&desc=0")
        self.assertEqual(st, 200)
        self.assertEqual(r["files"][0]["name"], "2학기 협의회 회의록.txt")
        rel = "메모.txt"
        self.assertEqual(self.req("POST", "/api/filetags/tag", {"path": rel, "tag": "회신"})[0], 200)
        st, d = self.req("GET", "/api/filetags/file?path=" + quote(rel))
        self.assertIn("회신", [t["tag"] for t in d["tags"]])
        self.assertEqual(self.req("POST", "/api/filetags/untag", {"path": rel, "tag": "회신"})[0], 200)
        self.assertEqual(self.req("POST", "/api/filetags/untag", {"path": rel, "tag": "회신"})[0], 404)
        self.assertEqual(self.req("GET", "/api/filetags/file?path=" + quote("없음.txt"))[0], 404)
        st, r = self.req("POST", "/api/filetags/find", {"question": "협의회 회의록 양식 찾아줘"})
        self.assertTrue(r["match"])
        self.assertEqual(r["files"][0]["path"], "양식/협의회 회의록 서식.txt")
        self.assertEqual(self.req("POST", "/api/filetags/find", {"question": "오늘 날씨 어때"})[1], {"match": False})
        if os.name != "nt":
            st, r = self.req("POST", "/api/filetags/open", {"path": rel})
            self.assertEqual(st, 400)

    def test_view_in_app(self):
        """0.6.59 [열기] = 앱 안에서: 읽어 둔 글자·PDF 그대로·관련 파일 모두. 색인 밖·업무 폴더 밖은 못 봄."""
        rel = "메모.txt"
        st, r = self.req("GET", "/api/filetags/text?path=" + quote(rel))
        self.assertEqual(st, 200)
        self.assertIn("가정통신문", r["text"])
        self.assertEqual(self.req("GET", "/api/filetags/text?path=" + quote("없음.txt"))[0], 404)
        self.assertEqual(self.req("GET", "/api/filetags/raw?path=" + quote(rel))[0], 400)        # PDF 만
        self.assertEqual(self.req("GET", "/api/filetags/raw?path=" + quote("../밖.pdf"))[0], 400)  # 색인 밖
        pdf = self.root / "공문.pdf"
        pdf.write_bytes(b"%PDF-1.4 fake")
        self.env.db.execute("INSERT INTO folder_files (path, folder, mtime, size, text) SELECT '공문.pdf', folder, mtime, 13, '' FROM folder_files LIMIT 1")
        import http.client
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("GET", "/api/filetags/raw?path=" + quote("공문.pdf"),
                  headers={"Host": f"127.0.0.1:{self.port}", "X-Desk-Token": self.app.token})
        res = c.getresponse()
        self.assertEqual(res.status, 200)
        self.assertEqual(res.getheader("Content-Type"), "application/pdf")
        self.assertTrue(res.read().startswith(b"%PDF"))
        c.close()
        st, r = self.req("GET", "/api/filetags/related?path=" + quote("2026학년도/과학과·협의회/2학기 협의회 회의록.txt"))
        self.assertEqual(st, 200)
        self.assertEqual(r["file"]["name"], "2학기 협의회 회의록.txt")

    def test_open_folder_stays_inside_work_folder(self):
        # 0.6.87: 업무 폴더 안 실제 폴더만 허용, 바깥 경로(..) 및 없는 폴더는 400 차단
        p = filetags.dir_path(self.app.config["folderdoc_folder"], "2026학년도/과학과·협의회")
        self.assertTrue(p.is_dir())
        with self.assertRaises(filetags.TagError):
            filetags.dir_path(self.app.config["folderdoc_folder"], "../바깥")
        with self.assertRaises(filetags.TagError):
            filetags.dir_path(self.app.config["folderdoc_folder"], "없는폴더")
        st_bad, _ = self.req("POST", "/api/filetags/open-folder", {"dir": "../바깥"})
        self.assertEqual(st_bad, 400)
        st_miss, _ = self.req("POST", "/api/filetags/open-folder", {"dir": "2026학년도/없는폴더"})
        self.assertEqual(st_miss, 400)


if __name__ == "__main__":
    unittest.main()
