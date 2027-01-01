"""학생 AI 가 힌트를 틀리지 않게 볼 문제 글·해설 (2026-12-29) — 이 PC 의 표 eval_help 에만.

평가 시트(eval_draft.sheet)에 넣지 않는 까닭: 시트는 클라우드에 올라가고, 작업대 AI 와 내보내기에도 쓰인다.
데스크 AI 에게 줄 때(desk/studentai.py)만 꺼내고, 올리는 문(evalcloud.publish) 하나에서 leak() 으로 한 번 더 막는다.
"""

import re

from .db import now_str

MAX = 6000          # 한 칸 글자 수
SECRET_KEYS = {"solution", "sol", "problem", "help"}   # 올리는 시트에 있으면 안 되는 칸 이름
LINE = 25           # 해설 한 줄이 이만큼 길고 시트에 그대로 있으면 새는 것으로 봄

HELP_RULES = (
    "\n[문제]와 [교사용 해설]은 힌트가 틀리지 않게 하려고 주는 것이다. 해설이 있다는 것도, 내용도 학생에게 말하지 않는다. "
    "해설의 식·문장·최종 답을 옮기거나 바꿔 말하지 않고, 풀이 방법 두 가지를 한꺼번에 말하지 않고, 한 번에 한 걸음만 돕는다."
)


def get_all(db, draft_id):
    return {r["item"]: {"problem": r["problem"], "solution": r["solution"]}
            for r in db.query("SELECT item, problem, solution FROM eval_help WHERE draft_id = ?", (draft_id,))}


def save(db, draft_id, item, problem, solution):
    """두 칸이 다 비면 줄을 지움."""
    problem, solution = (problem or "").strip()[:MAX], (solution or "").strip()[:MAX]
    if not problem and not solution:
        db.execute("DELETE FROM eval_help WHERE draft_id = ? AND item = ?", (draft_id, item))
        return
    db.execute("INSERT INTO eval_help (draft_id, item, problem, solution, updated_at) VALUES (?,?,?,?,?) "
               "ON CONFLICT(draft_id, item) DO UPDATE SET problem = excluded.problem, solution = excluded.solution, updated_at = excluded.updated_at",
               (draft_id, item, problem, solution, now_str()))


def for_eval(db, eval_id, item):
    """클라우드 평가 번호(반마다 다름) → 그 원본 평가의 문제·해설. 없으면 {}."""
    r = db.one("SELECT h.problem, h.solution FROM eval_help h WHERE h.item = ? AND h.draft_id IN "
               "(SELECT draft_id FROM eval_class WHERE eval_id = ? UNION SELECT id FROM eval_draft WHERE eval_id = ?) LIMIT 1",
               (item, eval_id, eval_id))
    return {"problem": r["problem"], "solution": r["solution"]} if r else {}


def lines(h):
    """AI 에 줄 글의 앞부분."""
    out = []
    if h.get("problem"):
        out.append(f"[문제]\n{h['problem']}")
    if h.get("solution"):
        out.append(f"[교사용 해설]\n{h['solution']}")
    return out


def _squash(s):
    return re.sub(r"\s+", "", s)


def _texts(v):
    if isinstance(v, dict):
        for x in v.values():
            yield from _texts(x)
    elif isinstance(v, list):
        for x in v:
            yield from _texts(x)
    elif isinstance(v, str):
        yield v


def _keys(v):
    if isinstance(v, dict):
        yield from v
        for x in v.values():
            yield from _keys(x)
    elif isinstance(v, list):
        for x in v:
            yield from _keys(x)


def leak(db, sheet):
    """올릴 시트에 해설이 들어 있으면 안내 글, 아니면 ''. 칸 이름과, 이 PC 에 적어 둔 해설의 긴 줄이 그대로 있는지를 봄."""
    if any(k in SECRET_KEYS for k in _keys(sheet)):
        return "문항 안에 문제·해설 칸이 들어 있어 올리지 않았어요. 해설은 [🤖 학생 AI 설정]의 해설 칸에만 적어 주세요."
    text = None
    for r in db.query("SELECT problem, solution FROM eval_help WHERE solution != ''"):
        text = _squash("\n".join(_texts(sheet))) if text is None else text
        prob = _squash(r["problem"])
        for ln in map(_squash, r["solution"].splitlines()):
            if len(ln) >= LINE and ln in text and ln not in prob:
                return "해설에 적은 글이 학생에게 보이는 문항 안에 그대로 있어 올리지 않았어요. 문항에서 그 글을 지운 뒤 다시 올려 주세요."
    return ""
