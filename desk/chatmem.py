"""AI 채팅창 '기억' (0.6.147, 선생님 2026-12-05 "클로드가 프로젝트에서 스레드끼리 적절히 컨텍스트 분리하고 공유하는 것처럼
여기 ai도 그렇게", 결정 카드 'AI 가 알아서 저장').

- 모든 메뉴의 AI 대화가 같이 보는 짧은 사실 목록: 사람·부서, 선생님이 정한 방식, 되풀이되는 규칙.
  이 PC 의 desk.db(chat_memo)에만 둔다. 대화처럼 60일에 지우지 않고, 선생님이 지울 때까지 남는다.
- 남기는 길: ① AI 가 답 끝 [기억할 것] 칸에 적으면 저절로 저장(화면은 '🧠 기억했어요 [되돌리기]')
  ② "기억해 줘: …" (AI 없이 규칙, intent) ③ 채팅창 🧠 창에서 직접 쓰기·말풍선 끌어 놓기.
- 질문마다 관계있는 것을 먼저, 글자 예산 안에서 골라 AI 프롬프트에 붙인다(pick). 보낼 때 이름 가림은 sidechat → ai.ask 그대로.
  일반 질문 길(/api/ai/question)에도 붙고(0.6.161), 붙인 글은 답 아래 '참고' 칩으로 보여 준다. 그 길이 외부로 갈 때는 providers.ask 가 privacy.protect 로 가려 보낸다(12-14).
- 학생 이름이 든 줄은 AI 가 저절로 남기지 않는다(학생 개인 사정이 퍼지지 않게). 선생님이 직접 남기는 것은 그대로.
"""

import re
from datetime import datetime

from . import chatctx

MAX_ITEMS = 200
MAX_TEXT = 200
AUTO_MAX = 2            # 답 하나에서 저절로 남기는 줄 수
BUDGET_LOCAL = 600      # LM Studio 프롬프트에 붙이는 글자 수
BUDGET_CLI = 1500       # CLI·API

GUIDE = (
    "\n[기억할 것] 선생님 말에서 앞으로도 계속 쓸 사실(사람의 부서·역할, 선생님이 정한 방식·규칙, 되풀이되는 일정)을 새로 알게 되거나 "
    "선생님이 '기억해 줘'라고 하면, 답 맨 끝에 아래 모양으로 한 줄씩(최대 2줄, 한 줄 80자 안, '~함' 꼴) 적는다. "
    "이번 한 번만 쓸 일, [기억]에 이미 있는 것, 학생 개인 사정(건강·가정·상담·성적)은 적지 않는다. 없으면 이 칸을 쓰지 않는다.\n"
    "[기억할 것]\n- 한 줄\n[/기억할 것]"
)
_BLOCK = re.compile(r"\[\s*기억할\s*것\s*\]\s*(.*?)\s*(?:\[\s*/\s*기억할\s*것\s*\]|\Z)", re.DOTALL)
_VERB = r"(?:꼭\s*)?(?:기억\s*해|외워)\s*(?:줘요|줘|둬요|둬|두어|두세요|주세요|놔|놓아|요)?"
_REMEMBER_HEAD = re.compile(rf"^\s*(?:(?:이거|이것|이건|다음|아래)\s*(?:을|를|은|는)?\s*)?{_VERB}\s*[:：,]\s*(?P<fact>.+)$", re.DOTALL)
_REMEMBER_TAIL = re.compile(rf"^\s*(?P<fact>.+?)\s*(?P<end>(?:이)?라고|(?:이)?라는\s*(?:것|거)|다고|다는\s*(?:것|거)|는\s*(?:것|거))?\s*(?:을|를|은|는)?\s*{_VERB}\s*[.!~]*\s*$", re.DOTALL)
_FORGET = re.compile(r"^\s*(?P<what>.+?)\s*(?:라는|이라는)?\s*(?:기억|거|것)?\s*(?:은|는|을|를)?\s*"
                     r"(?:잊어\s*(?:버려|줘요|줘|주세요)?|기억에서\s*(?:지워|빼)\s*(?:줘요|줘|주세요)?)\s*[.!~]*\s*$", re.DOTALL)
_VAGUE = re.compile(r"^(?:이거|이것|이건|그거|그것|그건|아까|방금|위|위에|앞|앞에|이\s*내용|그\s*내용|말한\s*거|이\s*대화|방금\s*말한\s*거)\b")


class MemoError(Exception):
    pass


def ensure(db):
    db.execute("CREATE TABLE IF NOT EXISTS chat_memo (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, "
               "menu TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'me', conv TEXT NOT NULL DEFAULT '', "
               "created_at TEXT NOT NULL, updated_at TEXT NOT NULL, used_at TEXT NOT NULL DEFAULT '', uses INTEGER NOT NULL DEFAULT 0)")


def _now(now=None):
    return (now or datetime.now()).strftime("%Y-%m-%d %H:%M:%S")


def clean(text):
    """한 줄로: 앞 목록 기호·따옴표를 떼고 빈칸을 줄이고 MAX_TEXT 자까지. 앞 숫자는 뜻이 있어 그대로 둠('3번 학생은', '12. 5. 협의회')."""
    t = re.sub(r"\s+", " ", text or "").strip() if isinstance(text, str) else ""
    t = re.sub(r"^(?:[*·•]\s*|-\s*(?!\d)|-\s+)+", "", t)   # '-3도' 의 빼기는 둠
    t = t.strip(" \"'“”‘’「」『』")
    return t[:MAX_TEXT].strip()


def _menu(menu):
    return menu if isinstance(menu, str) and re.fullmatch(r"[a-z-]{0,30}", menu) else ""


def _shape(r):
    return {"id": r["id"], "text": r["text"], "menu": r["menu"], "label": chatctx.label_of(r["menu"]),
            "source": r["source"], "at": r["updated_at"]}


def items(db):
    ensure(db)
    return [_shape(r) for r in db.query("SELECT * FROM chat_memo ORDER BY updated_at DESC, id DESC")]


def count(db):
    ensure(db)
    return (db.one("SELECT COUNT(*) AS n FROM chat_memo") or {}).get("n", 0)


def _same(db, text):
    """글이 똑같은 기억(끝 마침표만 다른 것까지). 한두 낱말만 달라도 다른 사실일 수 있어('1반 담임은 …'·'2반 담임은 …') 합치지 않음."""
    key = text.rstrip(" .!~")
    return next((r for r in db.query("SELECT * FROM chat_memo") if r["text"].rstrip(" .!~") == key), None)


def _similar(db, text):
    best, score = None, 0.0
    for r in db.query("SELECT * FROM chat_memo"):
        s, _ = chatctx.overlap(text, r["text"])
        if s > score:
            best, score = r, s
    return best, score


def add(db, text, menu="", source="me", conv="", now=None):
    """기억 한 줄 더하기 → (항목, 이미 있었는지). 똑같은 줄이 있으면 새로 만들지 않고 그 줄의 때만 새것으로."""
    ensure(db)
    t = clean(text)
    if len(t) < 2:
        raise MemoError("기억할 내용을 적어 주세요.")
    src = source if source in ("me", "ai") else "me"
    at = _now(now)
    old = _same(db, t)
    if old:
        src = "me" if src == "me" else old["source"]   # 선생님이 다시 말한 것은 가득 차도 저절로 안 비움
        db.execute("UPDATE chat_memo SET source = ?, updated_at = ? WHERE id = ?", (src, at, old["id"]))
        return _shape({**old, "source": src, "updated_at": at}), True
    if count(db) >= MAX_ITEMS:
        # AI 가 남긴 것 중 가장 오래 안 쓴 것부터 비움. 선생님이 남긴 것만 200개면 막음
        victim = db.one("SELECT id FROM chat_memo WHERE source = 'ai' ORDER BY CASE WHEN used_at = '' THEN updated_at ELSE used_at END, id LIMIT 1")
        if not victim:
            raise MemoError(f"기억이 {MAX_ITEMS}개로 가득 찼어요. 🧠 창에서 필요 없는 것을 지워 주세요.")
        db.execute("DELETE FROM chat_memo WHERE id = ?", (victim["id"],))
    db.execute("INSERT INTO chat_memo(text, menu, source, conv, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?)",
               (t, _menu(menu), src, (conv or "")[:40], at, at))
    row = db.one("SELECT * FROM chat_memo WHERE id = (SELECT MAX(id) FROM chat_memo)")
    return _shape(row), False


def update(db, mid, text, now=None):
    ensure(db)
    t = clean(text)
    if len(t) < 2:
        raise MemoError("기억할 내용을 적어 주세요.")
    row = db.one("SELECT * FROM chat_memo WHERE id = ?", (mid,))
    if not row:
        raise MemoError("그 기억은 이미 지워졌어요.")
    at = _now(now)
    db.execute("UPDATE chat_memo SET text = ?, source = 'me', updated_at = ? WHERE id = ?", (t, at, mid))
    return _shape({**row, "text": t, "source": "me", "updated_at": at})


def delete(db, mid):
    """지운 항목을 돌려줌(화면의 [되돌리기]가 restore 로 다시 넣음). 없으면 None."""
    ensure(db)
    row = db.one("SELECT * FROM chat_memo WHERE id = ?", (mid,))
    if row:
        db.execute("DELETE FROM chat_memo WHERE id = ?", (mid,))
    return _shape(row) if row else None


def restore(db, item, now=None):
    if not isinstance(item, dict):
        raise MemoError("되돌릴 기억이 없습니다.")
    try:   # 적은 날도 예전대로 (AI 가 날짜로 새것을 가림)
        now = datetime.strptime(str(item.get("at")), "%Y-%m-%d %H:%M:%S")
    except ValueError:
        pass
    return add(db, item.get("text"), item.get("menu") or "", item.get("source") or "me", now=now)[0]


def _day(at, now=None):
    """'(12/5 적음)' — 서로 어긋나는 기억이 있으면 AI 가 새것을 고르게. 다른 해면 연도까지."""
    y, m, d = at[:4], at[5:7].lstrip("0"), at[8:10].lstrip("0")
    return f"({'' if y == _now(now)[:4] else y + '/'}{m}/{d} 적음)"


def pick(db, question, menu="", budget=BUDGET_LOCAL, now=None):
    """질문과 관계있는 기억 → (프롬프트에 붙일 글, 관계있는 항목 id). 지금 메뉴에서 생긴 것·낱말이 겹치는 것 먼저,
    남는 자리는 최근 것. 관계있는 것만 '썼음'으로 적어 둠(가득 찼을 때 오래 안 쓴 AI 기억부터 비우려고)."""
    ensure(db)
    rows = db.query("SELECT * FROM chat_memo ORDER BY updated_at DESC, id DESC")
    if not rows or budget < 40:
        return "", []
    scored = []
    for i, r in enumerate(rows):
        s, hits = chatctx.overlap(question or "", r["text"])
        rel = hits >= 2 or s >= 0.3 or (menu and r["menu"] == menu)
        scored.append((s + (0.25 if menu and r["menu"] == menu else 0) + (0.05 if r["source"] == "me" else 0), -i, rel, r))
    scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
    lines, used, rel_ids = [], 0, []
    for _, _, rel, r in scored:
        line = f"- {r['text']} {_day(r['updated_at'], now)}"
        if used + len(line) + 1 > budget:
            continue
        lines.append(line)
        used += len(line) + 1
        if rel:
            rel_ids.append(r["id"])
    if rel_ids:
        at = _now(now)
        db.execute(f"UPDATE chat_memo SET used_at = ?, uses = uses + 1 WHERE id IN ({','.join('?' * len(rel_ids))})", (at, *rel_ids))
    return "\n".join(lines), rel_ids


# 어느 문서에나 있는 말. 이것만 겹친 기억은 그 문서와 관계있다고 보지 않음
_DOC_WORDS = re.compile(r"학년도|학년|학기|계획서?|보고서?|안내문?|문서|양식|작성|운영|내용|자료|관련|제출|기안문?|공문|초안|결과|요약|선생님|학교")


def related(db, about, names=(), budget=BUDGET_LOCAL, now=None):
    """문서 쓰기에 붙일 기억 줄들: 그 일과 낱말이 겹치는 것만. pick 과 달리 남는 자리를 최근 기억으로 채우지 않고(없으면 빈 목록),
    학생 이름이 든 기억은 뺌. '썼음' 표시도 안 함(대화에 쓴 것이 아님)."""
    ensure(db)
    q, found = _DOC_WORDS.sub(" ", about or ""), []
    for i, r in enumerate(db.query("SELECT * FROM chat_memo ORDER BY updated_at DESC, id DESC")):
        s, hits = chatctx.overlap(q, _DOC_WORDS.sub(" ", r["text"]))
        if (hits >= 2 or s >= 0.5) and not any(n and n in r["text"] for n in names):
            found.append((-hits, i, f"- {r['text']} {_day(r['updated_at'], now)}"))
    out = []
    for _, _, line in sorted(found):
        if len(line) + 1 <= budget:
            out.append(line)
            budget -= len(line) + 1
    return out


def split_answer(text):
    """AI 답 → (보여 줄 답, 기억할 줄들). [기억할 것] 칸은 답에서 뺀다."""
    raw = text or ""
    m = _BLOCK.search(raw)
    if not m:
        return raw, []
    facts = []
    for ln in m.group(1).splitlines():
        t = clean(re.sub(r"^\s*\d{1,2}[.)]\s+(?!\d{1,2}(?:[.)]|일))", "", ln))   # '1. …' 번호 목록의 번호만 (날짜 '12. 5.' 는 둠)
        if len(t) >= 4 and not re.fullmatch(r"(?:없음|없다|해당\s*없음|한 줄)\.?", t):
            facts.append(t[:120])
    shown = (raw[:m.start()] + raw[m.end():]).strip()
    return shown or raw[:m.start()].strip(), facts[:AUTO_MAX]


def save_auto(db, facts, menu="", conv="", names=(), now=None):
    """AI 가 적은 기억 줄 저장 → 새로 남긴 것 [{id, text, …}]. 학생 이름이 든 줄은 남기지 않고, 이미 있던 것은 알리지 않음
    (알림의 [되돌리기] 가 전부터 있던 기억을 지우지 않게)."""
    out = []
    for f in facts or []:
        if any(n and n in f for n in names):
            continue
        try:
            item, merged = add(db, f, menu, "ai", conv, now=now)
        except MemoError:
            continue
        if not merged:
            out.append(item)
    return out


def intent(question):
    """'기억해 줘: …' → ('remember', 글), '… 잊어 줘' → ('forget', 찾을 말), 아니면 None.
    '아까 말한 거 기억해 줘' 처럼 무엇인지 모르면 None (AI 가 앞 대화를 보고 [기억할 것] 으로 남김)."""
    q = (question or "").strip()
    if not q or len(q) > 400:
        return None
    m = _REMEMBER_HEAD.match(q) or _REMEMBER_TAIL.match(q)
    if m:
        fact = clean(m.group("fact"))
        end = re.sub(r"\s+", "", (m.groupdict().get("end") or ""))
        if not end and re.search(r"(?:기억\s*해|외워)요?[.!~\s]*$", q):
            return None             # '회의실은 3층이라고 기억해' 는 듣고(12-28 점검 A13), '나 그 일 기억해' 는 시키는 말이 아님
        if end.startswith("다"):
            fact += "다"            # '올린다고 기억해 줘' → '올린다'
        elif end == "라고" and fact.endswith("달"):
            fact += "라"            # '존댓말로 써 달라고 기억해 줘' → '… 써 달라' (12-28 점검 A25: '써 달' 로 잘렸음)
        elif end.startswith("는"):
            fact += "는 것" if not fact.endswith(("다", "함")) else ""
        if len(fact) < 4 or (_VAGUE.match(fact) and len(fact) < 16) or fact.endswith("?"):
            return None
        return "remember", fact
    m = _FORGET.match(q)
    if m:
        what = clean(m.group("what"))
        return ("forget", what) if len(what) >= 2 else None
    return None


def find(db, words):
    """잊을 기억 찾기: 낱말이 가장 많이 겹치는 것(절반 넘게)."""
    ensure(db)
    best, score = _similar(db, words)
    if best is None:
        return None
    _, hits = chatctx.overlap(words, best["text"])
    return _shape(best) if score >= 0.5 and hits >= 1 else None
