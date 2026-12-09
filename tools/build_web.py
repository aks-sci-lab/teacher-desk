"""웹 게시 H3: 업무 데스크 화면(web/)을 웹(Firebase Hosting)에 올릴 폴더로 만들기.

선생님 결정(2026-12-07): 화면만 웹, 기록은 PC. 이 폴더에는 화면 코드만 들어가고 학생 정보는 없습니다.

  python tools/build_web.py                 # dist/web 에 만듦 (지금 판 + 지난 판들) + dist/firebase.json
  python tools/build_web.py --keep 1        # 지금 판만
  firebase deploy --only hosting --config dist/firebase.json --project td-eval-90696   # (GitHub Actions 가 함)

웹 주소(사이트 이름)는 desk/webhost.py 의 SITE 한 곳에만 있고, 배포 설정 dist/firebase.json 도 거기서 만듭니다.

만드는 모양 (https://<SITE>.web.app):
  /v/<판>/            그 판의 화면 (web/ 에서 exam·curriculum 빼고 + pass/ 에서 timetable 빼고 pass/ 에)
  /versions.json      올린 판 목록 {latest, versions[새 것부터], api}
  /b/index.html     전자칠판 짧은 주소 → 학생 페이지 자리의 칠판 화면(pass/board/, 번호로 연결)
  /index.html, /go.js 맨 위 주소나 웹에 없는 판 주소로 오면 가장 새 판 화면으로 보냄('#' 뒤 연결 열쇠는 그대로)
  /404.html, /robots.txt(검색에 안 나오게)

왜 판마다 따로 두나: 웹 화면은 머지하자마자 새 판이 되지만, 선생님 PC 의 업무 데스크는 켤 때 업데이트합니다.
PC 의 /open 이 늘 **자기와 같은 판** 화면(/v/<판>/)으로 보내므로 화면과 PC 가 어긋나지 않습니다(desk/webhost.py).
지난 판은 git 기록(main 의 첫째 부모 줄)에서 판마다 가장 나중 커밋을 꺼내 만듭니다. 그래서 따로 보관할 곳이 없어도
배포할 때마다 같은 결과가 나옵니다. 웹에 올릴 수 있게 된 판(webhost.py 에 HOSTED_PREFIX 가 있는 판)부터만 올립니다.

평가 채점 앱(web/exam)·교육과정(web/curriculum)은 브라우저 저장소가 주소마다 따로라서, 웹 화면에서도
이 PC 주소(127.0.0.1)의 따로 창으로 엽니다(H2). 그래서 웹에는 올리지 않습니다.
"""

import argparse
import io
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from desk import webhost  # noqa: E402  (웹 주소 한 곳)
OUT = ROOT / "dist" / "web"
KEEP = 40                                   # 지난 판을 몇 개까지 둘지 (하루 몇 판씩 나가므로 넉넉히)
SKIP_WEB = {"exam", "curriculum", "neis-mock"}  # 이 PC 주소에서만 여는 앱(모의 나이스는 시험용)
SKIP_PASS = {"timetable"}                   # 학생 공유 페이지(GitHub Pages)에만 쓰는 것
SKIP_FILES = (".md", ".py", ".pyc")
MARK = 'HOSTED_PREFIX = "/v/"'              # 이 줄이 있는 판부터 웹에 올림
VERSION_RE = re.compile(r'^VERSION\s*=\s*"([^"]+)"', re.M)
API_RE = re.compile(r"^API_LEVEL\s*=\s*(\d+)", re.M)
SAFE_VERSION = re.compile(r"^[0-9][0-9A-Za-z.-]{0,30}$")

# 웹 머리글: 데스크 화면 CSP(desk/server.py CSP)와 같되 도우미(127.0.0.1)에만 연결, 인라인 스크립트 없음
CSP = ("default-src 'self'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; "
       "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; font-src 'self' https://cdn.jsdelivr.net; "
       "img-src 'self' data: blob: http: https:; connect-src 'self' https://cdn.jsdelivr.net http://127.0.0.1:*; "
       "frame-src 'self' blob: http://127.0.0.1:*; object-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'")
HEADERS = {
    "Content-Security-Policy": CSP,
    "X-Frame-Options": "SAMEORIGIN",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-cache",          # ETag 로 다시 확인 — 같은 판을 다시 올려도 바로 바뀜
}


def hosting_config(public):
    """Firebase 배포 설정 (firebase.json). 사이트 이름은 desk/webhost.py 의 SITE."""
    return {"hosting": {"site": webhost.SITE, "public": public, "cleanUrls": False,
                        "headers": [{"source": "**", "headers": [{"key": k, "value": v} for k, v in HEADERS.items()]}]}}


def read_version(text):
    m = VERSION_RE.search(text or "")
    return m.group(1) if m and SAFE_VERSION.match(m.group(1)) else None


def git(*args, repo=ROOT, binary=False):
    r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, check=True)
    return r.stdout if binary else r.stdout.decode("utf-8", "replace")


def git_file(rev, path, repo=ROOT):
    try:
        return git("show", f"{rev}:{path}", repo=repo)
    except subprocess.CalledProcessError:
        return None


def past_versions(keep, skip, repo=ROOT):
    """main 첫째 부모 줄을 새 것부터 보며 판마다 가장 나중 커밋 [(판, 커밋)] (지금 판 skip 은 뺌)."""
    if keep <= 0:
        return []
    try:
        revs = git("rev-list", "--first-parent", "--max-count=3000", "HEAD", repo=repo).split()
    except subprocess.CalledProcessError:
        return []                                     # git 기록이 없으면(압축본 등) 지금 판만
    found, order = set(), []
    for rev in revs:
        version = read_version(git_file(rev, "desk/__init__.py", repo))
        if not version or version == skip or version in found:
            continue
        if MARK not in (git_file(rev, "desk/webhost.py", repo) or ""):
            break                                     # 이 앞은 웹에 올릴 수 없던 판
        found.add(version)
        order.append((version, rev))
        if len(order) >= keep:
            break
    return order


def copy_tree(src, dst, skip_dirs):
    def ignore(folder, names):
        top = Path(folder) == src
        return [n for n in names if (top and n in skip_dirs) or n == "__pycache__" or n.endswith(SKIP_FILES)]
    shutil.copytree(src, dst, ignore=ignore, dirs_exist_ok=True)


def lay_out(web_dir, pass_dir, dest):
    copy_tree(web_dir, dest, SKIP_WEB)
    copy_tree(pass_dir, dest / "pass", SKIP_PASS)


def export_rev(rev, tmp, repo=ROOT):
    """그 커밋의 web/·pass/ 를 임시 폴더에 꺼냄."""
    data = git("archive", "--format=tar", rev, "web", "pass", repo=repo, binary=True)
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        try:
            tar.extractall(tmp, filter="data")       # 이상한 경로(../ 등)는 거절
        except TypeError:                             # 아주 옛 Python
            tar.extractall(tmp)
    return tmp / "web", tmp / "pass"


# 맨 위 주소·웹에 없는 판 주소로 오면 가장 새 판 화면으로. '#' 뒤(도우미가 준 연결 열쇠)는 그대로 넘김 →
# 그 화면이 PC 판과 다르면 '올리는 중이에요'·'새 판으로 바꿔 주세요' 안내 (web/js/boot.js)
GO_JS = """// 웹 게시 H3: tools/build_web.py 가 만듦
(function () {{
    var latest = '{latest}';
    var p = location.pathname;
    var here = p.indexOf('/v/' + latest + '/') === 0;
    if (p === '/' || p === '/index.html' || (/^\\/v\\/[^/]+(\\/|$)/.test(p) && !here)) {{
        location.replace('/v/' + latest + '/' + location.hash);
    }}
}})();
"""

ROOT_PAGE = """<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<script src="/go.js"></script>
<title>교사 업무 데스크</title>
<link rel="icon" href="/v/{latest}/icons/favicon.svg" type="image/svg+xml">
</head>
<body style="font-family: sans-serif; padding: 40px; font-size: 18px">
<p><a href="/v/{latest}/">교사 업무 데스크 화면 열기</a></p>
<p style="color:#555; font-size: 15px">학생 기록·파일은 이 PC 의 업무 데스크에만 있어요. 이 주소에는 화면만 있어요.</p>
</body>
</html>
"""

NOT_FOUND = """<!DOCTYPE html>
<html lang="ko">
<head><meta charset="UTF-8"><meta name="robots" content="noindex"><script src="/go.js"></script><title>없는 주소</title></head>
<body style="font-family: sans-serif; padding: 40px; font-size: 18px">
<p>없는 주소예요. <a href="/">업무 데스크 화면으로</a></p>
</body>
</html>
"""


# 전자칠판 짧은 주소(수업 진도표 R3): 칠판에서 손으로 칠 /b → 칠판 화면. 칠판 화면은 Firebase 에 연결하므로
# 도우미만 여는 이 사이트 CSP 가 아니라 학생 페이지 자리(GitHub Pages)에서 연다. 스크립트 없이 옮김
BOARD_PAGE = """<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url={url}"><title>전자칠판 수업 화면</title></head>
<body><p><a href="{url}">전자칠판 수업 화면 열기</a></p></body></html>
"""


def board_url():
    from desk.config import DEFAULTS
    return DEFAULTS["pass_page_url"].rstrip("/") + "/board/"


def build(out=OUT, keep=KEEP, repo=ROOT):
    """웹에 올릴 폴더를 만들고 올린 판 목록(새 것부터)을 돌려줌."""
    out = Path(out)
    current = read_version((repo / "desk" / "__init__.py").read_text(encoding="utf-8"))
    if not current:
        raise SystemExit("desk/__init__.py 에서 VERSION 을 읽지 못했습니다.")
    webhost = (repo / "desk" / "webhost.py").read_text(encoding="utf-8")
    if MARK not in webhost:
        raise SystemExit("desk/webhost.py 에 판별 주소(HOSTED_PREFIX) 가 없어 웹에 올릴 수 없습니다.")
    api = int(API_RE.search(webhost).group(1))
    if out.exists():
        shutil.rmtree(out)
    (out / "v").mkdir(parents=True)

    lay_out(repo / "web", repo / "pass", out / "v" / current)        # 지금 판은 작업 폴더 그대로
    versions = [current]
    with tempfile.TemporaryDirectory() as tmp:
        for version, rev in past_versions(keep - 1, current, repo):
            part = Path(tmp) / version
            part.mkdir()
            web_dir, pass_dir = export_rev(rev, part, repo)
            lay_out(web_dir, pass_dir, out / "v" / version)
            versions.append(version)

    (out / "versions.json").write_text(json.dumps({"latest": current, "versions": versions, "api": api},
                                                  ensure_ascii=False, indent=1), encoding="utf-8")
    (out / "go.js").write_text(GO_JS.format(latest=current), encoding="utf-8")
    (out / "index.html").write_text(ROOT_PAGE.format(latest=current), encoding="utf-8")
    (out / "404.html").write_text(NOT_FOUND, encoding="utf-8")
    (out / "b").mkdir()
    (out / "b" / "index.html").write_text(BOARD_PAGE.format(url=board_url()), encoding="utf-8")
    (out / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")
    (out.parent / "firebase.json").write_text(json.dumps(hosting_config(out.name), ensure_ascii=False, indent=1),
                                              encoding="utf-8")
    return versions


def main(argv=None):
    ap = argparse.ArgumentParser(description="업무 데스크 화면을 웹에 올릴 폴더로 만들기 (웹 게시 H3)")
    ap.add_argument("--out", default=str(OUT), help="만들 폴더 (기본 dist/web)")
    ap.add_argument("--keep", type=int, default=KEEP, help=f"둘 판 개수 (지금 판 포함, 기본 {KEEP})")
    args = ap.parse_args(argv)
    versions = build(Path(args.out), max(1, args.keep))
    print(f"웹 화면 {len(versions)}개 판: {', '.join(versions)} → {args.out} ({webhost.OFFICIAL_ORIGIN})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
