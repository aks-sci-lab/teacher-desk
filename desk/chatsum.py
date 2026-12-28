"""AI 채팅창 — 길어진 대화를 요약으로 접기·전체 대화의 '메뉴별 소식' (0.6.154, 선생님 2026-12-05
"클로드가 프로젝트에서 스레드끼리 적절히 컨텍스트 분리하고 공유하는 것처럼", Claude 프로젝트처럼 2단계 M2).

- 접기: 한 대화(메뉴·문서 대화)의 앞 대화가 글자 예산을 넘쳐 AI 에 다 못 보내게 되면, 답을 보여 준 뒤 뒤에서
  업무자료 AI 를 한 번 불러 '이전 요약 + 넘친 대화' 를 5줄 안으로 줄여 chat_sum 에 둔다(최근 FOLD_KEEP 번은 그대로).
  다음 질문부터 '요약 + 요약 뒤 대화' 를 보낸다. 넘칠 때만 부르므로 긴 대화에서도 몇 번에 한 번만 더 부른다.
- 대화 저장(ai_chat_save)을 끄면 접지 않는다(지금처럼 오래된 것부터 잘라 냄). AI 가 실패해도 지금처럼 잘라 냄.
- 메뉴별 소식: 7일 안에 대화한 메뉴마다 (요약이 있으면 요약 첫 줄, 없으면 마지막 질문·답 첫 문장) 한 줄.
  전체 대화에 질문하면 이 소식을 같이 보낸다. 규칙으로만 만들고 AI 를 따로 부르지 않는다.
모두 이 PC 의 desk.db 에만. 밖으로 갈 때는 ai.ask 한 곳에서 이름·전화번호를 가린다(여기서도 mask_names 를 먼저).
"""

import re
import threading
import time
from datetime import datetime, timedelta

from . import ai, chatctx, docmeta

FOLD_KEEP = 2             # 접은 뒤에도 그대로 보내는 최근 대화 수
SUM_MAX = 1200            # 저장하는 요약 글자 (보낼 때는 limits 의 summary_chars 만큼)
SUM_LOCAL, SUM_CLI = 500, 1200
NEWS_LOCAL, NEWS_CLI = 1200, 3000
NEWS_DAYS = 7
NEWS_MAX = 8              # 소식에 넣는 메뉴 수
FOLD_INPUT = {"local": 5000, "cli": 12000}   # 요약하려고 AI 에 보내는 글자
RETRY_AFTER = 600         # 요약이 실패하면 이 초만큼은 다시 부르지 않음
ELIGIBLE = "kind != 'act' AND (kind != 'ai' OR screen = 1)"   # 업무자료 AI 앞 대화로 이어 붙는 줄 (aidock.js 와 같음)

SUM_SYSTEM = ("너는 한국 중·고등학교 교사의 업무 비서다. 앞에서 나눈 대화를, 다음 질문에 이어 쓸 수 있게 짧게 줄인다. "
              "○○ 나 [학생N] 처럼 가린 이름은 그대로 둔다.")
SUM_RULES = ("아래 [이전 요약]과 [대화]를 합쳐 5줄 안으로 줄여라. 정한 것, 남은 일과 날짜, 사람·자료 이름만 적는다. "
             "줄마다 '- ' 로 시작하고, 인사·설명·제목 없이.")

_LOCK = threading.Lock()
_RUNNING = set()
_FAILED = {}


def ensure(db):
    db.execute("CREATE TABLE IF NOT EXISTS chat_sum (conv TEXT PRIMARY KEY, menu TEXT NOT NULL DEFAULT '', "
               "doc_key TEXT NOT NULL DEFAULT '', upto_id INTEGER NOT NULL DEFAULT 0, folded INTEGER NOT NULL DEFAULT 0, "
               "text TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL)")


def _now(now=None):
    return (now or datetime.now()).strftime("%Y-%m-%d %H:%M:%S")


def get(db, conv):
    if not conv:
        return None
    ensure(db)
    r = db.one("SELECT * FROM chat_sum WHERE conv = ?", (conv,))
    return dict(r) if r and (r.get("text") or "").strip() else None


def brief(row):
    """화면용: {folded, text, at}."""
    return {"folded": row["folded"], "text": row["text"], "at": row["updated_at"][:16]} if row else None


def delete(db, conv):
    ensure(db)
    db.execute("DELETE FROM chat_sum WHERE conv = ?", (conv,))


def tidy(db):
    """지운 대화의 요약도 지움 (sidechat.clear_log·prune 뒤)."""
    ensure(db)
    db.execute("DELETE FROM chat_sum WHERE conv NOT IN (SELECT DISTINCT conv FROM chat_log)")


def _rows_after(db, conv, upto_id=0):
    return db.query(f"SELECT id, q, a, menu, doc_key FROM chat_log WHERE conv = ? AND id > ? AND {ELIGIBLE} ORDER BY id",
                    (conv, upto_id))


def history_after(db, conv, history):
    """요약이 있으면 (요약 줄, 요약 뒤 대화만 남긴 앞 대화). 화면이 보낸 앞 대화는 이 대화의 끝부분이라
    요약 뒤에 저장된 대화 수만큼만 뒤에서 남긴다. 요약이 없으면 (None, history)."""
    s = get(db, conv)
    if not s:
        return None, list(history or [])
    n = db.one(f"SELECT COUNT(*) AS n FROM chat_log WHERE conv = ? AND id > ? AND {ELIGIBLE}", (conv, s["upto_id"]))["n"]
    hist = list(history or [])
    return s, (hist[-n:] if n else [])


def overflowing(history, lim, budget):
    """지금 앞 대화가 예산·대화 수를 넘쳐 일부를 못 보내는지."""
    kept, total = chatctx.kept_turns(history, lim["turns"], lim["turn_chars"], budget)
    return total > FOLD_KEEP and kept < total


def _fold_text(prev, rows, limit):
    """요약할 글: 이전 요약 + 대화(오래된 것부터). 넘치면 오래된 답은 첫 문장만, 그래도 넘치면 앞을 자름."""
    def turn(r, short):
        q = chatctx._clip(r.get("q"), 160 if short else 400)
        a = chatctx._first_sentence(r.get("a"), 200) if short else chatctx._clip(r.get("a"), 1000)
        return "\n".join(x for x in (f"교사: {q}" if q else "", f"비서: {a}" if a else "") if x)
    body = [turn(r, False) for r in rows]
    if sum(len(b) for b in body) > limit:
        body = [turn(r, i < len(rows) - 2) for i, r in enumerate(rows)]
    text = "\n".join(body)
    if len(text) > limit:
        text = "…" + text[-limit:]
    head = f"[이전 요약]\n{prev}\n\n" if prev else ""
    return f"{SUM_RULES}\n\n{head}[대화]\n{text}"


def clean(text):
    lines = []
    for ln in (text or "").replace("\r", "").splitlines():
        t = ln.strip().strip("`").strip()
        if not t or re.match(r"^(요약|정리)\s*[:：]?\s*$", t) or t.startswith("[") and t.endswith("]"):
            continue
        t = re.sub(r"^(?:[-*•·]|\d+[.)])\s*", "", t)
        if t:
            lines.append(f"- {t}")
    return chatctx._clip("\n".join(lines[:6]), SUM_MAX)


def fold(db, config, conv, names=(), now=None, timeout=None):
    """앞 대화 접기 (업무자료 AI 한 번). 접을 것이 없거나 AI 답이 비면 None."""
    ensure(db)
    prev = get(db, conv) or {}
    rows = _rows_after(db, conv, prev.get("upto_id", 0))
    if len(rows) <= FOLD_KEEP:
        return None
    part = rows[:-FOLD_KEEP]
    limit = FOLD_INPUT["local" if ai.work_provider(config) == "local" else "cli"]
    prompt = ai.mask_names(_fold_text(prev.get("text", ""), part, limit), names)
    kw = {"timeout": timeout} if timeout else {}
    out = ai.ask(config["ai_base"], ai.pick_model(config), prompt, system=SUM_SYSTEM, max_tokens=500, db=db, **kw)
    text = clean(ai.unmask_names(out, names))
    if not text or docmeta.strip_note(out)[1]:   # 반만 쓴 요약으로 앞 대화를 덮지 않음 (12-28)
        return None
    last = part[-1]
    db.execute("INSERT INTO chat_sum(conv, menu, doc_key, upto_id, folded, text, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?) "
               "ON CONFLICT(conv) DO UPDATE SET menu = excluded.menu, doc_key = excluded.doc_key, upto_id = excluded.upto_id, "
               "folded = excluded.folded, text = excluded.text, updated_at = excluded.updated_at",
               (conv, last.get("menu") or "", last.get("doc_key") or "", last["id"], prev.get("folded", 0) + len(part), text, _now(now)))
    return get(db, conv)


def _start(fn):
    threading.Thread(target=fn, name="chat-fold", daemon=True).start()


def fold_later(db, config, conv, names=()):
    """답을 보여 준 뒤 뒤에서 접기. 이미 접는 중이거나 조금 전에 실패했으면 부르지 않음 → 시작했는지."""
    if not conv:
        return False
    with _LOCK:
        if conv in _RUNNING or time.time() - _FAILED.get(conv, 0) < RETRY_AFTER:
            return False
        _RUNNING.add(conv)

    def run():
        ok = False
        try:
            ok = fold(db, config, conv, names) is not None
        except Exception:   # AI 가 꺼졌거나 느려도 채팅은 그대로 (다음엔 지금처럼 잘라 냄)
            ok = False
        finally:
            with _LOCK:
                _RUNNING.discard(conv)
                if ok:
                    _FAILED.pop(conv, None)
                else:
                    _FAILED[conv] = time.time()
    _start(run)
    return True


def menu_summaries(db, menus):
    """메뉴마다 가장 최근 대화의 요약 {menu: 글} (다른 메뉴 대화를 참고할 때 요약 먼저)."""
    out = {}
    if not menus:
        return out
    ensure(db)
    for m in menus:
        r = db.one("SELECT s.text FROM chat_sum s WHERE s.menu = ? AND s.doc_key = '' AND s.text != '' "
                   "ORDER BY s.updated_at DESC LIMIT 1", (m,))
        if r:
            out[m] = r["text"]
    return out


def news(db, days=NEWS_DAYS, now=None, limit=NEWS_MAX):
    """메뉴별 소식: 최근 대화한 메뉴(전체 대화·문서 대화 빼고)마다 한 줄. 새것부터."""
    ensure(db)
    since = _now((now or datetime.now()) - timedelta(days=days))
    rows = db.query("SELECT menu, MAX(id) AS last, COUNT(*) AS n FROM chat_log WHERE doc_key = '' AND menu != '' "
                    f"AND {ELIGIBLE} AND at >= ? GROUP BY menu ORDER BY last DESC LIMIT ?", (since, limit))
    items = []
    for r in rows:
        last = db.one("SELECT conv, at, q, a FROM chat_log WHERE id = ?", (r["last"],))
        s = get(db, last["conv"])
        first = s["text"].splitlines()[0].lstrip("- ").strip() if s else ""
        recent = chatctx._clip(re.sub(r"\s+", " ", last.get("q") or ""), 60)
        answer = chatctx._first_sentence(last.get("a"), 90)
        items.append({"menu": r["menu"], "label": chatctx.label_of(r["menu"]), "conv": last["conv"], "at": (last["at"] or "")[:16],
                      "n": r["n"], "summary": s["text"] if s else "", "line": chatctx._clip(first, 90) if first else answer,
                      "q": recent, "a": answer})
    return items


def news_context(db, budget, now=None):
    """전체 대화 질문에 붙일 메뉴별 소식 글 → (글, 넣은 메뉴 수)."""
    if budget < 150:
        return "", 0
    blocks, used = [], 0
    for it in news(db, now=now):
        head = f"({it['label']} 대화 · {it['at'][5:]})"
        body = [f"요약: {chatctx._clip(it['summary'].replace(chr(10), ' '), 300)}"] if it["summary"] else []
        body += [x for x in (f"최근 질문: {it['q']}" if it["q"] else "", f"최근 답: {it['a']}" if it["a"] else "") if x]
        block = "\n".join([head] + body)
        if used + len(block) > budget:
            if budget - used < 120:
                break
            block = chatctx._clip(block, budget - used)
        blocks.append(block)
        used += len(block) + 1
    return "\n".join(blocks), len(blocks)


def refs(memory, n_mem, summary, cross, used, news, n_news, relay="", n_relay=0):
    """답 아래 '참고' 칩·팝업 (0.6.154): 이번에 AI 에 같이 보낸 기억·앞 대화 요약·다른 메뉴 대화·메뉴별 소식 (이 PC 화면용)."""
    out = []
    if memory:
        out.append({"kind": "memory", "label": f"기억 {n_mem}", "text": memory})
    if summary:
        out.append({"kind": "summary", "label": "앞 대화 요약", "text": summary["text"]})
    if relay:   # 0.6.156 다른 메뉴에서 넘겨받은 것 (chatrelay)
        out.append({"kind": "relay", "label": f"넘겨받은 것 {n_relay}", "text": relay})
    if cross:
        names = ", ".join(f"{u['label']} 대화 {u['n']}" if u["n"] else f"{u['label']} 요약" for u in used)
        out.append({"kind": "cross", "label": names or "다른 메뉴 대화", "text": cross})
    if news:
        out.append({"kind": "news", "label": f"메뉴별 소식 {n_news}", "text": news})
    return out
