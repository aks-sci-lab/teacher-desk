"""쿨메신저 버전별 창 번호 프로필 (0.6.106, 중계기화 6장 업데이트 대응).

시험 자료는 번호·창 종류·버전 글자만 (tests/fixtures/cool_ui_5.75.80.2.json — 설치 폴더 분석에서 뽑은 모양).
쿨메신저 프로그램 파일·그림·변경 안내 글은 저장소에 넣지 않는다."""

import json
import re
import struct
import tempfile
import unittest
from pathlib import Path

from desk import coolprofile, coolsend
from tests.test_coolsend import FakeUI

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = Path(__file__).parent / "fixtures" / "cool_ui_5.75.80.2.json"


def fixture_windows(path=FIXTURE):
    data = json.loads(path.read_text(encoding="utf-8"))
    return data, {w["part"]: {cid: cls for cid, cls, _ in w["controls"]} for w in data["windows"]}


def tiny_pe(version):
    """가장 작은 32비트 PE 모양: 리소스 부분에 버전 정보(VS_FIXEDFILEINFO)만 넣음 (시험용으로 만든 것)."""
    a, b, c, d = version
    fixed = struct.pack("<IIIIII", 0xFEEF04BD, 0x10000, (a << 16) | b, (c << 16) | d, (a << 16) | b, (c << 16) | d)
    blob = struct.pack("<HHH", 0, len(fixed), 0) + "VS_VERSION_INFO\0".encode("utf-16-le") + b"\0\0" + fixed + b"\0" * 32
    # 리소스 목록: 종류(16) → 이름(1) → 언어(1042) → 데이터
    sec_rva, raw = 0x1000, 0x200

    def directory(entries):
        return struct.pack("<IIHHHH", 0, 0, 0, 0, 0, len(entries)) + b"".join(struct.pack("<II", n, t) for n, t in entries)

    d1 = directory([(16, 0x80000000 | 0x18)])
    d2 = directory([(1, 0x80000000 | 0x30)])
    d3 = directory([(1042, 0x48)])
    data_entry = struct.pack("<IIII", sec_rva + 0x58, len(blob), 0, 0)
    rsrc = d1 + d2 + d3 + data_entry + blob
    rsrc += b"\0" * (-len(rsrc) % 0x200)
    dos = b"MZ" + b"\0" * 58 + struct.pack("<I", 0x40)
    coff = struct.pack("<HHIIIHH", 0x14C, 1, 0, 0, 0, 224, 0x102)
    opt = struct.pack("<HBB", 0x10B, 0, 0) + b"\0" * 88 + struct.pack("<I", 16)
    dirs = [(0, 0)] * 16
    dirs[2] = (sec_rva, len(rsrc))
    opt += b"".join(struct.pack("<II", *x) for x in dirs)
    sec = struct.pack("<8sIIIIIIHHI", b".rsrc", len(rsrc), sec_rva, len(rsrc), raw, 0, 0, 0, 0, 0x40000040)
    head = dos + b"PE\0\0" + coff + opt + sec
    return head + b"\0" * (raw - len(head)) + rsrc


class VersionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_parse(self):
        self.assertEqual(coolprofile.parse_version("5.75.80.2"), (5, 75, 80, 2))
        self.assertEqual(coolprofile.parse_version("1, 0, 0, 2"), (1, 0, 0, 2))
        self.assertIsNone(coolprofile.parse_version("5.75"))
        self.assertEqual(coolprofile.latest_known(), "5.75.80.2")

    def test_pe_version_reads_fixed_info(self):
        exe = self.dir / coolprofile.EXE
        exe.write_bytes(tiny_pe((5, 76, 1, 3)))
        self.assertEqual(coolprofile.pe_version(exe), "5.76.1.3")
        self.assertEqual(coolprofile.pe_version(self.dir / "없음.exe"), "")
        (self.dir / "글.txt").write_text("not a program", encoding="utf-8")
        self.assertEqual(coolprofile.pe_version(self.dir / "글.txt"), "")

    def test_updatelist_first_section(self):
        # 진짜 파일과 같은 모양(CP949, 맨 위가 설치된 버전) — 안내 글은 시험용으로 지어낸 것
        text = "[5.76.0.1]\r\nView=1\r\nUpdateData=시험용 안내\r\n[5.75.80.2]\r\nView=1\r\n"
        (self.dir / coolprofile.UPDATE_LIST).write_bytes(text.encode("cp949"))
        self.assertEqual(coolprofile.updatelist_version(self.dir), "5.76.0.1")
        self.assertEqual(coolprofile.updatelist_version(self.dir / "없음"), "")

    def test_detect_prefers_exe_then_updatelist(self):
        (self.dir / coolprofile.EXE).write_bytes(b"MZ broken")
        (self.dir / coolprofile.UPDATE_LIST).write_bytes(b"[5.75.80.2]\r\nView=1\r\n")
        self.assertEqual(coolprofile.detect([self.dir]), {"version": "5.75.80.2", "source": "UpdateList.ini",
                                                          "folder": str(self.dir)})
        (self.dir / coolprofile.EXE).write_bytes(tiny_pe((5, 75, 80, 2)))
        self.assertEqual(coolprofile.detect([self.dir])["source"], "exe")
        self.assertEqual(coolprofile.detect([])["version"], "")
        self.assertEqual(coolprofile.install_dirs([str(self.dir / coolprofile.EXE)]), [self.dir])


class ProfileTests(unittest.TestCase):
    def test_baseline_ids_unchanged(self):
        """5.75.80.2 번호는 학교 PC 에서 확인한 coolsend 상수와 같아야 함 (동작이 그대로)."""
        p = coolprofile.profile_for("5.75.80.2")
        self.assertEqual(p.status, "known")
        self.assertFalse(p.needs_confirm)
        for role, want in (("tree", 3013), ("search", 1708), ("send", 3249), ("close", 1440), ("title", 4362),
                           ("chip_delete", 8010), ("to_self", 1661), ("manager_open", 3016), ("list", 3195),
                           ("inbox", 4337), ("save_all", 3320)):
            self.assertEqual(p.ids[role], want, role)
        self.assertEqual((coolsend.ID_TREE, coolsend.ID_SEND, coolsend.ID_TITLE, coolsend.ID_CHIP_DELETE, coolsend.ID_LIST),
                         (3013, 3249, 4362, 8010, 3195))
        self.assertEqual(p.body_class, coolsend.BODY_CLASS)
        self.assertEqual(p.extra["attach"], 1449)

    def test_unknown_unread_and_local(self):
        p = coolprofile.profile_for("5.76.0.1")
        self.assertEqual((p.status, p.base, p.needs_confirm), ("unknown", "5.75.80.2", True))
        self.assertEqual(p.ids["send"], 3249)   # 가장 최근 번호로 시도
        p = coolprofile.profile_for("")
        self.assertEqual((p.status, p.needs_confirm), ("unread", False))
        p = coolprofile.profile_for("5.76.0.1", {"5.76.0.1": {"ids": {"send": 3300, "모름": 1}}})
        self.assertEqual((p.status, p.needs_confirm, p.ids["send"]), ("local", False, 3300))
        self.assertNotIn("모름", p.ids)

    def test_unverified_table_entry_still_needs_confirm(self):
        """설치 폴더 분석만으로 표에 넣은 새 버전은 그 번호를 쓰되 첫 보내기는 선생님 확인."""
        from unittest import mock
        spec = dict(coolprofile.KNOWN["5.75.80.2"], verified=False,
                    ids=dict(coolprofile.KNOWN["5.75.80.2"]["ids"], send=3300))
        with mock.patch.dict(coolprofile.KNOWN, {"5.76.0.1": spec}):
            p = coolprofile.profile_for("5.76.0.1")
            self.assertEqual((p.status, p.ids["send"], p.needs_confirm), ("unverified", 3300, True))
            p = coolprofile.profile_for("5.76.0.1", {"5.76.0.1": {"ids": {}}})
            self.assertEqual((p.status, p.ids["send"], p.needs_confirm), ("local", 3300, False))

    def test_save_confirmed_roundtrip_and_never_in_cool_folder(self):
        with tempfile.TemporaryDirectory() as t:
            path = Path(t) / "data" / coolprofile.LOCAL_NAME
            coolprofile.save_confirmed("5.76.0.1", {"send": 3249}, path=path)
            got = coolprofile.load_local(path)
            self.assertEqual(got["5.76.0.1"]["ids"], {"send": 3249})
            self.assertEqual(coolprofile.profile_for("5.76.0.1", got).status, "local")
            with self.assertRaises(ValueError):
                coolprofile.save_confirmed("5.76.0.1", {}, path=Path(t) / "CoolMessenger Gentoo" / "x.json")
            with self.assertRaises(ValueError):
                coolprofile.save_confirmed("모름", {}, path=path)
            self.assertFalse((Path(t) / "CoolMessenger Gentoo").exists())
        self.assertEqual(coolprofile.load_local(Path("/없는/곳.json")), {})


class SignatureTests(unittest.TestCase):
    def test_fixture_passes_check(self):
        data, wins = fixture_windows()
        prof = coolprofile.profile_for(data["coolmessenger"]["version"])
        for part in ("main", "compose", "manager"):
            self.assertEqual(coolprofile.check(prof, part, wins[part].get), [], part)
            self.assertEqual(coolprofile.guess_part(prof, wins[part].get), part)
        self.assertEqual(coolprofile.guess_part(prof, wins["public"].get), "other")   # 공지 쓰기 창은 보내기 3249 가 없음
        self.assertEqual(wins["compose"][prof.extra["attach"]], "Button")
        self.assertEqual(wins["manager"][prof.extra["file_list"]], "SysListView32")

    def test_changed_ids_are_reported(self):
        _, wins = fixture_windows()
        prof = coolprofile.profile_for("5.76.0.1")
        moved = dict(wins["compose"])
        moved[3300] = moved.pop(3249)          # 새 버전에서 보내기 번호가 바뀐 경우
        moved[4362] = "RichEdit20W"            # 제목 칸 종류가 바뀐 경우
        problems = coolprofile.check(prof, "compose", moved.get)
        self.assertEqual(len(problems), 2)
        self.assertTrue(any("send(3249)" in p for p in problems))
        self.assertTrue(any("RichEdit20W" in p for p in problems))

    def test_signature_has_no_text(self):
        sig = coolprofile.signature([(3249, "Button", True), (3249, "Button", True), (0, "Static", True),
                                     (-1, "Static", True), (4362, "Edit", False)])
        self.assertEqual(sig, [[3249, "Button", True], [4362, "Edit", False]])

    def test_fixture_has_only_ids_and_classes(self):
        data = json.loads(FIXTURE.read_text(encoding="utf-8"))
        for w in data["windows"]:
            for row in w["controls"]:
                self.assertEqual(len(row), 3)
                self.assertIsInstance(row[0], int)
                self.assertRegex(row[1], r"^[A-Za-z0-9_#]+$")
                self.assertIsInstance(row[2], bool)


class SendGateTests(unittest.TestCase):
    PERSON = {"label": "(이영희)2345(2-3, 담임)", "dept": "2학년", "name": "이영희"}

    def test_unknown_version_stops_before_send_with_window_open(self):
        ui = FakeUI()
        ui.version = "5.76.0.1"
        with self.assertRaises(coolsend.NeedsConfirm) as e:
            coolsend.send(self.PERSON, "t", "b", ui=ui)
        self.assertTrue(e.exception.left_open)
        self.assertIn("5.76.0.1", str(e.exception))
        self.assertEqual(ui.sent, [])
        self.assertEqual(ui.draft.get("body"), "b")   # 쓰기 창에는 다 채워 둠 (선생님이 눈으로 확인)

    def test_main_mismatch_clicks_nothing(self):
        ui = FakeUI()
        ui.fail.add("main_sig")
        with self.assertRaises(coolsend.Mismatch) as e:
            coolsend.send(self.PERSON, "t", "b", ui=ui)
        self.assertFalse(e.exception.left_open)
        self.assertFalse([c for c in ui.calls if isinstance(c, tuple)])   # 열기·닫기 없음
        self.assertIn("cool_diag.py 창", str(e.exception))

    def test_compose_mismatch_leaves_window(self):
        ui = FakeUI()
        ui.fail.add("compose_sig")
        with self.assertRaises(coolsend.Mismatch) as e:
            coolsend.send(self.PERSON, "t", "b", ui=ui)
        self.assertTrue(e.exception.left_open)
        self.assertNotIn("title", ui.draft)   # 제목·본문을 넣기 전에 멈춤
        self.assertEqual(ui.sent, [])

    def test_known_version_sends_as_before(self):
        ui = FakeUI()
        coolsend.send(self.PERSON, "t", "b", ui=ui)
        self.assertEqual(len(ui.sent), 1)


class AttachmentRuleTests(unittest.TestCase):
    """선생님 결정 2026-12-03: 첨부 개수·폴더 제한 없음, 기본 안전 점검만."""

    def test_basic_checks(self):
        with tempfile.TemporaryDirectory() as t:
            t = Path(t)
            install = t / "CoolMessenger Gentoo"
            install.mkdir()
            (install / "CoolMessenger.exe").write_bytes(b"MZ")
            anywhere = t / "아무 폴더" / "깊은 곳"
            anywhere.mkdir(parents=True)
            doc = anywhere / "가정통신문.hwpx"
            doc.write_bytes(b"PK")
            udb = t / "나.udb"
            udb.write_bytes(b"x")
            self.assertEqual(coolsend.check_attachment(doc, [install]), "")
            self.assertIn("없습니다", coolsend.check_attachment(t / "없음.hwp", [install]))
            self.assertIn("보통 파일", coolsend.check_attachment(anywhere, [install]))
            self.assertIn(".udb", coolsend.check_attachment(udb, [install]))
            self.assertIn("설치 폴더", coolsend.check_attachment(install / "CoolMessenger.exe", [install]))


class NoWriteTests(unittest.TestCase):
    """중계기화 7장: 쿨메신저 설치 폴더·.udb·레지스트리에 쓰는 코드가 없어야 함 (정적 시험)."""

    def test_no_registry_or_cool_folder_writes(self):
        for name in ("desk/coolsend.py", "desk/coolwin.py", "desk/coolfetch.py", "desk/coolcompose.py",
                     "desk/coolprofile.py", "desk/winweb.py", "tools/cool_diag.py", "tools/cool_probe.py"):
            src = (ROOT / name).read_text(encoding="utf-8")
            for bad in (r"SetValue", r"CreateKey", r"DeleteKey", r"DeleteValue", r"RegSetValue", r"RegCreateKey"):
                self.assertNotRegex(src, bad, f"{name}: {bad}")
        src = (ROOT / "desk/coolprofile.py").read_text(encoding="utf-8")
        writes = re.findall(r"\.(write_text|write_bytes|unlink|rename|rmdir|mkdir)\(|os\.(replace|remove)\(", src)
        self.assertTrue(writes)   # 쓰는 곳은 save_confirmed 한 곳뿐
        body = src.split("def save_confirmed", 1)[1].split("\ndef ", 1)[0]
        self.assertEqual(len(re.findall(r"\.(write_text|mkdir)\(|os\.replace\(", src)),
                         len(re.findall(r"\.(write_text|mkdir)\(|os\.replace\(", body)))
        self.assertIn("_is_cool_path(path)", body)


if __name__ == "__main__":
    unittest.main()
