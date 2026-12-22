"""업데이트 서명 확인 (0.6.158). 가짜 자료만 씀."""

import base64
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from desk import updater, updsig

try:
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
except ImportError:   # 선택 기능(cryptography)이 없으면 만들어 보는 시험만 건너뜀
    Ed25519PrivateKey = None

ROOT = Path(__file__).resolve().parents[1]


def new_key():
    key = Ed25519PrivateKey.generate()
    seed = base64.b64encode(key.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw,
                                              serialization.NoEncryption())).decode()
    pub = base64.b64encode(key.public_key().public_bytes(serialization.Encoding.Raw,
                                                         serialization.PublicFormat.Raw)).decode()
    return key, seed, pub


class Rfc8032Tests(unittest.TestCase):
    """표준 문서(RFC 8032)의 시험 값 — cryptography 없이도 도는 시험."""
    V = [
        ("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", "",
         "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"),
        ("3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c", "72",
         "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00"),
    ]

    def test_vectors(self):
        for pub, msg, sig in self.V:
            self.assertTrue(updsig.verify_raw(bytes.fromhex(pub), bytes.fromhex(msg), bytes.fromhex(sig)))

    def test_bad_inputs(self):
        pub, msg, sig = self.V[1]
        self.assertFalse(updsig.verify_raw(bytes.fromhex(pub), b"\x73", bytes.fromhex(sig)))          # 내용이 바뀜
        bad = bytearray(bytes.fromhex(sig)); bad[40] ^= 1
        self.assertFalse(updsig.verify_raw(bytes.fromhex(pub), bytes.fromhex(msg), bytes(bad)))        # 서명이 바뀜
        self.assertFalse(updsig.verify_raw(bytes.fromhex(self.V[0][0]), bytes.fromhex(msg), bytes.fromhex(sig)))  # 다른 키
        self.assertFalse(updsig.verify_raw(b"x" * 31, b"", b"y" * 64))
        self.assertFalse(updsig.verify_raw(bytes.fromhex(pub), b"", b"\xff" * 64))
        self.assertFalse(updsig.verify("m", "깨진", keys=[base64.b64encode(bytes.fromhex(pub)).decode()]))

    def test_not_enforced_by_default(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("DESK_UPDATE_PUBKEY", None)
            self.assertEqual(updsig.trusted_keys(), tuple(updsig.TRUSTED_KEYS))


@unittest.skipIf(Ed25519PrivateKey is None, "cryptography 없음")
class SignedLatestTests(unittest.TestCase):
    def setUp(self):
        self.key, self.seed, self.pub = new_key()
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.env = patch.dict(os.environ, {"DESK_UPDATE_PUBKEY": self.pub})
        self.env.start()

    def tearDown(self):
        self.env.stop()
        self.tmp.cleanup()

    def put(self, info, sign=True, tamper=False, other_key=False):
        raw = json.dumps(info).encode("utf-8")
        path = self.dir / "latest.json"
        path.write_bytes(raw)
        if sign:
            key = Ed25519PrivateKey.generate() if other_key else self.key
            (self.dir / "latest.json.sig").write_text(base64.b64encode(key.sign(raw)).decode() + "\n")
        if tamper:
            path.write_bytes(raw.replace(b"0.9.0", b"0.9.1"))
        return path.as_uri()

    def test_signed_ok(self):
        url = self.put({"version": "0.9.0", "sha256": "a" * 64})
        self.assertEqual(updater.fetch_latest(url)["version"], "0.9.0")
        self.assertEqual(updater.check("0.1.0", url)["version"], "0.9.0")

    def test_refuses_bad_signatures(self):
        for kw in ({"sign": False}, {"tamper": True}, {"other_key": True}):
            url = self.put({"version": "0.9.0", "sha256": "a" * 64}, **kw)
            with self.assertRaises(updsig.SignatureError):
                updater.fetch_latest(url)
            self.assertIsNone(updater.check("0.1.0", url), kw)

    def test_checker_says_why(self):
        url = self.put({"version": "0.9.0"}, sign=False)
        with patch.dict(os.environ, {"DESK_UPDATE_JSON": url}):
            st = updater.Checker("0.1.0", str(self.dir)).check()
        self.assertFalse(st["available"])
        self.assertIn("서명", st["error"])

    def test_start_update_uses_signed_sha_only(self):
        sha = "b" * 64
        url = self.put({"version": "0.9.0", "sha256": sha})
        with patch.dict(os.environ, {"DESK_UPDATE_JSON": url, "DESK_NO_RELAUNCH": "1"}), \
                patch("desk.updater.subprocess.Popen") as popen:
            path = updater.start_update(str(self.dir), pid=1, current="0.1.0")
        script = Path(path).read_text(encoding="utf-8-sig")
        self.assertIn(f"$want = '{sha}'", script)
        self.assertNotIn("latest.json", script)    # 업데이트 창이 배포 정보를 다시 받지 않음(바꿔치기 틈 없음)
        popen.assert_called_once()
        os.unlink(path)

    def put_versioned(self, version="0.9.0", **extra):
        """판마다 이름이 다른 ZIP·서명(12-22). latest.json.sig 는 쓰지 않음 → 부르는 쪽이 정함."""
        name = f"teacher-desk-windows-{version}"
        raw = json.dumps({"version": version, "sha256": "b" * 64, "zip": name + ".zip", **extra}).encode("utf-8")
        (self.dir / "latest.json").write_bytes(raw)
        (self.dir / f"{name}.json.sig").write_text(base64.b64encode(self.key.sign(raw)).decode())
        return (self.dir / "latest.json").as_uri()

    def test_versioned_signature_survives_a_release_in_progress(self):
        """새 판을 올리는 중이라 latest.json.sig 가 이미 다음 판 것이어도, 읽은 판의 서명으로 확인됨."""
        url = self.put_versioned()
        (self.dir / "latest.json.sig").write_text(base64.b64encode(self.key.sign(b"next")).decode())
        self.assertEqual(updater.fetch_latest(url)["version"], "0.9.0")

    def test_versioned_signature_must_match_too(self):
        url = self.put_versioned()
        path = self.dir / "latest.json"
        path.write_bytes(path.read_bytes().replace(b"b" * 64, b"c" * 64))   # 확인값 바꿔치기
        with self.assertRaises(updsig.SignatureError):
            updater.fetch_latest(url)

    def test_start_update_takes_this_versions_zip_first(self):
        url = self.put_versioned()
        env = {"DESK_UPDATE_JSON": url, "DESK_UPDATE_URL": "", "DESK_NO_RELAUNCH": "1"}
        with patch.dict(os.environ, env), patch("desk.updater.subprocess.Popen"):
            path = updater.start_update(str(self.dir), pid=1, current="0.1.0")
        script = Path(path).read_text(encoding="utf-8-sig")
        os.unlink(path)
        mine = url.replace("latest.json", "teacher-desk-windows-0.9.0.zip")
        self.assertIn(f"@('{mine}', '{updater.ZIP_URLS[0]}')", script)   # 고정 주소는 예비
        self.assertIn("$want = '" + "b" * 64 + "'", script)

    def test_odd_zip_names_are_ignored(self):
        for bad in ("../x.zip", "https://evil/x.zip", "teacher-desk-windows.zip", "teacher-desk-windows-1.2.zip?x", 3, None):
            self.assertIsNone(updater.zip_name({"zip": bad}), bad)
        self.assertEqual(updater.zip_name({"zip": "teacher-desk-windows-0.6.298.zip"}), "teacher-desk-windows-0.6.298.zip")

    def test_start_update_refuses_unsigned(self):
        url = self.put({"version": "0.9.0", "sha256": "b" * 64}, sign=False)
        with patch.dict(os.environ, {"DESK_UPDATE_JSON": url}), patch("desk.updater.subprocess.Popen") as popen:
            with self.assertRaises(updsig.SignatureError):
                updater.start_update(str(self.dir), pid=1)
        popen.assert_not_called()

    def test_start_update_needs_sha_and_a_newer_version(self):
        """서명은 맞아도 확인값이 없거나(ZIP 확인이 통째로 빠짐) 지금보다 높지 않은 버전이면 설치하지 않음."""
        for info, current in (({"version": "0.9.0"}, "0.1.0"), ({"version": "0.9.0", "sha256": "zz"}, "0.1.0"),
                              ({"version": "0.9.0", "sha256": "b" * 64}, "0.9.0"),
                              ({"version": "0.9.0", "sha256": "b" * 64}, "0.9.1")):
            url = self.put(info)
            with patch.dict(os.environ, {"DESK_UPDATE_JSON": url}), patch("desk.updater.subprocess.Popen") as popen:
                with self.assertRaises(updsig.SignatureError, msg=(info, current)):
                    updater.start_update(str(self.dir), pid=1, current=current)
            popen.assert_not_called()

    def test_build_script_rejects_odd_sha(self):
        with self.assertRaises(ValueError):
            updater.build_script("C:/d", 1, ["u"], want_sha="x'; calc; '")

    def test_sign_tool_and_cli(self):
        path = self.dir / "latest.json"
        path.write_text('{"version": "0.9.0"}')
        env = dict(os.environ, DESK_UPDATE_SIGN_KEY=self.seed, DESK_UPDATE_PUBKEY=self.pub)
        run = lambda *a, e=env: subprocess.run([sys.executable, *a], cwd=ROOT, env=e, capture_output=True, text=True)
        self.assertEqual(run("tools/sign_latest.py", "--print-pub").stdout.strip(), self.pub)
        r = run("tools/sign_latest.py", str(path))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(run("-m", "desk.updsig", str(path), str(path) + ".sig").returncode, 0)
        path.write_text('{"version": "0.9.1"}')
        self.assertEqual(run("-m", "desk.updsig", str(path), str(path) + ".sig").returncode, 1)

    def test_sign_tool_stops_when_key_missing_or_wrong(self):
        path = self.dir / "latest.json"
        path.write_text("{}")
        base = {k: v for k, v in os.environ.items() if k != "DESK_UPDATE_SIGN_KEY"}
        run = lambda e: subprocess.run([sys.executable, "tools/sign_latest.py", str(path)], cwd=ROOT, env=e,
                                       capture_output=True, text=True)
        self.assertEqual(run(dict(base, DESK_UPDATE_PUBKEY=self.pub)).returncode, 1)         # 확인하는데 열쇠 없음
        _, other_seed, _ = new_key()
        self.assertEqual(run(dict(base, DESK_UPDATE_PUBKEY=self.pub, DESK_UPDATE_SIGN_KEY=other_seed)).returncode, 1)
        self.assertFalse((self.dir / "latest.json.sig").exists())
        self.assertEqual(run(dict(base, DESK_UPDATE_PUBKEY="")).returncode, 0)                 # 아직 안 확인하는 때는 건너뜀


class UnsignedModeTests(unittest.TestCase):
    def test_legacy_flow_unchanged_when_no_keys(self):
        with patch.dict(os.environ, {"DESK_UPDATE_PUBKEY": ""}):
            self.assertFalse(updsig.enforced())
            s = updater.build_script("C:/d", 1, ["u"], sha_url="https://x/latest.json")
            self.assertIn("latest.json", s)


if __name__ == "__main__":
    unittest.main()
