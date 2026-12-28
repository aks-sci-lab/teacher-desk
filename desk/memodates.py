"""쪽지 글 속 날짜를 일정으로 (선생님 2026-12-08 "쪽지에서 날짜를 추출하고 일정에 바로 넣을 수 있게").

12-04 결정('메신저함 [일정] 단추 없음, 일정은 AI 가 만든다')을 지키면서, 단추 대신 글 속 날짜에 살짝 표시만 함:
- 쪽지 글에서 날짜(12/15, 12월 15일(화), 2026. 12. 15., 다음 주 수요일, 내일 …)를 규칙으로 찾음 — 공문 일정 뽑기와 같은
  `extract.find_dates`·`extract_events`. 날짜 뒤 시각(15:30, 오후 3시)도 같이.
- 날짜마다 미리 채운 일정(제목·날짜·끝 날짜·시각·마감/행사)을 줌. 제목은 그 줄의 내용(이름표 줄이면 행사 이름).
- 같은 날짜에 일이 둘이면 날짜가 적힌 줄마다 따로. 날짜와 내용이 같은 것끼리는 same 번호가 같아 하나를 넣으면 함께 ✓ (12-28).
- 그 일을 넣은 일정이 달력에 있으면 added=True (같은 쪽지에서 넣었거나, 같은 날 같은 내용) → 두 번 안 들어가게.
  받을 때 규칙이 찾아 둔 '일정 후보'(자료 미등록, 달력에 안 보임)는 넣은 것으로 치지 않음 (12-09).
- 날짜가 없으면 빈 목록 → 화면에 아무것도 안 보임. AI 는 쓰지 않음(빠르고 밖으로 안 나감).
"""

import json
import re
from datetime import date

from . import extract
from .datecancel import _shared, _words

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
    """item(id, title, body, received_at) → [{match, line, date, end_date, time, kind, category, text, same, added, event_id, candidate}]."""
    body = extract.strip_who_line(item["body"] or "")
    text = extract.split_reply(body)[0]
    ref = _ref(item["received_at"])
    placed, by_date = {}, {}
    for at, e in extract.placed_events(text, ref):
        placed.setdefault(at, e)
        by_date.setdefault(e["date"], e)
    title = _norm(item["title"])[:80] or extract.make_title(text)
    out, seen = [], set()
    rows = text.splitlines()
    lines = [(line, True) for line in rows]
    limit = MAX_DATES
    if item.get("source") not in (None, "cool", "cool_sent"):
        # 공문 창에는 AI 요약·규칙 요약이 먼저 보이므로 거기 적힌 날짜 글자('12. 15.'·'12/15')도 같이 (일정 내용은 원문에서)
        lines += [(line, False) for line in
                  (item.get("ai_summary") or "").splitlines() + json.loads(item.get("summary") or "[]")]
        limit = MAX_DATES_DOC
    for k, (line, own) in enumerate(lines):
        line = line.strip()
        dates = extract.find_dates(line, ref)
        cell_time, cell = table_cells(rows, k, dates, ref) if own and dates else (None, "")
        for i, (start, end, d, end_d) in enumerate(dates):
            match = line[start:end].strip()
            iso = d.isoformat()
            if not match or (not own and (match, iso) in seen):
                continue
            seen.add((match, iso))
            e = placed.get((line, i)) if own else None
            e = e or by_date.get(iso) or {}
            t = cell_time if cell else e.get("time") or extract.find_time(line[end:end + 25])
            first = (by_date.get(iso) or {}).get("text") or ""
            txt = cell or clean_title(e.get("text") or line, ref)
            if not cell and sum(x[2] == d for x in dates) > 1:   # 한 줄에 같은 날 일이 둘이면 이름도 따로 (12-28): 다음 날짜 앞까지
                txt = clean_title(line[start:dates[i + 1][0] if i + 1 < len(dates) else len(line)], ref) or txt
            if len(txt) > MAX_TITLE:   # 한 줄로 길게 쓴 쪽지: 그 날짜가 든 문장만 (12-28 점검 M20)
                txt = short_title(line, start, end, ref) or txt
            txt = txt or clean_title(first, ref) or title   # 날짜를 빼고 남은 글이 이름이 못 되면 쪽지 제목
            ev = {"match": match, "line": line, "date": iso, "end_date": (end_d.isoformat() if end_d else e.get("end_date")),
                  "time": t, "kind": e.get("kind") or "event", "category": e.get("category") or "참고",
                  "text": txt[:120]}
            out.append(ev)
    return _mark(db, item["id"], out[:limit], ref)


P_SIGNED = re.compile(r"(?:교장|원장|교육장|교육감|학교)\s*(?:\(?직인.*)?$")   # 공문 끝 '날짜 / 한결고등학교장'


def table_cells(rows, k, dates, ref):
    """칸마다 줄이 나뉜 표(한글에서 붙인 표): 날짜만 있는 k 번째 줄 아래 칸들에서 (시각, 이름). 표가 아니면 (None, "").
    빈 줄(표의 줄 끝)·다음 날짜·'장소: …' 같은 이름표에서 멈춤."""
    rest = rows[k]
    for start, end, *_ in reversed(dates):
        rest = rest[:start] + rest[end:]
    if re.search(r"[0-9A-Za-z가-힣]", rest):
        return None, ""
    t = None
    for row in rows[k + 1:k + 4]:
        row = row.strip()
        if not row or extract.P_KV.match(row) or P_SIGNED.search(row) or extract.find_dates(row, ref):
            break
        at = extract.find_time(row)
        if at and not t and not re.sub(r"[\d:시분반오전후~\-– ]", "", row):
            t = at
            continue
        name = clean_title(row, ref) if len(row) <= MAX_TITLE * 2 else ""
        return (t, name) if name else (None, "")
    return None, ""


def _same(a, b):
    """같은 일인지: 날짜와 내용이 같고, 시각이 둘 다 적혔으면 시각도 같음 ('12/15 15:30 협의회' 와 '협의회는 12월 15일')."""
    return a["date"] == b["date"] and a["text"] == b["text"] and (not a["time"] or not b["time"] or a["time"] == b["time"])


def _mark(db, item_id, out, ref):
    """일마다 same 번호, 달력에 넣은 일정(added·event_id), 없으면 받을 때 찾아 둔 후보(candidate)."""
    jobs = []      # 서로 다른 일 하나씩
    for ev in out:
        ev["same"] = next((n for n, job in enumerate(jobs) if _same(job, ev)), len(jobs))
        if ev["same"] == len(jobs):
            jobs.append(ev)
    for day in {job["date"] for job in jobs}:
        mine = [job for job in jobs if job["date"] == day]
        shown = _pair(mine, _shown(db, item_id, day), ref)
        for job in mine:
            if job["same"] not in shown:
                row = db.one(f"SELECT e.id {_SHOWN} e.date = ? AND e.text = ? "
                             "AND (? IS NULL OR e.time IS NULL OR e.time = ?)", (day, job["text"], job["time"], job["time"]))
                if row:
                    shown[job["same"]] = row
        left = [job for job in mine if job["same"] not in shown]
        found = _pair(left, _candidates(db, item_id, day), ref, only=len(mine) == 1)
        for ev in out:
            if ev["date"] == day:
                got = shown.get(ev["same"])
                ev.update(added=bool(got), event_id=got["id"] if got else None, candidate=found.get(ev["same"]))
    return out


def _pair(jobs, rows, ref, only=True):
    """그날의 일과 일정 줄을 짝지음: 내용이 같은 것 → 시각·종류가 같은 것 → (only) 하나씩만 남았으면 그것(제목을 고쳐 넣은 때)."""
    jobs, rows, got = list(jobs), list(rows), {}

    def text(job, row):
        return job["text"] in (row["text"], clean_title(row["text"], ref)) and (
            not job["time"] or not row["time"] or job["time"] == row["time"])

    def when(job, row):
        return bool(job["time"]) and (job["time"], job["kind"]) == (row["time"], row["kind"])

    def near(job, row):
        """제목을 고쳐 넣었어도 낱말이 서로 가장 많이 겹치는 짝 (같은 날 시각 없는 일이 둘일 때, 12-28)."""
        def score(j, r):
            return 0 if j["time"] and r["time"] and j["time"] != r["time"] else _shared(_words(j["text"]), _words(r["text"]))
        best = score(job, row)
        return only and best > 0 and all(score(j, row) < best for j in jobs if j is not job) and all(
            score(job, r) < best for r in rows if r is not row)

    for fits in (text, when, near, lambda job, row: only and len(jobs) == 1):
        for job in list(jobs):
            row = next((r for r in rows if fits(job, r)), None)
            if row:
                got[job["same"]] = row
                jobs.remove(job)
                rows.remove(row)
    return got


MAX_TITLE = 30
P_JOINED = re.compile(r"(?:해)?\s*주시(?:고|며|기)?$|\s*(?:이|가)?\s*있으니$")   # 마디 끝의 이음말


def short_title(line, start, end, ref):
    """긴 줄에서 날짜(start~end)가 든 문장, 그래도 길면 날짜가 든 마디만 일정 제목으로. 못 정하면 앞 30자(낱말 끝에서)와 '…'."""
    best, a, b = "", 0, len(line)
    for cut in (r"(?<=[다요죠])[.!?~]*\s+|[.!?]\s+|\n", r"[,;]\s*|(?<=[고며니])\s+|(?<=[아어여]서|지만)\s+"):
        a = max([m.end() for m in re.finditer(cut, line) if a < m.end() <= start], default=a)
        b = min([m.start() for m in re.finditer(cut, line) if end <= m.start() < b], default=b)
        got = P_JOINED.sub("", re.sub(r"(?<=\s)(?:에|에는|까지|부터)\s+", "", clean_title(line[a:b], ref)))
        if len(got) >= 4:
            best = got
        if 4 <= len(got) <= MAX_TITLE:
            return got
    if len(best) <= MAX_TITLE:
        return best
    return best[:MAX_TITLE].rsplit(" ", 1)[0].rstrip(" ,.") + "…"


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


def same_job_candidates(db, item, f):
    """새로 넣는 일정 f(date·time·kind·text)와 같은 일의 후보 번호들 (넣고 나면 겹쳐 남지 않게 지울 것).
    그날 일이 하나면 그날 후보 모두, 둘 이상이면 내용이나 시각·종류가 같은 것만: 다른 일의 후보까지 지우면
    화면이 들고 있던 그 번호를 새 일정이 이어받아, 넣어 둔 마감이 다른 일로 바뀌었음 (12-28)."""
    rows = db.query("SELECT id, time, kind, text FROM events WHERE item_id = ? AND date = ? AND source IS NULL AND done = 0 AND picked = 0",
                    (item["id"], f["date"]))
    if rows and len({d["same"] for d in memo_dates(db, item) if d["date"] == f["date"]}) > 1:
        ref, when = _ref(item["received_at"]), (f.get("time"), f.get("kind"))
        rows = [r for r in rows if f["text"] in (r["text"], clean_title(r["text"], ref)) or (when[0] and when == (r["time"], r["kind"]))]
    return [r["id"] for r in rows]


def _candidates(db, item_id, day):
    """그 날짜로 규칙이 찾아 둔 후보 (아직 달력에 없음). 화면은 새로 만들지 않고 그 줄을 '넣음'으로 바꿔, 되돌리면 후보로 돌아옴."""
    return db.query("SELECT id, date, end_date, time, kind, category, text FROM events "
                    "WHERE item_id = ? AND date = ? AND done = 0 AND picked = 0 ORDER BY source IS NOT NULL, id", (item_id, day))


def _shown(db, item_id, day):
    """같은 쪽지에서 그 날짜로 넣은 일정 — 달력에 보이는 것만."""
    return db.query(f"SELECT e.id, e.time, e.kind, e.text {_SHOWN} e.item_id = ? AND e.date = ? ORDER BY e.id", (item_id, day))
