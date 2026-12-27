"""취소·미룬 일정의 옛 날짜 (12-28 진짜 AI 시험: 취소된 1/6 협의회가 일정 후보에 남아, 채팅이 다음 협의회로 안내함).

- dropped: '1/6 협의회는 취소', '1/6 → 1/8로 연기', '12/18 예정이던 …' 처럼 한 줄 안에서 없어진 날짜 (extract.extract_events 가 뺌).
  '수강 취소 신청 1/6까지', '1/6까지 미납하면 취소됩니다' 처럼 날짜가 마감인 줄은 건드리지 않음.
- sweep: 뒤에 온 쪽지가 취소·미룬 날짜를 먼저 온 쪽지의 '일정 후보'에서 지움. 달력에 넣은 것·선생님이 고른 것은 그대로 둠.
- notes: AI 채팅에 먼저 온 쪽지를 붙일 때 '뒤에 온 쪽지에서 취소됨' 을 함께 알림.
"""

import re
from datetime import date, timedelta

DAYS = 60     # 취소 쪽지를 살펴볼 기간
P_CANCEL = re.compile(r"취소(?=\s*(?:되|됐|됨|됩|하게|하기로|하고|합|했|하였|함|입니다|임(?![가-힣])|안내|공지|알림|[)\].,!~]|$))"
                      r"|(?:하지|열지|열리지|실시하지|진행하지|개최하지)\s*않(?:습니다|기로|아요|고|음|게)")
P_MOVE = re.compile(r"(?:연기|순연|변경)(?=\s*(?:되|됐|됨|됩|하게|하기로|하고|합|했|하였|함|입니다|안내|공지|알림|[)\].,!~]|$))"
                    r"|옮(?:깁|겼|겨|기)|미(?:룹|뤘|뤄|루)|연장(?=\s*(?:되|됐|됨|됩|하|합|했|함|안내))")
P_IF = re.compile(r"(?:하면|되면|으면|경우|않을\s*시|미제출|미납|미신청)")
P_WAS = re.compile(r"[^\n]{0,14}?예정이?(?:었|였)?던|\s*(?:\([^)]*\))?\s*에서\s")      # '12/18(금) 예정이던', '1/6(수)에서 1/8'
P_OLD = re.compile(r"(?:당초|기존|원래|애초)\s*(?:일정|날짜|기한|예정일)?\s*[:：(]?\s*$")
P_TO = re.compile(r"\s*(?:\([^)]*\))?\s*(?:(?:오전|오후)?\s*\d{1,2}(?::\d{2}|\s*시(?:\s*\d{1,2}\s*분|\s*반)?))?\s*(?:까지)?\s*(?:으로|로)(?![가-힣])")
P_ARROW = re.compile(r"\s*(?:\([^)]*\))?\s*(?:→|->|⇒|=>)")
P_UNTIL = re.compile(r"\s*(?:\([^)]*\))?\s*[^가-힣]{0,12}까지")
HINT = re.compile(r"취소|연기|순연|변경|연장|옮|미룹|미뤘|미뤄|않습니다|않기로|던|→|->")
STOP = set("취소 연기 순연 변경 안내 공지 알림 예정 일정 날짜 시간 선생님 선생님들 합니다 됩니다 되었습니다 했습니다 관련 사정 오전 오후 오늘 내일 "
           "까지 다시 부탁 드립니다 바랍니다 있습니다 없습니다 이번 다음 기존 당초 원래 학교 교사 전체".split())


def dropped(line, dates):
    """이 줄에서 취소되거나 다른 날로 옮겨진 날짜의 번호 {i}. dates 는 extract.find_dates 의 결과."""
    if not HINT.search(line):
        return set()
    out = set()
    to = {i for i, d in enumerate(dates) if P_TO.match(line, d[1])}      # '1/8로' = 새 날짜
    for i, (start, end, d, _e) in enumerate(dates):
        later = [x for x in dates[i + 1:] if x[2] != d]
        if i in to:
            continue
        if later and (P_WAS.match(line, end) or P_OLD.search(line, max(0, start - 14), start) or
                      (P_ARROW.match(line, end) and P_ARROW.match(line, end).end() + 3 >= later[0][0])):
            out.add(i)
            continue
        m = P_CANCEL.search(line, end)
        if m and not P_IF.search(line, end, m.end() + 4) and not P_UNTIL.match(line, end) and not re.search(r"[.!?]\s", line[end:m.start()]):
            out.add(i)
            continue
        m = P_MOVE.search(line, end)
        if m and any(j in to for j in range(i + 1, len(dates))) and not P_IF.search(line, end, m.start()):
            out.add(i)                                                   # '1/6 협의회를 1/8로 연기'
        elif m and line[m.start():m.start() + 2] in ("연기", "순연") and not later and not P_UNTIL.match(line, end) \
                and not P_IF.search(line, end, m.start()):
            out.add(i)                                                   # 새 날짜 없이 '1/6 협의회는 연기되었습니다'
        elif re.search(r"(?:취소|연기)\s*(?:안내|공지|알림)?\s*[:：(]\s*$", line[:start]):
            out.add(i)                                                   # '협의회 취소 안내(1/6)'
    return out


def _words(s):
    ws = re.findall(r"[가-힣A-Za-z]{2,}", s or "")
    ws = [re.sub(r"(?:으로|에서|까지|은|는|이|가|을|를|의|에|도|와|과|로)$", "", w) if len(w) > 2 else w for w in ws]
    return {w for w in ws if len(w) >= 2 and w not in STOP}


def _shared(a, b):
    return sum(1 for w in a if any(w in x or x in w for x in b))


def _ref(at):
    try:
        return date.fromisoformat((at or "")[:10])
    except ValueError:
        return date.today()


def cancelled(db, today=None):
    """요즘 받은 자료에서 취소·미룬 날짜 [{'item', 'at', 'title', 'date', 'words'}]."""
    from . import extract
    since = ((today or date.today()) - timedelta(days=DAYS)).isoformat()
    out = []
    for it in db.query("SELECT id, title, body, received_at FROM items WHERE source IN ('cool', 'edufine', 'paste') AND received_at >= ? "
                       "AND (body LIKE '%취소%' OR body LIKE '%연기%' OR body LIKE '%순연%' OR body LIKE '%변경%' OR body LIKE '%연장%' "
                       "OR body LIKE '%옮%' OR body LIKE '%미룹%' OR body LIKE '%미뤘%' OR body LIKE '%않습니다%' OR body LIKE '%않기로%' "
                       "OR body LIKE '%예정%던%' OR body LIKE '%→%')", (since,)):
        ref = _ref(it["received_at"])
        for line in extract.split_reply(it["body"] or "")[0].splitlines():
            if not HINT.search(line):
                continue
            dates = extract.find_dates(line, ref)
            for i in dropped(line, dates):
                bare = line
                for start, end, _d, _e in reversed(dates):
                    bare = bare[:start] + " " + bare[end:]
                out.append({"item": it["id"], "at": it["received_at"], "title": it["title"], "date": dates[i][2].isoformat(),
                            "words": _words(bare) or _words(it["title"])})
    return out


def sweep(db, today=None):
    """먼저 온 자료의 일정 후보에서 뒤에 온 자료가 취소·미룬 것을 지움 → 지운 수.
    같은 날 후보가 여럿이면 가장 많이 겹치는 하나만, 똑같이 겹치면 어느 것인지 몰라 그대로 둠."""
    n = 0
    for c in cancelled(db, today):
        rows = db.query("SELECT e.id, e.text, i.title FROM events e JOIN items i ON i.id = e.item_id WHERE e.date = ? AND i.id != ? "
                        "AND i.received_at <= ? AND i.registered = 0 AND e.picked = 0 AND e.done = 0", (c["date"], c["item"], c["at"]))
        scored = sorted(((_shared(c["words"], _words(f"{r['text']} {r['title']}")), r) for r in rows), key=lambda x: -x[0])
        scored = [x for x in scored if x[0]]
        if not scored:
            continue
        top = [r for s, r in scored if s == scored[0][0]]
        if len({(r["text"], r["title"]) for r in top}) > 1:
            continue
        for r in top:
            db.execute("DELETE FROM events WHERE id = ?", (r["id"],))
            n += 1
    return n


def notes(items, gone):
    """받은 자료마다 뒤에 온 자료에서 취소·미룬 날 {자료 번호: ['1/6 일정은 …']}. gone 은 cancelled() 의 결과."""
    from . import extract
    out = {}
    for it in items:
        for c in gone:
            if c["item"] == it["id"] or c["at"] < (it.get("received_at") or ""):
                continue
            for line in (it.get("body") or "").splitlines():
                if any(d.isoformat() == c["date"] for _s, _e, d, _x in extract.find_dates(line, _ref(it.get("received_at")))) \
                        and _shared(c["words"], _words(f"{line} {it['title']}")):
                    m, d = int(c["date"][5:7]), int(c["date"][8:])
                    note = f"※ 이 자료의 {m}/{d} 일정은 {c['at'][:10]}에 온 자료 '{c['title'][:30]}' 에서 취소되거나 바뀜"
                    if note not in out.setdefault(it["id"], []):
                        out[it["id"]].append(note)
                    break
    return out
