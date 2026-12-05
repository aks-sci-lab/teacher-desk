"""AI 채팅창 넘겨주기 (0.6.156, 선생님 2026-12-05 "Ai 채팅과 수행평가 진행해", Claude 프로젝트처럼 3단계 M3).

Claude 프로젝트에서 조정자가 다른 스레드에 말을 전하듯, 한 메뉴 대화의 이야기를 다른 메뉴 대화로 넘긴다.
- drag: 말풍선 ⠿ 를 위쪽 메뉴 단추·왼쪽 💬 메신저 띠에 끌어 놓음 → 그 메뉴 대화에 '○○ 대화에서 보냄'.
- continue: 전체 대화의 답 아래 [↗ ○○ 대화에서 이어 가기] → 그 질문·답을 들고 그 메뉴로.
- auto: 메뉴 대화에서 다른 메뉴 이야기를 하면(질문에 그 메뉴 이름·낱말, chatctx.named_menus) 그 메뉴에도 알림.
받은 메뉴는 대화 위에 줄로 보여 주고, 다음 질문부터 업무자료 AI 프롬프트에 같이 넣는다(글자 예산 안, 새것부터).
선생님이 ✕ 로 지우거나 7일(저절로 온 것은 3일)이 지나면 빠진다. 모두 이 PC 의 desk.db 에만.
"""

import re
from datetime import datetime, timedelta

from . import chatctx

KEEP_DAYS = 7
AUTO_DAYS = 3
MAX_PER_MENU = 20
Q_MAX, A_MAX = 600, 2000
KINDS = ("drag", "continue", "auto")
VERB = {"drag": "보냄", "continue": "이어 가기", "auto": "나온 이야기"}


class RelayError(ValueError):
    pass


def ensure(db):
    db.execute("CREATE TABLE IF NOT EXISTS chat_relay (id INTEGER PRIMARY KEY AUTOINCREMENT, to_menu TEXT NOT NULL, "
               "from_menu TEXT NOT NULL DEFAULT '', from_conv TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'drag', "
               "q TEXT NOT NULL DEFAULT '', a TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)")


def _now(now=None):
    return (now or datetime.now()).strftime("%Y-%m-%d %H:%M:%S")


def _clean(text, limit):
    return chatctx._clip(re.sub(r"[ \t]+", " ", (text or "").replace("\r", "")).strip(), limit)


def _item(r):
    return {"id": r["id"], "kind": r["kind"], "to": r["to_menu"], "from": r["from_menu"], "from_label": chatctx.label_of(r["from_menu"]),
            "to_label": chatctx.label_of(r["to_menu"]), "verb": VERB.get(r["kind"], "보냄"), "q": r["q"], "a": r["a"],
            "at": r["created_at"][:16]}


def add(db, to_menu, from_menu="", kind="drag", q="", a="", from_conv="", now=None):
    """넘겨주기 하나 저장 → 항목. 같은 메뉴로 같은 글을 하루 안에 또 보내면 새로 만들지 않음."""
    ensure(db)
    if not to_menu or to_menu == from_menu:
        raise RelayError("다른 메뉴로만 보낼 수 있어요.")
    if kind not in KINDS:
        raise RelayError("넘겨주기 종류가 잘못되었습니다.")
    q, a = _clean(q, Q_MAX), _clean(a, A_MAX)
    if not q and not a:
        raise RelayError("보낼 글이 없어요.")
    day = _now((now or datetime.now()) - timedelta(days=1))
    same = db.one("SELECT * FROM chat_relay WHERE to_menu = ? AND q = ? AND a = ? AND created_at >= ?", (to_menu, q, a, day))
    if same:
        return _item(same)
    at = _now(now)
    if kind == "auto" and from_conv:   # 같은 대화에서 저절로 온 것은 하루 한 줄 (새 질문·답으로 바꿈)
        prev = db.one("SELECT id FROM chat_relay WHERE to_menu = ? AND from_conv = ? AND kind = 'auto' AND created_at >= ?",
                      (to_menu, from_conv, day))
        if prev:
            db.execute("UPDATE chat_relay SET q = ?, a = ?, created_at = ? WHERE id = ?", (q, a, at, prev["id"]))
            return _item(db.one("SELECT * FROM chat_relay WHERE id = ?", (prev["id"],)))
    db.execute("INSERT INTO chat_relay(to_menu, from_menu, from_conv, kind, q, a, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)",
               (to_menu, from_menu or "", from_conv or "", kind, q, a, at))
    old = db.query("SELECT id FROM chat_relay WHERE to_menu = ? ORDER BY id DESC LIMIT -1 OFFSET ?", (to_menu, MAX_PER_MENU))
    for r in old:
        db.execute("DELETE FROM chat_relay WHERE id = ?", (r["id"],))
    return _item(db.one("SELECT * FROM chat_relay WHERE to_menu = ? ORDER BY id DESC LIMIT 1", (to_menu,)))


def items(db, menu, now=None):
    """그 메뉴로 넘겨받은 것 (새것부터). 7일, 저절로 온 것은 3일."""
    if not menu:
        return []
    ensure(db)
    now = now or datetime.now()
    keep, auto = _now(now - timedelta(days=KEEP_DAYS)), _now(now - timedelta(days=AUTO_DAYS))
    rows = db.query("SELECT * FROM chat_relay WHERE to_menu = ? AND created_at >= ? AND (kind != 'auto' OR created_at >= ?) "
                    "ORDER BY id DESC", (menu, keep, auto))
    return [_item(r) for r in rows]


def delete(db, rid):
    ensure(db)
    db.execute("DELETE FROM chat_relay WHERE id = ?", (rid,))


def tidy(db, now=None):
    ensure(db)
    db.execute("DELETE FROM chat_relay WHERE created_at < ?", (_now((now or datetime.now()) - timedelta(days=KEEP_DAYS)),))


def context(db, menu, budget, now=None):
    """프롬프트에 붙일 '넘겨받은 것' → (글, 넣은 수). 선생님이 보낸 것(끌어 놓기·이어 가기) 먼저, 그다음 저절로 온 것."""
    if not menu or budget < 150:
        return "", 0
    got = items(db, menu, now)
    got.sort(key=lambda x: (x["kind"] == "auto", -x["id"]))
    blocks, used = [], 0
    for it in got:
        head = f"({it['from_label']} 대화에서 {it['verb']} · {it['at'][5:]})"
        body = [x for x in (f"교사: {chatctx._clip(it['q'], 300)}" if it["q"] else "",
                            f"비서: {chatctx._clip(it['a'], 700)}" if it["a"] else "") if x]
        block = "\n".join([head] + body)
        if used + len(block) > budget:
            if budget - used < 120:
                break
            block = chatctx._clip(block, budget - used)
        blocks.append(block)
        used += len(block) + 1
    return "\n".join(blocks), len(blocks)


def notify(db, question, answer, menu, conv="", now=None):
    """메뉴 대화에서 다른 메뉴 이야기가 나오면 그 메뉴에도 알림 → [{menu, label}]. 전체 대화·문서 대화는 빼고."""
    if not menu:
        return []
    out = []
    for m in chatctx.named_menus(question, menu):
        if not m or m == menu:
            continue
        try:
            add(db, m, menu, "auto", question, answer, conv, now)
        except RelayError:
            continue
        out.append({"menu": m, "label": chatctx.label_of(m)})
    return out


def focus_menu(question):
    """전체 대화 질문이 메뉴 하나 이야기면 그 메뉴 → {menu, label} (답 아래 [↗ ○○ 대화에서 이어 가기])."""
    named = [m for m in chatctx.named_menus(question, "") if m]
    return {"menu": named[0], "label": chatctx.label_of(named[0])} if len(named) == 1 else None
