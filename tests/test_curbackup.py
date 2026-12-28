"""교육과정 PC 자동 백업 시험 (교육과정 C1, 가짜 학생 김가온·이하늘만)."""
import gzip
import http.client
import json
import tempfile
import unittest
from datetime import date, datetime
from pathlib import Path
from unittest import mock
from urllib.parse import quote

from desk import curbackup
from tests.test_classroom_api import ApiBase


def pack(students=("김가온", "이하늘"), created="2026-12-08T09:00:00Z", **extra):
    ws = {"students": [{"id": f"s{i}", "name": n} for i, n in enumerate(students)]}
    ws.update(extra)
    data = {"type": "curriculum-workspace-backup", "backupVersion": 2, "createdAt": created, "workspace": ws}
    return gzip.compress(json.dumps(data, ensure_ascii=False).encode("utf-8"))


class CurBackupTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self._now = curbackup.now
        self.day = datetime(2026, 12, 8, 9, 0)
        curbackup.now = lambda: self.day

    def tearDown(self):
        curbackup.now = self._now
        self.tmp.cleanup()

    def test_save_then_same_content_is_not_rewritten(self):
        r = curbackup.save(self.dir, pack())
        self.assertEqual(r, {"saved": True, "name": "교육과정-20261208.json.gz", "students": 2, "version": 1, "saved_at": 0})
        # 만든 시각만 다르고 내용이 같으면 다시 쓰지 않음
        r = curbackup.save(self.dir, pack(created="2026-12-08T10:00:00Z"))
        self.assertFalse(r["saved"])
        self.assertEqual(r["reason"], "same")
        rows = curbackup.listing(self.dir)
        self.assertEqual([x["students"] for x in rows], [2])
        self.assertNotIn("김가온", json.dumps(rows, ensure_ascii=False))   # 목록에 학생 이름은 없음

    def test_pc_is_source_versions_and_conflict(self):
        """C2-5: 저장마다 판 +1, 같은 내용은 판 그대로, 모르는 새 판을 덮으려 하면 거절."""
        self.assertEqual(curbackup.current(self.dir), {})
        r1 = curbackup.save(self.dir, pack(), saved_at=1000, base=0)
        self.assertEqual((r1["saved"], r1["version"]), (True, 1))
        self.assertEqual(curbackup.current(self.dir), {"version": 1, "saved_at": 1000, "name": r1["name"]})
        same = curbackup.save(self.dir, pack(created="2026-12-08T10:00:00Z"), saved_at=2000, base=0)   # 같은 내용: 낡은 base 여도 괜찮음
        self.assertEqual((same["saved"], same["version"], curbackup.current(self.dir)["saved_at"]), (False, 1, 2000))
        r2 = curbackup.save(self.dir, pack(students=("김가온",)), saved_at=3000, base=1)
        self.assertEqual(r2["version"], 2)
        with self.assertRaises(curbackup.CurBackupConflict) as c:   # 판 1 을 보고 있던 다른 창
            curbackup.save(self.dir, pack(students=("이하늘",)), saved_at=4000, base=1)
        self.assertEqual(c.exception.current["version"], 2)
        self.assertEqual(curbackup.save(self.dir, pack(students=("이하늘",)), saved_at=4000, base=2)["version"], 3)
        self.assertEqual(curbackup.save(self.dir, pack(students=("김가온", "이하늘", "김가온")), 5000)["version"], 4)   # base 없음(옛 창) = 그냥 씀

    def test_old_c1_backups_count_as_version_zero(self):
        curbackup.save(self.dir, pack())
        (self.dir / curbackup.FOLDER / curbackup.CURRENT).unlink()
        cur = curbackup.current(self.dir)
        self.assertEqual((cur["version"], cur["saved_at"]), (0, 0))
        self.assertTrue(cur["name"].startswith("교육과정-"))

    def test_empty_workspace_does_not_push_out_old_backups(self):
        curbackup.save(self.dir, pack())
        r = curbackup.save(self.dir, pack(students=()))
        self.assertEqual(r["reason"], "empty")
        self.assertEqual(len(curbackup.listing(self.dir)), 1)

    def test_empty_chip_still_counts_as_work(self):
        """빈 입학년도 칩을 보는 중이어도 다른 입학년도 편제표·변경 이력이 있으면 남김, 빈 껍데기뿐이면 안 남김 (12-24)."""
        blank = {"fileName": "", "importedLayout": None, "templateRows": [], "plan": []}
        shell = {"curriculumImportedLayout": None, "curriculumPlan": [], "curriculumCohorts": {"2025": blank},
                 "curriculumAnnualPlans": {"2026": blank}, "curriculumVersions": {"2026": []}, "rounds": {"1": None},
                 "applicationRosters": {"2026": {"1": {"students": []}}}, "schoolName": "가짜고"}
        curbackup.save(self.dir, pack())
        self.assertEqual(curbackup.save(self.dir, pack(students=(), **shell))["reason"], "empty")
        for n, change in enumerate((
                {"curriculumCohorts": {"2025": blank, "2026": {**blank, "plan": [{"subject": "공통국어1"}]}}},
                {"curriculumAnnualPlans": {"2026": {**blank, "importedLayout": {"rows": []}}}},
                {"curriculumVersions": {"2026": [{"id": "v1"}]}},
                {"rounds": {"1": {"students": [], "courses": [{"tally": {"enrollment": 3}}]}}},
                {"applicationRosters": {"2026": {"1": {"students": [{"number": 1}]}}}})):
            with self.subTest(change=list(change)):
                self.assertTrue(curbackup.save(self.dir, pack(students=(), **{**shell, **change}), saved_at=n + 1)["saved"])

    def test_wipe_removes_only_our_copies_and_old_window_cannot_push_back(self):
        """전체 초기화: 날짜별 사본·원본 엑셀만 지우고, 지우기 전 판을 든 창이 모르고 다시 올리면 거절 (12-24)."""
        curbackup.save(self.dir, pack(), saved_at=5, base=0)
        curbackup.save_original(self.dir, "layout:12345678-aaaa", b"x", "bytes")
        mine = curbackup.folder(self.dir) / "교육과정_작업자료_백업_20261224-0900.json.gz"
        mine.write_bytes(b"teacher")
        r = curbackup.wipe(self.dir)
        self.assertEqual(r["removed"], 2)
        left = sorted(p.name for p in curbackup.folder(self.dir).rglob("*") if p.is_file())
        self.assertEqual(left, sorted(["current.json", mine.name]))
        cur = curbackup.current(self.dir)
        self.assertEqual((cur["wiped"], cur["name"], cur["version"]), (True, "", r["version"]))
        self.assertEqual((curbackup.listing(self.dir), curbackup.original_keys(self.dir)), ([], []))
        with self.assertRaises(curbackup.CurBackupConflict):
            curbackup.save(self.dir, pack(), saved_at=5, base=r["version"] - 1)
        again = curbackup.save(self.dir, pack(), saved_at=9, base=r["version"])
        self.assertEqual((again["saved"], again["version"]), (True, r["version"] + 1))
        self.assertNotIn("wiped", curbackup.current(self.dir))

    def test_wipe_reports_failure(self):
        curbackup.save(self.dir, pack())
        with mock.patch.object(Path, "unlink", side_effect=PermissionError), self.assertRaises(curbackup.CurBackupError):
            curbackup.wipe(self.dir)
        self.assertTrue(curbackup.current(self.dir)["name"])

    def test_keeps_last_seven_days(self):
        for d in range(1, 11):
            self.day = datetime(2026, 12, d, 9, 0)
            curbackup.save(self.dir, pack(students=("김가온",) * d))
        names = [x["name"] for x in curbackup.listing(self.dir)]
        self.assertEqual(len(names), 7)
        self.assertEqual(names[0], "교육과정-20261210.json.gz")
        self.assertEqual(names[-1], "교육과정-20261204.json.gz")

    def test_same_day_keeps_one_file_with_latest(self):
        curbackup.save(self.dir, pack())
        curbackup.save(self.dir, pack(students=("김가온",)))
        rows = curbackup.listing(self.dir)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["students"], 1)

    def test_rejects_junk_and_bad_names(self):
        for raw in (b"", b"not gzip", gzip.compress(b"[]"), gzip.compress(b'{"type":"x","workspace":{}}')):
            with self.assertRaises(curbackup.CurBackupError):
                curbackup.save(self.dir, raw)
        for name in ("../desk.db", "교육과정-2026.json.gz", "desk.db"):
            with self.assertRaises(curbackup.CurBackupError):
                curbackup.read(self.dir, name)

    def test_originals_saved_once_and_read_back(self):
        key = "layout:0f8e2b6c-1111-2222-3333-444455556666"
        self.assertTrue(curbackup.save_original(self.dir, key, b'{"a":1}', "json")["saved"])
        self.assertFalse(curbackup.save_original(self.dir, key, b'{"a":2}', "json")["saved"])
        self.assertEqual(curbackup.read_original(self.dir, key), ("json", b'{"a":1}'))
        plain = "0f8e2b6c-1111-2222-3333-444455556666"
        curbackup.save_original(self.dir, plain, b"PK\x03\x04", "bytes")
        self.assertEqual(curbackup.read_original(self.dir, plain), ("bytes", b"PK\x03\x04"))
        self.assertEqual(sorted(curbackup.original_keys(self.dir)), sorted([key, plain]))
        for bad in ("../x", "a/b/c/d/e/f", "short", ""):
            with self.assertRaises(curbackup.CurBackupError):
                curbackup.save_original(self.dir, bad, b"x", "bytes")
        with self.assertRaises(curbackup.CurBackupError):
            curbackup.save_original(self.dir, "abcdefgh-1", b"x", "exe")


class CurBackupApiTests(ApiBase):
    def call(self, method, path, data=None, meta=None, token=True):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
        h = {"Host": f"127.0.0.1:{self.port}"}
        if token:
            h["X-Desk-Token"] = self.app.token
        if data is not None:
            h.update({"Content-Type": "application/octet-stream", "X-Desk-Meta": quote(json.dumps(meta or {}))})
        c.request(method, path, body=data, headers=h)
        r = c.getresponse()
        body = r.read()
        c.close()
        return r.status, body, r

    def test_backup_round_trip_needs_token(self):
        raw = pack()
        self.assertEqual(self.call("POST", "/api/curriculum/backup", raw, token=False)[0], 401)
        st, body, _ = self.call("POST", "/api/curriculum/backup", raw)
        self.assertEqual(st, 200, body)
        name = json.loads(body)["name"]
        st, r = self.req("GET", "/api/curriculum/backups")
        self.assertEqual([x["name"] for x in r["backups"]], [name])
        st, body, resp = self.call("GET", "/api/curriculum/backup?name=" + quote(name))
        self.assertEqual(st, 200)
        self.assertEqual(body, raw)
        self.assertEqual(resp.getheader("Content-Type"), "application/gzip")
        self.assertEqual(self.call("GET", "/api/curriculum/backup?name=" + quote("../desk.db"))[0], 400)
        self.assertEqual(self.call("POST", "/api/curriculum/backup", b"junk")[0], 400)

    def test_conflict_is_409_with_current(self):
        st, body, _ = self.call("POST", "/api/curriculum/backup", pack(), {"saved_at": 10, "base": 0})
        self.assertEqual((st, json.loads(body)["version"]), (200, 1))
        st, body, _ = self.call("POST", "/api/curriculum/backup", pack(students=("김가온",)), {"saved_at": 20, "base": 1})
        self.assertEqual(json.loads(body)["version"], 2)
        st, body, _ = self.call("POST", "/api/curriculum/backup", pack(students=("이하늘",)), {"saved_at": 30, "base": 1})
        self.assertEqual(st, 409)
        self.assertEqual(json.loads(body)["current"]["version"], 2)
        self.assertEqual(self.req("GET", "/api/curriculum/backups")[1]["current"]["version"], 2)

    def test_original_round_trip(self):
        key = "origin:0f8e2b6c-1111-2222-3333-444455556666"
        st, body, _ = self.call("POST", "/api/curriculum/original", b'{"sheet":1}', {"key": key, "kind": "json"})
        self.assertEqual(st, 200, body)
        self.assertEqual(self.req("GET", "/api/curriculum/backups")[1]["originals"], [key])
        st, body, resp = self.call("GET", "/api/curriculum/original?key=" + quote(key))
        self.assertEqual((st, body, resp.getheader("X-Desk-Kind")), (200, b'{"sheet":1}', "json"))

    def test_curriculum_page_gets_token_and_no_store(self):
        st, body, resp = self.call("GET", "/curriculum/index.html", token=False)
        self.assertEqual(st, 200)
        self.assertIn(f'content="{self.app.token}"'.encode(), body)
        self.assertNotIn(b"__DESK_TOKEN__", body)
        self.assertEqual(resp.getheader("Cache-Control"), "no-store")

    def test_school_and_year_start_from_desk_settings(self):
        """12-28 업무 잇기 가13: 처음 여는 교육과정의 학교명·학년도 칸 처음 값 (저장한 값이 있으면 앱이 그 값을 씀)."""
        self.env.config.values["school_name"] = '가짜 "고등"학교 <1>'
        with mock.patch("desk.lessonyear.today", return_value=date(2028, 2, 10)):
            page = self.call("GET", "/curriculum/", token=False)[1].decode("utf-8")
        self.assertIn('<input id="schoolYear" type="number" value="2027"', page)
        self.assertIn('<input id="schoolName" type="text" value="가짜 &quot;고등&quot;학교 &lt;1&gt;"', page)
        for blank in ("", "○○고등학교"):
            self.env.config.values["school_name"] = blank
            self.assertIn('<input id="schoolName" type="text" value=""', self.call("GET", "/curriculum/", token=False)[1].decode("utf-8"))


if __name__ == "__main__":
    unittest.main()
