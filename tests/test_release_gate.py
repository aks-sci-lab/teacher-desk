"""빠른 배포 U0: 판을 올린 main 머지만 Releases 에 내보내고, 배포끼리 줄을 서고, main 에서만 서명하는지.

tools/release_gate.py 의 판단(같은 판·옛 판은 안 내보냄)과 두 워크플로 파일의 배포 자리를 글자로 확인합니다.
"""

import json
import os
import re
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tools import release_gate

ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = ROOT / ".github" / "workflows"


def job_block(text, name):
    """워크플로 글에서 jobs 아래 한 작업(두 칸 들여쓴 이름)부터 다음 작업 앞까지."""
    m = re.search(rf"^  {re.escape(name)}:\n(.*?)(?=^  [A-Za-z0-9_-]+:\n|\Z)", text, re.M | re.S)
    if not m:
        raise AssertionError(f"작업 {name} 이 없음")
    return m.group(1)


class DecideTests(unittest.TestCase):
    def test_only_a_bigger_version_is_released(self):
        pub = {"version": "0.6.233", "commit": "1ece475"}
        self.assertTrue(release_gate.decide("0.6.234", pub)[0])
        self.assertTrue(release_gate.decide("0.7.0", pub)[0])
        self.assertTrue(release_gate.decide("0.6.1000", {"version": "0.6.999", "commit": ""})[0])   # 숫자로 비교
        same, why = release_gate.decide("0.6.233", pub)              # 판을 안 올린 머지(새벽 머지 등)
        self.assertFalse(same)
        self.assertIn("판을 올리지 않은", why)
        older, why = release_gate.decide("0.6.232", pub)             # 늦게 끝난 옛 커밋
        self.assertFalse(older)
        self.assertIn("더 새 판", why)
        self.assertTrue(release_gate.decide("0.6.1", None)[0])       # 배포가 하나도 없을 때

    def test_read_published(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "latest.json"
            p.write_text(json.dumps({"version": "0.6.233", "commit": "1ece475", "sha256": "ab"}), encoding="utf-8")
            self.assertEqual(release_gate.read_published(p), {"version": "0.6.233", "commit": "1ece475"})
            p.write_text(json.dumps({"version": "0.6.233", "commit": "$(rm -rf /)"}), encoding="utf-8")
            self.assertEqual(release_gate.read_published(p), {"version": "0.6.233", "commit": ""})   # 이상한 커밋은 버림
            for bad in ("{", "[]", json.dumps({"version": "0.6.2; echo x"}), json.dumps({"commit": "1ece475"})):
                p.write_text(bad, encoding="utf-8")
                self.assertIsNone(release_gate.read_published(p), bad)
            self.assertIsNone(release_gate.read_published(Path(tmp) / "없음.json"))
            self.assertIsNone(release_gate.read_published(""))

    def test_tag_name(self):
        self.assertEqual(release_gate.tag_name("0.6.240"), "desk-v0.6.240")
        with self.assertRaises(ValueError):
            release_gate.tag_name("0.6.2 x")

    def test_main_writes_outputs_for_the_workflow(self):
        with tempfile.TemporaryDirectory() as tmp:
            out, pub = Path(tmp) / "out.txt", Path(tmp) / "pub.json"
            pub.write_text(json.dumps({"version": "0.0.1", "commit": "abcdef1"}), encoding="utf-8")
            with mock.patch.dict(os.environ, {"GITHUB_OUTPUT": str(out)}):
                self.assertEqual(release_gate.main(["--published", str(pub)]), 0)
            got = dict(line.split("=", 1) for line in out.read_text(encoding="utf-8").splitlines())
            v = release_gate.local_version()
            self.assertEqual(got["release"], "true")                  # 지금 저장소 판은 0.0.1 보다 큼
            self.assertEqual((got["version"], got["tag"]), (v, f"desk-v{v}"))
            self.assertEqual((got["published_tag"], got["published_commit"]), ("desk-v0.0.1", "abcdef1"))
            pub.write_text(json.dumps({"version": v, "commit": "abcdef1"}), encoding="utf-8")
            out.unlink()
            with mock.patch.dict(os.environ, {"GITHUB_OUTPUT": str(out)}):
                release_gate.main(["--published", str(pub)])
            self.assertIn("release=false", out.read_text(encoding="utf-8").splitlines())


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        if not (WORKFLOWS / "desk-portable.yml").is_file():
            self.skipTest("윈도우 ZIP 안에는 .github 가 없음 (저장소 시험에서 확인)")
        self.portable = (WORKFLOWS / "desk-portable.yml").read_text(encoding="utf-8")
        self.web = (WORKFLOWS / "web.yml").read_text(encoding="utf-8")

    def test_release_is_its_own_job_main_only_and_queued(self):
        rel = job_block(self.portable, "release")
        self.assertRegex(rel, r"needs: \[[^\]]*windows-zip[^\]]*windows-full")   # 윈도우 확인·전체 시험을 다 통과한 ZIP 만 (U1)
        self.assertIn("if: github.ref == 'refs/heads/main' &&", rel)   # 손으로 돌린 다른 가지는 서명·배포 안 함
        self.assertIn("'desk-release'", rel)                        # 배포끼리 줄 세우기
        self.assertIn("cancel-in-progress: false", rel)
        self.assertIn("python tools/release_gate.py --published dist/published.json", rel)
        # 서명 열쇠를 쓰는 단계는 '내보내기로 정한 때'만
        sign = rel[rel.index("- name: 배포 (Releases 의 desk-latest)"):]
        self.assertIn("if: steps.gate.outputs.release == 'true'", sign.split("run:")[0])
        self.assertIn("secrets.DESK_UPDATE_SIGN_KEY", sign)
        self.assertIn('refs/tags/$TAG', sign)                       # 배포한 커밋 표시
        self.assertIn("actions/workflows/web.yml/dispatches", rel)  # 웹 화면도 이 판으로

    def test_secret_and_write_access_only_in_release_job(self):
        release = job_block(self.portable, "release")
        self.assertEqual(self.portable.count("secrets."), 2)         # 서명 열쇠·구글 로그인 앱 정보
        self.assertEqual(release.count("secrets."), 2)
        self.assertLess(release.index("--add-login"), release.index("sha256sum"))   # 확인값·서명은 넣은 뒤의 ZIP 으로
        top = self.portable[:self.portable.index("\njobs:")]
        self.assertRegex(top, r"permissions:\n  contents: read")     # PR 시험에는 쓰기 권한 없음
        for job in ("tests", "eval-rules", "windows-zip"):
            block = job_block(self.portable, job)
            self.assertNotIn("contents: write", block, job)
            self.assertNotIn("gh release", block, job)

    def test_web_builds_released_versions_only(self):
        self.assertIn("python3 tools/build_web.py --released dist/released.json", self.web)
        self.assertIn("ref: main", self.web)
        self.assertIn("expect:", self.web)
        self.assertRegex(self.web, r"concurrency:\n  group: web-hosting\n  cancel-in-progress: false")


if __name__ == "__main__":
    unittest.main()
