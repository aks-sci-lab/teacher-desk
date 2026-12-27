"""쓰던 쪽지 저장 (12-28 점검 M3: 새로 고침하거나 앱을 다시 열면 받는 분·글·첨부가 말없이 사라졌음).

화면(web/js/views/msgkeep.js)이 쓰던 글을 몇 초마다 보내 두고 메신저를 처음 열 때 되받음. 이 PC 의 DB(meta)에만 있음.
- 열쇠: 'new'(새 쪽지) 또는 'reply:<쪽지 번호>'. 값: draft(쓰던 것, 없으면 None)·waiting(못 보낸·밀려난 쪽지들).
- 붙인 파일은 data/cool_outbox 꾸러미 번호로 이어짐 → 저장된 글이 쓰는 꾸러미는 하루가 지나도 지우지 않음(kept_files).
- KEEP_DAYS 동안 손대지 않은 것은 버림.
"""

import json
import re
import time

META = "msg_drafts"
KEEP_DAYS = 14
MOST = 60               # 쪽지마다 하나씩이라 많아도 이만큼 (넘으면 오래된 것부터 버림)
MAX_CHARS = 300_000     # 쪽지 하나 (글·받는 사람 모두)
P_KEY = re.compile(r"^(new|reply:\d{1,12})$")
P_FILE = re.compile(r"^[0-9a-f]{12}/[^/\\]{1,140}$")
FIELDS = ("to", "ask", "title", "body", "files", "fail", "joined")


def _load(db, now=None):
    try:
        rows = json.loads(db.get_meta(META) or "{}")
    except ValueError:
        rows = {}
    old = (now or time.time()) - KEEP_DAYS * 86400
    return {k: v for k, v in rows.items() if v.get("at", 0) > old}


def _clean(memo):
    """화면이 보낸 쪽지에서 아는 칸만. 쪽지 모양이 아니면 None."""
    if not isinstance(memo, dict):
        return None
    out = {k: memo[k] for k in FIELDS if k in memo}
    for k, kind in (("to", list), ("ask", list), ("files", list), ("title", str), ("body", str)):
        if not isinstance(out.get(k), kind):
            out[k] = kind()
    out["files"] = [f for f in out["files"] if isinstance(f, dict) and P_FILE.match(str(f.get("id")))]
    if memo.get("kind") in ("failed", "writing"):
        out["kind"] = memo["kind"]
    return out


def save(db, key, draft, waiting, now=None):
    """쓰던 것과 남긴 쪽지를 저장. 둘 다 없으면 지움. 열쇠가 틀리거나 너무 크면 ValueError."""
    if not P_KEY.match(str(key)):
        raise ValueError("쓰던 쪽지를 저장할 자리가 잘못되었습니다")
    row = {"draft": _clean(draft), "waiting": [m for m in map(_clean, waiting or []) if m]}
    if len(json.dumps(row, ensure_ascii=False)) > MAX_CHARS:
        raise ValueError("쪽지가 너무 길어 저장해 두지 못했습니다")
    with db.lock:
        rows = _load(db, now)
        rows.pop(key, None)
        if row["draft"] or row["waiting"]:
            rows[key] = {**row, "at": now or time.time()}
            for k in sorted(rows, key=lambda k: rows[k]["at"])[:-MOST]:
                del rows[k]
        db.set_meta(META, json.dumps(rows, ensure_ascii=False))


def load(db, outbox, now=None):
    """저장해 둔 쪽지 {열쇠: {draft, waiting, lost}}. 없어진 첨부는 빼고 이름을 lost 에."""
    out = {}
    for key, row in _load(db, now).items():
        lost = []
        for memo in (row["draft"], *row["waiting"]):
            if not memo:
                continue
            gone = [f for f in memo["files"] if not (outbox / f["id"]).is_file()]
            lost += [str(f.get("name") or "") for f in gone]
            memo["files"] = [f for f in memo["files"] if f not in gone]
        out[key] = {"draft": row["draft"], "waiting": row["waiting"], "lost": lost}
    return out


def kept_files(db):
    """저장된 쪽지가 쓰는 파일 꾸러미 번호 (cool_outbox 를 비울 때 남겨 둘 것)."""
    return {f["id"].split("/", 1)[0] for row in _load(db).values()
            for memo in (row["draft"], *row["waiting"]) if memo for f in memo["files"]}
