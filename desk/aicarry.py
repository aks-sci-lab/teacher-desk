"""브리핑 AI 요약을 새로 만들 때 앞 요약의 마감·할 일을 이어 가지기 (12-24 고장: 날이 바뀌면 찾아 둔 마감이 말없이 사라짐).

요약은 '마지막으로 닫은 이후' 자료만 읽으므로, 새 글로 덮으면 그 전에 받은 자료의 할 일이 없어진다. 그래서 앞 요약(덧붙인 것까지)에서
- 아직 안 지난 할 일·행사와 날짜 없는 할 일을 골라 새 요약 글 끝에 '이어 온 것' 칸으로 붙인다. 글과 자료 번호 모양이 같아
  브리핑·텔레그램 '오늘'·알림이 고치지 않고 그대로 읽는다.
- 줄의 글은 바꾸지 않는다. 숨긴 줄(끝냄·✕)과 할 일로 옮긴 줄은 '칸|날짜|내용' 이름표로 기억하므로 글이 같아야 계속 숨는다.
- 날짜가 지났어도 끝내지 않은 할 일은 PAST_DAYS 일 더 가져가 '지남'으로 보이게 한다(12-28 점검 B22). 지난 행사는 뺀다.
- 날짜 없는 할 일은 처음 나온 날부터 UNDATED_DAYS 일, 가장 새것 UNDATED_MAX 개까지만.
'내일·이번 주' 같은 말은 날이 바뀌면 틀리므로 요약을 받자마자 날짜로 바꾼다(pin).
"""

import re
from datetime import date, timedelta

from . import ai, extract

UNDATED_DAYS = 14
PAST_DAYS = 7
UNDATED_MAX = 10
DATED_MAX = 60
HEADS = {"todo": "## 꼭 할 일 (이어 온 것)", "event": "## 다가오는 행사·회의 (이어 온 것)"}

P_DAY = re.compile(r"(?<![가-힣])" + extract.P_REL_DAY.pattern + r"(\s*까지)?")
P_WEEKDAY = re.compile(r"(?<![가-힣])(이번\s*주|금주|다음\s*주|차주|다다음\s*주)\s*([월화수목금토일])(?:요일|(?![가-힣]))(\s*까지)?")
P_BARE = re.compile(r"(?<!매주)(?<!매주\s)(?<![가-힣])([월화수목금토일])요일(\s*까지)")
P_WEEK = re.compile(r"(?<![가-힣])(이번\s*주|금주|다음\s*주|차주|다다음\s*주)(\s*(?:까지|안에|안으로|안|중에|내로|내에))?(?![가-힣])")
P_MONTH = re.compile(r"(?<![가-힣])(이번\s*달|이달|금월|다음\s*달|내달)(?![가-힣])")
P_END_DAY = re.compile(r"(\d{1,2})\s*[/.월]\s*\d{1,2}[^~]*~\s*(\d{1,2})(?!\s*[/.월:\d])")
OFFSET = {"오늘": 0, "금일": 0, "내일": 1, "명일": 1, "모레": 2}
WEEKS = {"이번주": 0, "금주": 0, "다음주": 1, "차주": 1, "다다음주": 2}


def _md(d):
    return f"{d.month}/{d.day}({ai.WEEKDAYS[d.weekday()]})"


# ---------------------------------------------------------------- 상대 날짜를 날짜로
def _pin_part(text, base, kind, dues):
    """글 속 '내일·다음 주 화요일·이번 주' → '12/11(금)'. '…까지' 로 끝나는 마감은 dues 에도 모음(글에는 날짜로 남김)."""
    monday = base - timedelta(days=base.weekday())

    def put(d, until):
        if until:
            dues.append((_md(d) + "까지", d))
        return _md(d) + ("까지" if until else "")

    def week(m):
        w = monday + timedelta(weeks=WEEKS[re.sub(r"\s", "", m.group(1))])
        if kind == "todo" and m.group(2):              # '이번 주까지·안에' 는 그 주 금요일까지로 (주말에 받았으면 받은 날)
            return put(max(w + timedelta(days=4), base), True)
        return f"{_md(w)} 주" + (m.group(2) or "")

    text = P_WEEKDAY.sub(lambda m: put(monday + timedelta(weeks=WEEKS[re.sub(r"\s", "", m.group(1))],
                                                          days=ai.WEEKDAYS.index(m.group(2))), m.group(3)), text)
    text = P_DAY.sub(lambda m: put(base + timedelta(days=OFFSET[m.group(1)]), m.group(2)), text)
    text = P_WEEK.sub(week, text)
    if not ai.P_MD.search(text):                       # '12월 11일 금요일까지' 처럼 날짜가 있으면 요일은 그대로
        text = P_BARE.sub(lambda m: put(base + timedelta(days=(ai.WEEKDAYS.index(m.group(1)) - base.weekday()) % 7), True), text)
    return P_MONTH.sub(lambda m: f"{base.month % 12 + 1 if m.group(1)[0] in '다내' else base.month}월", text)


def _pin_row(kind, when, what, base, today):
    dues = []
    if when:
        w = P_WEEK.fullmatch(when)
        if w and kind == "todo":
            new_when = _pin_part(re.sub(r"\s*(까지|안에|안으로|안|중에|내로|내에)$", "", when) + "까지", base, kind, [])[:-2]
        elif w:                                        # '이번 주 · 연수' 는 날짜를 지어내지 않고 어느 주인지만 글에
            new_when, what = "", f"{what} ({_pin_part(when, base, kind, [])})"
        else:
            new_when = re.sub(r"\)까지$", ")", _pin_part(when, base, kind, []))
    else:
        new_when = when
    what = _pin_part(what, base, kind, dues)
    if kind == "todo" and dues and (not ai.P_MD.search(new_when)):
        new_when = _md(dues[0][1])                     # '상시 · 내일까지 신청서' → '12/11(금) · 신청서'
    if ai.P_MD.search(new_when):
        for word, d in dues:
            rest = re.sub(r"\s{2,}", " ", what.replace(word, "", 1)).strip(" ,.")
            if rest and _md(d) in new_when:
                what = rest
    return new_when, what


def pin(db, text, ids, today=None):
    """요약 줄의 '내일·이번 주' 를 날짜로. 기준은 그 자료를 받은 날(자료의 '내일' 을 옮겨 적은 것이라), 모르면 요약한 날."""
    today = today or date.today()
    out, kind = [], None
    for raw in text.splitlines():
        line = raw.replace("**", "").strip()
        head = ai.P_HEAD.match(line)
        if head:
            rows = ai.parse_summary(line + "\n- x")
            kind = rows[0][0] if rows else None
        rows = ai.parse_summary(f"{_HEAD_OF[kind]}\n{line}") if kind and not head else []
        if not rows:
            out.append(raw)
            continue
        _, when, what, refs = rows[0]
        bases = [today]
        got = [db.one("SELECT received_at FROM items WHERE id = ?", (ids[n - 1],)) for n in refs if 0 < n <= len(ids)]
        got = sorted(g["received_at"][:10] for g in got if g and g["received_at"])
        if got:
            try:
                bases.insert(0, date.fromisoformat(got[-1]))
            except ValueError:
                pass
        for base in bases:
            new_when, new_what = _pin_row(kind, when, what, base, today)
            d = ai.row_date(new_when, today)
            if kind == "note" or not d or d >= today:
                break                                  # 받은 날로 세면 이미 지난 날: AI 가 오늘 기준으로 쓴 말이므로 오늘로 다시
        out.append(raw if (new_when, new_what) == (when, what) else _line(new_when, new_what, refs))
    return "\n".join(out)


_HEAD_OF = {"todo": "## 할 일", "event": "## 행사", "note": "## 알아 둘 내용"}


def _line(when, what, refs):
    return "- " + (f"{when} · " if when else "") + what + (f" [{', '.join(map(str, refs))}]" if refs else "")


# ---------------------------------------------------------------- 앞 요약에서 이어 갈 줄
def row_key(kind, when, what):
    """숨긴 줄 이름표 — 화면(today-merge.js rowKey)·텔레그램과 같은 모양."""
    return re.sub(r"\s+", "", f"{kind}|{when}|{what}")


def _words(s):
    ws = re.split(r"[\s·.,()~\-/]+", re.sub(r"\[[^\]]*\]", "", s))
    return {w for w in (re.sub(r"(을|를|이|가|은|는|의|에|와|과|로)$", "", w) for w in ws) if len(w) >= 2}


def alike(a, b):
    """같은 일인지: 띄어쓰기만 다르거나, 두 글자 넘는 낱말이 둘 이상·절반 넘게 겹침 (today-merge.js alike 와 같은 기준)."""
    if re.sub(r"\W", "", a) == re.sub(r"\W", "", b):
        return True
    A, B = _words(a), _words(b)
    n = len(A & B)
    return n >= 2 and n / min(len(A), len(B)) > 0.5


def rows_of(block, today):
    """요약 한 덩이({text, ids}) → 할 일·행사 줄들. items 는 자료 번호(items.id)."""
    ids, out = block.get("ids") or [], []
    for kind, when, what, refs in ai.parse_summary(block.get("text") or ""):
        if kind == "note" or re.fullmatch(r"(해당\s*)?없음\.?", what):
            continue
        out.append({"kind": kind, "when": when, "what": what, "key": row_key(kind, when, what),
                    "date": ai.row_date(when, today), "items": [ids[n - 1] for n in refs if 0 < n <= len(ids)]})
    return out


def _last_day(r, today):
    """기간('12/9~12/12'·'12/9~12')이면 끝나는 날."""
    days = [ai.md_date(int(m), int(d), today, ahead=185) for m, d in ai.P_MD.findall(r["when"])]
    m = P_END_DAY.search(r["when"])
    if m:
        days.append(ai.md_date(int(m.group(1)), int(m.group(2)), today, ahead=185))
    return max((d for d in days if d), default=None)


def _finished(db, r):
    """원본 자료가 모두 숨김(할 일은 끝냄도)이면 끝난 일. 달력 일정은 끝냄과 상관없음(desk/itemdone.py)."""
    got = [db.one("SELECT status FROM items WHERE id = ?", (i,)) for i in r["items"]]
    over = ("archived", "done") if r["kind"] == "todo" else ("archived",)
    got = [g["status"] in over for g in got if g]
    return bool(got) and all(got)


def finished_keys(db, today=None):
    """지금 요약에서 끝낸(숨긴) 자료의 줄 이름표 — 브리핑·텔레그램이 같이 뺌. '끝냄 풀기' 를 하면 다음에 볼 때 다시 나옴.
    같은 줄이 안 끝난 자료에서도 나왔으면 남김."""
    week, over, still = db.get_meta("ai_weekly") or {}, set(), set()
    for block in [*(week.get("updates") or []), week]:
        for r in rows_of(block, today or date.today()):
            (over if _finished(db, r) else still).add(r["key"])
    return over - still


def gone_keys(db, today=None):
    """보이지 않을 요약 줄: 선생님이 지운 줄 + 끝낸 자료의 줄."""
    return set(db.get_meta("ai_hidden", [])) | finished_keys(db, today)


def _same(old, new):
    return old["kind"] == new["kind"] and alike(old["what"], new["what"]) and (
        old["date"] == new["date"] or old["date"] is None)


def carry(db, result, blocks, first=None, today=None, reread=()):
    """blocks(앞 요약들, 새것 먼저)에서 이어 갈 줄을 result 의 글·자료 번호에 더함 → 더한 줄 수.
    first: 날짜 없는 줄이 처음 나온 날 {이름표: 'YYYY-MM-DD'}. reread: 이번에 AI 가 다시 읽은 자료(그 줄은 새 요약을 따름)."""
    today = today or date.today()
    first, reread = first or {}, set(reread)
    hidden = set(db.get_meta("ai_hidden", [])) | {t["hide_key"] for t in db.query("SELECT hide_key FROM todos") if t["hide_key"]}
    have = [r for b in [*(result.get("updates") or []), result] for r in rows_of(b, today)]
    keys = {r["key"] for r in have}
    dated, undated, tucked = [], [], []
    for b in blocks:
        for r in rows_of(b, today):
            gone = r["key"] in hidden
            if gone:                                   # 끝냈거나 지운 일을 AI 가 다른 말로 다시 적었으면 그 줄도 숨김
                for n in have:
                    if n["key"] not in hidden and set(n["items"]) & set(r["items"]) and _same(r, n):
                        ai.set_hidden(db, n["key"], True)
                        hidden.add(n["key"])
            if r["key"] in keys:
                continue
            last = _last_day(r, today)
            if (last and last < today - timedelta(days=PAST_DAYS if r["kind"] == "todo" else 0)) or (not last and r["kind"] != "todo") or _finished(db, r):
                continue
            if r["items"] and set(r["items"]) <= reread:
                continue
            r["first"] = first.get(r["key"]) or (b.get("at") or "")[:10]
            if not re.fullmatch(r"\d{4}-\d\d-\d\d", r["first"]):
                r["first"] = today.isoformat()
            if not last and r["first"] <= (today - timedelta(days=UNDATED_DAYS)).isoformat():
                continue
            if not gone and any(_same(r, n) for n in have + dated + undated):
                continue
            keys.add(r["key"])
            r["last"] = last
            (tucked if gone else dated if last else undated).append(r)   # 숨긴 줄도 가져감: [숨긴 줄 보기]·할 일 지우기로 되돌릴 수 있게
    dated.sort(key=lambda r: (r["last"] < today, r["last"]))   # 많아서 자를 때 안 지난 것부터 남김
    undated.sort(key=lambda r: r["first"], reverse=True)
    rows = dated[:DATED_MAX] + undated[:UNDATED_MAX] + tucked
    ids = list(result.get("ids") or [])
    for kind, head in HEADS.items():
        lines = []
        for r in (r for r in rows if r["kind"] == kind):
            for i in r["items"]:
                if i not in ids:
                    ids.append(i)
            lines.append(_line(r["when"], r["what"], [ids.index(i) + 1 for i in r["items"]]))
        if lines:
            result["text"] = "\n".join([result["text"].rstrip(), head, *lines])
    if rows:
        result["ids"] = ids
        result["first"] = {**(result.get("first") or {}), **{r["key"]: r["first"] for r in rows if not r["last"]}}
    return len(rows)


def carry_over(db, result, prev, today=None):
    """전체 요약을 새로 만든 뒤: 앞 요약(덧붙인 것까지)을 이어 붙임."""
    updates = prev.get("updates") or []
    return carry(db, result, [*updates, prev], prev.get("first"), today, reread=result.get("ids") or [])


def readable(text):
    """AI 답이 요약 모양인지 (칸 제목이나 줄이 하나라도). 비었거나 엉뚱한 답으로 앞 요약을 덮지 않으려고 봄."""
    return any(ai.P_HEAD.match(line.replace("**", "").strip()) for line in (text or "").splitlines())
