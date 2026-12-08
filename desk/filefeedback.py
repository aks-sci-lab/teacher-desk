"""추천 파일이 맞았는지 선생님 선택으로 배우기 (선생님 2026-12-08 "관련자료가 표시되면 관련도를 평가하게 해서 학습시키는건 가능해?" → "그렇게 진행해").

AI 를 새로 훈련하지 않고, 선생님이 고른 것을 이 PC 의 data/desk.db (`file_feedback`) 에만 적어 두었다가 다음 추천 순서에 반영합니다.
- 맞았다(good): 쪽지 '관련 자료'에서 눌러 열어 본 파일·답장에 붙인 파일, '올릴 파일 추천'에서 고른 파일. 따로 평가를 묻지 않음.
- 아니다(bad): 관련 자료 줄의 ✕(관련 없음). 그 쪽지에서는 바로 사라지고, 비슷한 쪽지에서는 점수가 내려감.
  한 번으로 아주 빼지 않고, 비슷한 쪽지에서 여러 번 쌓여야 목록에서 빠짐(BAD_DROP).
- 무엇이 '비슷한지': 쪽지 낱말(memorelated.memo_terms)이 얼마나 겹치는지 + 같은 보낸 사람이면 더함.
  파일 하나만이 아니라 그 파일의 폴더에도 조금(FOLDER_SHARE) 반영 — '이런 쪽지엔 이 폴더 문서가 맞더라'.
- 학생 이름·쪽지 본문은 적지 않음(낱말 조각·보낸 선생님 이름·파일 경로만). 밖으로 보내지 않음.
"""

import time
from pathlib import PurePosixPath

from . import folderdoc

SCHEMA = """
CREATE TABLE IF NOT EXISTS file_feedback (
    id INTEGER PRIMARY KEY,
    path TEXT NOT NULL,             -- 업무 폴더 기준 경로 (folder_files.path)
    source TEXT NOT NULL,           -- memo (쪽지 관련 자료) / upload (올릴 파일 추천)
    good INTEGER NOT NULL,          -- 1 맞음, 0 관련 없음
    how TEXT NOT NULL DEFAULT '',   -- open / attach / dismiss / pick
    item_id INTEGER,                -- 쪽지 번호 (upload 는 없음)
    sender TEXT NOT NULL DEFAULT '',
    terms TEXT NOT NULL DEFAULT '', -- 그때 쪽지 낱말 (띄어쓰기로 이음) 또는 올리는 곳 종류
    at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS file_feedback_path ON file_feedback(path);
CREATE INDEX IF NOT EXISTS file_feedback_item ON file_feedback(item_id);
"""

MAX_ROWS = 3000        # 넘으면 오래된 것부터 지움
MAX_TERMS = 12
MIN_SIM = 0.15         # 이보다 덜 비슷한 기록은 쓰지 않음
SENDER_SIM = 0.3       # 같은 보낸 사람이면 더하는 비슷함
GOOD_W = 4.0
BAD_W = 3.0
FOLDER_SHARE = 0.35    # 같은 폴더 다른 파일에 나눠 주는 몫
BAD_DROP = -5.0        # 이보다 낮으면 목록에서 뺌 (아주 비슷한 쪽지에서 ✕ 두 번쯤)
LEARNED_MIN = 2.0      # 이름이 안 맞아도 '전에 맞았던 파일'로 추천에 넣는 점수


def ensure_schema(db):
    if getattr(db, "_filefeedback_schema", False):
        return
    folderdoc.ensure_schema(db)
    with db.lock:
        db.conn.executescript(SCHEMA)
        db.conn.commit()
    try:
        db._filefeedback_schema = True
    except AttributeError:
        pass


def _terms(terms):
    out = []
    for t in terms or ():
        n = folderdoc.norm(t)
        if n and n not in out:
            out.append(n)
    return out[:MAX_TERMS]


def record(db, path, good, source="memo", terms=(), sender="", item_id=None, how="", now=None):
    """선생님 선택 하나를 적음. 색인에 없는 파일은 무시. 같은 쪽지·파일·결과는 한 번만."""
    ensure_schema(db)
    p = (path or "").strip()
    if not p or source not in ("memo", "upload"):
        return False
    if not db.one("SELECT 1 FROM folder_files WHERE path = ?", (p,)):
        return False
    good = 1 if good else 0
    with db.lock:
        c = db.conn
        if item_id is not None:
            if c.execute("SELECT 1 FROM file_feedback WHERE item_id = ? AND path = ? AND source = ? AND good = ?",
                         (item_id, p, source, good)).fetchone():
                return True
            # 마음을 바꾸면(✕ 했다가 다시 열어 봄 등) 그 쪽지의 반대 기록은 지움
            c.execute("DELETE FROM file_feedback WHERE item_id = ? AND path = ? AND source = ? AND good != ?",
                      (item_id, p, source, good))
        c.execute("INSERT INTO file_feedback(path, source, good, how, item_id, sender, terms, at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
                  (p, source, good, (how or "")[:20], item_id, (sender or "")[:40], " ".join(_terms(terms)),
                   float(time.time() if now is None else now)))
        c.execute("DELETE FROM file_feedback WHERE id NOT IN (SELECT id FROM file_feedback ORDER BY at DESC LIMIT ?)", (MAX_ROWS,))
        c.commit()
    return True


def dismissed(db, item_id):
    """그 쪽지에서 ✕ 한 파일 경로들."""
    ensure_schema(db)
    if item_id is None:
        return set()
    return {r["path"] for r in db.query("SELECT path FROM file_feedback WHERE item_id = ? AND good = 0", (item_id,))}


def similarity(terms_a, terms_b, same_sender=False):
    a, b = set(_terms(terms_a)), set(terms_b)
    sim = len(a & b) / len(a | b) if a and b else 0.0
    if same_sender:
        sim += SENDER_SIM
    return min(1.0, sim)


def scores(db, terms, sender="", sources=("memo", "upload")):
    """지금 쪽지(또는 올리는 곳)와 비슷한 기록으로 파일마다 더하거나 뺄 점수 {경로: 점수}.
    파일 자신에는 그대로, 같은 폴더의 다른 파일에는 FOLDER_SHARE 만큼."""
    ensure_schema(db)
    want = _terms(terms)
    files, folders = {}, {}
    marks = ",".join("?" * len(sources))
    for r in db.query(f"SELECT path, good, sender, terms FROM file_feedback WHERE source IN ({marks})", tuple(sources)):
        sim = similarity(want, (r["terms"] or "").split(), bool(sender) and r["sender"] == sender)
        if sim < MIN_SIM:
            continue
        w = sim * (GOOD_W if r["good"] else -BAD_W)
        files[r["path"]] = files.get(r["path"], 0.0) + w
        d = str(PurePosixPath(r["path"]).parent)
        folders.setdefault(d, {})
        folders[d][r["path"]] = folders[d].get(r["path"], 0.0) + w
    return {"files": files, "folders": folders}


def boost(sc, path):
    """scores() 결과로 이 파일의 점수 (자신 + 같은 폴더 다른 파일 몫)."""
    own = sc["files"].get(path, 0.0)
    d = str(PurePosixPath(path).parent)
    near = sum(v for p, v in sc["folders"].get(d, {}).items() if p != path)
    return own + FOLDER_SHARE * near


def learned(sc, limit=6):
    """이름이 안 맞아도 넣을 '전에 맞았던 파일' 경로 (점수 순)."""
    out = [(v, p) for p, v in sc["files"].items() if v >= LEARNED_MIN]
    out.sort(reverse=True)
    return [p for _, p in out[:limit]]
