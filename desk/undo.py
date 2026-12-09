"""되돌리기 기록 (12-09 흐름 검토 규칙 5 '바로 하고 되돌리기').

누르면 바로 하고, 알림 한 줄의 [되돌리기]로 살립니다. 예전에는 서버 메모리에 30개만 두어 앱을 껐다 켜면
사라졌는데, 이제 DB(`undo_log` 표, 이 PC 의 data/desk.db)에 30일 둡니다. 화면은 받은 표(token)만 돌려주므로
아무 칸이나 써 넣을 수 없습니다.
"""

import json
import secrets
from datetime import datetime, timedelta

from .db import now_str

KEEP_DAYS = 30


def prune(db, days=KEEP_DAYS):
    cut = (datetime.now() - timedelta(days=days)).strftime("%Y-%m-%d %H:%M:%S")
    db.execute("DELETE FROM undo_log WHERE created_at < ?", (cut,))


def stash(db, kind, data):
    """되살릴 예전 값을 적어 두고 표(token)를 돌려줌."""
    token = secrets.token_urlsafe(12)
    with db.lock:
        prune(db)
        db.execute("INSERT INTO undo_log(token, kind, data, created_at) VALUES(?, ?, ?, ?)",
                   (token, kind, json.dumps(data, ensure_ascii=False), now_str()))
    return token


def take(db, token, kinds=None):
    """표를 한 번만 쓸 수 있게 꺼내고 지움. 없거나 30일이 지났으면 None."""
    if not isinstance(token, str) or not token or len(token) > 64:
        return None
    with db.lock:
        prune(db)
        row = db.one("SELECT kind, data FROM undo_log WHERE token = ?", (token,))
        if not row or (kinds and row["kind"] not in kinds):
            return None
        db.execute("DELETE FROM undo_log WHERE token = ?", (token,))
    return row["kind"], json.loads(row["data"])
