"""F5(2026-12-08 '파일 정리 한 곳') 되돌리기 기록 하나 시험.

- 정리 기록·자동 정리·격리(삭제)·첨부 자동 분류가 한 목록에 (같은 파일은 한 줄만)
- 그 뒤 다시 옮겨진 파일은 '되돌릴 수 없음' 과 까닭
- [되돌리기] 하나로 네 가지 모두 제자리로, 되돌린 첨부는 다시 자동으로 옮기지 않음
- 큰 옮기기 기록은 20개 밖으로 밀려도 오래 둠
가짜 자료만 씀 (가짜 이름 가짜하나).
"""

import json
import os
from datetime import datetime, timedelta
from pathlib import Path

from desk import attachfile, fileorg, tidyhist
from tests.test_classroom_api import ApiBase
from tests.test_tidy_f1 import Base


class OneListBase(Base):
    def setUp(self):
        super().setUp()
        self.down = Path(self.env.tmp.name).resolve() / "밖 받은파일"   # 업무 폴더 밖 쿨메신저 받은 폴더
        self.down.mkdir()
        self.filer = attachfile.Filer(self.db, self.env.config, self.org, ask_factory=lambda: self.ai,
                                      download_dir=lambda: self.down)
        self.auto.scan()   # 자동 정리 기준 목록 (비어 있음)

    def org_move(self, *names):
        for n in names:
            self.put(n)
        plan = self.org.preview("type")
        r = self.org.apply(plan["id"])
        self.assertEqual(r["moved"], len(names))
        return r["record"]

    def item(self):
        return self.db.one("SELECT id, title, ai_summary FROM items WHERE id = ?", (self.iid,))

    def attach_move(self, name="수행평가 채점표.hwp"):
        p = self.down / name
        p.write_bytes(b"attach")
        recs = self.filer.file([p], self.item())
        self.assertNotIn(recs[0]["how"], (attachfile.PENDING, attachfile.FAILED))   # 낱말·출처로 바로 옮김
        return p, Path(recs[0]["path"])

    def list(self):
        return tidyhist.entries(self.db, self.org)

    def one(self, kind):
        got = [e for e in self.list() if e["kind"] == kind]
        self.assertEqual(len(got), 1, got)
        return got[0]

    def undo(self, eid):
        return tidyhist.undo(self.db, self.org, self.auto, eid)


class OneListTests(OneListBase):
    def test_four_kinds_in_one_list(self):
        self.org_move("회의록.hwp", "안내.pdf")
        self.put(f"{self.year}학년도/기타/지울 것 1.hwp")
        self.put(f"{self.year}학년도/기타/지울 것 2.hwp")
        self.assertEqual(self.auto.trash([f"{self.year}학년도/기타/지울 것 1.hwp",
                                          f"{self.year}학년도/기타/지울 것 2.hwp"])["done"], 2)
        self.put("쿨메신저 받은파일/수행평가 기준.hwp", age=600)   # 업무 폴더 안 쿨메신저 폴더 → 자동 정리
        self.assertEqual(self.auto.scan(), 1)
        self.attach_move()                                       # 업무 폴더 밖 → 첨부 자동 분류
        items = self.list()
        self.assertEqual(sorted(e["kind"] for e in items), ["attach", "auto", "group", "org"])   # 쿨 폴더 첨부는 한 줄만
        self.assertTrue(all(e["can_undo"] and not e["why"] for e in items), items)
        org = self.one("org")
        self.assertEqual((org["count"], org["title"], org["how"]), (2, "파일 2개", "종류별"))
        grp = self.one("group")
        self.assertEqual((grp["count"], grp["how"]), (2, "삭제 (격리 폴더로)"))
        self.assertEqual(self.one("attach")["files"][0]["src"], "밖 받은파일/수행평가 채점표.hwp")   # 밖 경로는 짧게
        self.assertEqual(self.one("attach")["what"], "쪽지 첨부")
        self.assertEqual(tidyhist.attach_count(self.db, self.org), 1)   # 12-10 점검 부장 고-10: 정리 창 '최근 7일' 수에도
        self.db.execute("UPDATE items SET source = 'edufine' WHERE id = ?", (self.iid,))
        self.assertEqual(self.one("attach")["what"], "공문 파일")

    def test_moved_again_cannot_undo(self):
        self.org_move("회의록.hwp", "안내.pdf")
        moved = sorted(p for p in self.work.rglob("*") if p.is_file() and p.parent != self.work and p.parent != self.cool)
        os.rename(moved[0], self.work / "다른 곳.hwp")                 # 그 뒤 선생님이 다시 옮김
        e = self.one("org")
        self.assertEqual((e["can_undo"], e["undoable"], e["why"]), (True, 1, tidyhist.WHY["moved"]))
        os.rename(moved[1], self.work / "또 다른 곳.pdf")
        e = self.one("org")
        self.assertEqual((e["can_undo"], e["why"]), (False, tidyhist.WHY["moved"]))

    def test_original_place_taken(self):
        self.put("쿨메신저 받은파일/수행평가 기준.hwp", age=600)
        self.assertEqual(self.auto.scan(), 1)
        self.put("쿨메신저 받은파일/수행평가 기준.hwp", data=b"new", age=5)   # 같은 이름이 새로 옴 (아직 받는 중)
        e = self.one("auto")
        self.assertEqual((e["can_undo"], e["why"]), (False, tidyhist.WHY["taken"]))

    def test_undo_each_kind(self):
        rid = self.org_move("회의록.hwp")
        self.put(f"{self.year}학년도/기타/지울 것.hwp")
        self.auto.trash([f"{self.year}학년도/기타/지울 것.hwp"])
        self.put("쿨메신저 받은파일/수행평가 기준.hwp", age=600)
        self.auto.scan()
        src, dst = self.attach_move()
        for e in self.list():
            r = self.undo(e["id"])
            self.assertEqual((r["restored"], r["skipped"]), (1, 0), e)
        self.assertTrue((self.work / "회의록.hwp").exists())
        self.assertTrue((self.work / f"{self.year}학년도/기타/지울 것.hwp").exists())
        self.assertTrue((self.cool / "수행평가 기준.hwp").exists())
        self.assertTrue(src.exists() and not dst.exists())
        items = self.list()
        self.assertEqual(len(items), 4)
        self.assertTrue(all(e["undone"] and not e["can_undo"] for e in items), items)
        self.assertEqual(self.filer.file([src], self.item()), [])   # 되돌린 첨부는 다시 옮기지 않음
        self.assertTrue(src.exists())
        with self.assertRaises(fileorg.OrgError):
            self.undo(f"org:{rid}")                                   # 두 번 되돌리지 않음
        with self.assertRaises(fileorg.OrgError):
            self.undo("attach:999")

    def test_purged_quarantine_cannot_undo(self):
        rel = f"{self.year}학년도/기타/지울 것.hwp"
        self.put(rel)
        self.auto.trash([rel])
        q = self.db.one("SELECT dst FROM auto_tidy WHERE how = '삭제'")["dst"]
        self.auto.purge([q])
        e = self.one("group")
        self.assertEqual((e["can_undo"], e["why"]), (False, tidyhist.WHY["purged"]))


class KeepBigLogsTests(OneListBase):
    def save(self, rid, at, n, undone=False):
        self.org._save({"id": rid, "at": at.strftime("%Y-%m-%d %H:%M:%S"), "folder": str(self.work), "mode": "type",
                        "moves": [{"src": f"a{i}.hwp", "dst": f"b/a{i}.hwp"} for i in range(n)],
                        "made_dirs": [], "undone": undone})

    def test_big_move_logs_stay_longer(self):
        now = datetime.now()
        self.save("big", now - timedelta(days=100), 60)              # 큰 정리: 1년 둠
        self.save("bigundone", now - timedelta(days=99), 60, True)   # 되돌린 큰 정리: 밀리면 지움
        self.save("tooold", now - timedelta(days=400), 60)           # 1년 넘음: 지움
        for i in range(25):
            self.save(f"s{i}", now - timedelta(days=50 - i), 3)
        ids = {json.loads(p.read_text(encoding="utf-8"))["id"] for p in self.org.log_dir.glob("*.json")}
        self.assertEqual(len(ids), 21)
        self.assertIn("big", ids)
        self.assertFalse({"bigundone", "tooold", "s0", "s4"} & ids)
        self.assertIn("s5", ids)
        big = [e for e in self.list() if e["id"] == "org:big"]
        self.assertTrue(big and big[0]["big"])


class HistoryApiTests(ApiBase):
    def setUp(self):
        super().setUp()
        self.work = Path(self.env.tmp.name).resolve() / "업무"
        self.work.mkdir()
        self.env.config.values.update(folderdoc_folder=str(self.work))

    def test_list_and_bad_id(self):
        st, r = self.req("GET", "/api/tidy/history")
        self.assertEqual((st, r["items"], r["days"]), (200, [], 30))
        st, r = self.req("POST", "/api/tidy/history/undo", {"id": "auto:12345"})
        self.assertEqual(st, 400)
        st, r = self.req("POST", "/api/tidy/history/undo", {"id": "../etc"})
        self.assertEqual(st, 400)
