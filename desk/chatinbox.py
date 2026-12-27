"""AI 채팅: 받은 쪽지·공문 중 질문과 관계있는 것 (2026-12-09 가상 교사 점검, 선생님 "채팅창의 ai 성능도 검증해").

점검에서 '기말고사 감독 바꾸기 신청 언제까지야?' 처럼 받은 쪽지에 답이 있는 질문을 오른쪽 AI 채팅에 물으면
AI 에게 쪽지가 하나도 가지 않아 '모른다' 로 답했음 (업무 폴더 파일만 찾아 붙였음).
→ 질문 낱말이 많이 맞는 받은 자료(쿨메신저 쪽지·업무포털 공문·직접 넣은 자료) 몇 개의 본문 앞부분을 같이 보냄.
  텔레그램·찾기 창 'AI 로 찾기'(assist.gather)와 같은 낱말 고르기. 학생 이름은 sidechat.ask 가 프롬프트 전체를 가림.
"""

import re

from . import assist, datecancel, datelines, datemoved, queries

LIMIT = 3              # 붙이는 받은 자료 수
CHARS_LOCAL = 1500     # 받은 자료 글 전체 (LM Studio 기준)
CHARS_CLI = 3600
TAIL_PART = 0.35       # 긴 자료는 이만큼을 잘린 뒤쪽의 날짜·질문 낱말 둘레에 씀 (12-28)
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


def context(items, budget=CHARS_LOCAL, question="", today=None, notes=None):
    """AI 에게 줄 글. 자료마다 '[받은 자료 N] 어디 · 날짜 · 제목' + 본문 앞부분(길면 뒤쪽의 날짜·질문 낱말 둘레도).
    notes: 자료 번호마다 덧붙일 말 (datecancel.notes — 뒤에 온 쪽지에서 취소된 날)."""
    parts, total = [], 0
    each = max(300, int(budget * PER_ITEM))
    words = assist.keywords(question)
    for n, it in enumerate(items, 1):
        body = re.sub(r"\n{2,}", "\n", (it.get("body") or "").strip())
        room = min(each, budget - total)
        if room < 120:
            break
        head = f"[받은 자료 {n}] {SRC_NAME.get(it['source'], it['source'])} · {(it.get('received_at') or '')[:10]} · {it['title']}"
        head = "\n".join([head, *(notes or {}).get(it.get("id"), [])])
        size = max(0, room - len(head))
        if len(body) > size:
            extra = int(size * TAIL_PART)
            body = datelines.clip(body, size - extra, it.get("received_at"), today, extra, words, flat=False)
        chunk = head + "\n" + body
        parts.append(chunk)
        total += len(chunk)
    return "\n\n".join(parts)


def gone_notes(db, items, today=None):
    """붙이는 자료 가운데 뒤에 온 쪽지에서 취소·미루거나 바꾼 날이 있는 것."""
    if not items:
        return {}
    out = datecancel.notes(items, datecancel.cancelled(db, today))
    for i, more in datemoved.notes(items, datemoved.found(db, today)).items():
        out[i] = out.get(i, []) + more
    return out


def _key(s):
    return re.sub(r"[\s\[\]()<>「」『』\"'·,.:]", "", s or "")


P_NUMBER = re.compile(r"\[?받은\s*자료\s*((?:\d+\s*[,·]\s*)*\d+)\]?")


def cited(answer, items):
    """답에 번호('[받은 자료 2]')나 제목이 나온 받은 자료만 [{id, title, source}] (화면에 '답에 쓴 받은 자료' 로 보여 줌).
    AI 가 제목을 줄이거나 다르게 적는 일이 잦아 번호를 먼저 봄 (12-28)."""
    a = _key(answer)
    nums = {int(x) for m in P_NUMBER.finditer(answer or "") for x in re.findall(r"\d+", m.group(1))}
    out = []
    for n, it in enumerate(items, 1):
        k = _key(it["title"])
        if n in nums or (k and (k in a or (len(k) > 12 and k[:12] in a))):
            out.append({"id": it["id"], "title": it["title"], "source": it["source"]})
    return out


def tidy(answer, items):
    """답 속 '[받은 자료 2]' 번호는 선생님께 뜻이 없음: '참고:' 줄과 글 가운데서는 제목으로 바꾸고, 줄 끝에 붙은 것은 뺌 (단추는 cited 가 만듦)."""
    def name(m, line, ref):
        titles = [items[int(x) - 1]["title"] for x in re.findall(r"\d+", m.group(1)) if 0 < int(x) <= len(items)]
        if not titles:
            return m.group(0)
        after = _key(line[m.end():m.end() + 40])
        if ref and len(titles) == 1 and after[:4] and after[:4] in _key(titles[0]):
            return " "
        if not ref and not re.match(r"[가-힣]", line[m.end():m.end() + 1]):
            return " " if line[m.end():m.end() + 1].strip() == "" else ""
        return " " + ", ".join(f"'{t[:24]}{'…' if len(t) > 24 else ''}'" for t in titles)
    if not items:
        return answer
    pat, out = re.compile(r"[ \t]*\[받은\s*자료\s*((?:\d+\s*[,·]\s*)*\d+)\]"), []
    for line in (answer or "").split("\n"):
        ref = bool(re.match(r"\W*참고\s*[:：]", line))
        new = pat.sub(lambda m: name(m, line, ref), line)
        out.append(line if new == line else re.sub(r"(?<=\S) {2,}", " ", new).rstrip().removeprefix("" if line[:1] == " " else " "))
    return "\n".join(out)
