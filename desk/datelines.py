"""긴 글의 앞부분만 AI 에 보낼 때, 잘린 뒤쪽의 날짜와 그 둘레 글을 짧게 함께 보내기 (12-28 진짜 AI 시험: 긴 쪽지 끝의 마감을 4번 모두 빠뜨림).

글을 통째로 늘리는 대신 규칙(extract.find_dates)으로 찾은 안 지난 날짜 둘레만 붙인다. 주간 요약(ai.build_prompt)과 AI 채팅(chatinbox)이 같이 씀.
관련 공문·시행 날짜와 답장에 인용된 예전 글의 날짜는 붙이지 않는다.
"""

import re
from datetime import date

from . import extract

BEFORE, AFTER = 70, 70     # 날짜 앞뒤로 남길 글자 수 (줄이 길 때)
TAIL_NOTE = "(뒤는 줄임. 줄인 글에서 날짜·관련 있는 곳만 뽑음)"


def _flat(s):
    return re.sub(r"\s+", " ", s or "").strip()


def ref_of(received_at):
    try:
        return date.fromisoformat((received_at or "")[:10])
    except ValueError:
        return date.today()


def spots(text, ref, today):
    """글 속 안 지난 날짜 [(글 자리 시작, 끝, 마지막 날)]. 날짜가 여럿인 줄도 하나씩."""
    out, at = [], 0
    for line in text.splitlines(keepends=True):
        if not extract.is_cool_head(line):
            for start, end, d, end_d in extract.find_dates(line, ref):
                if (end_d or d) >= today and not extract.is_document_date(line, start, end):
                    out.append((at + start, at + end, end_d or d))
        at += len(line)
    return out


def _window(text, start, end, prev=True):
    """날짜 둘레 글의 자리. 짧은 줄은 줄 전체, 이름표뿐인 줄('기한: 1/7')이면 바로 앞 줄까지."""
    a, b = text.rfind("\n", 0, start) + 1, text.find("\n", end)
    b = len(text) if b < 0 else b
    if prev and a and len(_flat(text[a:b])) < 30:
        a = text.rfind("\n", 0, len(text[:a].rstrip())) + 1
    return max(a, start - BEFORE), min(b, end + AFTER)


def _word_spots(text, cut, words, most=3):
    """cut 뒤에서 질문 낱말이 많이(드문 낱말일수록 크게) 든 줄의 자리. 글 곳곳에 나오는 흔한 낱말만 든 줄은 뺌."""
    seen, rows, at = {}, [], 0
    for line in text.splitlines(keepends=True):
        if words and at + len(line) > cut:
            got = [w for w in words if w in line]
            for w in got:
                seen[w] = seen.get(w, 0) + 1
            if got:
                rows.append((at, line, got))
        at += len(line)
    scored = []
    for at, line, got in rows:
        rare = min(got, key=lambda w: seen[w])
        if seen[rare] <= 5:
            i = line.find(rare)
            scored.append((sum(1 / seen[w] for w in got), at + i, at + i + len(rare)))
    return [(s, e) for _, s, e in sorted(scored, key=lambda x: (-x[0], x[1]))[:most]]


def tail(body, cut, received_at, today=None, limit=300, words=()):
    """body[cut:] 에서 안 지난 날짜 둘레(가까운 날 먼저)와 words 가 든 곳을 limit 자까지 → 글 순서대로 이은 한 줄."""
    ref = ref_of(received_at)
    today = today or ref
    own = extract.split_reply(body)[0]
    text = own if own.strip() else body
    if len(text) <= cut:
        return ""
    found = [s for s in spots(text, ref, today) if s[1] > cut]
    order = [_window(text, s, e) for s, e, _d in sorted(found, key=lambda x: x[2])]
    order = [_window(text, s, e, prev=False) for s, e in _word_spots(text, cut, words)] + order
    kept, used = [], 0
    for a, b in order:
        a = max(a, cut - BEFORE)
        if any(a >= x and b <= y for x, y in kept):
            continue
        if used + (b - a) > limit:
            continue
        near = [k for k in kept if a <= k[1] and b >= k[0]]     # 겹치면 하나로
        for k in near:
            a, b = min(a, k[0]), max(b, k[1])
            used -= k[1] - k[0]
            kept.remove(k)
        kept.append((a, b))
        used += b - a
    return " … ".join(_flat(text[a:b]) for a, b in sorted(kept))


def clip(body, size, received_at, today=None, extra=300, words=(), flat=True):
    """앞 size 자 + 잘렸으면 뒤쪽 날짜 둘레. flat 이면 줄바꿈을 빈칸으로."""
    body = (body or "").strip()
    if len(_flat(body) if flat else body) <= size:
        return _flat(body) if flat else body
    # 빈칸을 줄인 글이 size 자가 되는 자리까지가 앞부분
    cut = size
    if flat:
        head, cut, n = _flat(body)[:size], 0, 0
        for m in re.finditer(r"(\S+)\s*", body):
            n += len(m.group(1)) + 1
            if n > size:
                break
            cut = m.end()
    else:
        head = body[:size]
    more = tail(body, cut, received_at, today, extra, words)
    return head + (f"… {TAIL_NOTE} {more}" if more else "…")
