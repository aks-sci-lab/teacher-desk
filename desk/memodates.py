"""쪽지 글 속 날짜를 일정으로 (선생님 2026-12-08 "쪽지에서 날짜를 추출하고 일정에 바로 넣을 수 있게").

12-04 결정('메신저함 [일정] 단추 없음, 일정은 AI 가 만든다')을 지키면서, 단추 대신 글 속 날짜에 살짝 표시만 함:
- 쪽지 글에서 날짜(12/15, 12월 15일(화), 2026. 12. 15., 다음 주 수요일, 내일 …)를 규칙으로 찾음 — 공문 일정 뽑기와 같은
  `extract.find_dates`·`extract_events`. 날짜 뒤 시각(15:30, 오후 3시)도 같이.
- 날짜마다 미리 채운 일정(제목·날짜·끝 날짜·시각·마감/행사)을 줌. 제목은 그 줄의 내용(이름표 줄이면 행사 이름).
- 이미 같은 날짜로 넣은 일정이 달력에 있으면 added=True (같은 쪽지에서 넣었거나, 같은 날 같은 내용) → 두 번 안 들어가게.
  받을 때 규칙이 찾아 둔 '일정 후보'(자료 미등록, 달력에 안 보임)는 넣은 것으로 치지 않음 (12-09).
- 날짜가 없으면 빈 목록 → 화면에 아무것도 안 보임. AI 는 쓰지 않음(빠르고 밖으로 안 나감).
"""

import json
import re
from datetime import date

from . import extract

GREET = re.compile(r"^(?:[가-힣]{2,4}\s*)?(?:선생님|쌤|부장님|샘)\s*[,.!~]*\s*")
TAIL = re.compile(r"\s*(?:이|가|은|는|에|에는|까지는?|부터)?\s*(?:있습니다|있어요|입니다|이에요|예요|합니다|해요|할게요|있을\s*예정입니다|예정입니다|예정이에요|부탁드립니다|바랍니다)[.!~ ]*$")

MAX_DATES = 12
MAX_DATES_DOC = 40   # 공문은 글이 길고 요약에 같은 날짜가 다른 모양으로 또 나옴


def _norm(s):
    return " ".join((s or "").split())


def _ref(received_at):
    try:
        return date.fromisoformat((received_at or "")[:10])
    except ValueError:
        return date.today()


def memo_dates(db, item):
    """item(id, title, body, received_at) → [{match, date, end_date, time, kind, category, text, added, event_id}]."""
    body = extract.strip_who_line(item["body"] or "")
    text = extract.split_reply(body)[0]
    ref = _ref(item["received_at"])
    events = extract.extract_events(text, ref)
    by_date = {}
    for e in events:
        by_date.setdefault(e["date"], e)
    title = _norm(item["title"])[:80] or extract.make_title(text)
    out, seen = [], set()
    lines = text.splitlines()
    limit = MAX_DATES
    if item.get("source") not in (None, "cool", "cool_sent"):
        # 공문 창에는 AI 요약·규칙 요약이 먼저 보이므로 거기 적힌 날짜 글자('12. 15.'·'12/15')도 같이 (일정 내용은 원문에서)
        lines += (item.get("ai_summary") or "").splitlines() + json.loads(item.get("summary") or "[]")
        limit = MAX_DATES_DOC
    for line in lines:
        for start, end, d, end_d in extract.find_dates(line, ref):
            match = line[start:end].strip()
            iso = d.isoformat()
            if not match or (match, iso) in seen:
                continue
            seen.add((match, iso))
            e = by_date.get(iso) or {}
            t = e.get("time") or extract.find_time(line[end:end + 25])
            txt = clean_title(e.get("text") or line, ref) or title   # 날짜를 빼고 남은 글이 이름이 못 되면 쪽지 제목
            ev = {"match": match, "date": iso, "end_date": (end_d.isoformat() if end_d else e.get("end_date")),
                  "time": t, "kind": e.get("kind") or "event", "category": e.get("category") or "참고",
                  "text": txt[:120]}
            got = _existing(db, item["id"], ev)
            ev["added"] = bool(got)
            ev["event_id"] = got["id"] if got else None
            ev["candidate"] = None if got else _candidate(db, item["id"], iso)
            out.append(ev)
            if len(out) >= limit:
                return out
    return out


def clean_title(line, ref):
    """일정 제목: 줄에서 날짜·시각·인사·말끝을 빼고 남은 내용 ('12/15(화) 15:30 과학과 협의회 있습니다.' → '과학과 협의회')."""
    s = line
    for start, end, _d, _e in sorted(extract.find_dates(s, ref), reverse=True):
        s = s[:start] + " " + s[end:]
    s = extract.P_TIME_COLON.sub(" ", s)
    s = extract.P_TIME_KO.sub(" ", s)
    s = re.sub(r"[~∼～]\s*", " ", s)
    s = GREET.sub("", _norm(s))
    s = re.sub(r"\s*까지\b", "", s)
    s = _norm(re.sub(r"\(\s*\)", " ", s))
    if re.search(r"예정이(었)?던", s):
        return ""   # '오늘(12/10) 예정이던 회의를 …로 옮깁니다' 에서 날짜만 빠진 조각은 이름으로 못 씀 → 쪽지 제목
    bare = TAIL.sub("", s).strip(" ,.-:·")
    if bare != s and re.search(r"[가-힣]{2}[을를]$", bare):
        bare = bare[:-1]   # '교과협의회를 합니다' → '교과협의회'
    s = bare
    s = _norm(re.sub(r"^\(?\s*[월화수목금토일]\s*\)?\s+", "", s))
    s = re.sub(r"(은|는)\s+(마감|제출)", r" \2", s)
    if re.fullmatch(r"(일시|기간|장소|날짜|시간|때|일정|기한|마감)\s*[:：]?", s):
        return ""   # 이름표만 남으면 쪽지 제목으로
    return s[:80] if len(s) >= 2 else ""


# 달력에 실제로 보이는 일정만 (queries.events_between 과 같은 조건): 따로 넣었거나 [달력에 넣기]한 자료의 일정, 보관한 자료는 뺌.
# 12-09 업무 지도: 쪽지를 받을 때 규칙이 찾아 둔 '일정 후보'(자료를 아직 등록 안 함)는 달력에 없는데도 ✓ '이미 넣은 일정'으로 보였음
_SHOWN = ("FROM events e LEFT JOIN items i ON i.id = e.item_id "
          "WHERE (i.status IS NULL OR i.status != 'archived') AND (i.id IS NULL OR i.registered = 1 OR e.picked = 1) AND ")


def _candidate(db, item_id, day):
    """그 날짜로 규칙이 찾아 둔 후보 한 줄 (아직 달력에 없음). 화면은 새로 만들지 않고 이 줄을 '넣음'으로 바꿔, 되돌리면 후보로 돌아옴."""
    return db.one("SELECT id, date, end_date, time, kind, category, text FROM events "
                  "WHERE item_id = ? AND date = ? AND done = 0 AND picked = 0 ORDER BY source IS NOT NULL, id LIMIT 1", (item_id, day))


def _existing(db, item_id, ev):
    """같은 쪽지에서 그 날짜로 넣은 일정, 또는 같은 날 같은 내용 일정 — 달력에 보이는 것만."""
    row = db.one(f"SELECT e.id {_SHOWN} e.item_id = ? AND e.date = ?", (item_id, ev["date"]))
    if row:
        return row
    return db.one(f"SELECT e.id {_SHOWN} e.date = ? AND e.text = ?", (ev["date"], ev["text"]))
