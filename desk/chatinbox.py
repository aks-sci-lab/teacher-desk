"""AI 채팅: 받은 쪽지·공문 중 질문과 관계있는 것 (2026-12-09 가상 교사 점검, 선생님 "채팅창의 ai 성능도 검증해").

점검에서 '기말고사 감독 바꾸기 신청 언제까지야?' 처럼 받은 쪽지에 답이 있는 질문을 오른쪽 AI 채팅에 물으면
AI 에게 쪽지가 하나도 가지 않아 '모른다' 로 답했음 (업무 폴더 파일만 찾아 붙였음).
→ 질문 낱말이 많이 맞는 받은 자료(쿨메신저 쪽지·업무포털 공문·직접 넣은 자료) 몇 개의 본문 앞부분을 같이 보냄.
  텔레그램·찾기 창 'AI 로 찾기'(assist.gather)와 같은 낱말 고르기. 학생 이름은 sidechat.ask 가 프롬프트 전체를 가림.
"""

import re

from . import assist, queries

LIMIT = 3              # 붙이는 받은 자료 수
CHARS_LOCAL = 1500     # 받은 자료 글 전체 (LM Studio 기준)
CHARS_CLI = 3600
PER_ITEM = 0.5         # 한 자료가 전체의 이만큼까지
SOURCES = ("cool", "edufine", "paste")
SRC_NAME = {"cool": "쿨메신저 쪽지", "edufine": "업무포털 공문", "paste": "직접 넣은 자료"}


def pick(db, question, limit=LIMIT):
    """질문 낱말이 많이 맞는 받은 자료 [{id, source, title, body, received_at}] (맞는 낱말 많은 순, 같으면 최근)."""
    words = assist.keywords(question)
    if not words:
        return []
    scored = {}
    marks = ",".join("?" * len(SOURCES))
    for w in words:
        where, args = queries._terms_where(["title", "body", "summary", "doc_numbers", "category"], [w])
        for r in db.query(f"SELECT id FROM items WHERE {where} AND status != 'archived' AND source IN ({marks}) "
                          "ORDER BY received_at DESC LIMIT 40", (*args, *SOURCES)):
            scored[r["id"]] = scored.get(r["id"], 0) + 1
    if not scored:
        return []
    best = max(scored.values())
    # 맨 위보다 둘 이상 덜 맞는 자료는 뺌. 낱말 셋 이상 질문에서 낱말 하나씩만 겹치면 우연일 때가 많아 맨 위 하나만
    if len(words) >= 3 and best == 1:
        limit = 1
    ids = [i for i in sorted(scored, key=lambda i: (-scored[i], -i)) if scored[i] >= max(1, best - 1)][:limit]
    out = []
    for i in ids:
        it = db.one("SELECT id, source, title, body, received_at FROM items WHERE id = ?", (i,))
        if it:
            out.append(dict(it))
    return out


def context(items, budget=CHARS_LOCAL):
    """AI 에게 줄 글. 자료마다 '[받은 자료 N] 어디 · 날짜 · 제목' + 본문 앞부분."""
    parts, total = [], 0
    each = max(300, int(budget * PER_ITEM))
    for n, it in enumerate(items, 1):
        body = re.sub(r"\n{2,}", "\n", (it.get("body") or "").strip())
        room = min(each, budget - total)
        if room < 120:
            break
        head = f"[받은 자료 {n}] {SRC_NAME.get(it['source'], it['source'])} · {(it.get('received_at') or '')[:10]} · {it['title']}"
        chunk = head + "\n" + (body[:room - len(head)] + ("…" if len(body) > room - len(head) else ""))
        parts.append(chunk)
        total += len(chunk)
    return "\n\n".join(parts)


def _key(s):
    return re.sub(r"[\s\[\]()<>「」『』\"'·,.:]", "", s or "")


def cited(answer, items):
    """답에 제목이 나온 받은 자료만 [{id, title, source}] (화면에 '답에 쓴 받은 자료' 로 보여 줌)."""
    a = _key(answer)
    out = []
    for it in items:
        k = _key(it["title"])
        if k and (k in a or (len(k) > 12 and k[:12] in a)):
            out.append({"id": it["id"], "title": it["title"], "source": it["source"]})
    return out
