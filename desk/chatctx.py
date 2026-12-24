"""AI 채팅창 메뉴별 대화와 보내는 양 조절 (0.6.142, 선생님 2026-12-04
"다른 메뉴 대화를 불러올때는 맥락에 따라서 불러 오도록 하고 컨텍스트 양을 적절히 제어하는 로직도 만들어").

- 대화는 메뉴(브리핑·메신저·평가…)마다 따로 저장(chat_log.menu). menu '' 는 '전체 대화'(0.6.154 전 이름 '일반 대화', 예전 대화도 여기).
- 다른 메뉴 대화는 단추 없이, 지금 질문과 관계있을 때만 몇 줄 골라 붙임(cross_context):
  · 질문에 메뉴 이름·낱말이 나오면("메신저에서 본 쪽지") 그 메뉴의 최근 대화에서
  · "아까·전에·방금" 처럼 앞 일을 가리키면 최근 이틀 대화 중 낱말이 겹치는 것
  · 그 밖에는 낱말이 아주 많이 겹치는 것만 (엉뚱한 대화가 끼어들지 않게)
- 앞 대화는 글자 예산 안에서: 최근 두 번은 넉넉히, 그 앞은 첫 문장만, 넘치면 오래된 것부터 빼고 몇 번 뺐는지 적음.
- 화면 글·첨부가 이미 길면 앞 대화·다른 메뉴 몫을 반으로 줄임(budgets).
여기는 모두 규칙으로, 이 PC 안에서만 계산. 넘친 앞 대화를 AI 로 요약해 접는 것은 0.6.154 chatsum.py(넘칠 때만).
"""

import re
from datetime import datetime, timedelta

# 메뉴 id(web/js/views 의 registerView id) → (이름, 질문에 나오면 그 메뉴를 가리키는 낱말)
MENUS = {
    "today": ("브리핑", ("브리핑", "오늘 할 일", "할 일 목록")),
    "inbox": ("수신함", ("수신함", "공문", "받은 자료", "에듀파인")),
    "messenger": ("메신저", ("메신저", "쿨메신저", "쪽지", "답장")),
    "calendar": ("달력", ("달력", "학사일정", "일정")),
    "timetable": ("시간표", ("시간표", "교시", "빈 시간", "협의회")),
    "attendance": ("출결", ("출결", "출석", "결석", "조퇴", "외출", "지각")),
    "classroom": ("학급", ("학급", "좌석", "모둠", "상담", "청소")),
    "lessons": ("수업", ("진도", "차시", "수업 자료", "전자칠판")),
    "documents": ("문서 작성", ("문서 작성", "초안", "기안")),
    "files": ("파일 탐색기", ("파일 탐색기", "업무 폴더")),
    "exam": ("평가", ("평가", "수행평가", "채점", "출제", "세특")),
    "curriculum": ("교육과정", ("교육과정", "편성")),
    "neis-fill": ("나이스 입력", ("나이스",)),
}
GENERAL_LABEL = "전체 대화"
RECALL = re.compile(r"아까|방금|좀\s*전|전에|앞에서|앞서|그때|지난번|거기서|저번|어제")
STOP_BIGRAMS = {"해줘", "해주", "주세", "세요", "알려", "려줘", "뭐야", "어떻", "떻게", "있어", "하는", "에서", "으로",
                "니다", "습니", "합니", "그거", "이거", "저거", "거기", "아까", "방금", "전에", "대화", "내용", "말한",
                "했던", "봤던", "정리", "요약", "부분", "관련", "그리", "그럼", "좀더", "있는", "없는", "하고", "해서"}
TOKEN = re.compile(r"[가-힣A-Za-z0-9]+")

CROSS_MAX_TURNS = 4        # 다른 메뉴에서 가져오는 대화 수 (질문·답 한 쌍 = 1)
CROSS_SCAN = 240           # 살펴보는 최근 줄 수
NAMED_DAYS = 7             # 메뉴 이름을 말했을 때 살펴보는 기간
RECALL_DAYS = 2            # "아까·전에" 일 때
LOOSE_DAYS = 2             # 아무 신호가 없을 때
RECALL_MIN = 0.25          # 겹침 점수 (질문 낱말 조각 중 겹친 비율)
LOOSE_MIN = 0.5
LOOSE_HITS = 4             # 신호가 없으면 겹친 조각이 이만큼은 돼야


def label_of(menu):
    if not menu:
        return GENERAL_LABEL
    return MENUS.get(menu, (menu,))[0]


def _bigrams(text):
    out = set()
    for tok in TOKEN.findall((text or "").lower()):
        if len(tok) == 1:
            continue
        for i in range(len(tok) - 1):
            bg = tok[i:i + 2]
            if bg not in STOP_BIGRAMS:
                out.add(bg)
    return out


def overlap(question, text):
    """(점수 0~1, 겹친 조각 수): 질문의 두 글자 조각 중 대화에도 나온 비율."""
    qb = _bigrams(question)
    if not qb:
        return 0.0, 0
    hits = len(qb & _bigrams(text))
    return hits / len(qb), hits


def named_menus(question, current=""):
    """질문이 가리키는 다른 메뉴들 (지금 메뉴는 뺌)."""
    q = question or ""
    found = []
    for mid, (label, words) in MENUS.items():
        if mid == current:
            continue
        if any(w in q for w in words):
            found.append(mid)
    if re.search(r"(?:일반|전체)\s*대화", q) and current:
        found.append("")
    return found


def _clip(text, limit):
    text = (text or "").strip()
    return text if len(text) <= limit else text[:limit] + "…"


def _first_sentence(text, limit):
    text = re.sub(r"\s+", " ", (text or "").strip())
    m = re.search(r"^(.+?[.!?。]|.+?(?:다|요|함|음|임)\.?)(?:\s|$)", text)
    head = m.group(1) if m and len(m.group(1)) >= 8 else text
    return _clip(head, limit)


def budgets(lim, screen_len=0, attached_len=0):
    """앞 대화·다른 메뉴 대화에 쓸 글자 수. 화면·첨부가 이미 길면 반으로."""
    hist = lim.get("history_chars", 2400)
    cross = lim.get("cross_chars", 1200)
    heavy = screen_len + attached_len > lim.get("screen", 6000)
    if heavy:
        hist, cross = hist // 2, cross // 2
    return hist, cross


def _pick_turns(history, max_turns, turn_chars, budget):
    """앞 대화 중 예산 안에 넣을 것 → (넣을 줄 묶음 새것부터, 살펴본 대화 수, 받은 대화 수)."""
    all_turns = [t for t in (history or []) if isinstance(t, dict)]
    turns = all_turns[-max_turns:]
    picked = []
    used = 0
    def shape(t, full):
        q_raw = t.get("q") if isinstance(t.get("q"), str) else ""
        a_raw = t.get("a") if isinstance(t.get("a"), str) else ""
        q = _clip(q_raw, turn_chars if full else 160)
        a = _clip(a_raw, turn_chars) if full else _first_sentence(a_raw, 200)
        return ([f"교사: {q}"] if q else []) + ([f"비서: {a}"] if a else [])

    for i, t in enumerate(reversed(turns)):
        lines = shape(t, i < 2)
        if not lines:
            continue
        size = sum(len(x) + 1 for x in lines)
        if used + size > budget and picked and i < 2:   # 두 번째도 넘치면 첫 문장만으로
            lines = shape(t, False)
            size = sum(len(x) + 1 for x in lines)
        if used + size > budget and picked:
            break
        picked.append(lines)
        used += size
    return picked, len(turns), len(all_turns)


def kept_turns(history, max_turns, turn_chars, budget):
    """(예산 안에 들어가는 대화 수, 받은 대화 수) — 넘치면 chatsum 이 앞부분을 요약으로 접음 (0.6.154)."""
    picked, _, total = _pick_turns(history, max_turns, turn_chars, budget)
    return len(picked), total


def compact_history(history, max_turns, turn_chars, budget):
    """앞 대화 → 프롬프트 줄. 최근 두 번은 turn_chars 까지, 그 앞은 첫 문장만, 예산을 넘으면 오래된 것부터 뺌."""
    picked, n, _ = _pick_turns(history, max_turns, turn_chars, budget)
    dropped = n - len(picked)
    out = []
    if dropped > 0:
        out.append(f"(그 앞 대화 {dropped}번은 길어서 뺌)")
    for lines in reversed(picked):
        out.extend(lines)
    return "\n".join(out)


def cross_context(db, question, menu="", conv="", budget=1200, now=None, summaries=None):
    """다른 메뉴(와 전체 대화)에서 지금 질문과 관계있는 대화 몇 개 → (붙일 글, [{menu, label, n}]).
    문서 대화(doc_key 있음)는 따로 '함께 참고' 가 있어 여기서 빼고, 지금 대화(conv)도 뺌.
    0.6.154 summaries({메뉴: 요약}, 질문이 가리킨 메뉴의 접은 요약)가 있으면 그 요약을 먼저 넣고 남는 몫에 대화 몇 줄."""
    if not question or budget < 200 or not hasattr(db, "query"):
        return "", []
    now = now or datetime.now()
    named = named_menus(question, menu)
    blocks, used, count = [], 0, {}
    for m in named:
        s = (summaries or {}).get(m)
        if not s or budget - used < 200:
            continue
        block = f"({label_of(m)} 대화 요약)\n" + _clip(s, min(400, budget // 2))
        blocks.append(block)
        used += len(block) + 1
        count[m] = 0
    recall = bool(RECALL.search(question))
    days = NAMED_DAYS if named else (RECALL_DAYS if recall else LOOSE_DAYS)
    since = (now - timedelta(days=days)).strftime("%Y-%m-%d %H:%M:%S")
    rows = db.query("SELECT id, conv, at, q, a, menu FROM chat_log WHERE doc_key = '' AND kind != 'act' AND conv != ? "
                    "AND at >= ? ORDER BY id DESC LIMIT ?", (conv or "", since, CROSS_SCAN))
    cands = []
    for r in rows:
        rmenu = r.get("menu") or ""
        if rmenu == menu and not named:
            continue   # 같은 메뉴의 지난 대화는 메뉴 이름을 말하지 않으면 안 끌어옴 (지금 대화가 이어지는 곳)
        if named and rmenu not in named:
            continue
        score, hits = overlap(question, f"{r.get('q') or ''} {r.get('a') or ''}")
        if named:
            ok = True   # 메뉴를 콕 집었으면 최근 것부터, 겹치는 것을 앞에
        elif recall:
            ok = score >= RECALL_MIN and hits >= 2
        else:
            ok = score >= LOOSE_MIN and hits >= LOOSE_HITS
        if ok:
            cands.append((score, r["id"], r))
    if not cands and not blocks:
        return "", []
    if named:
        # 메뉴마다 겹치는 것 먼저, 같으면 최근 것
        cands.sort(key=lambda c: (c[0] > 0, c[0], c[1]), reverse=True)
    else:
        cands.sort(key=lambda c: (c[0], c[1]), reverse=True)
    chosen = sorted(cands[:CROSS_MAX_TURNS], key=lambda c: c[1])
    for _, _, r in chosen:
        rmenu = r.get("menu") or ""
        head = f"({label_of(rmenu)} · {str(r.get('at') or '')[5:16]})"
        q, a = _clip(r.get("q"), 220), _clip(r.get("a"), 420)
        block = "\n".join([head] + ([f"교사: {q}"] if q else []) + ([f"비서: {a}"] if a else []))
        if used + len(block) > budget:
            remain = budget - used
            if remain < 120:
                break
            block = _clip(block, remain)
        blocks.append(block)
        used += len(block) + 1
        count[rmenu] = count.get(rmenu, 0) + 1
    used_list = [{"menu": m, "label": label_of(m), "n": n, **({"summary": True} if m in (summaries or {}) and m in named else {})}
                 for m, n in count.items()]
    return "\n".join(blocks), used_list
