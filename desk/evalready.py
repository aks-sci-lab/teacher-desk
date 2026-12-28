"""점수를 나이스로 보내도 되는지 가리기(읽기만, 2026-12-28 점수·출결 연동 계획 검토 고칠 것 1~4).

점수 꺼내기(evalexport.export)가 학생마다 state 와 why 를 붙일 때 씀. 조금이라도 불확실하면 보내지 않고 까닭을 적음:
- ready  보내도 됨: 누구인지 확실하고, 모든 문항의 채점이 끝났고, 답안지가 하나뿐
- absent 결시: 누구인지 확실함(점수는 비워 둠)
- check  선생님이 볼 것이 있음(why 에 쉬운 말로)

채점 앱의 판단과 같아야 하는 셈은 web/exam/js 의 이름을 옆에 적음. 어긋나면 '확인 필요'로 기움(점수가 잘못 나가지 않는 쪽).
rubric_key 는 채점 앱 rv 와 글자까지 같아야 하므로 두 쪽 시험이 tests/exam_rv_cases.json 을 함께 봄.
"""

import json
import re

SID = re.compile(r"[1-3]\d{4}")
IDK = re.compile(r"(모름|모르겠(음|습니다|다|어요)?|잘모르겠(음|습니다|다)?|몰라(요)?|모른다|모릅니다|\?+|-+|x|없음|무응답|답모름)", re.I)


def _num(v):
    try:
        return float(v) if v not in ("", None) and not isinstance(v, bool) else None
    except (TypeError, ValueError):
        return None


# ---------------- 누구의 답안지인가 ----------------
def who_reasons(db, p, sid, roster):
    """이 답안지의 학생이 확실하지 않은 까닭들. roster = {학번: 이름들} (이 PC 의 명렬)."""
    if not SID.fullmatch(sid):
        return ["학번이 없어요(번호 확인)"]
    stu = p.get("stu") or {}
    name = str(stu.get("name") or "").strip()
    if not name:
        return ["이름이 없어요(번호 확인)"]
    how = stu.get("how")
    if how == "man":        # 선생님이 명렬에서 고르거나 맞다고 확인함
        return []
    if how == "tablet":     # 학번을 반 이름+번호로 만든 것일 수 있음(선택 과목 '1반' 15번 ≠ 1학년 1반 15번)
        tk = p.get("tk") or {}
        seat = db.one("SELECT label FROM eval_seat WHERE eval_id = ? AND code = ?", (str(tk.get("eval_id")), str(tk.get("code"))))
        wrote = re.match(r"\s*(\d{5})\s+(.+?)\s*$", (seat and seat["label"]) or "")
        if (wrote and wrote.groups() == (sid, name)) or name in roster.get(sid, ()):
            return []
        return ["학번을 반 이름과 번호로 짐작했어요(번호 확인)"]
    # 종이: 학번·이름은 닮은 학생을 명렬에서 베껴 온 것 → 답안지에서 읽은 글자까지 똑같아야 함
    read = p.get("hd") or {}
    if str(read.get("id") or "").strip() == sid and str(read.get("nm") or "").strip() == name:
        return []
    return ["답안지에서 읽은 학번·이름이 명렬과 똑같지 않아요(이름 확인)"]


# ---------------- 채점이 끝났는가 ----------------
def _js(v):
    """자바스크립트가 글로 이어 붙일 때의 모양([a,b].join): 없음 → '', 5.0 → '5', 참 → 'true'."""
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def rubric_key(q):
    """채점 기준의 지문 — 채점 앱 rv(01-core.js)와 같은 글. 점수를 매길 때의 지문(res.rv)과 다르면 기준이 바뀐 것."""
    pack = lambda v: json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    out = "|".join(_js(q.get(k)) for k in ("pts", "crit", "kw", "text"))
    if q.get("ans") or q.get("sim"):
        out += f"|{_js(q.get('ans'))}|{_js(q.get('sim'))}"
    if q.get("type") and q["type"] != "text":
        out += f"|t:{q['type']}"
    if q.get("type") == "rubric":
        out += "|r:" + pack(q.get("rub") or [])
    if q.get("type") == "math" and q.get("mx"):
        out += "|mx:" + pack(q["mx"])
    return out


def _elem_sum(r):
    return round(sum(_num(e.get("got")) or 0 for e in r["elems"] if isinstance(e, dict)), 2)


def _sum_off(r, q, score):
    """요소 점수의 합과 다른 점수인가(ES.off, 21-elemsum.js). 선생님이 맞다고 했거나 직접 넣은 점수는 아님."""
    if q.get("type") == "rubric" or not r.get("rv") or not r.get("elems"):
        return False
    total = min(_num(q.get("pts")) or 0, _elem_sum(r))
    return score != total and _num(r.get("sumOk")) != score and not (r.get("tEdit") and not r.get("ruling"))


def _half_picked(r, score):
    """요소를 일부만 고른 점수인가(KG.part, 22-keep-graded.js)."""
    el = r.get("elems") or []
    return any(isinstance(e, dict) and e.get("got") is None for e in el) and _num(r.get("sumOk")) != score and score == _elem_sum(r)


def _auto_zero(r):
    """빈 답안·'모름' 에 앱이 저절로 넣은 점수인가. 선생님이 빈칸이라고 확인했거나 점수를 정했으면 아님."""
    text = str(r.get("text") or "")
    empty = r.get("blank") and not text.strip()
    if not empty:
        lines = [x for x in text.split("\n") if not re.match(r"\s*[▪•■□◦·]", x)]
        empty = IDK.fullmatch(re.sub(r"[\s.,!~·…()]", "", "".join(lines)))
    seen = r.get("tok") and not r.get("autoTok") and r.get("src") != "tablet"
    return bool(empty) and not (seen or r.get("checked") or r.get("tEdit") or r.get("idk"))


def score_reason(r, q):
    """한 문항의 점수를 그대로 보내면 안 되는 까닭 하나(없으면 '')."""
    score, pts = _num(r.get("score")), _num(q.get("pts"))
    if score is None:
        return "채점 안 한 문항"
    if pts is None or not 0 <= score <= pts:
        return "배점과 안 맞는 점수"
    if r.get("err") or r.get("areaChanged"):
        return "다시 읽어야 하는 답"
    if _half_picked(r, score):
        return "요소를 다 고르지 않은 점수"
    changed = r.get("gt") is not None and r["gt"] != (r.get("text") or "")      # textChanged
    if changed or (r.get("rv") or "") != rubric_key(q):
        return "기준이나 답 글을 바꾸기 전의 점수"
    if not r.get("checked") and (r.get("amb") or r.get("chg") is not None):       # needCheck
        return "모호하다고 한 점수" if r.get("amb") else "다시 채점해 달라진 점수"
    if _sum_off(r, q, score):
        return "요소 점수의 합과 다른 점수"
    if _auto_zero(r):
        return "빈 답안에 저절로 들어간 점수"
    return ""


def score_reasons(res, qs):
    """문항마다의 까닭을 '까닭 (문항 번호들)' 로 모음."""
    if not qs:
        return ["채점할 문항이 없어요"]
    found = {}
    for q in qs:
        r = res.get(str(q.get("id")))
        why = score_reason(r if isinstance(r, dict) else {}, q)
        if why:
            found.setdefault(why, []).append(f"{q.get('id')}번")
    return [f"{why}: {', '.join(ids)}" for why, ids in found.items()]


# ---------------- 학생 줄 전체 ----------------
def judge(rows):
    """[{sid, absent, who, scores}] 에 state·why 를 정함. 한 학생의 답안지가 둘이면 어느 쪽인지 모르므로 둘 다 뺌
    (재응시: 결시로 적힌 장은 빼고 셈 — 그 결시 장은 새 답안지가 있다고 적음)."""
    took, away = {}, {}
    for r in rows:
        if SID.fullmatch(r["sid"]):
            bag = away if r["absent"] else took
            bag[r["sid"]] = bag.get(r["sid"], 0) + 1
    out = []
    for r in rows:
        why = list(r["who"])
        if r["absent"]:
            if took.get(r["sid"]):
                why.append("이 학생의 다른 답안지가 있어 결시로 보지 않아요")
            elif away.get(r["sid"], 0) > 1:
                why.append("결시 답안지가 둘이에요")
        else:
            if took.get(r["sid"], 0) > 1:
                why.append("같은 학생의 답안지가 둘이에요")
            why += r["scores"]
        out.append({"state": "check" if why else "absent" if r["absent"] else "ready", "why": why})
    return out


def area_stops(db, area_id, wsid, evals, linked):
    """영역 점수로 통째로 보내면 안 되는 까닭들: 영역에 평가가 여러 번(합치는 법을 아직 안 정함) · 이 영역에 이어진 평가가 아님."""
    drafts = {d["id"] for d in db.query("SELECT id FROM eval_draft WHERE area_id = ?", (area_id,))}
    ws = {w["id"] for w in evals if w.get("area") == area_id or w.get("draft") in drafts} | ({linked} if linked else set())
    alone = drafts - {w.get("draft") for w in evals if w["id"] in ws}      # 아직 채점으로 넘기지 않은 평가도 한 번
    stops = []
    if len(ws) + len(alone) > 1:
        stops.append(f"이 영역은 평가가 여러 번({len(ws) + len(alone)}번)이에요. 합치는 방법을 정하기 전에는 보내지 않아요")
    if linked != wsid:
        stops.append("이 영역에 이어 둔 채점 평가가 아니에요")
    return stops
