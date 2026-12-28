"""평가 첫 화면 한눈에 보기(대시보드, 선생님 2026-12-11 "평가 대시보드처럼 맡은 과목의 평가 정보, 선택하면 그 평가로" + D4 시안).

선생님 말씀대로 중간·기말고사(지필)는 빼고 **수행평가 진행 상황과 결시자**만:
- 칸 하나 = 이번 학기 계획서의 수행평가 영역 줄 하나(내 몫이 있는 줄, 공동 교사만 하는 줄은 뺌) + 과목마다 학기 자기 평가서.
- 줄 하나 = 내가 맡은 반 하나(evalrun.area_classes). 반마다
  ① 채점 앱 평가를 이어 두었으면(eval_link) 채점한 답안 수/전체, 결시(답안지의 '결시' 표시)
  ② 태블릿 평가면 낸 학생 수/전체(eval_seat), 마감 뒤 안 낸 학생 = 결시 후보
  ③ 둘 다 없으면 예정·시행 날짜(eval_run)만.
- 결시자 처리(인정·미인정·재응시 날짜)는 eval_absent 에 학생마다(차례가 아니라 답안지·자리의 변하지 않는 번호 who 로, 2026-12-24).
  반 안 차례로 묶던 옛 표시(eval_absence)는 누구 것인지 알 수 없어 [예전 표시]로 보여 주고 선생님이 학생을 고름.
학생 이름은 화면으로만 가고, 로그·밖으로는 보내지 않습니다.
"""

import json
import re
from datetime import date, datetime, timedelta

from . import evaldaypick, evalexport, evalgone, evalplan, evalroster, evalrun, evalselfseat, evalterm

STATUSES = ("", "인정", "미인정", "재응시")


class DashError(Exception):
    pass


def _now():
    return datetime.now().isoformat(timespec="seconds")


def _kv(db, dbn, key):
    r = db.one("SELECT value FROM exam_kv WHERE dbn = ? AND store = 'k' AND key = ? AND kind = 'json'", (dbn, key))
    if not r:
        return None
    try:
        return json.loads(r["value"])
    except ValueError:
        return None


def _sheet(db, ws):
    return _kv(db, "essay-grader", "S") if ws == "legacy" else _kv(db, "essay-grader-ws", f"S:{ws}")


def _cls_of(p):
    return p.get("cls") or re.sub(r"\.[^.]+$", "", str(p.get("file") or ""))


def _graded(p, qids):
    res = p.get("res") or {}
    if not qids:
        return bool(res)
    return all(isinstance(res.get(q), dict) and res[q].get("score") not in (None, "") for q in qids)


def _guess(name):
    """'1학년 1반 중화 반응 스캔'처럼 파일 이름이 통째로 학급 이름이 된 옛 채점(점검 65) → '1-1', 모르면 ''."""
    m = re.search(r"([1-3])\s*학년\s*(\d{1,2})\s*반", name)
    return f"{m[1]}-{int(m[2])}" if m else ""


def _grading(db, ws, grade, config=None, year=None):
    """채점 앱 평가 하나 → {반: {done, total, absent:[(who, 번호, 이름)], known:{반의 모든 who}}}. year 는 그 평가 학년도(명렬 고르기)."""
    S = _sheet(db, ws) or {}
    qids = [q.get("id") for q in S.get("qs") or [] if isinstance(q, dict) and q.get("id")]
    out, pos, skipped, paper = {}, {}, {}, {}
    for p in S.get("pages") or []:
        if not isinstance(p, dict):
            continue
        c = _guess(_cls_of(p)) or evalrun.norm_class(_cls_of(p), grade) or _cls_of(p)
        paper.setdefault(c, []).append(p)
        tk, key = p.get("tk") or {}, evalexport.page_key(p)
        who = f"t:{tk['eval_id']}:{tk['code']}" if tk.get("eval_id") and tk.get("code") else f"p:{key}" if key else ""
        if p.get("skip"):   # 뺀 답안지도 아는 학생(다시 넣으면 표시가 돌아옴)
            skipped.setdefault(c, set()).add(who)
            continue
        pos[c] = pos.get(c, 0) + 1
        o = out.setdefault(c, {"done": 0, "total": 0, "absent": [], "known": set()})
        o["known"].add(who)
        o["total"] += 1
        if p.get("absent"):
            stu = p.get("stu") or {}
            m = re.fullmatch(r"[1-3]\d\d(\d\d)", str(stu.get("id") or ""))
            no = int(m[1]) if m else tk["serial"] if isinstance(tk.get("serial"), int) else pos[c]
            o["absent"].append((who or f"o:{c}:{pos[c]}", no, str(stu.get("name") or "")))
        elif _graded(p, qids):
            o["done"] += 1
    for c, o in out.items():
        for r in _no_paper(db, config, c, paper[c], year) if o["done"] + len(o["absent"]) >= o["total"] else []:   # 다 채점한 반만(아직 덜 올렸을 수 있음)
            who = f"r:{c}:{r['no']}"
            o["absent"].append((who, r["no"], r["name"]))
            o["total"] += 1
        o["known"] |= {f"r:{c}:{n}" for n in range(1, 61)}
    for c, o in out.items():   # 결시는 채점할 답안이 없으므로 끝난 것으로 셈
        o["done"] += len(o["absent"])
        o["known"] |= skipped.get(c, set())
    return out


def _no_paper(db, config, cls, pages, year=None):
    """종이 채점: 그 반 명렬에는 있는데 답안지가 없는 학생(점검 67). 누구 것인지 모르는 답안지가 하나라도 있으면 빈 목록(그 학생일 수 있음)."""
    if config is None or any(p.get("tk") for p in pages):
        return []
    nos = set()
    for p in pages:
        m = re.fullmatch(r"[1-3]\d\d(\d\d)", str((p.get("stu") or {}).get("id") or ""))
        if m:
            nos.add(int(m[1]))
        elif not p.get("skip"):
            return []
    return [r for r in evalroster.for_class(db, config, cls, year) if r["no"] and r["no"] not in nos]


def _tablet(db, draft_id, grade, config=None):
    """태블릿 평가 → {반: {state, done(낸 수), total, absent:[(who, 번호, 이름)], known}} (마감한 반만, 입장 안 한 학생을 결시 후보로)."""
    out = {}
    d = db.one("SELECT sheet FROM eval_draft WHERE id = ?", (draft_id,))
    was = {}   # 지운 반에서 이미 답한 학생 {반: 이름표}
    common = config is not None and d is not None and evalselfseat.is_common(dict(d))
    for c in db.query("SELECT eval_id, name FROM eval_class WHERE draft_id = ? ORDER BY rowid", (draft_id,)):
        state = evalgone.shown(db, c["eval_id"])
        if not state:
            continue
        gone = state == evalgone.GONE
        if gone:   # 클라우드에서 지웠지만 답을 받아 둔 반 = 마감한 반과 같게
            state = "closed"
        elif state == "open":   # 응답 기간이 끝났으면 마감한 반(점검 35)
            state = evalgone.class_state(db.one("SELECT status, closes_at FROM eval_cloud WHERE eval_id = ?", (c["eval_id"],)))
        board = evalselfseat.class_board(db, config, c["eval_id"], c["name"]) if common else []
        if board:   # 공통 QR 설문: 그 반 명렬 학생이 전체(미리 만든 옛 인증코드 자리는 세지 않음, 2026-12-21 '0/1'·'/36' 고침)
            out[evalrun.norm_class(c["name"], grade) or c["name"]] = {
                "state": state, "done": sum(1 for b in board if b["status"] == "submitted"), "total": len(board),
                "known": {f"q:{c['eval_id']}:{b['key']}" for b in board},
                "absent": [(f"q:{c['eval_id']}:{b['key']}", b["no"], b["name"]) for b in board if b["status"] != "submitted"] if state == "closed" else []}
            continue
        seats = db.query("SELECT code, label, serial, status, uid FROM eval_seat WHERE eval_id = ? ORDER BY serial, code", (c["eval_id"],))
        if any(s["label"] for s in seats):   # 명렬을 넣었으면 명렬 학생이 전체(남는 인증코드는 세지 않음, 2026-12-16 '/35' 고침)
            seats = [s for s in seats if s["label"] or s["status"] == "submitted"]
        done = sum(1 for s in seats if s["status"] == "submitted")
        # 클라우드에서 지운 반을 다시 더했으면 앞에서 낸 학생은 낸 것으로(채점으로 넘길 때와 같게, 점검 144)
        key = evalrun.norm_class(c["name"], grade) or c["name"]
        before = was.get(key, set()) if state != "open" else set()
        done += sum(1 for s in seats if s["label"] in before and s["status"] != "submitted")
        if gone:
            was.setdefault(key, set()).update(s["label"] for s in seats if s["label"] and (s["uid"] or s["status"] == "submitted"))
        absent = []
        if state == "closed":   # 결시 후보 = 이름 있는 자리 가운데 입장하지 않은 학생(들어와 안 낸 학생은 미제출, 결시 아님 — 선생님 12-10)
            absent = [(f"t:{c['eval_id']}:{s['code']}", s["serial"] or i + 1, s["label"] or "") for i, s in enumerate(seats) if s["label"] and not s["uid"] and s["status"] != "submitted" and s["label"] not in before]
        out[key] = {
            "state": state, "done": done, "total": len(seats), "absent": absent,
            "known": {f"t:{c['eval_id']}:{s['code']}" for s in seats}}
    return out


def plan_week(when_text, year):
    """계획서 '시기'가 '12월 4주'면 그 주의 (월요일, 일요일), 아니면 None (점검 71: 그 주에도 '이번 주 시행 0').
    1주 = 그 달 첫 평일이 든 주(1일이 주말이면 다음 월요일부터)."""
    m = re.fullmatch(r"(\d{1,2})\s*월\s*([1-6])\s*(?:주|주차|째\s*주)", str(when_text or "").strip())
    if not m or not 1 <= int(m[1]) <= 12:
        return None
    mo = int(m[1])
    first = date(int(year) + (1 if mo <= 2 else 0), mo, 1)
    if first.weekday() > 4:
        first += timedelta(days=7 - first.weekday())
    mon = first - timedelta(days=first.weekday()) + timedelta(days=7 * (int(m[2]) - 1))
    return mon.isoformat(), (mon + timedelta(days=6)).isoformat()


def _absence(db, area_id):
    """→ {"new": {who: 줄}, "old": [차례로 묶던 옛 줄]}"""
    return {"new": {r["who"]: r for r in db.query("SELECT * FROM eval_absent WHERE area_id = ?", (area_id,))},
            "old": db.query("SELECT * FROM eval_absence WHERE area_id = ? ORDER BY no", (area_id,))}


def plan_day(when_text, year):
    """계획서 '시기' 칸이 날짜 하나면 그 날(학년도 기준, 1·2월은 다음 해) → 'YYYY-MM-DD', 아니면 ''.
    '12/17'·'12.17'·'12월 17일'·'2026-12-17' 은 날짜, '12월'·'12월 3주'·'11~12월' 은 아님 (12-15 전체 점검 고-4)."""
    t = re.sub(r"\s*\([월화수목금토일](요일)?\)$", "", str(when_text or "").strip())   # '12/17(목)' 도 날짜(점검 2)
    m = re.fullmatch(r"(\d{4})[-./](\d{1,2})[-./](\d{1,2})\.?", t)
    if m:
        y, mo, d = map(int, m.groups())
    else:
        m = re.fullmatch(r"(\d{1,2})\s*(?:[/.]|월)\s*(\d{1,2})\s*일?\.?", t)
        if not m:
            return ""
        mo, d = map(int, m.groups())
        y = int(year) + (1 if mo <= 2 else 0)
    try:
        return date(y, mo, d).isoformat()
    except ValueError:
        return ""


def _by_day(d, today, text):
    """시행 날짜만 아는 반 → (state, 글). 날짜가 지났는데 채점 자료가 없으면 채점이 남은 반(점검 4: '모두 채점했어요'로 보였음)."""
    if not d:
        return "plan", text
    if d < today:
        return "now", f"{d.month}/{d.day} 지남"
    return "soon" if d <= today + timedelta(days=3) else "plan", f"{d.month}/{d.day}"


def _row(cls, run, g, t, today, marks, area_id, plan_when=("", "")):
    """반 한 줄: state = done(끝)·now(채점·받는 중)·open(열림)·soon(3일 안 시행)·plan(예정)·none(날짜 없음)."""
    src = g or t
    row = {"cls": cls, "planned": run.get("planned", ""), "done_at": run.get("done", ""), "period": run.get("period", ""),
           "count": None, "total": None, "absent": [], "lost": []}
    if src:
        away = len(g["absent"]) if g else 0   # 채점은 답안이 있는 학생만 셈 — 결시를 끝난 것으로 세어 아무도 안 채점했는데 20/24 이던 것(점검 29)
        row["count"], row["total"] = src["done"] - away, src["total"] - away
        new = marks.get("new") or {}
        for who, no, name in src["absent"]:
            m = new.get(who) or {}
            row["absent"].append({"who": who, "no": int(no or 0), "name": name, "status": m.get("status", ""), "retake": m.get("retake", "")})
        # 누구 것인지 모르는 표시: 차례로 묶던 옛 표시 + 답안지가 지워진 학생의 표시 → 선생님이 고름(저절로 붙이지 않음)
        row["lost"] = [{"no": m["no"], "status": m["status"], "retake": m["retake"]} for m in marks.get("old") or [] if m["cls"] == cls] + \
                      [{"who": m["who"], "no": m["no"], "status": m["status"], "retake": m["retake"]}
                       for m in new.values() if m["cls"] == cls and m["who"] not in src["known"]]
    if g and g["total"]:
        row["state"] = "done" if g["done"] >= g["total"] else "now"
        row["label"] = "✓ 끝" if row["state"] == "done" else "채점 중" if row["count"] else "채점 전"
    elif t:
        if t["state"] == "open":
            row["state"], row["label"] = "open", "진행 중"
        elif t["state"] == "closed":
            row["state"], row["label"] = "now", "채점 전"
        else:
            row["state"], row["label"] = "plan", "열기 전"   # 올렸지만 학생에게 아직 안 엶 ('올림'은 뜻이 헷갈림, 12-16 시뮬레이션)
    elif row["done_at"]:
        row["state"], row["label"] = "now", "채점 전"
    elif row["planned"]:
        try:
            d = date.fromisoformat(row["planned"])
        except ValueError:
            d = None
        row["state"], row["label"] = _by_day(d, today, row["planned"])
    elif plan_when[0]:   # 반 날짜를 아직 안 넣었으면 계획서 '시기'(글, 날짜)를 예정으로 (반 날짜를 넣으면 그 날이 이김)
        row["planned"], row["from_plan"] = plan_when[1], True
        d = date.fromisoformat(row["planned"]) if row["planned"] else None
        row["state"], row["label"] = _by_day(d, today, plan_when[0])
        if len(plan_when) > 2 and plan_when[2]:
            row["week"] = plan_when[2]
    else:
        row["state"], row["label"] = "none", "날짜 없음"
    return row


def _cls_key(cls):
    """반 이름 정렬: '1-10' 이 '1-2' 뒤에 오게 숫자는 숫자로."""
    return [(0, int(x), "") if x.isdigit() else (1, 0, x) for x in re.split(r"(\d+)", str(cls)) if x]


def _headline(rows, kind):
    """칸 오른쪽 위 한 줄."""
    need = sum(1 for r in rows for a in r["absent"] if not a["status"])
    if rows and all(r["state"] == "done" for r in rows):
        return "ok", "끝" + (f" · 결시 확인 {need}" if need else "")
    grading = [r for r in rows if r["state"] in ("done", "now") and r["count"] is not None]
    if grading:
        fin = sum(1 for r in rows if r["state"] == "done")
        word = "응답" if kind == "self" else "채점"
        return "ac", f"{word} {fin}/{len(rows)}반"
    late = [r["cls"] for r in rows if r["state"] == "now"]
    if late and kind == "perf":
        return "warn", f"{late[0]}{f' 외 {len(late) - 1}반' if len(late) > 1 else ''} 채점 전"
    soon = [r for r in rows if r["state"] in ("soon", "open")]
    if soon:
        r = soon[0]
        return "warn", f"{r['cls']} {r['label']}" + (f" {r['period']}교시" if r["period"] else "")
    return "", "시행 전"


def board(db, year=None, term=None, today=None, config=None):
    """→ {year, term, now, cards:[...], counts:{grading, week, absent, empty}, todo:[이 학기 칸이 없는 과목], others:[다른 학기 과목], terms:{과목: 학기 수}}."""
    y0, t0 = evalplan.current_term()
    year, term = int(year or y0), int(term or t0)
    today = today or date.today()
    cards = []
    exams = evalexport.list_evals(db)
    subjects = evalterm.subjects_in(db, year, term)   # 고른 학기에 가르치는 과목만(12-22 "학기 구분도 필요해")
    for sub in subjects:
        plan = db.one("SELECT * FROM eval_plan WHERE subject_id = ? AND year = ? AND term = ?", (sub["id"], year, term))
        if not plan:
            continue
        g = evalrun.grade_of(sub["grade"])
        for a in evalplan.areas(db, plan["id"]):
            if a["kind"] != "perf" or a["owner"] == "other":
                continue
            classes, _ = evalrun.area_classes(db, a["id"])
            runs = {r["cls"]: r for r in evalrun.runs(db, a["id"])["classes"]}
            drafts = db.query("SELECT id, title, sheet FROM eval_draft WHERE area_id = ? ORDER BY id", (a["id"],))
            ws = evalexport.linked_ws(db, a["id"], [d["id"] for d in drafts], exams)   # 태블릿 답을 넘겨받은 채점 평가는 저절로 이어짐
            grading = _grading(db, ws, g, config, year) if ws else {}
            took = next((w.get("draft") for w in exams if w["id"] == ws), None)   # 답을 넘긴 작업대 평가(한 줄에 평가가 둘 이상일 때 그것을 엶)
            tablet = {}
            for d in drafts:
                for k, v in _tablet(db, d["id"], g, config).items():
                    tablet.setdefault(k, v)
            marks = _absence(db, a["id"])
            when = (a.get("when_text") or "").strip()
            when = (when, plan_day(when, year), plan_week(when, year))
            gone = evaldaypick.gone_classes(db, a["id"], runs, today)
            rows = [_row(c, runs.get(c, {}), grading.get(c), tablet.get(c), today, marks, a["id"], when)
                    for c in classes + [c for c in list(grading) + list(tablet) if c not in classes]]
            for r in rows:
                if r["cls"] in gone and r["count"] is None and r["state"] in ("plan", "soon"):   # 교체·학사일정이 바뀌어 그 수업이 없어짐
                    r["label"], r["period"], r["gone"] = f"{r['label']} 수업 없음", "", True
            tone, head = _headline(rows, "perf")
            cards.append({"kind": "perf", "area_id": a["id"], "label": a["label"], "title": a["title"] or a["label"],
                          "subject": sub["name"], "subject_id": sub["id"], "grade": sub["grade"], "teachers": sub["teachers"],
                          "draft_id": took if any(d["id"] == took for d in drafts) else drafts[0]["id"] if drafts else None, "ws": ws,
                          "tone": tone, "head": head, "rows": rows})
        if plan.get("self_id"):
            d = db.one("SELECT id, title FROM eval_draft WHERE id = ?", (plan["self_id"],))
            if d:
                t = _tablet(db, d["id"], g, config)
                rows = [_row(c, {}, None, v, today, {}, 0) for c, v in sorted(t.items(), key=lambda kv: _cls_key(kv[0]))]   # 1-1·1-2·1-3 차례로
                for r in rows:
                    r["absent"] = []
                    if r["state"] == "now":
                        r["state"], r["label"] = ("done", "✓ 다 냄") if r["count"] >= (r["total"] or 0) else ("done", "마감")   # 닫은 반은 더 받지 않음(점검 78)
                    elif r["state"] == "open":
                        r["label"] = "받는 중"
                done = sum(r["count"] or 0 for r in rows)
                total = sum(r["total"] or 0 for r in rows)
                cards.append({"kind": "self", "area_id": None, "label": "자기 평가서", "title": d["title"],
                              "subject": sub["name"], "subject_id": sub["id"], "grade": sub["grade"], "teachers": sub["teachers"],
                              "draft_id": d["id"], "ws": "", "tone": "", "head": f"응답 {done}/{total}" if rows else "올리기 전",
                              "rows": rows})
    week_end = today + timedelta(days=6 - today.weekday())
    counts = {
        "grading": sum(1 for c in cards if c["kind"] == "perf" for r in c["rows"] if r["state"] == "now"),
        "week": sum(1 for c in cards for r in c["rows"] if (r["planned"] and today.isoformat() <= r["planned"] <= week_end.isoformat())
                    or (r.get("week") and r["week"][0] <= today.isoformat() <= r["week"][1])),
        "absent": sum(1 for c in cards for r in c["rows"] for a in r["absent"] if not a["status"]),
        # 계획서 '시기'만 있고 반 날짜를 안 정한 반도 빈 반 (전에는 0 이라 '모든 반 날짜가 있어요'로 보였음, 12-28)
        "empty": sum(1 for c in cards if c["kind"] == "perf" for r in c["rows"] if r["state"] == "none" or r.get("from_plan")),
    }
    # 이 학기 계획서에 내 수행평가 줄이 아직 없는 과목 → 브리핑에 '평가계획서 쓰기' 줄로(12-22 "과목 생성하고 평가 계획서 작성부터 순서대로")
    has = {c["subject_id"] for c in cards if c.get("subject_id")}
    todo = [{"id": s["id"], "name": s["name"], "grade": s["grade"]} for s in subjects if s["id"] not in has]
    # 계획서 줄에 안 붙은 평가(점검 116: 만들어도 브리핑에 안 보였음)
    loose = [{"id": d["id"], "title": d["title"]} for d in db.query("SELECT id, title FROM eval_draft WHERE subject_id IS NULL AND area_id IS NULL ORDER BY updated_at DESC, id DESC LIMIT 8")]
    return {"year": year, "term": term, "now": [y0, t0], "loose": loose, "cards": cards, "counts": counts, "todo": todo, "trash": evalterm.trash_count(db),
            "others": evalterm.others(db, year, term),
            "terms": {s["id"]: len(evalterm.terms_of(db, s["id"])) for s in subjects}}


def set_absence(db, area_id, who, cls, no, status, retake=""):
    evalplan.get_area(db, area_id)
    if status not in STATUSES:
        raise DashError("인정·미인정·재응시 중에서 골라 주세요.")
    if not isinstance(who, str) or not 0 < len(who) <= 200:
        raise DashError("어느 학생인지 알 수 없어요. 화면을 새로 고친 뒤 다시 해 주세요.")
    if not isinstance(cls, str) or not cls.strip() or not isinstance(no, int) or no < 0:
        raise DashError("반·번호가 잘못되었어요.")
    retake = str(retake or "")[:10]
    if retake:
        try:
            date.fromisoformat(retake)
        except ValueError as e:
            raise DashError("재응시 날짜가 맞지 않아요.") from e
    if not status:
        db.execute("DELETE FROM eval_absent WHERE area_id = ? AND who = ?", (area_id, who))
        return {"ok": True}
    db.execute("INSERT INTO eval_absent (area_id, who, cls, no, status, retake, updated_at) VALUES (?,?,?,?,?,?,?) "
               "ON CONFLICT(area_id, who) DO UPDATE SET cls = excluded.cls, no = excluded.no, status = excluded.status, "
               "retake = excluded.retake, updated_at = excluded.updated_at",
               (area_id, who, cls.strip(), no, status, retake if status == "재응시" else "", _now()))
    return {"ok": True}


def settle_absence(db, area_id, cls, old, who="", no=0):
    """누구 것인지 모르는 결시 표시(old = {who} 또는 옛 차례 {no})를 고른 학생(who)에게 옮기거나, who 가 비면 지움."""
    evalplan.get_area(db, area_id)
    old = old if isinstance(old, dict) else {}
    if old.get("who"):
        where, args = "eval_absent WHERE area_id = ? AND who = ?", (area_id, str(old["who"]))
    else:
        where, args = "eval_absence WHERE area_id = ? AND cls = ? AND no = ?", (area_id, str(cls or ""), old.get("no"))
    r = db.one(f"SELECT status, retake FROM {where}", args)
    if not r:
        raise DashError("이미 처리한 표시예요. 화면을 새로 고쳐 주세요.")
    if who:
        set_absence(db, area_id, who, cls, no, r["status"], r["retake"])
    db.execute(f"DELETE FROM {where}", args)
    return {"ok": True}


def link(db, area_id, ws):
    """영역 줄 ↔ 채점 앱 평가 잇기(ws 가 비면 끊기 — 태블릿 답으로 저절로 이어지는 것도 막게 빈 줄을 남김, 점검 54)."""
    evalplan.get_area(db, area_id)
    ws = str(ws or "").strip()
    if ws and not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", ws):
        raise DashError("채점 평가 번호가 잘못되었어요.")
    db.execute("INSERT INTO eval_link (area_id, ws, updated_at) VALUES (?,?,?) ON CONFLICT(area_id) DO UPDATE SET "
               "ws = excluded.ws, updated_at = excluded.updated_at", (area_id, ws, _now()))
    return {"ok": True}
