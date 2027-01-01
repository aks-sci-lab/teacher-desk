"""과목 세특 한 번에 쓰기 (선생님 2026-12-16 "수행평가가 두개 이상이고 학생의 소감도 세부능력 특기사항에 한번에 들어가도록 하고싶어").

과목·학기 하나에 학생마다 세특 한 편을 씁니다. 근거 자료(source)는
① 그 학기 계획서의 내 수행평가 줄마다 이어진 채점 앱 평가(evalexport.linked_ws: 손으로 이은 것·태블릿 답을 넘겨받은 것): 점수·요소 수준·채점 의견·그 평가 세특 초안·
   학생 보고서 정리·교사 메모 (평가 브리핑 칸의 ⋯ 로 잇기)
② 데스크 학기 자기 평가서(계획서 self_id)의 받아 온 답
③ 더한 자료(eval_seteuk_src): 자기 평가서 웹앱에서 불러온 글·엑셀/CSV 표 — desk/seteuk_src.py
학생은 (맞춘 반, 번호)로 맞춥니다(evalrun.norm_class, 채점 앱은 evalexport.student_pages).
③ 은 학생이 쓴 이름도 맞춰 보고, 다르면 넣지 않고 보여 줍니다(desk/seteuk_who.py).
AI 에는 이름·학번을 보내지 않고(근거 글 속 이름은 '(이 학생)'·'(다른 학생)', desk/seteuk_text.py), 데스크 AI 설정 하나(ai.ask, 외부면 privacy 가 한 번 더 가림)로 씁니다.
글은 이 PC desk.db(eval_seteuk)에만 둡니다.
"""

import hashlib
import json
import re
import threading
from datetime import datetime

from . import ai, evalexport, evalplan, evalrun, seteuk_who
from .seteuk_text import NO_MEMO, TEXT_MAX, TONE, mask, no_codes, parse_answer, plain_labels, shrink, strange_nums, tidy

DEF_CHARS = 500           # 나이스 과목 세특 한도(공백 포함 500자 = 1,500바이트)
MAX_CHARS = 1500
NOTE_MAX = 300
MEMO_MAX = 1000
CTX_MAX = 1500            # 수행평가 하나의 설명(문항·성취기준) 글자 한도
LINE_MAX = 1500           # 근거 한 줄 글자 한도
EVID_MAX = 12000          # 학생 한 명 근거 글 한도
_LOCK = threading.Lock()
MEMO_LINE = "선생님 메모(이 평가): "   # 채점 앱의 교사 메모
_HAS_MEMO = re.compile(r"^\W*" + re.escape(MEMO_LINE), re.M)


class SeteukError(Exception):
    pass


def _now():
    return datetime.now().isoformat(timespec="seconds")


def neis_bytes(text):
    """나이스 글자 셈(어림): 한글 등 3바이트, 영문·숫자·기호·빈칸 1바이트, 줄바꿈 2바이트."""
    n = 0
    for c in str(text or "").replace("\r\n", "\n"):
        n += 2 if c == "\n" else 1 if ord(c) < 128 else 3
    return n


def cls_key(cls):
    """반 이름 정렬: '1-10' 이 '1-2' 뒤에."""
    return [(0, int(x), "") if x.isdigit() else (1, 0, x) for x in re.split(r"(\d+)", str(cls)) if x]


def _num(v):
    try:
        return float(v) if v not in ("", None) else None
    except (TypeError, ValueError):
        return None


def _fmt(v):
    return f"{v:g}" if isinstance(v, float) else str(v)


def _clip(t, n=LINE_MAX):
    t = re.sub(r"[ \t]+", " ", str(t or "")).strip()
    return t if len(t) <= n else t[:n] + "…"


# ---------------------------------------------------------------- 설정(과목·학기마다)
def _mkey(sid, year, term):
    return f"seteuk:{int(sid)}:{int(year)}:{int(term)}"


def get_opts(db, sid, year, term):
    o = db.get_meta(_mkey(sid, year, term), {}) or {}
    return {"chars": int(o.get("chars") or DEF_CHARS), "note": str(o.get("note") or ""),
            "off": [str(k) for k in o.get("off") or []],
            "who": o.get("who") if isinstance(o.get("who"), dict) else {}}


def save_opts(db, sid, year, term, body):
    o = get_opts(db, sid, year, term)
    if "chars" in body:
        try:
            c = int(body["chars"])
        except (TypeError, ValueError) as e:
            raise SeteukError("글자 수는 숫자로 넣어 주세요.") from e
        if not 100 <= c <= MAX_CHARS:
            raise SeteukError(f"글자 수는 100~{MAX_CHARS}자 사이로 넣어 주세요.")
        o["chars"] = c
    if "note" in body:
        o["note"] = str(body.get("note") or "").strip()[:NOTE_MAX]
    if "off" in body:
        o["off"] = [str(k)[:40] for k in (body.get("off") or [])][:50]
    if isinstance(body.get("who"), dict):   # 이름이 다른 글을 누구에게 넣을지(seteuk_who)
        o["who"] = seteuk_who.merge_opts(o["who"], body["who"])
    db.set_meta(_mkey(sid, year, term), o)
    return o


# ---------------------------------------------------------------- 근거 자료 모으기
def _sheet(db, ws):
    return evalexport._sheet(db, ws) or {}


def _exam_ctx(S, title):
    """수행평가 하나 설명: 문항·요소와 성취기준(학생 자료 없음)."""
    qs = []
    for q in S.get("qs") or []:
        if not isinstance(q, dict):
            continue
        rub = q.get("rub") or []
        if rub:
            names = " ".join(f"[{k + 1}]{e.get('name') or ''}" for k, e in enumerate(rub) if isinstance(e, dict))
            qs.append(f"- {q.get('text') or '활동'} (요소: {names})")
        else:
            qs.append(f"- {q.get('id')}번 {_clip(q.get('text'), 120)} ({_fmt(q.get('pts') or '')}점)")
    ids = {i for q in S.get("qs") or [] if isinstance(q, dict) for i in q.get("std") or []}
    std = [f"{s.get('code') or ''} {s.get('text') or ''}".strip() for s in S.get("std") or []
           if isinstance(s, dict) and s.get("id") in ids]
    out = (f"문항·평가 요소:\n" + "\n".join(qs) if qs else "") + (f"\n성취기준:\n" + "\n".join(std) if std else "")
    return _clip(out.strip(), CTX_MAX) if out.strip() else ""


HAND = "요소 수준 없음(선생님이 점수를 고침)"


def _hand(r, sc, pts):
    """선생님이 손으로 넣은 점수가 요소 점수 합과 어긋나는가 → 옛 '상·중·하'는 점수와 반대라 안 보냄
    (12-28 점검 145). 채점 앱의 ES.hand(web/exam/js/21-elemsum.js)와 같은 셈."""
    ok = r.get("sumOk") is not None and _num(r.get("sumOk")) == sc
    got = [_num(e.get("got")) for e in r.get("elems") or [] if isinstance(e, dict)]
    if not (r.get("tEdit") or ok) or not any(g is not None for g in got):
        return False
    total = round(sum(g or 0 for g in got), 2)
    return sc != total and sc != (total if pts is None else min(pts, total))


def _opinion(r):
    """채점 의견. 선생님이 점수를 바꾼 요소가 있으면 옛 의견이 고친 점수와 반대일 수 있어, 바꾸지 않은 요소의 의견만."""
    el = [e for e in r.get("elems") or [] if isinstance(e, dict)]
    kept = [e for e in el if e.get("ai") is None or _num(e.get("got")) == _num(e.get("ai"))]
    if len(kept) == len(el):
        return r.get("comment") or ""
    return " / ".join(f"{e.get('no')} {e['why']}" for e in kept if e.get("why"))


def _exam_lines(S, p, k):
    """채점 앱 답안지 한 학생 → 근거 줄들(점수는 수준 판단용, 세특에는 안 씀)."""
    if evalexport.is_absent(p):
        return ["결시(이 평가를 치르지 않음)"]
    lines, tot, mx, any_score = [], 0.0, 0.0, False
    res = p.get("res") or {}
    for q in S.get("qs") or []:
        if not isinstance(q, dict):
            continue
        r = res.get(q.get("id")) or {}
        sc, pts = _num(r.get("score")), _num(q.get("pts"))
        mx += pts or 0
        if sc is None:
            continue
        any_score = True
        tot += sc
        bits = [f"{_fmt(sc)}/{_fmt(pts) if pts is not None else '?'}점"]
        rub = q.get("rub") or []
        hand = _hand(r, sc, pts) and (rub or not r.get("ruling") or _num(r.get("sumOk")) == sc)
        if hand:
            bits.append(HAND)
        elif rub and isinstance(r.get("elems"), list):
            lv = [f"{(rub[j] if j < len(rub) and isinstance(rub[j], dict) else {}).get('name') or e.get('no') or j + 1} {e.get('lv') or '-'}"
                  for j, e in enumerate(r["elems"]) if isinstance(e, dict)]
            if lv:
                bits.append("요소 수준: " + ", ".join(lv))
        note = "" if hand else _opinion(r)
        if note:
            bits.append("채점 의견: " + _clip(note, 300))
        lines.append(f"{q.get('id')}번 " + " · ".join(bits))
    if any_score and mx:
        lines.insert(0, f"점수 합 {_fmt(round(tot, 2))}/{_fmt(mx)}점 (수준 판단용 — 세특에 점수는 쓰지 않음)")
    seks, memos, reps = evalexport.records(S)
    sek = seks.get(k) if k else None
    if isinstance(sek, dict) and str(sek.get("t") or "").strip():
        lines.append("이 평가에서 쓴 세특 초안: " + _clip(sek["t"]))
    for r in reps:
        if not isinstance(r, dict) or not k or r.get("pid") != k:
            continue
        a = r.get("ai") if isinstance(r.get("ai"), dict) else None
        if a:
            bits = [f"활동: {' / '.join(map(str, a.get('acts') or []))}"]
            if a.get("role"):
                bits.append(f"맡은 역할: {a['role']}")
            if a.get("learn"):
                bits.append(f"알게 된 점: {a['learn']}")
            ev = [f"\"{e.get('q')}\"" for e in a.get("evid") or [] if isinstance(e, dict) and e.get("q")]
            if ev:
                bits.append("원문 인용: " + " / ".join(ev[:4]))
            lines.append("학생 보고서 정리: " + _clip(" · ".join(bits)))
        elif str(r.get("text") or "").strip():
            lines.append("학생 보고서(원문 앞부분): " + _clip(r["text"], 1200))
    memo = str((memos.get(k) if k else "") or "").strip()
    if memo:
        lines.append(MEMO_LINE + _clip(memo, 500))
    return lines


def _int(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return 0


def _label_name(label, serial):
    """'16 김서윤' → '김서윤' (번호는 따로 보여 주므로 두 번 나오지 않게)."""
    return re.sub(rf"^0*{int(serial)}\s*번?(?=\s|$)\s*", "", str(label or "").strip())


def _self_desk(db, draft_id, grade0):
    """데스크 학기 자기 평가서(반 칩마다 클라우드 평가) → {(반, 번호): {name, lines}}."""
    from . import selfeval
    out = {}
    for c in db.query("SELECT eval_id, name FROM eval_class WHERE draft_id = ?", (draft_id,)):
        try:
            v = selfeval.view(db, c["eval_id"])
        except selfeval.SelfEvalError:
            continue
        items = [it for it in v["items"] if it["kind"] in ("lines", "scale", "choice", "table")]
        cls = evalrun.norm_class(c["name"], grade0)
        for s in v["students"]:
            lines = []
            for it in items:
                t = selfeval._answer_line(it, s["answers"].get(it["id"]))
                if t:
                    lines.append(f"{it.get('head') or it.get('ask') or it['id']}: {_clip(t)}")
            if s.get("serial") and lines:
                out[(cls, int(s["serial"]))] = {"name": _label_name(s.get("label"), s["serial"]), "lines": lines}
    return out


def collect(db, sid, year, term, config=None):
    """→ {subject, plan, grade, refs: {(반, 번호): 이름}, sources: [{key, kind, title, sub, ok, note, ctx, students: {(반, 번호): {name, lines}}}]}
    더한 자료에는 held(이름이 달라 안 넣은 글)도 있음 — seteuk_who.settle"""
    sub = evalplan.get_subject(db, sid)
    year, term = int(year), int(term)
    plan = db.one("SELECT * FROM eval_plan WHERE subject_id = ? AND year = ? AND term = ?", (sid, year, term))
    grade0 = evalrun.grade_of(sub["grade"])
    sources = []
    if plan:
        exams = evalexport.list_evals(db)
        for a in evalplan.areas(db, plan["id"]):
            if a["kind"] != "perf" or a["owner"] == "other":
                continue
            title = a["title"] or a["label"]
            src = {"key": f"perf:{a['id']}", "kind": "perf", "title": title, "sub": a["label"], "ok": False,
                   "note": "", "ctx": "", "students": {}}
            drafts = [r["id"] for r in db.query("SELECT id FROM eval_draft WHERE area_id = ? ORDER BY id", (a["id"],))]
            ws = evalexport.linked_ws(db, a["id"], drafts, exams)   # 태블릿 답을 넘겨받은 채점 평가는 저절로 이어짐(한눈에 보기와 같은 규칙)
            S = _sheet(db, ws) if ws else {}
            if not ws:
                src["note"] = "채점 앱 평가를 잇지 않았어요(평가 칸의 ⋯ 에서 잇기)"
            elif not S.get("pages"):
                src["note"] = "이은 채점 평가에 답안지가 없어요"
            else:
                src["ok"], src["note"] = True, evalexport.unsure(S)
                src["ctx"] = _exam_ctx(S, title)
                for p, k, cls, no, _sid, _g in evalexport.student_pages(S, grade0):
                    lines = _exam_lines(S, p, k)
                    name = str((p.get("stu") or {}).get("name") or "")
                    if lines:
                        src["students"][(cls, no)] = {"name": name, "lines": lines, "absent": evalexport.is_absent(p)}
                if not src["students"] and not src["note"]:
                    src["note"] = "아직 채점한 학생이 없어요"
            sources.append(src)
        if plan.get("self_id"):
            d = db.one("SELECT id, title FROM eval_draft WHERE id = ?", (plan["self_id"],))
            if d:
                st = _self_desk(db, d["id"], grade0)
                sources.append({"key": f"self:{d['id']}", "kind": "self", "title": d["title"] or "학기 자기 평가서",
                                "sub": "자기 평가서", "ok": bool(st), "note": "" if st else "받아 온 답이 없어요",
                                "ctx": "학생이 스스로 쓴 글", "students": st})
    for r in db.query("SELECT * FROM eval_seteuk_src WHERE subject_id = ? AND year = ? AND term = ? ORDER BY id",
                      (sid, year, term)):
        try:
            rows = json.loads(r["rows"] or "[]")
        except ValueError:
            rows = []
        st = {}
        for x in rows:
            k = (str(x.get("cls") or ""), _int(x.get("no")))
            if not k[0] or not k[1]:
                continue
            lines = [f"{h}: {_clip(t)}" if h else _clip(t) for h, t in x.get("lines") or [] if str(t).strip()]
            if lines:
                st.setdefault(k, []).append({"name": str(x.get("name") or ""), "lines": lines})
        kind = r["kind"]
        sources.append({"key": f"src:{r['id']}", "kind": kind, "id": r["id"], "title": r["title"] or r["ref"],
                        "sub": "자기 평가서 웹앱" if kind == "selfweb" else "표 파일", "ok": bool(st),
                        "note": "" if st else "학생 줄이 없어요", "at": r["updated_at"],
                        "ctx": "학생이 스스로 쓴 글" if kind == "selfweb" else "선생님이 넣은 표", "students": {}, "cands": st})
    refs = seteuk_who.refs(db, config, sources, year)
    seteuk_who.settle(sources, refs, get_opts(db, sid, year, term)["who"])
    return {"subject": sub, "refs": refs, "plan": plan, "grade": grade0, "year": year, "term": term, "sources": sources}


def _names(ctx):
    names = {v["name"].replace(" ", "") for s in ctx["sources"] for v in s["students"].values() if v.get("name")}
    names |= {r["name"].replace(" ", "") for s in ctx["sources"] for rows in s.get("cands", {}).values() for r in rows}
    return sorted((n for n in names if 2 <= len(n) <= 5 and re.fullmatch(r"[가-힣]+", n)), key=len, reverse=True)


def evidence(ctx, cls, no, off=()):
    """학생 한 명 근거 → (블록 [{n, key, title, kind, lines}], 이름). 꺼 둔 자료·이 학생 줄이 없는 자료는 뺌."""
    blocks, name = [], ctx["refs"].get((cls, no), "")
    for s in ctx["sources"]:
        v = s["students"].get((cls, no))
        if not v:
            continue
        name = name or v.get("name") or ""
        if s["key"] in off:
            continue
        blocks.append({"n": len(blocks) + 1, "key": s["key"], "title": s["title"], "kind": s["kind"],
                       "ctx": s.get("ctx") or "", "lines": v["lines"], "absent": bool(v.get("absent"))})
    return blocks, name


def only_absent(blocks):
    """켜 둔 근거가 '결시' 뿐인가 — 그러면 AI 가 하지 않은 활동을 지어낼 수 있어 쓰지 않음."""
    return bool(blocks) and all(b["absent"] for b in blocks)


def evidence_text(blocks, names, me=""):
    """근거 글(이름 가림). AI 에 보내는 글과 화면 [보낼 근거 보기]는 여기서 성취기준 번호만 뺀 것(no_codes)."""
    kinds = {"perf": "수행평가", "self": "학기 자기 평가서(학생이 쓴 글)", "selfweb": "학기 자기 평가서(학생이 쓴 글)",
             "file": "선생님이 넣은 자료"}
    parts = []
    for b in blocks:
        head = f"({b['n']}) {kinds.get(b['kind'], '자료')} 「{b['title']}」"
        ctx = f"\n{b['ctx']}" if b["kind"] == "perf" and b["ctx"] else ""
        parts.append(head + ctx + "\n이 학생:\n" + "\n".join(f"- {x}" for x in b["lines"]))
    t = mask("\n\n".join(parts), names, me)
    return t if len(t) <= EVID_MAX else t[:EVID_MAX] + "\n…(길어서 뒷부분 생략)"


def sig_of(text, memo=""):
    return hashlib.sha256(f"{plain_labels(text)}\n{memo}".encode("utf-8")).hexdigest()[:16]


# ---------------------------------------------------------------- 화면 자료
def _row(db, sid, year, term, cls, no):
    return db.one("SELECT * FROM eval_seteuk WHERE subject_id = ? AND year = ? AND term = ? AND cls = ? AND no = ?",
                  (sid, year, term, cls, no))


def _out(r, ev_text, titles):
    ev_sig = sig_of(ev_text, r["memo"] if r else "")
    try:
        basis = json.loads(r["basis"] or "[]") if r else []
    except ValueError:
        basis = []
    text = r["text"] if r else ""
    if text.startswith("{") and not r["edited"]:   # 12-28 전에 '근거 없음' 답이 컴퓨터용 글째 저장된 것
        text = parse_answer(text)[0] or ""
    return {"text": text, "hand": HAND in ev_text, "none": bool(r and not text and r["sig"] and r["sig"] == ev_sig), "memo": r["memo"] if r else "", "edited": bool(r and r["edited"]),
            "at": r["updated_at"] if r else "", "model": r["model"] if r else "",
            "nums": strange_nums(text, f"{ev_text}\n{r['memo']}") if text else [],   # 자료에 없는 숫자
            "chars": len(text), "bytes": neis_bytes(text),
            "stale": bool(r and text and not r["edited"] and r["sig"] and r["sig"] != ev_sig),
            "basis": [{"src": b.get("src", ""), "title": titles.get(b.get("src", ""), b.get("title", "")), "note": b.get("note", "")}
                      for b in basis if isinstance(b, dict)]}


def board(db, sid, year, term, config=None):
    """팝업 한 번에: 과목·설정·근거 자료 목록·학생마다 근거 칩과 쓴 글."""
    ctx = collect(db, sid, year, term, config)
    opts = get_opts(db, sid, year, term)
    names = _names(ctx)
    keys, held, put = {}, {}, {}
    for s in ctx["sources"]:
        for k in s["students"]:
            keys.setdefault(k, None)
            put.setdefault(k, []).extend(s["students"][k].get("put") or [])
        for h in s.get("held") or []:   # 이름이 다른 글만 있는 번호도 목록에 보이게
            keys.setdefault((h["cls"], h["no"]), None)
            held.setdefault((h["cls"], h["no"]), []).append(h)
    saved = {(r["cls"], r["no"]): r for r in db.query(
        "SELECT * FROM eval_seteuk WHERE subject_id = ? AND year = ? AND term = ?", (sid, ctx["year"], ctx["term"]))}
    for k in saved:
        keys.setdefault(k, None)
    titles = {s["key"]: s["title"] for s in ctx["sources"]}
    students = []
    for cls, no in sorted(keys, key=lambda k: (cls_key(k[0]), k[1])):
        blocks, name = evidence(ctx, cls, no, opts["off"])
        r = saved.get((cls, no))
        ev_text = evidence_text(blocks, names, name)
        has = [s["key"] for s in ctx["sources"] if (cls, no) in s["students"]]
        students.append({"cls": cls, "no": no, "name": name, "has": has, "held": held.get((cls, no), []),
                         "put": put.get((cls, no), []), "absent": only_absent(blocks), **_out(r, ev_text, titles)})
    sources = [{k: s.get(k) for k in ("key", "kind", "id", "title", "sub", "ok", "note", "at")}
               | {"count": len(s["students"]), "held": len(s.get("held") or []), "on": s["key"] not in opts["off"]} for s in ctx["sources"]]
    sub = ctx["subject"]
    return {"subject": {"id": sub["id"], "name": sub["name"], "grade": sub["grade"]}, "year": ctx["year"],
            "term": ctx["term"], "has_plan": bool(ctx["plan"]), "opts": {k: v for k, v in opts.items() if k != "who"}, "sources": sources, "students": students}


def student(db, sid, year, term, cls, no, config=None):
    """학생 한 명 줄(board 의 students 한 칸과 같은 모양)."""
    b = board(db, sid, year, term, config)
    for s in b["students"]:
        if s["cls"] == cls and s["no"] == no:
            return s
    raise SeteukError("그 학생을 찾지 못했어요.")


def preview(db, sid, year, term, cls, no, config=None):
    """[보낼 근거 보기]: AI 에 갈 근거 글 그대로(이름 가림)."""
    ctx = collect(db, sid, year, term, config)
    blocks, name = evidence(ctx, cls, no, get_opts(db, sid, year, term)["off"])
    r = _row(db, sid, int(year), int(term), cls, no)
    memo = (r["memo"] if r else "").strip()
    text = no_codes(evidence_text(blocks, _names(ctx), name))
    if memo:
        text += f"\n\n[선생님 관찰 메모]\n{mask(memo, _names(ctx), name)}"
    return {"text": text, "sources": len(blocks)}


# ---------------------------------------------------------------- 쓰기
SYSTEM = ("너는 고등학교 교사를 돕는 학교생활기록부 작성 도우미다. 받은 근거 자료에 있는 사실만으로 교과 세특 초안을 쓴다. "
          "자료에 없는 내용은 지어내지 않는다.")   # 안 적으면 '쪽지와 공문 요약' 역할로 감(점검 56)


def rules(opts):
    """모든 학생에게 같은 글(역할·작성 규칙·답 모양) = 시스템 글. AI 가 한 번 읽은 것을 다시 읽지 않게(캐시) 앞에 모아 둠(2026-12-29).
    학생마다 다른 것(근거·메모·선생님 요청)은 하나도 넣지 않고 prompt 에만."""
    return f"""{SYSTEM}

작성 규칙:
- 받은 자료에 있는 사실만 쓰세요. 없는 활동·성과·태도를 지어내지 마세요. 자료가 적으면 한두 문장으로 짧게 쓰세요(글자 수를 채우지 않아도 됩니다).
- '(이 학생)'만 이 세특의 학생입니다. '(다른 학생)'이나 '[학생N]'·'[이름N]' 같은 표시는 다른 사람이고, 메모에서 주어가 없는 문장은 이 학생이 한 일입니다. 다른 사람이 한 일·태도·말은 이 학생이 한 것으로 쓰지 말고 빼세요.
- 배운 점·느낀 점·깨달음은 자료에 적힌 것만 쓰세요. '~의 중요성을 알게 됨', '~의 필요성을 느낌'처럼 자료에 없는 마무리 문장을 덧붙이지 마세요.
- '~하면 좋겠다', '다음에는 ~하겠다', '~을 제안함'처럼 계획·제안만 적힌 일은 해 본 일로 쓰지 말고 '~을 제안하는 모습을 보임', '~할 계획을 세우는 모습을 보임'처럼 쓰세요. 숫자는 자료에 적힌 그대로만 쓰고, 뜻이 분명하지 않으면 빼세요.
- 여러 수행평가와 자기 평가서를 평가 이름별로 나열하지 말고, 한 학기 동안의 활동 → 드러난 역량·이해(성취기준과 연결) → 성장·변화(자료에 있을 때만)가 이어지는 한 편의 글로 엮으세요.
- 학생이 스스로 쓴 글(자기 평가서)은 적힌 것보다 크게 단정하지 말고, 수행평가에서 드러난 활동과 맞닿는 성찰·성장의 근거로 쓰세요.
{TONE}
- 점수·등급·석차, 교외 수상·대회, 논문·출판, 어학 시험, 특정 대학·기관·상호명, 부모 직업 등 학교생활기록부에 쓰면 안 되는 내용은 쓰지 마세요. 도서는 '도서명(저자)' 모양만.
- 부정적인 내용은 쓰지 마세요. 부족한 점은 자료에 노력·개선한 과정이 적혀 있을 때만 그 과정으로 쓰고, 없으면 빼세요.
- 성취기준 번호(예: [12물리01-04])는 쓰지 마세요. '평가할 근거가 부족함', '기술하기 어려움'처럼 자료가 적다는 말도 글에 쓰지 마세요.
- 채점 의견·점수를 받은 요소와 수준도 활동의 근거입니다. 학생이 쓴 글이 '재미있었다'뿐이어도 채점 결과에 해낸 것이 있으면 그것으로 짧게 쓰세요.
- 쓸 만한 활동이 하나도 없으면(빈 답안·결시뿐) "t"를 빈 글("")로 답하세요.
- 분량: 공백 포함 {opts["chars"]}자 안팎, 한 문단, 줄바꿈 없이. 표현이 길어져 넘칠 것 같으면 덜 중요한 활동을 빼서 넘지 않게 하세요.
JSON 하나로만 답하세요:
{{"t":"세특 글","basis":[{{"src":1,"note":"이 자료의 어떤 내용을 썼는지 짧게"}}]}}"""


def prompt(ctx, ev_text, memo, opts):
    """학생마다 다른 글. 규칙은 rules(시스템 글)."""
    sub = ctx["subject"]
    note = opts.get("note", "").strip()
    return f"""학교생활기록부 교과 세부능력 및 특기사항(세특) 초안 작성 보조. 교사가 검토하고 고칩니다.
과목: {sub['name']}{f" ({sub['grade']})" if sub['grade'] else ''} · {ctx['year']}학년도 {ctx['term']}학기

[이 학생의 근거 자료 — 번호마다 한 자료]
{ev_text or '(없음)'}
{f"{chr(10)}[선생님 관찰 메모]{chr(10)}{memo}{chr(10)}" if memo else ''}{f"{chr(10)}[선생님 요청]{chr(10)}{note}{chr(10)}" if note else ''}
{"" if memo or _HAS_MEMO.search(ev_text) else NO_MEMO + chr(10)}위 자료로 작성 규칙을 모두 지켜 공백 포함 {opts["chars"]}자 안팎의 세특을 쓰고, 정해진 JSON 하나로만 답하세요."""


def _ask_fn(db, config):
    if not config["ai_enabled"]:
        raise SeteukError("AI 가 꺼져 있어요. ⚙ 설정 → AI 에서 'AI 쓰기'를 켜 주세요.")

    def ask(p, system=SYSTEM):
        if ai.work_provider(config) == "local":
            ai.check_local(config["ai_base"])
        model = ai.pick_model(config)
        return ai.whole(ai.ask(config["ai_base"], model, p, timeout=600, system=system, max_tokens=2500, db=db)), ai.model_label(model)
    return ask


def write(db, config, sid, year, term, cls, no, ask=None):
    """학생 한 명 세특을 AI 로 쓰고 저장(전에 있던 글은 덮음 — 되돌리기는 화면이 옛 글을 들고 있다가 save_text).
    ask(prompt, system) → (답, 모델 이름) 는 시험에서 바꿔 끼움."""
    year, term = int(year), int(term)
    ctx = collect(db, sid, year, term, config)
    opts = get_opts(db, sid, year, term)
    names = _names(ctx)
    blocks, name = evidence(ctx, cls, no, opts["off"])
    r = _row(db, sid, year, term, cls, no)
    memo = (r["memo"] if r else "").strip()
    if not blocks and not memo:
        raise SeteukError("이 학생은 쓸 근거 자료가 없어요. 위 자료를 켜거나 관찰 메모를 적어 주세요.")
    if only_absent(blocks) and not memo:
        raise SeteukError("이 학생은 켜 둔 근거의 평가를 모두 결시해서 AI 로 쓰지 않아요. 다른 자료를 켜거나 관찰 메모를 적어 주세요.")
    ev_text = evidence_text(blocks, names, name)
    ask = ask or _ask_fn(db, config)
    if not _LOCK.acquire(blocking=False):
        raise SeteukError("앞 학생 세특을 아직 쓰는 중이에요. 끝나면 다시 해 주세요.")
    try:
        try:
            answer, model = ask(prompt(ctx, no_codes(ev_text), mask(memo, names, name), opts), rules(opts))
            text, basis = parse_answer(answer)
            if text is None:
                raise SeteukError("AI 답을 읽지 못했어요. 다시 해 주세요.")
            text = tidy(text)
            limit = opts["chars"]
            if text and (len(text) > limit * 1.05 or neis_bytes(text) > limit * 3):
                answer2, _ = ask(shrink(text, limit))
                short = tidy(parse_answer(answer2)[0])
                if short and len(short) < len(text):
                    text = short
        except ai.AIError as e:
            raise SeteukError(str(e)) from e
    finally:
        _LOCK.release()
    if not text:   # AI 가 '쓸 근거 없음' 으로 답함 → 빈칸(sig 를 남겨 화면이 '쓸 근거가 없어요' 를 보임, 자료가 바뀌면 다시 쓸 수 있음)
        if r and r["edited"] and r["text"].strip():
            raise SeteukError("쓸 근거가 없어요. 선생님이 고친 글은 그대로 두었어요.")
        basis = []
    by_n = {b["n"]: b for b in blocks}
    keep = []
    for b in basis:
        src = by_n.get(_int(b.get("src")))
        if src:
            keep.append({"src": src["key"], "title": src["title"], "note": _clip(b.get("note"), 200)})
    _save(db, sid, year, term, cls, no, text=text, basis=keep, edited=0, sig=sig_of(ev_text, memo), model=model)
    return student(db, sid, year, term, cls, no, config)


def _save(db, sid, year, term, cls, no, **v):
    r = _row(db, sid, year, term, cls, no)
    cur = {"text": r["text"] if r else "", "basis": r["basis"] if r else "[]", "memo": r["memo"] if r else "",
           "edited": r["edited"] if r else 0, "sig": r["sig"] if r else "", "model": r["model"] if r else ""}
    if "basis" in v and not isinstance(v["basis"], str):
        v["basis"] = json.dumps(v["basis"], ensure_ascii=False)
    cur.update(v)
    db.execute("INSERT INTO eval_seteuk (subject_id, year, term, cls, no, text, basis, memo, edited, sig, model, updated_at) "
               "VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(subject_id, year, term, cls, no) DO UPDATE SET "
               "text = excluded.text, basis = excluded.basis, memo = excluded.memo, edited = excluded.edited, "
               "sig = excluded.sig, model = excluded.model, updated_at = excluded.updated_at",
               (sid, year, term, cls, no, cur["text"], cur["basis"], cur["memo"], int(bool(cur["edited"])), cur["sig"],
                cur["model"], _now()))


def save_text(db, sid, year, term, cls, no, text=None, memo=None, edited=None, basis=None, config=None):
    """선생님이 고친 글·관찰 메모 저장. 글이 바뀌면 '고침'(edited) — 되돌리기는 edited·basis 를 옛 값으로 같이 보냄."""
    year, term = int(year), int(term)
    evalplan.get_subject(db, sid)
    r = _row(db, sid, year, term, cls, no)
    v = {}
    if text is not None:
        text = str(text)[:TEXT_MAX]
        v["text"] = text
        v["edited"] = int(bool(edited)) if edited is not None else int(text != (r["text"] if r else "") or bool(r and r["edited"]))
        if not text.strip():
            v.update(edited=0, sig="", basis="[]")
    if basis is not None:
        v["basis"] = [b for b in basis if isinstance(b, dict)][:20]
    if memo is not None:
        v["memo"] = str(memo).strip()[:MEMO_MAX]
    if v:
        _save(db, sid, year, term, cls, no, **v)
    return student(db, sid, year, term, cls, no, config)
