"""엑셀 편집기: 연(저장한) 때의 파일 사본 (12-24).

화면은 연 파일과 달라진 칸만 보냄 → 그 사이 원본이 지워지거나 앱 밖에서 옮겨지면 고친 것을 건질 길이 없었음.
그래서 연 내용을 data/xlsxedit_base/<지문>.xlsx 에 이레 동안 두고, [다른 폴더에]·[받기]는 이것으로 만듦. 이 PC 안에만.
"""

import re
import time
from pathlib import Path

KEEP_SEC = 7 * 24 * 60 * 60
KEEP_FILES = 100
SHA = re.compile(r"[0-9a-f]{20}")


def _dir(data_dir):
    return Path(data_dir) / "xlsxedit_base"


def put(data_dir, sha, data):
    """못 적어도(디스크 가득 등) 열기·저장은 그대로 되게 오류를 삼킴."""
    d = _dir(data_dir)
    try:
        d.mkdir(parents=True, exist_ok=True)
        p = d / f"{sha}.xlsx"
        if p.is_file():
            p.touch()
        else:
            tmp = p.with_suffix(".tmp")
            tmp.write_bytes(data)
            tmp.replace(p)
        files = sorted(d.iterdir(), key=lambda f: f.stat().st_mtime, reverse=True)
        cut = time.time() - KEEP_SEC
        for i, f in enumerate(files):
            if i >= KEEP_FILES or f.stat().st_mtime < cut:
                f.unlink(missing_ok=True)
    except OSError:
        pass


def get(data_dir, sha):
    if not SHA.fullmatch(sha or ""):
        return None
    try:
        return (_dir(data_dir) / f"{sha}.xlsx").read_bytes()
    except OSError:
        return None
