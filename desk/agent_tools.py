"""에이전트가 스스로 쓸 수 있는 읽기 도구 (에이전트 AG1, 2026-12-26).

에이전트는 여기 TOOLS 에 있는 것만 함. 모두 '읽기'이고, 나이스·에듀파인·쪽지 보내기·지우기·받기·열기·수집은 목록에 없음.
바꾸는 일(일정·할 일·쪽지…)은 도구가 아니라 화면 카드로 내놓고 선생님이 고름(desk/agent.py).

**도구마다 '보내는 칸'(sends)을 정해 그 칸만 AI 로 보냄**(규칙 7 검토 꼭 고칠 것 1). 표를 통째로 넘기지 않음 —
조퇴·외출 사유(passes.reason)·보호자 확인·메모는 어디에도 없음. 새 칸이 필요하면 sends 와 시험(tests/test_agent_tools.py)을 같이 고침.
받은 자료 읽기는 desk.db 에 이미 있는 글만 봄(업무포털·쿨메신저를 열지 않고 '읽음'으로 바꾸지도 않음).
이름 가림은 지금처럼 ai.ask 한 곳(desk/privacy.py)이 함.
"""

import re
from dataclasses import dataclass, field
from datetime import date, timedelta

from . import chatinbox, docfit, foldersearch, queries

ROWS = 40              # 도구 하나가 돌려주는 줄 수
MAX_DAYS = 92          # 기간 일정
ITEM_CHARS = 12_000    # 받은 자료 한 건. 더 길면 앞부분과 관계있는 곳(날짜·마감·찾을말)을 골라 보냄(docfit.py)
TEXT = 200             # 한 칸 글자 수
FILES = 5
DAYS = "월화수목금토일"
PASS_KIND = {"early": "조퇴", "out": "외출"}
EVENT_KIND = {"deadline": "마감", "event": "일정"}


class ToolError(Exception):
    """AI 에게 그대로 알려 줄 짧은 우리말 까닭."""


@dataclass
class Tool:
    name: str
    label: str               # 화면 '맡은 일' 줄에 보일 이름
    about: str               # AI 에게 알려 줄 설명
    sends: tuple             # AI 로 보내는 칸(이 밖의 칸은 나가지 않음)
    fn: object
    args: dict = field(default_factory=dict)   # {칸: 설명}
    risk: str = "read"


def _day(v, what="날짜"):
    try:
        return date.fromisoformat(str(v or "").strip())
    except ValueError:
        raise ToolError(f"{what}는 2026-12-31 모양으로 적어야 함") from None


def _md(iso):
    d = date.fromisoformat(iso[:10])
    return f"{iso[:10]}({DAYS[d.weekday()]})"


def _short(v, n=TEXT):
    v = re.sub(r"\s+", " ", str(v or "")).strip()
    return v if len(v) <= n else v[:n] + "…"


def _event(e):
    end = e.get("end_date")
    return {"무엇": EVENT_KIND.get(e["kind"], "일정"), "날짜": _md(e["date"]) + (f"~{_md(end)}" if end and end != e["date"] else ""),
            "시각": e.get("time") or "", "내용": _short(e.get("text"))}


def _todo(t):
    return {"무엇": "할 일", "날짜": _md(t["date"]) if t.get("date") else "", "시각": t.get("time") or "", "내용": _short(t.get("text"))}


def _pass(p):
    return {"무엇": PASS_KIND.get(p["kind"], "조퇴"), "시각": "~".join(x for x in (p.get("time_out"), p.get("time_return")) if x),
            "번호": p.get("student_number") if p.get("student_number") is not None else "", "이름": p.get("student_name") or ""}


def _inbox(it):
    return {"자료번호": it["id"], "어디서": chatinbox.SRC_NAME.get(it["source"], it["source"]),
            "받은날": (it.get("received_at") or "")[:16], "제목": _short(it.get("title"))}


# ---------------------------------------------------------------- 도구 6개
def today_brief(db, config, today, args):
    """오늘 일정·마감, 오늘 할 일, 오늘 조퇴·외출(사유 없이), 안 읽은 자료 제목."""
    rows = [_event(e) for e in queries.events_between(db, today, today, include_done=False)]
    rows += [_todo(t) for t in queries.todos(db, today) if not t["done"] and (not t["date"] or t["date"] <= today.isoformat())][:ROWS]
    rows += [_pass(p) for p in db.query("SELECT kind, student_number, student_name, time_out, time_return FROM passes "
                                        "WHERE date = ? AND status != 'cancelled' ORDER BY time_out, id", (today.isoformat(),))]
    marks = ",".join("?" * len(chatinbox.SOURCES))
    rows += [{"무엇": "안 읽은 자료", **_inbox(it)} for it in db.query(
        f"SELECT id, source, title, received_at FROM items WHERE status = 'new' AND source IN ({marks}) "
        "ORDER BY received_at DESC LIMIT 10", chatinbox.SOURCES)]
    return rows


def events(db, config, today, args):
    start = _day(args.get("시작"), "시작") if args.get("시작") else today
    end = _day(args.get("끝"), "끝") if args.get("끝") else start + timedelta(days=13)
    if end < start:
        raise ToolError("끝 날짜가 시작보다 앞임")
    end = min(end, start + timedelta(days=MAX_DAYS))
    return [_event(e) for e in queries.events_between(db, start, end)]


def todos(db, config, today, args):
    return [_todo(t) for t in queries.todos(db, today) if not t["done"]]


def inbox_find(db, config, today, args):
    words = _short(args.get("찾을말"), 100)
    if not words:
        raise ToolError("찾을말을 적어야 함")
    return [_inbox(it) for it in chatinbox.pick(db, words, limit=8)]


def inbox_read(db, config, today, args):
    try:
        iid = int(str(args.get("자료번호")).strip())
    except ValueError:
        raise ToolError("자료번호는 숫자여야 함") from None
    marks = ",".join("?" * len(chatinbox.SOURCES))
    it = db.one(f"SELECT id, source, title, body, received_at FROM items WHERE id = ? AND status != 'archived' AND source IN ({marks})",
                (iid, *chatinbox.SOURCES))
    if not it:
        raise ToolError(f"{iid}번 자료가 없음")
    body = re.sub(r"\n{3,}", "\n\n", (it["body"] or "").strip())
    text, sent, total = docfit.fit(body, _short(args.get("찾을말"), 300), ITEM_CHARS)
    return [{**_inbox(it), "본문": text + (f"\n(원문 {total:,}자 가운데 {sent:,}자만 보임. '{docfit.GAP}' 자리에 내용이 더 있으니 없다고 단정하지 않는다)" if sent < total else "")}]


def folder_find(db, config, today, args):
    """업무 폴더 파일 찾기: 지금 AI 채팅과 같은 거르기(foldersearch)에, 찾을 말과 상관없이 학생 개인 자료·2년 넘은 문서를 한 번 더 뺌.
    (채팅에서는 선생님이 '학생'이라고 쓰면 학생 자료도 찾지만, 여기 찾을 말은 AI 가 정한 것이라 그 길을 열지 않음)"""
    from .config import folder_on
    words = _short(args.get("찾을말"), 100)
    if not words:
        raise ToolError("찾을말을 적어야 함")
    if not folder_on(config):
        raise ToolError("업무 폴더 쓰기가 꺼져 있음")
    names = [s["name"] for s in db.students()]
    this_year = today.year - (today.month < 3)   # 학년도는 3월부터
    found = foldersearch.gather(db, words, config["folderdoc_folder"], files=FILES * 3, budget=600, table_budget=600,
                                this_year=this_year, names=names)["files"]
    rows = foldersearch._rows(db, [f["path"] for f in found])
    out = []
    for f in found:
        r = rows.get(f["path"]) or {}
        if foldersearch.is_old(f["path"], f["year"], this_year) or foldersearch.is_personal(f["path"], r.get("body"), names):
            continue
        out.append({"파일": f["path"], "학년도": f["year"] or "", "요약": _short(r.get("summary"))})
    return out[:FILES]


_WHEN = ("날짜", "시각", "내용")
TOOLS = {t.name: t for t in (
    Tool("today", "오늘 할 것 보기", "오늘 일정·마감·할 일·조퇴와 외출·안 읽은 자료 제목", ("무엇", *_WHEN, "번호", "이름", "자료번호", "어디서", "받은날", "제목"), today_brief),
    Tool("events", "일정 보기", "정한 기간의 일정·마감", ("무엇", *_WHEN), events, {"시작": "2026-12-31 모양, 없으면 오늘", "끝": "없으면 시작부터 2주"}),
    Tool("todos", "할 일 보기", "아직 끝내지 않은 할 일 모두", ("무엇", *_WHEN), todos),
    Tool("inbox_find", "받은 자료 찾기", "받은 쪽지·공문을 낱말로 찾기(제목만 나옴, 본문은 inbox_read)", ("자료번호", "어디서", "받은날", "제목"),
         inbox_find, {"찾을말": "찾을 낱말 1~5개"}),
    Tool("inbox_read", "받은 자료 읽기", "받은 쪽지·공문 한 건의 본문", ("자료번호", "어디서", "받은날", "제목", "본문"), inbox_read,
         {"자료번호": "today·inbox_find 에서 나온 번호", "찾을말": "아주 긴 자료에서 꼭 볼 낱말, 없어도 됨"}),
    Tool("folder_find", "업무 폴더에서 찾기", "업무 폴더 파일 이름·요약 찾기(올해 문서만, 학생 개인 자료는 안 나옴)", ("파일", "학년도", "요약"),
         folder_find, {"찾을말": "찾을 낱말 1~5개"}),
)}


def run(db, config, name, args=None, today=None):
    """도구 하나 → AI 로 보낼 줄 목록. sends 에 없는 칸은 여기서 한 번 더 걸러짐."""
    tool = TOOLS.get(name)
    if not tool:
        raise ToolError(f"'{_short(name, 30)}' 도구는 없음")
    rows = tool.fn(db, config, today or date.today(), args if isinstance(args, dict) else {})
    return [{k: r[k] for k in tool.sends if r.get(k) not in (None, "")} for r in rows[:ROWS]]


def to_text(rows):
    """줄 목록 → AI 가 읽을 글 (한 줄에 '칸: 값 | 칸: 값', 본문은 아래로)."""
    if not rows:
        return "(없음)"
    out = []
    for r in rows:
        out.append("- " + " | ".join(f"{k}: {v}" for k, v in r.items() if k != "본문"))
        if r.get("본문"):
            out.append(r["본문"])
    return "\n".join(out)


def guide():
    """규칙 글에 넣을 도구 목록(늘 같은 글이라 앞부분 캐시가 맞음)."""
    return "\n".join(f"- {t.name}: {t.about}" + (f" / 칸: {', '.join(f'{k}({v})' for k, v in t.args.items())}" if t.args else "")
                     for t in TOOLS.values())
