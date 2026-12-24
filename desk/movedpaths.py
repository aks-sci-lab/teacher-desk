"""옮기거나 이름을 바꾼 업무 폴더 파일을 옛 경로로 찾기 (12-24 기능 검증).

편집기로 열어 둔 채 그 파일을 옮기면(업무 폴더 창·자동 정리·되돌리기) 화면은 옛 경로로 저장해 '색인에 없는 파일'로 모두 실패했음.
경로가 바뀌는 길(정리·이름 바꾸기, 탐색기에서 옮긴 것을 색인이 알아봄)은 모두 folderdoc._tags_follow 를 지나므로 거기서 note 를 부름.

- 경로는 모두 업무 폴더 기준 상대 경로('/' 로 나눔). 60일 지난 줄은 지움.
- 격리 폴더로 보낸 것도 적지만(되돌리면 이어지게) follow 는 거기까지 따라가지 않음.
"""

import time
from pathlib import Path

KEEP_SEC = 60 * 24 * 60 * 60


def note(db, old, new):
    """old 에 있던 파일이 new 로 갔음."""
    if not old or not new or old == new:
        return
    now = time.time()
    with db.lock:
        c = db.conn
        c.execute("DELETE FROM moved_paths WHERE old = ? OR at < ?", (new, now - KEEP_SEC))   # 되돌리기: 그 자리에 다시 파일이 있음
        c.execute("UPDATE moved_paths SET now = ?, at = ? WHERE now = ?", (new, now, old))    # 두 번 옮긴 것도 한 번에
        c.execute("INSERT OR REPLACE INTO moved_paths(old, now, at) VALUES(?, ?, ?)", (old, new, now))
        c.commit()


def moved_to(db, root, rel):
    """적어 둔 옮긴 자리에 파일이 있으면 그 상대 경로, 아니면 None. 옛 자리에 다른 파일이 새로 생겼는지는 보지 않음."""
    from . import fileorg
    r = db.one("SELECT now FROM moved_paths WHERE old = ?", (rel or "",))
    if not r or r["now"].split("/")[0] in fileorg.EXCLUDED_DIRS:
        return None
    return r["now"] if (Path(root) / r["now"]).is_file() else None


def follow(db, root, rel):
    """옛 자리에 파일이 있으면 그대로, 없으면 옮긴 자리. 못 찾으면 None. (경로가 안전한지·잠긴 폴더인지는 부르는 쪽이 봄)"""
    if not root or not rel:
        return None
    return rel if (Path(root) / rel).is_file() else moved_to(db, root, rel)


def olds(db, rel):
    """지금 rel 에 있는 파일의 옛 자리들 (새것 먼저)."""
    return [r["old"] for r in db.query("SELECT old FROM moved_paths WHERE now = ? ORDER BY at DESC, rowid DESC", (rel or "",))]
