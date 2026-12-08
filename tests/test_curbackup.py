"""교육과정 PC 자동 백업 시험 (교육과정 C1, 가짜 학생 김가온·이하늘만)."""
import gzip
import http.client
import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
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
        self.assertEqual(r, {"saved": True, "name": "교육과정-20261208.json.gz", "students": 2})
        # 만든 시각만 다르고 내용이 같으면 다시 쓰지 않음
        r = curbackup.save(self.dir, pack(created="2026-12-08T10:00:00Z"))
        self.assertFalse(r["saved"])
        self.assertEqual(r["reason"], "same")
        rows = curbackup.listing(self.dir)
        self.assertEqual([x["students"] for x in rows], [2])
        self.assertNotIn("김가온", json.dumps(rows, ensure_ascii=False))   # 목록에 학생 이름은 없음

    def test_empty_workspace_does_not_push_out_old_backups(self):
        curbackup.save(self.dir, pack())
        r = curbackup.save(self.dir, pack(students=()))
        self.assertEqual(r["reason"], "empty")
        self.assertEqual(len(curbackup.listing(self.dir)), 1)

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


if __name__ == "__main__":
    unittest.main()
