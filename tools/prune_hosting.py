"""Firebase 호스팅의 옛 '배포 기록(version)' 을 지워 저장 용량을 비운다 (웹 게시 배포 전에 web.yml 이 부름).

배포할 때마다 호스팅에 배포 기록이 하나씩 쌓이고, 그 파일들이 용량(저장 한도)을 차지한다.
한도를 넘으면 429 로 새 배포가 막히므로, 배포 전에 최신 KEEP 개만 남기고 지운다.
지금 사이트에 나가 있는 배포 기록은 서버가 지우기를 거절하므로 안전하다(오류는 건너뜀).
표준 라이브러리만. 토큰은 환경변수 ACCESS_TOKEN (gcloud auth print-access-token).
"""
from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request

API = "https://firebasehosting.googleapis.com/v1beta1"
SITE = "ssaem-easy"
KEEP = 5


def _call(method: str, url: str, token: str):
    req = urllib.request.Request(url, method=method, headers={"Authorization": f"Bearer {token}"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8") or "{}")


def list_versions(token: str, call=_call) -> list[dict]:
    out, page = [], ""
    while True:
        url = f"{API}/sites/{SITE}/versions?pageSize=100" + (f"&pageToken={page}" if page else "")
        data = call("GET", url, token)
        out += data.get("versions", [])
        page = data.get("nextPageToken", "")
        if not page:
            return out


def old_versions(versions: list[dict], keep: int = KEEP) -> list[str]:
    """지울 배포 기록 이름들 (만든 때가 새것인 keep 개는 남김)."""
    ordered = sorted(versions, key=lambda v: v.get("createTime", ""), reverse=True)
    return [v["name"] for v in ordered[keep:] if v.get("name")]


def prune(token: str, keep: int = KEEP, call=_call) -> tuple[int, int]:
    names = old_versions(list_versions(token, call), keep)
    done = 0
    for name in names:
        try:
            call("DELETE", f"{API}/{name}", token)
            done += 1
        except urllib.error.URLError as e:  # 지금 나가 있는 기록 등은 거절 — 건너뜀
            print(f"건너뜀 {name}: {e}", file=sys.stderr)
    return done, len(names)


def main() -> int:
    token = os.environ.get("ACCESS_TOKEN", "")
    if not token:
        print("ACCESS_TOKEN 이 없어 건너뜁니다")
        return 0
    try:
        done, total = prune(token)
    except Exception as e:  # 정리 실패가 배포를 막지 않게
        print(f"옛 배포 기록 정리 실패(건너뜀): {e}")
        return 0
    print(f"옛 배포 기록 {done}/{total}개 지움 (최신 {KEEP}개 남김)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
