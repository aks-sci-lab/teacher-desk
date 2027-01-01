"""API 등록 지킴이 (뼈대 줄기 S2a, 2026-12-10).

새 API 파일·새 길을 더해도 desk/server.py 를 고치지 않게 바꾼 것(목록은 desk/api/__init__.py, 표시는 @api 칸)이
조용히 깨지지 않게 지킨다.
- desk/api/*.py 가 모두 MODULES 에 있음(빠지면 그 파일의 길이 '없는 기능' 404 가 되고 학교 PC 에서 처음 드러남).
- MODULES 는 abc 차례·한 번씩(두 PR 이 맨 끝 같은 줄에 더해 겹치지 않게).
- 다른 파일의 길끼리 겹치지 않음(불러오는 차례가 바뀌어도 같은 함수로 감).
- 파일 그대로 받는 길·기록 안 남기는 길·확장 길이 S2a 전과 같음(늘거나 줄면 이 목록도 같이 고침).
"""
import re
import unittest
from pathlib import Path

from desk import api as api_pkg
from desk import server

ROOT = Path(__file__).resolve().parent.parent

RAW = {"/api/ai/chat/extract", "/api/ai/chat/read-page", "/api/curriculum/backup", "/api/curriculum/original",
       "/api/evalwb/from-doc", "/api/hwpedit/save", "/api/hwpedit/saveas",
       "/api/lesson-books/add", "/api/lesson-decks", "/api/lesson-slides/open", "/api/lesson-slides/image", "/api/slide-draft/page", "/api/messenger/upload", "/api/mydata/restore", "/api/xlsxedit/open"}
QUIET = {"/api/agent/run", "/api/log/client", "/api/logs", "/api/messenger/drafts", "/api/ui/bye"}
CAPTURE = {("GET", "/capture/ping"), ("POST", "/capture"), ("POST", "/capture/structure"), ("GET", "/capture/pumui"), ("GET", "/capture/seteuk"), ("GET", "/capture/attend"),
           ("POST", "/capture/pumui/done"), ("POST", "/capture/item"), ("POST", "/capture/form"), ("GET", "/capture/fill"), ("POST", "/capture/fill/result")}


def _example(rx):
    """정규식 길 → 그 길에 맞는 주소 하나(묶음은 'x1' 로)."""
    p = rx.pattern[1:-1]
    p = re.sub(r"\(\?P<\w+>[^)]*\)|\([^)]*\)", "x1", p)
    return p.replace("\\.", ".").replace("\\-", "-")


class ApiRegistryTests(unittest.TestCase):
    def test_every_api_file_listed(self):
        files = sorted(p.stem for p in (ROOT / "desk" / "api").glob("*.py") if p.stem != "__init__")
        self.assertEqual(sorted(api_pkg.MODULES), files,
                         "desk/api 의 파일과 desk/api/__init__.py MODULES 가 다름 — 새 파일은 MODULES 에 한 줄")

    def test_modules_sorted_unique(self):
        self.assertEqual(list(api_pkg.MODULES), sorted(set(api_pkg.MODULES)), "MODULES 는 abc 차례로 한 번씩")

    def test_routes_from_different_files_do_not_overlap(self):
        bad = []
        for i, (m, rx, fn) in enumerate(server.ROUTES):
            for m2, rx2, fn2 in server.ROUTES[i + 1:]:
                if m == m2 and fn.__module__ != fn2.__module__ and (rx2.match(_example(rx)) or rx.match(_example(rx2))):
                    bad.append(f"{m} {rx.pattern} ({fn.__module__}) ↔ {rx2.pattern} ({fn2.__module__})")
        self.assertEqual(bad, [], "다른 파일의 길이 같은 주소를 받음 — 불러오는 차례에 따라 다른 함수로 갈 수 있음")

    def test_flags_same_as_before(self):
        self.assertEqual(server.RAW_PATHS, RAW, "파일 그대로 받는 길(@api raw=True)")
        self.assertEqual(server.RAW_FILE_PATHS, {"/api/mydata/restore"}, "임시 파일로 받는 길(@api raw=\"file\")")
        self.assertEqual(server.QUIET_PATHS, QUIET, "기록 안 남기는 길(@api quiet=True)")
        self.assertEqual(set(server.CAPTURE), CAPTURE, "확장 길(@capture_api)")
        self.assertEqual(server.CLOUD_OPEN_PATHS, {"/api/startnote/seen"},
                         "드라이브 읽기 전용 중에도 받는 길(@api cloud_open=True) — 켤 때 안내 닫기(DB 는 안 건드림)")

    def test_flags_only_on_exact_paths(self):
        with self.assertRaises(ValueError):
            server.api("POST", r"/api/x/(\d+)", raw=True)
        with self.assertRaises(ValueError):
            server.capture_api("GET", "/api/not-capture")


if __name__ == "__main__":
    unittest.main()
