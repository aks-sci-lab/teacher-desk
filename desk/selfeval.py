"""한 평가를 여러 반에(반 칩)·학생 자기 평가서 모아 보기·AI 요약 (0.6.170, 선생님 2026-12-07 '한 서식에 반 칩으로').

- 반 = 클라우드 평가 하나(eval_id). 문항은 작업대의 평가 하나를 같이 쓰고, 명렬·인증코드·열기·답은 반마다 따로.
  eval_draft.eval_id 는 '지금 고른 반'이라 ③ 열기·④ 자리표·답 받아 오기는 그대로 그 반에 대해 돎.
- 모아 보기: 받아 온 답(eval_answer)을 학생마다 문항별 값으로. 척도 평균·분포는 화면이 셈.
- AI 요약: 학생 이름은 보내지 않고 번호만(`3번`). 데스크 AI 설정 하나(ai.ask, 외부면 privacy 가 한 번 더 가림).
"""

import json
import re
import threading

from . import ai, evalgone, evalroster, evalselfseat

ANSWER_KINDS = ("lines", "choice", "scale", "table", "sort", "photo", "draw", "ai")
SUM_CHARS = 30000          # AI 에 보내는 답 글 한도
_LOCK = threading.Lock()


class SelfEvalError(Exception):
    pass


# ---------------------------------------------------------------- 반 칩
def classes(db, draft_id, cur_eval_id=None):
    """[{eval_id, name, status, seats, entered, submitted, current}] — 만든 순서. 반 이름 없이 올린 옛 평가도 한 칸으로.
    status 'gone' = 클라우드에서 지웠지만 받은 답이 있는 반(보기만, evalgone.py). 클라우드에 쓰는 일에는 live() 만."""
    rows = [dict(r) for r in db.query("SELECT eval_id, name FROM eval_class WHERE draft_id = ? ORDER BY rowid", (draft_id,))]
    if cur_eval_id and not any(r["eval_id"] == cur_eval_id for r in rows):
        rows.insert(0, {"eval_id": cur_eval_id, "name": ""})
    out = []
    for r in rows:
        c = db.one("SELECT status, closes_at FROM eval_cloud WHERE eval_id = ?", (r["eval_id"],))
        status = evalgone.shown(db, r["eval_id"])
        if not status:
            continue
        n = db.one("SELECT COUNT(*) AS n, SUM(uid IS NOT NULL AND uid != '') AS e, SUM(status = 'submitted') AS s, COUNT(label) AS l "
                   "FROM eval_seat WHERE eval_id = ?", (r["eval_id"],))
        sched = db.one("SELECT opens_at, closes_at FROM eval_sched WHERE eval_id = ?", (r["eval_id"],))   # 응답 기간 예약(evalsched)
        out.append({"eval_id": r["eval_id"], "name": r["name"], "key": evalroster.norm(r["name"]), "status": status, "seats": n["n"] or 0,
                    "closes_at": c["closes_at"], "opens_at": sched["opens_at"] if sched else "", "sched_closes_at": sched["closes_at"] if sched else "",
                    "entered": n["e"] or 0, "submitted": n["s"] or 0, "named": n["l"] or 0, "current": r["eval_id"] == cur_eval_id})
    return out


def live(db, draft_id, cur_eval_id=None):
    """클라우드에 있는 반만(지운 반 빼고) — 다시 올리기·명렬 채우기·학번 길처럼 클라우드에 쓰는 일에."""
    return [c for c in classes(db, draft_id, cur_eval_id) if c["status"] != evalgone.GONE]


def add_class(db, draft_id, eval_id, name):
    db.execute("INSERT INTO eval_class (draft_id, eval_id, name) VALUES (?,?,?) "
               "ON CONFLICT(draft_id, eval_id) DO UPDATE SET name = excluded.name", (draft_id, eval_id, name))   # 순서(rowid)는 그대로


def drop_class(db, draft_id, eval_id):
    """반 하나를 이 PC 에서 지움(반 칩·자리·받아 온 답·질문). 클라우드는 먼저 evalcloud.delete_cloud 로 지움.
    선생님 2026-12-16 "반 삭제가 안되" — 잘못 더한 반을 치우는 길."""
    db.execute("DELETE FROM eval_class WHERE draft_id = ? AND eval_id = ?", (draft_id, eval_id))
    for table in ("eval_answer", "eval_question", "eval_seat", "eval_selfseat", "eval_pulled"):
        db.execute(f"DELETE FROM {table} WHERE eval_id = ?", (eval_id,))


def recorded(db, draft_id, eval_id):
    return db.one("SELECT 1 FROM eval_class WHERE draft_id = ? AND eval_id = ?", (draft_id, eval_id)) is not None


# ---------------------------------------------------------------- 모아 보기
def _items(sheet, with_head=False):
    """답을 받는 칸들. with_head 면 (칸, 짧은 이름) — 짧은 이름은 칸이 하나뿐인 카드의 제목('1. 한 학기 수업을 들은 소감'의 번호 뺀 것)."""
    out = []
    for p in sheet.get("pages", []):
        for a in p.get("acts", []):
            items = [it for it in a.get("items", []) if it.get("kind") in ANSWER_KINDS and not (it.get("kind") == "ai" and it.get("off"))]
            head = re.sub(r"^\s*\d+\s*[.)]\s*", "", str(a.get("t") or "")).strip() if len(items) == 1 else ""
            out += [(it, head) for it in items]
    return out if with_head else [it for it, _ in out]


def view(db, eval_id, common=False):
    """{items:[{id, kind, ask, head, rows?, lv?, opts?}], students:[{serial, label, code, status, submitted_at, saved_at, answers:{id: 값}, (여러 기기로 들어왔으면) seats, others}], pulled_at}
    같은 학생이 여러 기기로 들어온 자리는 한 줄로 묶음(evalselfseat.merge) — 세특·엑셀 내보내기도 이 줄을 읽음.
    common(공통 QR 설문)이면 학생이 학번·이름으로 든 자리만 — 공통 QR 전에 미리 만든 인증코드 자리(옛 명렬 이름이 붙었을 수 있음)는
    아무도 못 쓰므로 뺌(2026-12-21 선생님 화면: 위 명렬과 다른 이름·코드 줄이 '입장 전'으로 섞여 나옴)."""
    row = db.one("SELECT sheet, pulled_at FROM eval_cloud WHERE eval_id = ?", (eval_id,))
    if not row:
        raise SelfEvalError("아직 올리지 않은 반이에요.")
    try:
        sheet = json.loads(row["sheet"] or "{}")
    except ValueError:
        sheet = {}
    items, seen = [], set()
    for n, (it, head) in enumerate(_items(sheet, with_head=True), 1):
        # label: 화면·엑셀·AI 요약·세특 참고에 쓰는 문항 이름. 물음(ask)을 비우고 카드 제목에만 적은 칸은 제목으로,
        # 둘 다 없으면 'N번 문항' — 안쪽 번호(bmxp…)가 보이거나 이름이 겹쳐 답이 덮이지 않게(2026-12-22 선생님 "설문 이름이 이상하게 표시돼")
        label = (it.get("ask") or "").strip() or head or f"{n}번 문항"
        while label in seen:
            label += " "
        seen.add(label)
        o = {"id": it["id"], "kind": it["kind"], "ask": it.get("ask") or "", "head": head[:40], "label": label}
        for k in ("rows", "lv", "opts"):
            if k in it:
                o[k] = it[k]
        items.append(o)
    ids = {it["id"] for it in items}
    ans = {}
    for a in db.query("SELECT code, item, t FROM eval_answer WHERE eval_id = ?", (eval_id,)):
        if a["item"] not in ids:
            continue
        try:
            ans.setdefault(a["code"], {})[a["item"]] = json.loads(a["t"])
        except (TypeError, ValueError):
            pass
    mine = {r["code"]: (r["sid"], r["nh"]) for r in db.query("SELECT code, sid, nh FROM eval_selfseat WHERE eval_id = ?", (eval_id,))}
    students = [{"serial": s["serial"], "label": s["label"] or "", "code": s["code"], "status": s["status"] or "new",
                 "submitted_at": s["submitted_at"] or "", "saved_at": s["saved_at"] or "", "who": mine.get(s["code"]),
                 "answers": ans.get(s["code"], {})}
                for s in db.query("SELECT code, label, serial, status, submitted_at, saved_at FROM eval_seat WHERE eval_id = ? "
                                  "ORDER BY serial IS NULL, serial, rowid", (eval_id,))
                if not common or s["code"] in mine or s["code"] in ans]
    by_id = {it["id"]: it for it in items}
    students = evalselfseat.merge(students, lambda i, v: _answer_line(by_id[i], v) or _other_line(by_id[i], v),
                                  {it["id"] for it in items if it["kind"] == "choice"})
    return {"items": items, "students": students, "pulled_at": row["pulled_at"] or ""}


def _other_line(it, v):
    """_answer_line 이 글로 풀지 않는 칸(분류·사진·그림·AI)에 무엇이 들어 있는지 — 묶을 때 쓴 칸인지, 서로 다른지 보려고만."""
    if it["kind"] == "draw" and isinstance(v, dict):
        v = v.get("strokes")
    elif it["kind"] == "ai" and isinstance(v, dict):
        v = v.get("log")
    elif it["kind"] == "sort" and isinstance(v, list):
        v = v if any(isinstance(b, int) and b >= 0 for b in v) else None
    elif it["kind"] != "photo":
        return ""
    return json.dumps(v, ensure_ascii=False) if v else ""


def _answer_line(it, v):
    k = it["kind"]
    if k == "scale" and isinstance(v, list):
        lv, rows = it.get("lv") or [], it.get("rows") or []
        return " / ".join(f"{rows[r] if r < len(rows) else r + 1}: {lv[i]}" for r, i in enumerate(v)
                          if isinstance(i, int) and 0 <= i < len(lv))
    if k == "lines":
        return str(v or "").strip()
    if k == "choice" and isinstance(v, list):
        opts = it.get("opts") or []
        return ", ".join(opts[i] for i in v if isinstance(i, int) and 0 <= i < len(opts))
    if k == "table" and isinstance(v, list):
        return " / ".join(" | ".join(str(c) for c in r) for r in v if isinstance(r, list) and any(str(c).strip() for c in r))
    return ""


def summary_prompt(title, class_name, data):
    """학생 이름 없이 번호만 — '3번: …'"""
    parts = []
    n = 0
    for i, s in enumerate(data["students"]):
        lines = []
        for it in data["items"]:
            t = _answer_line(it, s["answers"].get(it["id"]))
            if t:
                lines.append(f"- {it.get('label') or it['ask'] or it['id']}: {t}")
        if not lines:
            continue
        n += 1
        parts.append(f"[{s['serial'] or i + 1}번]\n" + "\n".join(lines))
    if not n:
        raise SelfEvalError("받아 온 답이 없어요. 먼저 [⬇ 답 받아 오기]를 눌러 주세요.")
    body = "\n\n".join(parts)[:SUM_CHARS]
    return n, (f"[할 일] 아래는 '{title}' 학생 자기 평가서{f' ({class_name})' if class_name else ''}에 학생 {n}명이 쓴 답이다. "
               "교사가 이 반을 한눈에 보도록 쉬운 한국어로 요약해 줘. 다음 네 묶음, 각 2~4줄:\n"
               "1) 많이 나온 배운 것·키운 능력(몇 명인지)\n2) 협업·의미 있었던 경험, 어려워한 점\n3) 척도 문항이 있으면 낮게 답한 문장, 없으면 세특에 쓸 만한 구체적 경험이 뚜렷한 학생(번호로)\n"
               "4) 살펴볼 학생(번호로만, 척도가 모두 낮거나 도움을 청한 글)\n"
               "학생 글에 없는 것은 지어내지 말고, 학생은 '3번'처럼 번호로만 부른다.\n\n" + body)


SYSTEM = ("너는 고등학교 교사를 돕는 도우미다. 학생들이 쓴 자기 평가서를 읽고 교사가 수업과 생활기록부에 참고할 수 있게 정리한다. "
          "자료에 없는 내용은 지어내지 않는다.")   # 안 적으면 '쪽지와 공문 요약' 역할로 감(점검 56)


def summarize(db, config, title, class_name, data):
    if not config["ai_enabled"]:
        raise SelfEvalError("AI 가 꺼져 있어요. ⚙ 설정 → AI 에서 'AI 쓰기'를 켜 주세요.")
    n, prompt = summary_prompt(title, class_name, data)
    if not _LOCK.acquire(blocking=False):
        raise SelfEvalError("앞의 요약을 아직 만드는 중이에요. 끝나면 다시 해 주세요.")
    try:
        if ai.work_provider(config) == "local":
            ai.check_local(config["ai_base"])
        model = ai.pick_model(config)
        text = ai.ask(config["ai_base"], model, prompt, timeout=600, system=SYSTEM, max_tokens=2000, db=db)
    except ai.AIError as e:
        raise SelfEvalError(str(e)) from e
    finally:
        _LOCK.release()
    return {"reply": (text or "").strip(), "model": ai.model_label(model), "students": n}
