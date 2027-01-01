"""태블릿 수행평가 답 → 채점 앱 꾸러미 (평가 앱 옮기기 M4-1, 2026-12-10).

진행 단계에서 받아 온 태블릿 답(desk.db 의 eval_seat·eval_answer)을 채점 앱이 읽어 가는 읽기 전용 꾸러미로 묶는다.
채점 앱이 두 번째 문(desk/examgate.py)의 /tablet/pack·/tablet/img·/tablet/busy 로 가져가고, 채점 자료는 채점 앱만 쓴다.
계획: https://claude.ai/artifact/VKaZexZfB4XHefF6bvKDv9 (규칙 7 검토 반영판)

- 채점 기준표 요소 하나 = 채점 문항 하나(e1, e2 …). 블록의 el 이 그 요소면 그 블록 글, el 없는 답 블록은 모든 요소에,
  어떤 블록도 안 붙은 요소는 모든 답 블록을 본다. AI 칸은 el 이 붙어 있을 때만(학생 질문은 그 요소의 채점 글).
- 답이 없는 학생은 둘로(선생님 2026-12-10): 입장 안 함(이름 있음) = 결시 후보 'absent', 들어왔지만 답 없음 = 미제출 'none'.
  이름도 없고 입장도 안 한 남는 코드는 넘기지 않는다. 제출을 안 눌러도 저장된 답은 채점한다(submitted 로 표시만).
- 학생 이름은 이 PC 의 자리 표(eval_seat.label)에서만 온다. 꾸러미는 같은 PC 의 채점 앱으로만 가고, 채점 AI 로 가는 글에는 이름이 없다.
- 학생 글은 믿지 않는 입력: 여기서는 글 그대로 넘기고, 화면에 그릴 때 채점 앱이 esc() 를 거친다(M4-2).
- 평가 클라우드에는 닿지 않는다(이미 받아 온 PC 자료만 읽음). 쓰지도 지우지도 않는다.
"""

import base64
import binascii
import hashlib
import json
import re
from datetime import datetime, timezone

from . import evalfig, evalrun, studentai
from .evalgone import class_state, when as _when
from .evalseats import CHECK_AWAY, answer_text

ANSWER_KINDS = ("lines", "choice", "scale", "table", "sort", "photo", "draw", "ai")
FIG_KINDS = ("photo", "draw")
TEXT_LIMIT = 6000          # 학생 한 명·요소 하나의 채점 글 길이(처음 값, 실제 수업으로 고칠 수 있음)
AI_REPLY = (300, 100, 0)   # 길이를 넘으면 AI 답 참고 글을 이 차례로 줄임(학생 질문은 자르지 않음)
BUSY_RETRY = 300           # 초: 마감 시각을 모르는 평가가 열려 있을 때 채점 앱이 다시 볼 간격
DATA_URL = re.compile(r"^data:(image/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=\s]+)$")
KIND_KO = {"lines": "서술", "choice": "선택", "scale": "척도", "table": "표", "sort": "분류", "photo": "사진", "draw": "그림", "ai": "AI 대화"}


class TakeError(Exception):
    def __init__(self, msg, status=400, code="bad"):
        super().__init__(msg)
        self.status, self.code = status, code


def _sheet(text):
    try:
        v = json.loads(text or "{}")
    except ValueError:
        return {}
    return v if isinstance(v, dict) else {}


def _has_ai(sheet):
    return any(it.get("kind") == "ai" and not it.get("off") for it in studentai._items(sheet))


def busy(db, now=None):
    """수업 중인지: 학생 AI 칸이 있는 평가 가운데 열려 있는 것 수와, 채점 앱이 다시 볼 때까지 기다릴 초.
    학생 AI 질문이 들어올 수 없는 평가(AI 칸 없음)는 세지 않는다 — 채점 CLI 와 겹칠 일이 없으므로."""
    now = now or datetime.now(timezone.utc)
    ends = []
    n = 0
    for r in db.query("SELECT status, closes_at, sheet FROM eval_cloud WHERE status = 'open'"):
        if class_state(r, now) != "open" or not _has_ai(_sheet(r["sheet"])):
            continue
        n += 1
        end = _when(r["closes_at"])
        ends.append(end)
    known = [e for e in ends if e]
    until = min(known) if known and len(known) == len(ends) else None
    retry = BUSY_RETRY if until is None else max(30, min(BUSY_RETRY, int((until - now).total_seconds()) + 5))
    return {"open": n, "retry": retry if n else 0, "until": until.isoformat() if (n and until) else ""}


# ---------------------------------------------------------------- 평가·반 찾기
def _draft(db, draft_id):
    try:
        did = int(str(draft_id).strip())
    except (TypeError, ValueError):
        raise TakeError("평가 번호가 맞지 않아요.", 400, "bad") from None
    row = db.one("SELECT * FROM eval_draft WHERE id = ?", (did,))
    if not row:
        raise TakeError("없는 평가예요.", 404, "notfound")
    return dict(row)


def _plan_info(db, d):
    out = {"subj": "", "grade": "", "year": None, "sem": None, "area": d.get("area_id"), "area_label": "", "area_title": ""}
    if d.get("area_id"):
        a = db.one("SELECT a.label, a.title, p.year, p.term, s.name, s.grade FROM eval_area a JOIN eval_plan p ON p.id = a.plan_id "
                   "JOIN eval_subject s ON s.id = p.subject_id WHERE a.id = ?", (d["area_id"],))
        if a:
            out.update(subj=a["name"], grade=a["grade"], year=a["year"], sem=a["term"], area_label=a["label"], area_title=a["title"])
            return out
    if d.get("subject_id"):
        s = db.one("SELECT name, grade FROM eval_subject WHERE id = ?", (d["subject_id"],))
        if s:
            out.update(subj=s["name"], grade=s["grade"])
    return out


def classes(db, d, now=None):
    """이 평가의 반들(만든 순서) — 클라우드에서 지운 반도 PC 에 답이 남아 있으면 넘길 수 있게 포함. 아직 안 연 반(draft)은 뺌."""
    rows = [dict(r) for r in db.query("SELECT eval_id, name FROM eval_class WHERE draft_id = ? ORDER BY rowid", (d["id"],))]
    if d.get("eval_id") and not any(r["eval_id"] == d["eval_id"] for r in rows):
        rows.insert(0, {"eval_id": d["eval_id"], "name": ""})
    out = []
    for r in rows:
        c = db.one("SELECT status, closes_at, sheet FROM eval_cloud WHERE eval_id = ?", (r["eval_id"],))
        if not c:
            continue
        st = class_state(c, now)
        if st == "draft":
            continue
        out.append({"eval_id": r["eval_id"], "name": r["name"] or "", "state": st, "closes_at": c["closes_at"] or "",
                    "sheet": _sheet(c["sheet"])})
    return out


# ---------------------------------------------------------------- 요소 ↔ 블록
def answer_blocks(sheet):
    return [it for it in studentai._items(sheet)
            if it.get("kind") in ANSWER_KINDS and not (it.get("kind") == "ai" and (it.get("off") or not it.get("el")))]


def linked(blocks, n):
    """요소 n 이 보는 블록(시트 차례대로)."""
    if any(n in (b.get("el") or []) for b in blocks):
        return [b for b in blocks if n in (b.get("el") or []) or not b.get("el")]
    return list(blocks)


def _ask(it):
    return (it.get("ask") or KIND_KO.get(it.get("kind"), "") or it.get("id") or "").strip()


def elements(sheet):
    """작업대 기준표 → 채점 문항들. 기준표가 비면 TakeError(넘기지 않고 멈춤: 나중에 채우면 문항 번호가 바뀌어 점수가 끊김)."""
    rubric = sheet.get("rubric") or []
    if not rubric:
        raise TakeError("준비 단계에서 채점 기준표부터 채워 주세요. 기준표가 있어야 채점으로 넘길 수 있어요.", 409, "norubric")
    blocks = answer_blocks(sheet)
    out = []
    for r in rubric:
        n = r["n"]
        mine = linked(blocks, n)
        keys = []
        for b in mine:
            if b.get("kind") == "choice" and b.get("ans"):
                opts = b.get("opts") or []
                keys.append(f"{_ask(b)} — 정답: " + ", ".join(f"{i + 1}번 {opts[i]}" for i in b["ans"] if 0 <= i < len(opts)))
        pts = [lv.get("pts", 0) for lv in r.get("levels") or []]
        out.append({"id": f"e{n}", "n": n, "name": r.get("name") or f"요소 {n}", "max": max(pts, default=0),
                    "rub": {"name": r.get("name") or f"요소 {n}",
                            "lv": [{"n": lv.get("lv", ""), "pts": lv.get("pts", 0), "d": lv.get("desc", "")} for lv in r.get("levels") or []]},
                    "key": keys, "fig": any(b.get("kind") in FIG_KINDS for b in mine)})
    return out


# ---------------------------------------------------------------- 답 → 채점 글
def _load(raw):
    if raw is None:
        return None
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return None


def block_text(it, raw, reply=AI_REPLY[0]):
    """받아 온 답 하나 → 채점 글(엑셀용 evalseats.answer_text 와 따로: 엑셀 칸 글은 바꾸지 않음). 빈 답은 ''."""
    v = _load(raw)
    k = it.get("kind")
    if v in (None, "", [], {}):
        return ""
    if k == "lines":
        return str(v).strip()
    if k == "choice":
        opts = it.get("opts") or []
        return ", ".join(f"{i + 1}번 {opts[i]}" if isinstance(i, int) and 0 <= i < len(opts) else str(i) for i in v)
    if k == "scale":
        rows, lv = it.get("rows") or [], it.get("lv") or []
        return "\n".join(f"{rows[r] if r < len(rows) else r + 1}: {lv[i]}" for r, i in enumerate(v)
                         if isinstance(i, int) and 0 <= i < len(lv))
    if k == "table":
        rows, cols = it.get("rows") or [], it.get("cols") or []
        grid = [cells for cells in (v if isinstance(v, list) else []) if isinstance(cells, list)]
        if not any(str(cell).strip() for cells in grid for cell in cells):
            return ""
        lines = []
        for r, cells in enumerate(grid):
            name = (rows[r] if r < len(rows) else "") or f"{r + 1}행"
            for c, cell in enumerate(cells):
                col = cols[c] if c < len(cols) else f"{c + 1}열"
                lines.append(f"{name} · {col}: {str(cell).strip() or '(빈칸)'}")
        return "\n".join(lines)
    if k == "sort":
        bins, cards = it.get("bins") or [], it.get("cards") or []
        put = {}
        left = []
        for i, b in enumerate(v if isinstance(v, list) else []):
            card = cards[i] if i < len(cards) else str(i + 1)
            if isinstance(b, int) and 0 <= b < len(bins):
                put.setdefault(b, []).append(card)
            else:
                left.append(card)
        if not put:
            return ""
        out = [f"{bins[b]}: {', '.join(put[b])}" for b in sorted(put)]
        return "\n".join(out + ([f"안 넣은 카드: {', '.join(left)}"] if left else []))
    if k == "photo":
        return f"사진 {len(v)}장(그림 참고)" if isinstance(v, list) and v else ""
    if k == "draw":
        return "그림(그림 참고)" if isinstance(v, dict) and v.get("strokes") else ""
    if k == "ai":
        log = [m for m in ((v.get("log") if isinstance(v, dict) else None) or []) if isinstance(m, dict)]
        odd = any(m.get("rej") or m.get("back") for m in log)   # 거절한·답 못 한 질문은 채점에서 뺌 → 번호도 활동지 Q1~ 처럼 뺀 채로 셈
        if not any(m.get("r") == "me" and str(m.get("t") or "").strip() and not m.get("rej") and not m.get("back") for m in log):
            return ""
        out, q, skip = [], 0, False
        for m in log:
            t = str(m.get("t") or "").strip()
            if m.get("r") == "me":
                skip = bool(m.get("rej") or m.get("back"))
            if skip:
                continue
            if m.get("r") == "me" and t:
                q += 1
                out.append(f"학생 질문 {q if odd else m.get('n') or len(out) + 1}: {t}")
            elif m.get("r") == "ai" and t and reply and not m.get("wait"):
                out.append(f"(AI 답 참고) {t[:reply]}{'…' if len(t) > reply else ''}")
        return "\n".join(out)
    return ""


def element_text(blocks, ans):
    """요소 하나의 채점 글. 넘치면 AI 답 참고 글부터 줄이고, 그래도 넘치면 끝을 자름 → (글, 잘랐는지)."""
    for reply in AI_REPLY:
        parts = [f"[{_ask(b)}]\n{block_text(b, (ans.get(b['id']) or (None, None))[0], reply) or '(답 없음)'}" for b in blocks]
        text = "\n\n".join(parts)
        if len(text) <= TEXT_LIMIT:
            return text, False
    return text[:TEXT_LIMIT] + "\n(뒤 줄임)", True


# ---------------------------------------------------------------- 학생
def student_id(cls_name, no, grade=None):
    """학번 5자리(학년 + 반 2자리 + 번호 2자리). 명렬 번호가 이미 5자리 학번이면 그대로. 못 만들면 ''."""
    if not isinstance(no, int):
        return ""
    if 10000 <= no <= 39999:
        return str(no)
    m = re.fullmatch(r"([1-3])-(\d{1,2})", evalrun.norm_class(cls_name, grade))
    return f"{m.group(1)}{int(m.group(2)):02d}{no:02d}" if m and 0 < no < 100 else ""


def _label(label):
    m = re.match(r"^\s*(\d{1,5})\s+(.+?)\s*$", label or "")
    return (int(m.group(1)), m.group(2)) if m else (None, (label or "").strip())


def _checks(trace):
    try:
        tr = json.loads(trace or "{}")
    except ValueError:
        tr = {}
    out = []
    if (tr.get("away") or 0) >= CHECK_AWAY:
        out.append(f"화면 벗어남 {tr['away']}번")
    if tr.get("pa"):
        out.append(f"붙여넣기 시도 {tr['pa']}번")
    if tr.get("big"):
        out.append(f"긴 입력 {tr['big']}번")
    return out


def _fig_keys(it, ans):
    """그림이 붙은 답 블록 → [{key, kind, item}] (사진은 한 장씩 item-p0 …, 그림은 item)."""
    t, p = ans.get(it["id"]) or (None, None)
    if it["kind"] == "photo":
        n = len(_load(t) or []) if isinstance(_load(t), list) else 0
        return [{"key": f"{it['id']}-p{i}", "kind": "photo", "item": it["id"]} for i in range(n) if (ans.get(f"{it['id']}-p{i}") or (None,))[0]]
    return [{"key": it["id"], "kind": "draw", "item": it["id"]}] if p or evalfig.strokes(t) else []


def figures(sheet, ans):
    """한 학생이 낸 사진·그림 [{key, kind, item}] — 문항 차례대로(진행 화면 학생 창이 씀). ans = {문항: (t, p)}."""
    return [f for it in studentai._items(sheet) if it.get("kind") in FIG_KINDS for f in _fig_keys(it, ans)]


def students(db, c, els_n, grade=None):
    """반 하나의 학생 줄(명렬 차례). 결시 후보·미제출·답 있음으로 나누고, 답 있는 학생만 요소별 채점 글·그림 목록·지문을 붙임."""
    sheet = c["sheet"]
    blocks = answer_blocks(sheet)
    every = [it for it in studentai._items(sheet) if it.get("kind") in ANSWER_KINDS and not (it.get("kind") == "ai" and it.get("off"))]
    ans_by = {}
    for a in db.query("SELECT code, item, t, p FROM eval_answer WHERE eval_id = ?", (c["eval_id"],)):
        ans_by.setdefault(a["code"], {})[a["item"]] = (a["t"], a["p"])
    out = []
    for s in db.query("SELECT * FROM eval_seat WHERE eval_id = ? ORDER BY serial IS NULL, serial, rowid", (c["eval_id"],)):
        label = s["label"] or ""
        entered = bool(s["uid"])
        ans = ans_by.get(s["code"], {})
        has = any(answer_text(it, (ans.get(it["id"]) or (None,))[0]) for it in every)
        if not entered and not has:
            if not label:
                continue          # 이름도 없고 입장도 안 한 남는 코드 — 학생 아님
            state = "absent"      # 결시 후보(출결로 확정)
        else:
            state = "ok" if has else "none"   # none = 들어왔지만 답 없음(미제출 점수, 결시 아님)
        no, name = _label(label)
        row = {"eval_id": c["eval_id"], "cls": c["name"], "code": s["code"], "serial": s["serial"], "no": no, "name": name,
               "sid": student_id(c["name"], no, grade), "state": state, "submitted": s["status"] == "submitted" or bool(s["submitted_at"]),
               "saved_at": s["saved_at"] or "", "submitted_at": s["submitted_at"] or "", "checks": _checks(s["trace"]),
               "texts": {}, "imgs": {}, "trimmed": [], "fp": ""}
        if state == "ok":
            for n in els_n:
                mine = linked(blocks, n)
                text, cut = element_text(mine, ans)
                row["texts"][f"e{n}"] = text
                figs = [k for b in mine if b.get("kind") in FIG_KINDS for k in _fig_keys(b, ans)]
                if figs:
                    row["imgs"][f"e{n}"] = figs
                if cut:
                    row["trimmed"].append(f"e{n}")
            h = hashlib.sha256(json.dumps(row["texts"], ensure_ascii=False, sort_keys=True).encode())
            for k in sorted({f["key"] for fs in row["imgs"].values() for f in fs}):
                t, p = ans.get(k) or (None, None)
                h.update(k.encode() + hashlib.sha256(((t or p) or "").encode()).digest())   # 그림은 획(t)으로 — 획이 같으면 [제출]을 눌러도 '바뀜'이 아님
            row["fp"] = h.hexdigest()[:16]
        out.append(row)
    return out


_RANK = {"ok": 2, "none": 1, "absent": 0}


def merge_again(rows, gone, grade=None):
    """클라우드에서 지운 반(gone)을 같은 이름으로 다시 더했으면 학생마다 한 줄만: 새로 답을 냈으면 새 답, 아니면 앞의 답(2026-12-28 점검 144).
    뺀 줄의 (평가, 코드)는 was 에 적어, 이미 넘긴 답안지가 둘로 늘지 않고 그 자리에서 이어지게(채점 앱 TK.merge)."""
    out, at = [], {}
    for r in rows:
        k = (evalrun.norm_class(r["cls"], grade), r["no"], r["name"]) if r["cls"] and r["no"] else None
        i = at.get(k) if k else None
        if i is None or out[i]["eval_id"] not in gone or out[i]["eval_id"] == r["eval_id"]:
            if k:
                at[k] = len(out)
            out.append(r)
            continue
        old = out[i]
        new = _RANK[r["state"]] >= _RANK[old["state"]]
        keep, drop = (r, old) if new else (old, r)
        out[i] = {**keep, "was": old.get("was", []) + [[drop["eval_id"], drop["code"]]]}
    return out


def pack(db, draft_id, now=None):
    """작업대 평가 하나 → 채점 앱이 읽는 꾸러미. 열린 반은 학생을 넣지 않고 목록에만(마감 뒤에 넘김)."""
    d = _draft(db, draft_id)
    sheet = _sheet(d["sheet"])
    mode = sheet.get("mode")
    if mode == "paper":
        raise TakeError("종이 방식 평가는 채점 앱에서 답안지를 스캔해 채점해요.", 409, "paper")
    if mode == "self":
        raise TakeError("자기 평가서는 점수가 없어 채점으로 넘기지 않아요.", 409, "self")
    els = elements(sheet)
    cls = classes(db, d, now)
    if not cls:
        raise TakeError("아직 학생에게 연 반이 없어요.", 409, "noclass")
    info = _plan_info(db, d)
    out = {"v": 1, "draft": d["id"], "title": d["title"], **info, "els": els,
           "ready": all(e["max"] > 0 for e in els), "classes": [], "students": [],
           "made_at": (now or datetime.now(timezone.utc)).isoformat()}
    for c in cls:
        out["classes"].append({k: c[k] for k in ("eval_id", "name", "state", "closes_at")})
        if c["state"] != "open":
            out["students"] += students(db, c, [e["n"] for e in els], info["grade"])
    out["students"] = merge_again(out["students"], {c["eval_id"] for c in cls if c["state"] == "deleted"}, info["grade"])
    return out


def image(db, draft_id, eval_id, code, key):
    """꾸러미가 가리킨 그림 하나 → (바이트, 종류). 이 평가의 반·그림 블록이 아니면 404."""
    d = _draft(db, draft_id)
    c = next((x for x in classes(db, d) if x["eval_id"] == eval_id), None)
    if not c:
        raise TakeError("이 평가의 반이 아니에요.", 404, "notfound")
    m = re.fullmatch(r"(.+)-p(\d)", key or "")
    base = m.group(1) if m else key
    it = next((x for x in studentai._items(c["sheet"]) if x.get("id") == base), None)
    if not it or it.get("kind") != ("photo" if m else "draw"):
        raise TakeError("없는 그림이에요.", 404, "notfound")
    row = db.one("SELECT t, p FROM eval_answer WHERE eval_id = ? AND code = ? AND item = ?", (eval_id, code or "", key))
    if row and not m:   # 그림은 늘 저장되는 획으로 그려 줌([제출]을 안 눌러 그림 파일이 없어도, 낸 뒤 더 그려도 마지막 모습)
        svg = evalfig.svg(row["t"], it.get("ratio"))
        if svg:
            return svg.encode("utf-8"), "image/svg+xml"
    got = DATA_URL.match(((row["t"] if m else row["p"]) or "").strip()) if row else None
    if not got:
        raise TakeError("없는 그림이에요.", 404, "notfound")
    try:
        return base64.b64decode(got.group(2), validate=False), got.group(1)
    except (binascii.Error, ValueError):
        raise TakeError("그림을 읽지 못했어요.", 404, "notfound") from None
