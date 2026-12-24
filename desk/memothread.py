"""쪽지 대화 보기 (선생님 2026-12-08 "쪽지를 클릭하면 그 교사와의 대화가 채팅처럼 나오게").

한 쪽지를 열면 그 선생님과 주고받은 쿨메신저 쪽지(받은 것·보낸 것)를 시간 순서로 돌려준다.
- 받은 쪽지: 끝 '(보낸 사람: 이름)' 이 같은 것, 보낸 쪽지: '(받는 사람: …)' 에 그 이름이 있는 것.
- 1대1 대화만 (선생님 12-08 "1대1 대화로만 채팅창으로 표시하고 여러명에게 보낸 메세지에서 답장이 오면
  그 사람과의 대화에 단체 메세지를 끼워 넣고"): 여러 명에게 보낸 쪽지는 그분이 그 쪽지에 답장했을 때만
  group(받는 사람 수)을 붙여 끼워 넣음. 답장 없는 단체 쪽지는 보낸 쪽지 목록에서만.
- 답장 속 겹겹 인용('…님이 보낸글 >>' 아래)은 대화에 이미 있으므로 새로 쓴 글(text)만, quoted=True 로 알림.
- 최근 limit 개만, 그보다 오래된 것이 있으면 more=True (before=쪽지 id 로 더 불러옴).
모두 이 PC 의 desk.db 에서만 읽는다 (밖으로 보내지 않음).
"""

import re

from . import coolmsg, extract

LIMIT = 30
SCAN = 3000   # 이름으로 먼저 거른 뒤 살펴볼 최대 쪽지 수


def _name_of(it):
    who = extract.sender_info(it["source"], it.get("body") or "")
    if not who or not who.get("name"):
        return ""
    if it["source"] == "cool":
        return who["name"]
    names = _receivers(it.get("body") or "")
    return names[0] if len(names) == 1 else ""


def _receiver_parts(body):
    m = extract.P_MEMO_TO.search((body or "").rstrip())
    if not m:
        return []
    raw = re.sub(r"\s*외\s*\d+\s*명\s*$", "", m.group(1).strip())
    return [extract.person_parts(n) for n in re.split(r"\s*[,;]\s*", raw) if n.strip()]


def _receivers(body):
    return [name for name, _ in _receiver_parts(body)]


def _twins(db, name):
    """조직도에 이름이 같은 분이 둘 이상인지 (그때만 쪽지에 적힌 부서까지 견줌)."""
    return db.one("SELECT COUNT(DISTINCT dept) AS n FROM cool_people WHERE name = ?", (name,))["n"] > 1


def _group_size(body):
    m = extract.P_MEMO_TO.search((body or "").rstrip())
    if not m:
        return 1
    more = re.search(r"외\s*(\d+)\s*명", m.group(1))
    return len(_receivers(body)) + (int(more.group(1)) if more else 0)


def _clean(body):
    body = extract.P_MEMO_WHO_LINE.sub("", body or "")
    return re.sub(r"\n*\(첨부 파일:[^\n]*\)[ \t]*", "", body).strip()


def message(it, name=""):
    body = it.get("body") or ""
    fresh, old = extract.split_reply(_clean(body))
    mine = it["source"] == "cool_sent"
    return {
        "id": it["id"], "mine": mine, "when": it.get("received_at") or "", "title": it.get("title") or "",
        "text": fresh.strip(), "quoted": bool(old.strip()),
        "attach_names": coolmsg.files_in_text(body),
        "group": _group_size(body) if mine else 1,
        "status": it.get("status") or "",
    }


def _key(title):
    return re.sub(r"^(?:\s*(?:RE|FW|답장|전달)\s*:\s*)+", "", title or "", flags=re.I).strip()


def _answered(sent, rows):
    """단체 쪽지 sent 에 그분이 답장했는지: 그 뒤 받은 쪽지 중 제목이 'RE: 같은 제목' 이거나 인용에 그 글 첫머리가 있는 것."""
    key = _key(sent["title"])
    head = " ".join(_clean(sent["body"]).split())[:20]
    for r in rows:
        if r["source"] != "cool" or (r["received_at"] or "") < (sent["received_at"] or ""):
            continue
        _, old = extract.split_reply(_clean(r["body"]))
        if (key and re.match(r"\s*(?:RE|답장)\s*:", r["title"] or "", re.I) and _key(r["title"]) == key) \
                or (head and head in " ".join(old.split())):
            return True
    return False


def thread(db, item, limit=LIMIT, before=None):
    """item 쪽지의 상대 선생님과 주고받은 쪽지 → {"name", "messages": [...오래된 것부터], "more"}.
    상대를 모르면(여러 명에게 보낸 쪽지 등) 그 쪽지 하나만."""
    name = _name_of(item)
    if not name:
        return {"name": "", "messages": [message(item)], "more": False}
    rows = db.query(
        "SELECT id, source, title, body, received_at, status FROM items"
        " WHERE source IN ('cool', 'cool_sent') AND body LIKE ? ORDER BY received_at DESC, id DESC LIMIT ?",
        (f"%{name}%", SCAN))
    picked = []
    where = None   # 이름이 같은 분이 있을 때만: 이 쪽지에 적힌 부서 (12-24 점검: 두 분의 쪽지가 한 대화에 섞였음)
    if _twins(db, name):
        where = (extract.sender_info("cool", item["body"] or "")["detail"] if item["source"] == "cool"
                 else dict(_receiver_parts(item["body"]))[name])
    for r in rows:
        if r["source"] == "cool":
            who = extract.sender_info("cool", r["body"] or "")
            ok = bool(who) and who.get("name") == name and where in (None, who["detail"])
        else:
            ok = any(n == name and (where is None or d in ("", where)) for n, d in _receiver_parts(r["body"]))
        if ok:
            picked.append(r)
    picked = [r for r in picked if r["source"] != "cool_sent" or _group_size(r["body"]) <= 1 or _answered(r, picked)]
    if before is not None:
        cut = next((i for i, r in enumerate(picked) if r["id"] == before), None)
        picked = picked[cut + 1:] if cut is not None else picked
    more = len(picked) > limit
    msgs = [message(r, name) for r in reversed(picked[:limit])]
    return {"name": name, "messages": msgs, "more": more}
