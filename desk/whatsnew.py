"""업데이트 뒤 처음 켤 때 '새로 바뀐 것' 팝업 (0.6.178): docs/WHATSNEW.md 에서 지난번 본 버전 이후 줄만 골라 줌.

지난번 본 버전은 DB meta 'whatsnew_seen' 하나. 처음 쓰는 PC(값 없음)는 지금 버전만 기록하고 팝업은 안 띄움.
"""

import re
from pathlib import Path

from . import VERSION

FILE = Path(__file__).resolve().parents[1] / "docs" / "WHATSNEW.md"
LINE = re.compile(r"^-\s*(\d+(?:\.\d+)*)\s*[:：]\s*(.+?)\s*$")
MAX_ITEMS = 60   # 고침마다 한 줄 (12-28). 화면은 처음 다섯 줄만 보이고 [더 보기]
DEV_ONLY = "(개발자 모드)"


def _key(v):
    return tuple(int(x) for x in v.split(".") if x.isdigit())


def entries(path=None):
    out = []
    try:
        text = (path or FILE).read_text(encoding="utf-8")
    except OSError:
        return out
    for raw in text.splitlines():
        m = LINE.match(raw)
        if m:
            out.append((m.group(1), m.group(2)))
    return out


def pending(db, version=VERSION, path=None, dev=False):
    """{version, items:[{v,text}]} — items 가 비면 팝업 없음. 새 것부터, 최대 MAX_ITEMS.
    dev: 개발자 모드를 켠 PC 만 '(개발자 모드)' 줄도 봄."""
    seen = db.get_meta("whatsnew_seen")
    if not seen:
        db.set_meta("whatsnew_seen", version)
        return {"version": version, "items": []}
    items = [{"v": v, "text": t} for v, t in entries(path)
             if _key(seen) < _key(v) <= _key(version) and (dev or not t.startswith(DEV_ONLY))]
    items.sort(key=lambda x: _key(x["v"]), reverse=True)
    return {"version": version, "items": items[:MAX_ITEMS], "more": max(0, len(items) - MAX_ITEMS)}


def mark_seen(db, version=VERSION):
    db.set_meta("whatsnew_seen", version)
