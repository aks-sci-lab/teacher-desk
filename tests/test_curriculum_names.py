"""교육과정 '자료 이름 지킴이' (C0, 2026-12-08).

교육과정 편성 자료는 PC 가 아니라 브라우저 저장소(localStorage·IndexedDB)에 있고,
브라우저 저장소는 '앱이 열리는 주소(127.0.0.1:포트)' + '저장 이름'에 묶여 있다.
그래서 주소나 저장 이름이 하나라도 바뀌면 선생님 화면에는 '빈 교육과정'이 보인다(자료가 사라진 것처럼).
이 시험은 그 이름들을 고정 목록과 비교한다. 이 시험이 깨졌다면 이름을 되돌리거나,
옛 이름 자료를 새 이름으로 옮기는 코드와 선생님 백업 확인을 먼저 갖춘 뒤에 목록을 고친다.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "web" / "curriculum"

# 파일 → { 상수 이름: 저장 이름 }
NAMES = {
    "app.js": {
        "STORAGE_KEY": "course-certificate-studio-v1",
        "WORKSPACE_SAVED_AT_KEY": "course-certificate-studio-saved-at",
        "BACKUP_TIME_KEY": "curriculum-last-backup-at",
    },
    "workspace-store.js": {"WORKSPACE_DB_NAME": "curriculum-workspace-db"},
    "workspace-file.js": {
        "WORKSPACE_FILE_DB": "curriculum-workspace-file",
        "WORKSPACE_FILE_SYNC_KEY": "course-certificate-studio-file-sync",
    },
    "supabase-client.js": {
        "SESSION_KEY": "curriculum-teacher-session-v1",
        "PKCE_STORAGE_KEY": "curriculum-google-pkce",
        "TEST_BOT_LINK_KEY": "curriculum-test-bot-link-v1",
    },
    "desk-bridge.js": {
        "SESSION_KEY": "curriculum-teacher-session-v1",
        "POPUP_FLAG": "desk_curriculum_oauth_popup",
    },
    "class-sections-view.js": {"CLASS_SECTIONS_MANUAL_KEY": "class-sections-manual-open"},
    # C1 PC 자동 백업: 원본 보관소는 앱과 같은 이름(새로 만들지 않음), 되살리기 물음은 탭마다 한 번(sessionStorage)
    "desk-backup.js": {"ARCHIVE_DB": "curriculum-original-workbooks", "ASKED_KEY": "desk-curriculum-restore-asked"},
    # C2-3 데스크 수강신청: 교육과정 회차 ↔ 클라우드 신청 연결 기억(새 이름, 옛 자료 없음)
    "desk-course.js": {"LINKS_KEY": "curriculum-desk-course-links-v1"},
    "workspace-header.js": {"PREFERENCE_KEY": "curriculum-workspace-header-collapsed"},
    "test-bot.js": {"OPTIONS_KEY": "curriculum-test-bot-options-v1"},
    "test-bot-core.js": {
        "WORKSPACE_KEY": "course-certificate-studio-v1",
        "GROUP_KEY": "curriculum-color-semester-groups-v3",
    },
}

# 파일 → indexedDB.open(...) 안의 글자(이름, 판 번호) / 만드는 표 이름
IDB_OPEN = {
    "workspace-store.js": ["WORKSPACE_DB_NAME, 1"],
    "workspace-file.js": ["WORKSPACE_FILE_DB, 1"],
    "curriculum-workbook.js": ['"curriculum-original-workbooks",1'],
    "desk-backup.js": ["ARCHIVE_DB, 1"],
}
IDB_STORES = {
    "workspace-store.js": {"meta", "blobs"},
    "workspace-file.js": {"handles"},
    "curriculum-workbook.js": {"archives"},
    "desk-backup.js": {"archives"},
}

CONST_RE = re.compile(r"\b(?:const|var|let)\s+([A-Z][A-Z0-9_]*(?:KEY|DB|DB_NAME|FLAG))\s*=\s*[\"'`]([^\"'`]+)[\"'`]")


def read(name):
    return (APP / name).read_text(encoding="utf-8")


class CurriculumNamesTest(unittest.TestCase):
    def test_storage_name_constants(self):
        found = {}
        for path in sorted(APP.glob("*.js")):
            got = dict(CONST_RE.findall(path.read_text(encoding="utf-8")))
            if got:
                found[path.name] = got
        self.assertEqual(found, NAMES, "교육과정 저장 이름이 바뀌었습니다 — 선생님 자료가 '빈 화면'이 됩니다")

    def test_group_and_cloud_link_keys(self):
        groups = read("course-groups.js")
        self.assertIn('const key = "curriculum-color-semester-groups-v3"', groups)
        self.assertIn("function cohortStorageKey(year) { return year ? `${key}:${year}` : key; }", groups)
        self.assertIn('"-seeded"', groups)
        client = read("supabase-client.js")
        self.assertEqual(client.count("`curriculum-cloud-links:${"), 2)
        app = read("app.js")
        self.assertIn('const WORKSPACE_RESET_KEYS = /^(?:course-certificate-studio-|curriculum-color-semester-groups-v3|'
                      'curriculum-last-backup-at$|curriculum-cloud-links:)/;', app,
                      "전체 초기화가 지우는 이름(로그인 정보는 남김)")

    def test_indexeddb_names_versions_and_stores(self):
        for name, args in IDB_OPEN.items():
            self.assertEqual(re.findall(r"indexedDB\.open\(([^)]*)\)", read(name)), args, name)
        for name, stores in IDB_STORES.items():
            self.assertEqual(set(re.findall(r"createObjectStore\(\"([^\"]+)\"\)", read(name))), stores, name)
        all_js = "".join(p.read_text(encoding="utf-8") for p in APP.glob("*.js"))
        self.assertEqual(len(re.findall(r"indexedDB\.open\(", all_js)), 4, "새 IndexedDB 가 생기면 이 목록에도")

    def test_backup_restore_reads_backup_version_number(self):
        """판 번호(APP_VERSION)는 화면·기록용, 되살리기는 backupVersion 숫자만 본다 → 예전 백업도 그대로 됨."""
        app = read("app.js")
        self.assertIn('type: "curriculum-workspace-backup"', app)
        self.assertRegex(app, r"backupVersion: WORKSPACE_BACKUP_VERSION")

    def test_same_address_as_desk(self):
        """교육과정은 데스크와 같은 주소(127.0.0.1:포트/curriculum/)에서 열린다. 주소가 바뀌면 브라우저 자료가 안 보임."""
        from desk import config
        self.assertEqual(config.DEFAULTS["port"], 8770, "기본 포트")
        server = (ROOT / "desk" / "server.py").read_text(encoding="utf-8")
        self.assertIn('if path in ("/curriculum", "/curriculum/"):\n                path = "/curriculum/index.html"', server)
        view = (ROOT / "web" / "js" / "views" / "curriculum.js").read_text(encoding="utf-8")
        self.assertIn("const curUrl = (restore = '') => `/curriculum/index.html", view, "데스크 화면 안 칸은 같은 주소")
        self.assertIn("src: curUrl(restore)", view)
        self.assertIn("helperPage('/curriculum/index.html')", view, "웹 화면에서는 127.0.0.1 따로 창")
        link = (ROOT / "web" / "js" / "desk-link.js").read_text(encoding="utf-8")
        self.assertIn("export const helperPage = (path = '/') => `http://127.0.0.1:${PORT}${path}`;", link)
        build_web = (ROOT / "tools" / "build_web.py").read_text(encoding="utf-8")
        self.assertRegex(build_web, r'SKIP_WEB = \{[^}]*"curriculum"', "교육과정은 웹 주소에 올리지 않음")


if __name__ == "__main__":
    unittest.main()
