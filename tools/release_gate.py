"""빠른 배포 U0: 이 커밋을 Releases(desk-latest)에 내보낼지 정하기.

판(desk/__init__.py 의 VERSION)을 올린 머지만 내보냅니다. 판을 올리지 않은 머지(새벽 머지 등)는
시험만 하고 내보내지 않습니다. 그래야 같은 판 번호에 내용이 두 가지가 되지 않고,
웹 화면(/v/<판>/)과 선생님 PC 의 업무 데스크가 늘 같은 커밋에서 만들어집니다(tools/build_web.py).

배포 작업이 겹쳐 늦게 끝난 옛 커밋이 새 배포를 덮지 않도록, 올리기 직전에 지금 올라가 있는 판보다
'더 큰 판'일 때만 내보냅니다(.github/workflows/desk-portable.yml 의 release 작업이 줄을 서서 부름).

  python tools/release_gate.py --published latest.json   # GITHUB_OUTPUT 에 release=true|false, version=…
  python tools/release_gate.py --published ''            # 아직 배포가 하나도 없을 때
"""

import argparse
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from desk.updater import parse_version  # noqa: E402  (업데이트 창과 같은 판 비교)

VERSION_RE = re.compile(r'^VERSION\s*=\s*"([^"]+)"', re.M)
SAFE_VERSION = re.compile(r"^[0-9][0-9A-Za-z.-]{0,30}$")
COMMIT_RE = re.compile(r"^[0-9a-f]{7,40}$")
TAG_PREFIX = "desk-v"          # 배포한 커밋 표시: desk-v0.6.240 (tools/build_web.py 가 이 커밋으로 웹 화면을 만듦)


def local_version(repo=ROOT):
    m = VERSION_RE.search((Path(repo) / "desk" / "__init__.py").read_text(encoding="utf-8"))
    if not m or not SAFE_VERSION.match(m.group(1)):
        raise SystemExit("desk/__init__.py 에서 VERSION 을 읽지 못했습니다.")
    return m.group(1)


def read_published(path):
    """Releases 에 지금 올라가 있는 latest.json → {'version', 'commit'} (없거나 이상하면 None)."""
    if not path:
        return None
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    version = str(data.get("version") or "") if isinstance(data, dict) else ""
    if not SAFE_VERSION.match(version):
        return None
    commit = str(data.get("commit") or "")
    return {"version": version, "commit": commit if COMMIT_RE.match(commit) else ""}


def decide(local, published):
    """(내보낼지, 까닭). published 는 read_published 결과(None = 아직 배포 없음)."""
    if not published:
        return True, f"첫 배포({local})"
    have = published["version"]
    if parse_version(local) > parse_version(have):
        return True, f"새 판 {local} (지금 올라간 판 {have})"
    if parse_version(local) == parse_version(have):
        return False, f"판을 올리지 않은 머지라 내보내지 않음({local} 은 이미 나감). 시험만 했어요"
    return False, f"더 새 판 {have} 이 이미 나가 있어 옛 커밋({local})은 내보내지 않음"


def tag_name(version):
    if not SAFE_VERSION.match(version or ""):
        raise ValueError(version)
    return TAG_PREFIX + version


def main(argv=None):
    ap = argparse.ArgumentParser(description="이 커밋을 Releases 에 내보낼지 정하기 (빠른 배포 U0)")
    ap.add_argument("--published", default="", help="지금 Releases 에 있는 latest.json 파일 (없으면 빈 값)")
    args = ap.parse_args(argv)
    local = local_version()
    published = read_published(args.published)
    ok, why = decide(local, published)
    lines = [f"release={'true' if ok else 'false'}", f"version={local}", f"tag={tag_name(local)}"]
    if published:
        lines += [f"published={published['version']}", f"published_tag={tag_name(published['version'])}",
                  f"published_commit={published['commit']}"]
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
    print(why)
    print("\n".join(lines))
    return 0


if __name__ == "__main__":
    sys.exit(main())
