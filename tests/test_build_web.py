"""웹 게시 H3: 화면을 웹에 올릴 폴더 만들기(tools/build_web.py)와 웹 주소 설정(firebase.json) 시험.

가짜 git 저장소에 판 몇 개를 커밋해 두고, 판마다 화면이 /v/<판>/ 에 따로 생기는지,
웹에 올릴 수 없던 옛 판(HOSTED_PREFIX 없음)은 빠지는지, 평가 채점·교육과정 앱은 빠지는지 봅니다.
"""

import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from tools import build_web

ROOT = Path(__file__).resolve().parents[1]


def run(repo, *args):
    subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True)


@unittest.skipUnless(shutil.which("git"), "git 이 없으면 건너뜀")
class BuildWebTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.repo = self.tmp / "repo"
        (self.repo / "desk").mkdir(parents=True)
        for d in ("web/js", "web/exam", "web/curriculum", "pass/eval", "pass/timetable"):
            (self.repo / d).mkdir(parents=True)
        run(self.repo, "init", "-q", "-b", "main")
        run(self.repo, "config", "user.email", "test@example.com")
        run(self.repo, "config", "user.name", "test")

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def commit(self, version, hosted=True, screen="화면"):
        r = self.repo
        (r / "desk" / "__init__.py").write_text(f'VERSION = "{version}"\n', encoding="utf-8")
        (r / "desk" / "webhost.py").write_text(
            ('HOSTED_PREFIX = "/v/"\n' if hosted else "") + "API_LEVEL = 1\n", encoding="utf-8")
        (r / "web" / "index.html").write_text(f"<p>{screen} {version}</p>", encoding="utf-8")
        (r / "web" / "js" / "boot.js").write_text("// 시작", encoding="utf-8")
        (r / "web" / "README.md").write_text("설명", encoding="utf-8")
        (r / "web" / "exam" / "index.html").write_text("채점", encoding="utf-8")
        (r / "web" / "curriculum" / "index.html").write_text("교육과정", encoding="utf-8")
        (r / "pass" / "index.html").write_text("학생 증", encoding="utf-8")
        (r / "pass" / "eval" / "eval.css").write_text("p{}", encoding="utf-8")
        (r / "pass" / "timetable" / "index.html").write_text("시간표", encoding="utf-8")
        run(r, "add", "-A")
        run(r, "commit", "-q", "-m", version)

    def test_each_version_gets_its_own_folder(self):
        self.commit("0.6.1", hosted=False)            # 웹에 올릴 수 없던 옛 판
        self.commit("0.6.2")
        self.commit("0.6.2", screen="고친 화면")      # 같은 판의 나중 커밋이 그 판 화면
        self.commit("0.6.3")
        self.commit("0.6.4")
        out = self.tmp / "out"
        versions = build_web.build(out, keep=40, repo=self.repo)
        self.assertEqual(versions, ["0.6.4", "0.6.3", "0.6.2"])
        meta = json.loads((out / "versions.json").read_text(encoding="utf-8"))
        self.assertEqual(meta, {"latest": "0.6.4", "versions": ["0.6.4", "0.6.3", "0.6.2"], "api": 1})
        self.assertEqual((out / "v" / "0.6.2" / "index.html").read_text(encoding="utf-8"), "<p>고친 화면 0.6.2</p>")
        self.assertEqual((out / "v" / "0.6.4" / "index.html").read_text(encoding="utf-8"), "<p>화면 0.6.4</p>")
        self.assertFalse((out / "v" / "0.6.1").exists())
        for v in versions:
            base = out / "v" / v
            self.assertTrue((base / "js" / "boot.js").is_file())
            self.assertTrue((base / "pass" / "index.html").is_file())
            self.assertTrue((base / "pass" / "eval" / "eval.css").is_file())
            # 이 PC 주소에서만 여는 앱·학생 공유 시간표·설명 파일은 빠짐
            for gone in ("exam", "curriculum", "pass/timetable", "README.md"):
                self.assertFalse((base / gone).exists(), f"{v}/{gone}")
        self.assertIn('<script src="/go.js">', (out / "index.html").read_text(encoding="utf-8"))
        self.assertIn('<script src="/go.js">', (out / "404.html").read_text(encoding="utf-8"))
        go = (out / "go.js").read_text(encoding="utf-8")
        self.assertIn("var latest = '0.6.4';", go)
        self.assertIn("location.replace('/v/' + latest + '/' + location.hash)", go)
        self.assertIn("Disallow: /", (out / "robots.txt").read_text(encoding="utf-8"))
        self.assertTrue((out / "404.html").is_file())
        board = (out / "b" / "index.html").read_text(encoding="utf-8")   # 전자칠판 짧은 주소(R3): 스크립트 없이 칠판 화면으로
        self.assertIn('content="0; url=https://aks-sci-lab.github.io/teacher-desk/board/"', board)
        self.assertNotIn("<script", board)
        conf = json.loads((self.tmp / "firebase.json").read_text(encoding="utf-8"))["hosting"]   # 배포 설정도 같이
        self.assertEqual((conf["site"], conf["public"]), (build_web.webhost.SITE, "out"))

    def test_keep_limits_versions_and_working_tree_is_current(self):
        for v in ("0.6.2", "0.6.3", "0.6.4"):
            self.commit(v)
        # 커밋 안 한 작업 폴더의 판이 '지금 판'
        (self.repo / "desk" / "__init__.py").write_text('VERSION = "0.6.5"\n', encoding="utf-8")
        out = self.tmp / "out"
        self.assertEqual(build_web.build(out, keep=2, repo=self.repo), ["0.6.5", "0.6.4"])
        self.assertEqual(build_web.build(out, keep=1, repo=self.repo), ["0.6.5"])
        self.assertFalse((out / "v" / "0.6.4").exists())          # 다시 만들 때 옛 결과는 지움

    def head(self):
        return subprocess.run(["git", "-C", str(self.repo), "rev-parse", "HEAD"],
                              check=True, capture_output=True, text=True).stdout.strip()

    def screen(self, out, version):
        return (out / "v" / version / "index.html").read_text(encoding="utf-8")

    def test_released_builds_from_release_commit_and_skips_unreleased(self):
        """빠른 배포 U0: 판을 안 올린 머지가 뒤에 와도 /v/<판>/ 은 배포한 그 커밋, 아직 안 나간 판은 뺌."""
        self.commit("0.6.1")
        self.commit("0.6.1", screen="고친 화면")          # 표시 없는 옛 판(U0 전): 예전처럼 가장 나중 커밋
        self.commit("0.6.2")
        shipped = self.head()
        run(self.repo, "tag", "desk-v0.6.2", shipped)       # 배포 작업이 남긴 표시
        self.commit("0.6.2", screen="판 안 올린 머지")    # 새벽 머지 등 — 선생님 PC 에는 안 깔림
        self.commit("0.6.3")                                # 머지됐지만 아직 Releases 에 안 나간 판
        out = self.tmp / "out"
        versions = build_web.build(out, keep=40, repo=self.repo, released={"version": "0.6.2", "commit": shipped[:7]})
        self.assertEqual(versions, ["0.6.2", "0.6.1"])
        self.assertEqual(self.screen(out, "0.6.2"), "<p>화면 0.6.2</p>")
        self.assertEqual(self.screen(out, "0.6.1"), "<p>고친 화면 0.6.1</p>")
        self.assertFalse((out / "v" / "0.6.3").exists())
        meta = json.loads((out / "versions.json").read_text(encoding="utf-8"))
        self.assertEqual((meta["latest"], meta["versions"]), ("0.6.2", ["0.6.2", "0.6.1"]))
        self.assertIn("var latest = '0.6.2';", (out / "go.js").read_text(encoding="utf-8"))
        for gone in ("exam", "curriculum", "README.md"):
            self.assertFalse((out / "v" / "0.6.2" / gone).exists(), gone)

    def test_released_without_tag_uses_latest_json_commit(self):
        self.commit("0.6.2")
        shipped = self.head()
        self.commit("0.6.2", screen="판 안 올린 머지")
        out = self.tmp / "out"
        released = {"version": "0.6.2", "commit": shipped[:7]}     # 배포 직후 표시를 아직 못 남겼을 때
        self.assertEqual(build_web.build(out, keep=40, repo=self.repo, released=released), ["0.6.2"])
        self.assertEqual(self.screen(out, "0.6.2"), "<p>화면 0.6.2</p>")
        run(self.repo, "tag", "-a", "-m", "배포", "desk-v0.6.2", "HEAD")   # 표시가 있으면 표시가 먼저(설명 붙은 태그도)
        build_web.build(out, keep=40, repo=self.repo, released=released)
        self.assertEqual(self.screen(out, "0.6.2"), "<p>판 안 올린 머지 0.6.2</p>")

    def test_released_refuses_when_release_commit_is_unknown(self):
        self.commit("0.6.2")
        with self.assertRaises(SystemExit):                 # 모르는 커밋 → 짐작해서 올리지 않음
            build_web.build(self.tmp / "out", repo=self.repo, released={"version": "0.6.2", "commit": "deadbee"})
        with self.assertRaises(SystemExit):                 # 기록에 없는 판
            build_web.build(self.tmp / "out", repo=self.repo, released={"version": "0.6.9", "commit": self.head()[:7]})
        bad = self.tmp / "latest.json"
        bad.write_text("{", encoding="utf-8")
        with self.assertRaises(SystemExit):
            build_web.main(["--out", str(self.tmp / "out"), "--released", str(bad)])

    def test_refuses_without_hosted_paths(self):
        self.commit("0.6.1", hosted=False)
        with self.assertRaises(SystemExit):
            build_web.build(self.tmp / "out", repo=self.repo)


class RealTreeTests(unittest.TestCase):
    def test_screen_uses_relative_paths_so_it_works_under_v(self):
        """웹에서는 /v/<판>/ 아래에 놓이므로 화면 파일이 '/css/…' 처럼 맨 앞 주소를 쓰면 안 됨."""
        for name in ("index.html", "evalprev.html"):
            html = (ROOT / "web" / name).read_text(encoding="utf-8")
            for bad in ('href="/', 'src="/'):
                self.assertNotIn(bad, html, name)
        self.assertNotIn('url("/', (ROOT / "web" / "css" / "frame.css").read_text(encoding="utf-8"))

    def test_boot_never_loads_main_without_fail_notice(self):
        """빠른 배포 U0: main.js 를 못 불러오면 빈 화면 대신 안내 — boot.js 는 늘 loadMain() 으로만 불러옴."""
        boot = (ROOT / "web" / "js" / "boot.js").read_text(encoding="utf-8")
        self.assertEqual(boot.count("import('./main.js')"), 1)
        self.assertIn("link.loadScreen(() => import('./main.js')", boot)
        self.assertEqual(boot.count("await loadMain()"), 2)       # PC 화면·웹 화면 두 길 모두

    def test_hosting_headers(self):
        conf = build_web.hosting_config("web")["hosting"]
        self.assertEqual(conf["public"], "web")
        heads = {h["key"]: h["value"] for h in conf["headers"][0]["headers"]}
        csp = heads["Content-Security-Policy"]
        self.assertIn("connect-src 'self' https://cdn.jsdelivr.net http://127.0.0.1:*;", csp)   # 도우미에만 말 걸기
        self.assertIn("script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval';", csp)    # 남의 스크립트·인라인 없음
        self.assertIn("base-uri 'none'", csp)
        self.assertIn("frame-ancestors 'self'", csp)
        self.assertEqual(heads["Referrer-Policy"], "no-referrer")
        self.assertEqual(heads["X-Content-Type-Options"], "nosniff")

    def test_official_site_matches_helper(self):
        from desk import webhost
        conf = build_web.hosting_config("web")["hosting"]
        self.assertEqual(webhost.OFFICIAL_ORIGIN, f"https://{conf['site']}.web.app")     # 웹 주소는 webhost.SITE 한 곳
        self.assertIn(build_web.MARK, (ROOT / "desk" / "webhost.py").read_text(encoding="utf-8"))
        wf_path = ROOT / ".github" / "workflows" / "web.yml"
        if not wf_path.is_file():
            self.skipTest("윈도우 ZIP 안에는 .github 가 없음 (저장소 시험에서 확인)")
        wf = wf_path.read_text(encoding="utf-8")
        self.assertIn("python3 tools/build_web.py", wf)
        self.assertIn("fetch-depth: 0", wf)
        self.assertNotIn("secrets.", wf)                   # 저장소에 구글 열쇠를 두지 않음
        self.assertIn("--config dist/firebase.json", wf)
        self.assertNotIn(".web.app", wf)                   # 주소를 따로 적지 않음 (webhost.SITE 에서 읽음)


if __name__ == "__main__":
    unittest.main()
