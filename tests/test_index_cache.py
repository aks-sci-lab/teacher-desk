"""0.6.99 파일 탐색기·문서 찾기 속도: 색인 판 번호 + 메모리 캐시가 옮기기·이름 바꾸기·태그 바꾸기 뒤 바로 새로 계산되는지 (가짜 자료만)."""

import math
import time
import unittest
from collections import Counter
from pathlib import Path
from unittest import mock

from desk import filetags, folderdoc
from tests.test_collect import Env
from tests.test_filetags import make_folder


def reference_search(db, task):
    """0.6.98 까지의 찾기(파일마다 두 글자 조각 표를 만들던 방식) 그대로 — 새 방식과 점수·순서가 같은지 비교용."""
    terms = folderdoc.query_terms(task)
    rows = db.query("SELECT path, text, summary FROM folder_files WHERE error IS NULL")
    if not rows or not terms:
        return []
    docs = [(r, {"path": Counter(folderdoc.bigrams(folderdoc._path_words(r["path"]))),
                 "text": Counter(folderdoc.bigrams(r["text"])), "summary": Counter(folderdoc.bigrams(r["summary"]))})
            for r in rows]
    n = len(docs)
    avg = {f: (sum(sum(d[f].values()) for _, d in docs) / n) or 1 for f in folderdoc.FIELD_WEIGHTS}
    grams = Counter()
    for t in terms:
        for g in set(folderdoc.bigrams(t)):
            grams[g] += 1
    df = Counter()
    for _, d in docs:
        present = set().union(*(d[f].keys() for f in folderdoc.FIELD_WEIGHTS))
        for g in grams:
            df[g] += g in present
    out = []
    for r, d in docs:
        s = 0.0
        for g, qw in grams.items():
            idf = math.log(1 + (n - df[g] + 0.5) / (df[g] + 0.5))
            tf = 0.0
            for f, w in folderdoc.FIELD_WEIGHTS.items():
                c = d[f].get(g, 0)
                if c:
                    ln = sum(d[f].values()) / avg[f]
                    tf += w * c * (1.2 + 1) / (c + 1.2 * (1 - 0.75 + 0.75 * ln))
            s += qw * idf * tf
        if s > 0:
            out.append((s, r["path"]))
    out.sort(key=lambda x: -x[0])
    cat = folderdoc.guess_category(out[:8])
    if cat:
        out = sorted(((s * (folderdoc.SAME_CATEGORY_BOOST if folderdoc.category_of(p) == cat else 1), p) for s, p in out),
                     key=lambda x: -x[0])
    return out


class IndexCacheTests(unittest.TestCase):
    def setUp(self):
        self.env = Env()
        self.db = self.env.db
        self.root = Path(self.env.tmp.name) / "업무"
        make_folder(self.root)
        (self.root / "숫자.txt").write_text("2000 학년 00 반 0000 기록 협의회", encoding="utf-8")
        folderdoc.index_folder(self.db, self.root)
        filetags.retag(self.db)

    def tearDown(self):
        self.env.close()

    def paths(self, task):
        return [f["path"] for f in folderdoc.search(self.db, task, limit=20)]

    def test_search_same_as_before(self):
        for task in ("협의회 회의록", "현장체험학습 안전교육", "2000 00", "가정통신문", "없는낱말 아무것도"):
            with self.subTest(task):
                ref = reference_search(self.db, task)
                got = folderdoc.search(self.db, task, limit=20)
                self.assertEqual([p for _, p in ref], [f["path"] for f in got])
                top = ref[0][0] if ref else 1
                self.assertEqual([round(s / top, 2) for s, _ in ref], [f["score"] for f in got])

    def test_version_goes_up_on_index_and_tag_changes(self):
        v = folderdoc.index_version(self.db)
        self.db.execute("UPDATE folder_files SET mtime = mtime WHERE path = '메모.txt'")
        v2 = folderdoc.index_version(self.db)
        self.assertGreater(v2, v)
        filetags.add_tag(self.db, "메모.txt", "가짜태그")
        self.assertGreater(folderdoc.index_version(self.db), v2)

    def test_search_cache_follows_move_rename_and_delete(self):
        before = self.paths("가정통신문")
        self.assertIn("메모.txt", before)
        self.assertIs(folderdoc._corpus(self.db), folderdoc._corpus(self.db))   # 그대로면 다시 만들지 않음
        # 파일 정리로 옮김 (fileorg → folderdoc.move_paths)
        folderdoc.move_paths(self.db, self.root, [(self.root / "메모.txt", self.root / "정리됨" / "가정통신문 메모.txt")])
        after = self.paths("가정통신문")
        self.assertIn("정리됨/가정통신문 메모.txt", after)
        self.assertNotIn("메모.txt", after)
        # 휴지통으로 보낸 것처럼 색인에서 바로 지움 (tidy 는 SQL 로 바로 지움)
        self.db.execute("DELETE FROM folder_files WHERE path LIKE ?", ("정리됨/%",))
        self.assertNotIn("정리됨/가정통신문 메모.txt", self.paths("가정통신문"))

    def test_search_cache_sees_new_text_after_reindex(self):
        self.assertEqual(self.paths("쿼크글루온"), [])
        p = self.root / "메모.txt"
        p.write_text("쿼크글루온 실험 안내", encoding="utf-8")
        st = p.stat()
        import os
        os.utime(p, (st.st_atime, st.st_mtime + 10))
        folderdoc.index_folder(self.db, self.root)
        self.assertEqual(self.paths("쿼크글루온"), ["메모.txt"])

    def test_tag_list_and_counts_follow_changes(self):
        self.assertNotIn("가짜태그", [t["tag"] for t in filetags.tag_list(self.db)])
        n = folderdoc.counts(self.db)["files"]
        filetags.add_tag(self.db, "메모.txt", "가짜태그")
        self.assertIn("가짜태그", [t["tag"] for t in filetags.tag_list(self.db)])
        self.assertEqual([f["path"] for f in filetags.files(self.db, tags=["가짜태그"])["files"]], ["메모.txt"])
        filetags.remove_tag(self.db, "메모.txt", "가짜태그")
        self.assertNotIn("가짜태그", [t["tag"] for t in filetags.tag_list(self.db)])
        (self.root / "새 파일.txt").write_text("새로 생긴 가짜 파일", encoding="utf-8")
        folderdoc.index_folder(self.db, self.root)
        self.assertEqual(folderdoc.counts(self.db)["files"], n + 1)
        folderdoc.move_paths(self.db, self.root, [(self.root / "새 파일.txt", self.root / "옮김" / "새 파일.txt")])
        tree = filetags.folder_tree(self.db)
        self.assertIn("옮김", [f["name"] for f in tree["folders"]])
        self.assertIn("옮김/새 파일.txt", [f["path"] for f in filetags.files(self.db, folder="옮김")["files"]])

    def test_screen_retag_skips_when_nothing_changed(self):
        filetags.retag(self.db, budget=0.3)        # 한 번 끝까지 보고 나면
        self.assertTrue(filetags.retag(self.db, budget=0.3).get("fresh"))   # 바뀐 것이 없으면 다시 보지 않음
        folderdoc.move_paths(self.db, self.root, [(self.root / "메모.txt", self.root / "2026학년도" / "메모.txt")])
        st = filetags.retag(self.db, budget=0.3)
        self.assertFalse(st.get("fresh"))
        self.assertGreaterEqual(st["tagged"], 1)                            # 옮긴 파일은 학년도·분류 태그를 다시
        tags = {t["tag"] for t in filetags.detail(self.db, "2026학년도/메모.txt")["tags"]}
        self.assertIn("2026학년도", tags)

    def test_forget_cache_after_restore(self):
        folderdoc.search(self.db, "협의회")
        folderdoc.counts(self.db)
        self.assertTrue(self.db._folderdoc_cache)
        old_box = self.db._folderdoc_cache
        folderdoc.forget_cache(self.db)
        self.assertNotIn("corpus", self.db._folderdoc_cache)
        self.assertIsNot(self.db._folderdoc_cache, old_box)   # 받기 전에 시작한 계산은 옛 상자에 넣어 새 자료와 섞이지 않음
        self.assertIsNone(old_box.get("timer"))               # 옛 '안 쓰면 버리기' 타이머도 멈춤
        self.assertFalse(self.db._filetags_schema)
        self.assertIn("메모.txt", self.paths("가정통신문"))

    def test_idle_corpus_is_dropped(self):
        with mock.patch.object(folderdoc, "CACHE_IDLE", 0.05):
            self.db._folderdoc_cache = {}
            folderdoc.search(self.db, "협의회")
            self.assertIn("corpus", self.db._folderdoc_cache)
            for _ in range(60):
                if "corpus" not in self.db._folderdoc_cache:
                    break
                time.sleep(0.05)
            self.assertNotIn("corpus", self.db._folderdoc_cache)   # 오래 안 쓰면 메모리에서 버림
        self.assertIn("메모.txt", self.paths("가정통신문"))

    def test_light_queries_use_covering_index(self):
        plan = " ".join(str(tuple(r)) for r in self.db.conn.execute(
            "EXPLAIN QUERY PLAN SELECT path, hash, mtime, summary FROM folder_files"))
        self.assertIn("folder_files_light", plan)     # 본문(text)을 건너뛰고 목록 칸만 읽음
        plan = " ".join(str(tuple(r)) for r in self.db.conn.execute(
            "EXPLAIN QUERY PLAN SELECT path FROM folder_files WHERE hash = ? AND path != ?", ("x", "y")))
        self.assertIn("folder_files_hash", plan)


if __name__ == "__main__":
    unittest.main()
