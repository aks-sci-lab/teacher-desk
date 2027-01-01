"""학기마다 과목·과목 지우기(2026-12-22 선생님 "평가에서 과목 삭제 기능도 만들어줘" + "학기 구분도 필요해").

- 과목(eval_subject)은 학기를 넘어 하나. 그 학기에 가르치는지는 eval_term_subject 줄로 적음(브리핑은 고른 학기 과목만).
  학기 줄이 없는 과목(옛 과목)은 계획서에 내용이 있는 학기(없으면 지금 학기)로 채움.
- 이 학기에서 빼기: 그 학기 계획서·영역 줄·반별 날짜·결시 처리·세특을 보관함으로 옮김. 붙은 평가는 '계획서에 안 붙은 평가'로.
- 과목 전체 지우기: 모든 학기 계획서 + 과목 줄을 보관함으로. 평가(블록·학생 답·클라우드 답)는 지우지 않음.
- 보관함(eval_trash)은 30일 뒤 저절로 비움. 되돌리기는 같은 번호로 다시 넣음(AUTOINCREMENT 라 번호가 겹치지 않음).
- 평가 하나 지우기(2026-12-24): 블록·채점 기준·반 칩·원본 문서도 같은 보관함으로(delete_draft). 클라우드 평가와 받은 답은 그대로.
- 평가·설문이 열려 있거나 예약돼 있으면 지우지 않음(먼저 닫기).
"""

import json
import shutil
from datetime import datetime, timedelta
from pathlib import Path

from . import evalplan, evalwb

KEEP_DAYS = 30


class TermError(Exception):
    pass


def _now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _term(year, term):
    y, t = int(year), int(term)
    if not (2000 <= y <= 2100 and t in (1, 2)):
        raise TermError("학년도·학기가 맞지 않아요.")
    return y, t


def _qs(ids):
    return ",".join("?" * len(ids))


def _has_content(db, pid):
    p = db.one("SELECT note, src_name, self_id FROM eval_plan WHERE id = ?", (pid,))
    if not p:
        return False
    if (p["note"] or "").strip() or p["src_name"] or p["self_id"]:
        return True
    return bool(db.one("SELECT 1 FROM eval_area WHERE plan_id = ? LIMIT 1", (pid,)))


def backfill(db):
    """학기 줄이 하나도 없는 과목(옛 과목·다른 길로 만든 과목)을 내용 있는 계획서 학기에(없으면 지금 학기에) 넣음.
    과목은 늘 학기 하나 이상에 있음(마지막 학기는 '이 학기에서 빼기' 대신 '과목 지우기')."""
    y0, t0 = evalplan.current_term()
    with db.lock, db.conn:
        for s in db.conn.execute("SELECT id FROM eval_subject WHERE id NOT IN (SELECT subject_id FROM eval_term_subject)").fetchall():
            sid = s[0]
            terms = [(p[1], p[2]) for p in db.conn.execute("SELECT id, year, term FROM eval_plan WHERE subject_id = ?", (sid,)).fetchall()
                     if _has_content(db, p[0])] or [(y0, t0)]
            for y, t in terms:
                db.conn.execute("INSERT OR IGNORE INTO eval_term_subject (subject_id, year, term, created_at) VALUES (?,?,?,?)",
                                (sid, y, t, _now()))


def terms_of(db, sid):
    """그 과목이 있는 학기들(학기 줄 + 내용 있는 계획서), 오래된 차례."""
    ts = {(r["year"], r["term"]) for r in db.query("SELECT year, term FROM eval_term_subject WHERE subject_id = ?", (sid,))}
    ts |= {(p["year"], p["term"]) for p in db.query("SELECT id, year, term FROM eval_plan WHERE subject_id = ?", (sid,))
           if _has_content(db, p["id"])}
    return sorted(ts)


def subjects_in(db, year, term):
    """그 학기에 가르치는 과목(학기 줄이 있거나 그 학기 계획서에 내용이 있음), 과목 차례대로."""
    backfill(db)
    y, t = _term(year, term)
    out = []
    for s in evalplan.list_subjects(db):
        if db.one("SELECT 1 FROM eval_term_subject WHERE subject_id = ? AND year = ? AND term = ?", (s["id"], y, t)):
            out.append(s)
            continue
        p = db.one("SELECT id FROM eval_plan WHERE subject_id = ? AND year = ? AND term = ?", (s["id"], y, t))
        if p and _has_content(db, p["id"]):
            out.append(s)
    return out


def others(db, year, term):
    """이 학기에 없는 과목 → '지난 학기 과목 이어 쓰기' 칩(가장 가까운 학기 이름 붙임)."""
    here = {s["id"] for s in subjects_in(db, year, term)}
    out = []
    for s in evalplan.list_subjects(db):
        if s["id"] in here:
            continue
        ts = terms_of(db, s["id"])
        last = f"{ts[-1][0]} {ts[-1][1]}학기" if ts else ""
        out.append({"id": s["id"], "name": s["name"], "grade": s["grade"], "last": last})
    return out


def join(db, sid, year, term):
    evalplan.get_subject(db, sid)
    y, t = _term(year, term)
    backfill(db)
    db.execute("INSERT OR IGNORE INTO eval_term_subject (subject_id, year, term, created_at) VALUES (?,?,?,?)", (sid, y, t, _now()))
    return {"ok": True}


# ---------------------------------------------------------------- 딸린 자료 세기
def _plans(db, sid, year=None, term=None):
    if year is None:
        return db.query("SELECT * FROM eval_plan WHERE subject_id = ? ORDER BY year, term", (sid,))
    return db.query("SELECT * FROM eval_plan WHERE subject_id = ? AND year = ? AND term = ?", (sid, year, term))


def _area_ids(db, pids):
    if not pids:
        return []
    return [r["id"] for r in db.query(f"SELECT id FROM eval_area WHERE plan_id IN ({_qs(pids)})", pids)]


def _drafts(db, sid, area_ids, whole):
    """이 과목(whole)이나 이 학기 영역 줄에 붙은 평가 번호."""
    ids = set()
    if area_ids:
        ids |= {r["id"] for r in db.query(f"SELECT id FROM eval_draft WHERE area_id IN ({_qs(area_ids)})", area_ids)}
    if whole:
        ids |= {r["id"] for r in db.query("SELECT id FROM eval_draft WHERE subject_id = ?", (sid,))}
    return sorted(ids)


def _open_ids(db, eids):
    """학생에게 열려 있거나 열기로 예약한 클라우드 평가 번호."""
    if not eids:
        return set()
    return {r["eval_id"] for r in db.query(f"SELECT eval_id FROM eval_cloud WHERE status = 'open' AND eval_id IN ({_qs(eids)})", eids)} | \
           {r["eval_id"] for r in db.query(f"SELECT eval_id FROM eval_sched WHERE eval_id IN ({_qs(eids)})", eids)}


def usage(db, sid, year=None, term=None):
    """지우기 전에 보여 줄 수: 계획서·평가 줄·붙은 평가·학생 답·세특, 열린 평가 이름(있으면 지우지 않음)."""
    sub = evalplan.get_subject(db, sid)
    whole = year is None
    if not whole:
        year, term = _term(year, term)
    plans = _plans(db, sid, year, term)
    pids = [p["id"] for p in plans]
    aids = _area_ids(db, pids)
    dids = _drafts(db, sid, aids, whole)
    self_ids = [p["self_id"] for p in plans if p["self_id"]]
    dids = sorted(set(dids) | set(self_ids))   # 계획서에 붙은 자기 평가서도 그 몫
    evs = db.query(f"SELECT eval_id, draft_id FROM eval_class WHERE draft_id IN ({_qs(dids)})", dids) if dids else []
    eids = [e["eval_id"] for e in evs]
    answers = db.one(f"SELECT COUNT(DISTINCT eval_id || '|' || code) AS n FROM eval_answer WHERE eval_id IN ({_qs(eids)})", eids)["n"] if eids else 0
    open_ids = _open_ids(db, eids)
    open_drafts = sorted({e["draft_id"] for e in evs if e["eval_id"] in open_ids})
    titles = [r["title"] or "이름 없는 평가" for r in db.query(
        f"SELECT title FROM eval_draft WHERE id IN ({_qs(open_drafts)}) ORDER BY id", open_drafts)] if open_drafts else []
    sk = "SELECT COUNT(*) AS n FROM eval_seteuk WHERE subject_id = ? AND TRIM(text) != ''"
    seteuk = db.one(sk, (sid,))["n"] if whole else db.one(sk + " AND year = ? AND term = ?", (sid, year, term))["n"]
    filled = [p for p in plans if _has_content(db, p["id"])]
    terms = terms_of(db, sid)
    return {"subject": sub, "year": year, "term": term,
            "plans": len(filled), "areas": len(aids), "drafts": len(dids), "answers": answers, "seteuk": seteuk,
            "open": titles, "open_drafts": open_drafts, "terms": [f"{y} {t}학기" for y, t in terms],
            "empty": not (filled or dids or seteuk)}


# ---------------------------------------------------------------- 보관함으로 옮기기·되돌리기
def _take(conn, out, table, where, args):
    cur = conn.execute(f"SELECT * FROM {table} WHERE {where}", args)
    cols = [c[0] for c in cur.description]
    rows = [dict(zip(cols, r)) for r in cur.fetchall()]
    if rows:
        out.setdefault(table, []).extend(rows)
        conn.execute(f"DELETE FROM {table} WHERE {where}", args)


def _take_plan(conn, out, p):
    pid = p["id"]
    aids = [r[0] for r in conn.execute("SELECT id FROM eval_area WHERE plan_id = ?", (pid,)).fetchall()]
    if aids:
        q = _qs(aids)
        for table in ("eval_run", "eval_link", "eval_absence", "eval_absent"):
            _take(conn, out, table, f"area_id IN ({q})", aids)
        links = conn.execute(f"SELECT id, area_id FROM eval_draft WHERE area_id IN ({q})", aids).fetchall()
        out.setdefault("draft_area", []).extend([[r[0], r[1]] for r in links])
        conn.execute(f"UPDATE eval_draft SET area_id = NULL WHERE area_id IN ({q})", aids)
        _take(conn, out, "eval_area", "plan_id = ?", (pid,))
    _take(conn, out, "eval_plan", "id = ?", (pid,))


def _check_open(db, sid, year, term):
    u = usage(db, sid, year, term)
    if u["open"]:
        names = " · ".join(u["open"][:3]) + (f" 외 {len(u['open']) - 3}개" if len(u["open"]) > 3 else "")
        raise TermError(f"학생이 답하는 중인 평가가 있어요({names}). 그 평가를 먼저 닫은 뒤 다시 해 주세요.")
    return u


def _move_src(data_dir, pids, to_trash):
    if not data_dir:
        return
    src = Path(data_dir) / "eval_plan_src"
    bin_ = src / ".trash"
    a, b = (src, bin_) if to_trash else (bin_, src)
    if not a.is_dir():
        return
    for pid in pids:
        for f in a.glob(f"{int(pid)}.*"):
            b.mkdir(parents=True, exist_ok=True)
            shutil.move(str(f), str(b / f.name))


def leave_term(db, sid, year, term, data_dir=None):
    """이 학기에서만 빼기 → 보관함 번호."""
    sub = evalplan.get_subject(db, sid)
    y, t = _term(year, term)
    if terms_of(db, sid) in ([], [(y, t)]):
        raise TermError("이 학기에만 있는 과목이에요. 빼려면 '과목 지우기'를 써 주세요.")
    _check_open(db, sid, y, t)
    out = {}
    with db.lock, db.conn:
        plans = db.conn.execute("SELECT id FROM eval_plan WHERE subject_id = ? AND year = ? AND term = ?", (sid, y, t)).fetchall()
        for p in plans:
            _take_plan(db.conn, out, {"id": p[0]})
        for table in ("eval_seteuk", "eval_seteuk_src", "eval_term_subject"):
            _take(db.conn, out, table, "subject_id = ? AND year = ? AND term = ?", (sid, y, t))
        tid = db.conn.execute("INSERT INTO eval_trash (kind, subject_id, year, term, label, data, deleted_at) VALUES (?,?,?,?,?,?,?)",
                              ("term", sid, y, t, f"{sub['name']} · {y} {t}학기", json.dumps(out, ensure_ascii=False), _now())).lastrowid
    _move_src(data_dir, [p[0] for p in plans], True)
    return {"ok": True, "trash_id": tid}


def delete_subject(db, sid, data_dir=None):
    """과목 전체 지우기(모든 학기) → 보관함 번호. 평가·학생 답은 그대로('계획서에 안 붙은 평가')."""
    sub = evalplan.get_subject(db, sid)
    _check_open(db, sid, None, None)
    out = {}
    with db.lock, db.conn:
        plans = db.conn.execute("SELECT id FROM eval_plan WHERE subject_id = ?", (sid,)).fetchall()
        for p in plans:
            _take_plan(db.conn, out, {"id": p[0]})
        links = db.conn.execute("SELECT id FROM eval_draft WHERE subject_id = ?", (sid,)).fetchall()
        out["draft_subject"] = [r[0] for r in links]
        db.conn.execute("UPDATE eval_draft SET subject_id = NULL WHERE subject_id = ?", (sid,))
        for table in ("eval_seteuk", "eval_seteuk_src", "eval_term_subject"):
            _take(db.conn, out, table, "subject_id = ?", (sid,))
        _take(db.conn, out, "eval_subject", "id = ?", (sid,))
        tid = db.conn.execute("INSERT INTO eval_trash (kind, subject_id, year, term, label, data, deleted_at) VALUES (?,?,?,?,?,?,?)",
                              ("subject", sid, 0, 0, sub["name"], json.dumps(out, ensure_ascii=False), _now())).lastrowid
    _move_src(data_dir, [p[0] for p in plans], True)
    return {"ok": True, "trash_id": tid}


def draft_usage(db, did):
    """평가 하나를 지우기 전에: 열려 있는지·받은 학생 답 수."""
    d = evalwb.get_draft(db, did)
    eids = sorted({r["eval_id"] for r in db.query("SELECT eval_id FROM eval_class WHERE draft_id = ?", (did,))} | ({d["eval_id"]} if d.get("eval_id") else set()))
    n = db.one(f"SELECT COUNT(DISTINCT eval_id || '|' || code) AS n FROM eval_answer WHERE eval_id IN ({_qs(eids)})", eids)["n"] if eids else 0
    return {"title": d["title"], "open": bool(_open_ids(db, eids)), "answers": n}


def _move_draft_src(data_dir, did, to_trash):
    """붙여 둔 원본 문서도 함께(eval_src ↔ eval_src/.trash)."""
    if not data_dir:
        return
    src = evalwb.src_dir(data_dir)
    a, b = (src, src / ".trash") if to_trash else (src / ".trash", src)
    for f in a.glob(f"{int(did)}.*") if a.is_dir() else []:
        b.mkdir(parents=True, exist_ok=True)
        shutil.move(str(f), str(b / f.name))


def delete_draft(db, did, data_dir=None):
    """평가 하나 지우기 → 보관함 번호. 열려 있거나 예약된 평가는 막음. 클라우드 평가·받은 답은 그대로."""
    u = draft_usage(db, did)
    if u["open"]:
        raise TermError("학생이 답하는 중이거나 열기로 예약한 평가예요. 평가를 먼저 닫은 뒤 지워 주세요.")
    out = {}
    with db.lock, db.conn:
        out["self_plans"] = [r[0] for r in db.conn.execute("SELECT id FROM eval_plan WHERE self_id = ?", (did,)).fetchall()]
        db.conn.execute("UPDATE eval_plan SET self_id = NULL WHERE self_id = ?", (did,))   # 학기 자기 평가서였으면
        _take(db.conn, out, "eval_draft", "id = ?", (did,))
        _take(db.conn, out, "eval_class", "draft_id = ?", (did,))
        _take(db.conn, out, "eval_help", "draft_id = ?", (did,))   # 학생 AI 에 줄 문제·해설
        tid = db.conn.execute("INSERT INTO eval_trash (kind, subject_id, year, term, label, data, deleted_at) VALUES (?,?,?,?,?,?,?)",
                              ("draft", 0, 0, 0, u["title"], json.dumps(out, ensure_ascii=False), _now())).lastrowid
    _move_draft_src(data_dir, did, True)
    return {"ok": True, "trash_id": tid}


def _restore_draft(db, r, data, data_dir):
    """평가를 같은 번호로 되돌림. 그 사이 과목·계획서 줄이 없어졌으면 '계획서에 안 붙은 평가'로."""
    note = ""
    with db.lock, db.conn:
        has = lambda table, i: i and db.conn.execute(f"SELECT 1 FROM {table} WHERE id = ?", (i,)).fetchone()   # noqa: E731
        for d in data.get("eval_draft", []):
            if d.get("area_id") and not has("eval_area", d["area_id"]):
                d["area_id"], note = None, "되돌렸어요. 붙어 있던 계획서 줄이 없어 '계획서에 안 붙은 평가'에 두었어요."
            if d.get("subject_id") and not has("eval_subject", d["subject_id"]):
                d["subject_id"], note = None, "되돌렸어요. 과목이 없어 '계획서에 안 붙은 평가'에 두었어요."
        for table in ("eval_draft", "eval_class", "eval_help"):
            for row in data.get(table, []):
                cols = list(row)
                db.conn.execute(f"INSERT OR REPLACE INTO {table} ({','.join(cols)}) VALUES ({_qs(cols)})", [row[c] for c in cols])
        for d in data.get("eval_draft", []):
            for pid in data.get("self_plans", []):
                cur = db.conn.execute("UPDATE eval_plan SET self_id = ? WHERE id = ? AND self_id IS NULL", (d["id"], pid))
                if not cur.rowcount and not note:
                    note = "되돌렸어요. 이 학기 자기 평가서가 이미 새로 있어(또는 계획서가 없어) 평가만 되돌렸어요."
        db.conn.execute("DELETE FROM eval_trash WHERE id = ?", (r["id"],))
    for d in data.get("eval_draft", []):
        _move_draft_src(data_dir, d["id"], False)
    return {"ok": True, "kind": "draft", "note": note}


ORDER = ("eval_subject", "eval_plan", "eval_area", "eval_run", "eval_link", "eval_absence", "eval_absent",
         "eval_seteuk", "eval_seteuk_src", "eval_term_subject")


def restore(db, trash_id, data_dir=None):
    purge(db, data_dir)
    r = db.one("SELECT * FROM eval_trash WHERE id = ?", (trash_id,))
    if not r:
        raise TermError("보관함에 없어요(30일이 지나 비워졌을 수 있어요).")
    data = json.loads(r["data"])
    if r["kind"] == "draft":
        return _restore_draft(db, r, data, data_dir)
    with db.lock, db.conn:
        if r["kind"] == "term" and not db.conn.execute("SELECT 1 FROM eval_subject WHERE id = ?", (r["subject_id"],)).fetchone():
            raise TermError("과목이 지워져 있어요. 과목을 먼저 되돌려 주세요.")
        for p in data.get("eval_plan", []):   # 그 사이 같은 학기 빈 계획서가 새로 생겼으면 치움
            old = db.conn.execute("SELECT id FROM eval_plan WHERE subject_id = ? AND year = ? AND term = ?",
                                  (p["subject_id"], p["year"], p["term"])).fetchone()
            if old:
                if db.conn.execute("SELECT 1 FROM eval_area WHERE plan_id = ?", (old[0],)).fetchone():
                    raise TermError(f"{p['year']} {p['term']}학기에 새 계획서가 있어 되돌릴 수 없어요.")
                db.conn.execute("DELETE FROM eval_plan WHERE id = ?", (old[0],))
        for table in ORDER:
            for row in data.get(table, []):
                cols = list(row)
                db.conn.execute(f"INSERT OR REPLACE INTO {table} ({','.join(cols)}) VALUES ({_qs(cols)})", [row[c] for c in cols])
        for p in data.get("eval_plan", []):   # 그 사이 지운 자기 평가서를 가리키지 않게
            db.conn.execute("UPDATE eval_plan SET self_id = NULL WHERE id = ? AND self_id NOT IN (SELECT id FROM eval_draft)", (p["id"],))
        for did in data.get("draft_subject", []):
            db.conn.execute("UPDATE eval_draft SET subject_id = ? WHERE id = ? AND subject_id IS NULL", (r["subject_id"], did))
        for did, aid in data.get("draft_area", []):
            db.conn.execute("UPDATE eval_draft SET area_id = ? WHERE id = ? AND area_id IS NULL", (aid, did))
        db.conn.execute("DELETE FROM eval_trash WHERE id = ?", (trash_id,))
    _move_src(data_dir, [p["id"] for p in data.get("eval_plan", [])], False)
    return {"ok": True, "subject_id": r["subject_id"], "year": r["year"], "term": r["term"]}


def trash(db, data_dir=None):
    purge(db, data_dir)
    today = datetime.now()
    left = lambda s: max(1, KEEP_DAYS - (today - datetime.strptime(s, "%Y-%m-%d %H:%M:%S")).days)   # noqa: E731
    return [{"id": r["id"], "kind": r["kind"], "label": r["label"], "deleted_at": r["deleted_at"], "left": left(r["deleted_at"])}
            for r in db.query("SELECT id, kind, label, deleted_at FROM eval_trash ORDER BY id DESC")]


def trash_count(db):
    cut = (datetime.now() - timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d %H:%M:%S")
    return db.one("SELECT COUNT(*) AS n FROM eval_trash WHERE deleted_at >= ?", (cut,))["n"]


def purge(db, data_dir=None, now=None):
    """30일 지난 보관함 비우기(계획서 파일·평가 원본 문서도)."""
    cut = ((now or datetime.now()) - timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d %H:%M:%S")
    old = db.query("SELECT id, data FROM eval_trash WHERE deleted_at < ?", (cut,))
    for r in old:
        if data_dir:
            data = json.loads(r["data"])
            for bin_, rows in ((Path(data_dir) / "eval_plan_src" / ".trash", data.get("eval_plan", [])), (evalwb.src_dir(data_dir) / ".trash", data.get("eval_draft", []))):
                for p in rows:
                    for f in bin_.glob(f"{int(p['id'])}.*") if bin_.is_dir() else []:
                        f.unlink()
        db.execute("DELETE FROM eval_trash WHERE id = ?", (r["id"],))
    return len(old)
