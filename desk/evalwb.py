"""수행평가 작업대 (0.6.144, D3): 만드는 중인 평가(블록 JSON v:1 + 채점 기준표)를 이 PC 에 두고,
계획서 글로 AI 첫 초안을 만들거나 말로 고치거나 검토하고, 다 되면 평가 클라우드(desk/evalcloud.py)에 올린다.

- 블록 모양은 학생 페이지 pass/eval/js/sheet.js 와 같다(pages → acts → items, el = 채점 요소 번호).
  작업대에만 있는 것: 시트의 rubric(채점 기준표)·문항의 ans(선택형 정답 번호)·note(교사 메모). 올릴 때 뺀다(학생 기기로 안 감).
- AI 는 데스크 ⚙ 설정 → AI 하나(ai.pick_model)로, ai.ask 를 거쳐 보낸다(외부면 privacy 가 이름·전화 등을 가림).
  작업대 안에 따로 AI 칸·키 칸을 두지 않고, 화면은 오른쪽 AI 채팅창에 카드로 보여 준다.
- 계획서 파일 내용은 저장하지 않는다(파일 이름만).
- 0.6.147(D3b) 치르는 방식 mode: tablet(태블릿)·paper(종이 활동지) 한 칸. 옛 평가는 tablet. 종이면 ai·photo 블록은 못 씀(남겨 두고 알려만 줌).
  [문서 작성]·한글 편집기에서 [📤 수행평가로 보내기] 한 문서는 원본을 data/eval_src/<평가 번호>.<확장자> 에 붙여 둔다(D7 종이 인쇄가 씀).
"""

import json
import re
import threading
from datetime import datetime
from pathlib import Path

from . import ai, studentai

KINDS = ("info", "lines", "choice", "scale", "table", "sort", "photo", "draw", "ai", "submit")
KIND_ALIAS = {"box": "draw"}
ANSWER_KINDS = ("lines", "choice", "scale", "table", "sort", "photo", "draw", "ai")
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,30}$")
PLAN_CHARS = 12000          # 계획서 글은 앞에서 이만큼만 (CLI 업무자료 한도와 같음)
SHEET_CHARS = 60000         # AI 에 보내는 지금 블록 JSON 한도
MAX_SHEET = 900_000         # 저장 한도 (클라우드 문서 한도와 같음)
LEVELS = ("상", "중", "하")
EVAL_MODES = ("tablet", "paper", "self")   # self = 학생 자기 평가서(0.6.167, 점수·채점 없음)
SCALE_LEVELS = ("아주 그렇다", "그렇다", "아니다", "전혀 아니다")
TABLET_ONLY = ("ai", "photo")   # 종이 활동지에서는 못 쓰는 블록
SRC_EXTS = (".hwp", ".hwpx", ".docx", ".pdf", ".txt", ".md")
MAX_SRC = 30 * 1024 * 1024
_LOCK = threading.Lock()


class WbError(Exception):
    pass


# ---------------------------------------------------------------- 블록 JSON 정리 (학생 페이지 normalizeItem 과 같은 범위)
def _s(v, limit=2000):
    if v is None:
        return ""
    if not isinstance(v, (str, int, float)) or isinstance(v, bool):
        return ""
    return str(v).strip()[:limit]


def _n(v, default, lo, hi):
    try:
        n = float(v)
    except (TypeError, ValueError):
        return default
    if n != n or n in (float("inf"), float("-inf")):
        return default
    return int(min(hi, max(lo, round(n))))


def _pts(v):
    """수준 점수 0~100, 소수 둘째 자리까지 그대로(2.5점을 2점으로 바꾸던 것, 2026-12-25). 정수면 정수로."""
    try:
        n = float(v)
    except (TypeError, ValueError):
        return 0
    if n != n or n in (float("inf"), float("-inf")):
        return 0
    n = round(min(100.0, max(0.0, n)), 2)
    return int(n) if n == int(n) else n


def _strs(v, limit=200, most=40):
    if isinstance(v, str):
        v = [x for x in re.split(r"\n|,", v)]
    if not isinstance(v, list):
        return []
    return [x for x in (_s(i, limit) for i in v) if x][:most]


def clean_item(raw, used):
    r = raw if isinstance(raw, dict) else {}
    kind = KIND_ALIAS.get(r.get("kind"), r.get("kind"))
    if kind not in KINDS:
        kind = "info"
    iid = _s(r.get("id"), 30)
    if not ID_RE.match(iid) or re.search(r"-p\d+$", iid) or iid in used:
        n = len(used) + 1
        while f"q{n}" in used:
            n += 1
        iid = f"q{n}"
    used.add(iid)
    it = {"id": iid, "kind": kind}
    ask = _s(r.get("ask"), 200)
    if ask:
        it["ask"] = ask
    el = r.get("el")
    if isinstance(el, list):
        nums = sorted({int(x) for x in el if isinstance(x, (int, float)) and not isinstance(x, bool) and 1 <= x <= 30})
        if nums:
            it["el"] = nums
    for key in ("ex", "ph", "note"):
        v = _s(r.get(key), 600)
        if v:
            it[key] = v
    if r.get("wide") is True:
        it["wide"] = True
    if kind == "info":
        it["text"] = _s(r.get("text"), 4000)
        img = r.get("img")
        if isinstance(img, str) and re.match(r"^data:image/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$", img) and len(img) < 700_000:
            it["img"] = img
            it["alt"] = _s(r.get("alt"), 200)
    elif kind == "lines":
        it["n"] = _n(r.get("n"), 6, 2, 30)
        it["min"] = _n(r.get("min"), 0, 0, 20000)
        it["max"] = max(it["min"], _n(r.get("max"), 1000, 10, 20000))
        if r.get("noPaste") is False:
            it["noPaste"] = False
    elif kind == "choice":
        it["opts"] = _strs(r.get("opts"), 200, 10) or ["보기 1", "보기 2"]
        it["multi"] = r.get("multi") is True
        ans = r.get("ans")
        if isinstance(ans, (int, float)) and not isinstance(ans, bool):
            ans = [ans]
        if isinstance(ans, list):
            keep = sorted({int(a) for a in ans if isinstance(a, (int, float)) and not isinstance(a, bool) and 0 <= a < len(it["opts"])})
            if keep:
                it["ans"] = keep if it["multi"] else keep[:1]
    elif kind == "scale":
        it["rows"] = _strs(r.get("rows"), 120, 20) or ["문장 1"]
        lv = _strs(r.get("lv"), 20, 7)
        it["lv"] = lv if len(lv) >= 2 else list(SCALE_LEVELS)
    elif kind == "table":
        it["cols"] = _strs(r.get("cols"), 60, 8) or ["내용"]
        rows = r.get("rows")
        it["rows"] = [_s(x, 60) for x in rows][:40] if isinstance(rows, list) else []
        if not it["rows"]:
            it["rows"] = [""] * _n(r.get("n"), 3, 1, 20)
        given = r.get("given")
        if isinstance(given, list):
            it["given"] = [[_s(c, 200) for c in row][:8] if isinstance(row, list) else [] for row in given][:40]
    elif kind == "sort":
        it["cards"] = _strs(r.get("cards"), 80, 30) or ["카드 1", "카드 2"]
        it["bins"] = _strs(r.get("bins"), 40, 6) or ["칸 1", "칸 2"]
    elif kind == "photo":
        it["max"] = _n(r.get("max"), 1, 1, 6)
    elif kind == "draw":
        it["ratio"] = _n((r.get("ratio") or 0.6) * 100 if isinstance(r.get("ratio"), (int, float)) else 60, 60, 25, 150) / 100
    elif kind == "ai":
        # 학생 AI 모듈(D5): 블록에는 과제 목표와 켬·끔만. 질문 횟수·글자 수·복사 막기는 평가 전체 sheet.ai(🤖 학생 AI 설정)
        it["goal"] = _s(r.get("goal"), 600)
        if r.get("off") is True:
            it["off"] = True
    return it


def clean_rubric(raw):
    out = []
    for i, r in enumerate(raw if isinstance(raw, list) else []):
        if not isinstance(r, dict):
            continue
        levels = []
        for j, lv in enumerate(r.get("levels") if isinstance(r.get("levels"), list) else []):
            if not isinstance(lv, dict):
                continue
            levels.append({"lv": _s(lv.get("lv"), 10) or (LEVELS[j] if j < 3 else str(j + 1)),
                           "desc": _s(lv.get("desc"), 400), "pts": _pts(lv.get("pts"))})
        if not levels:
            levels = [{"lv": lv, "desc": "", "pts": p} for lv, p in zip(LEVELS, (3, 2, 1))]
        out.append({"n": len(out) + 1, "name": _s(r.get("name"), 60) or f"요소 {len(out) + 1}", "levels": levels[:6]})
        if len(out) >= 30:
            break
    return out


def clean_mode(v):
    return v if v in EVAL_MODES else "tablet"


def paper_conflicts(sheet):
    """종이 활동지에서 못 쓰는 블록(AI 대화·사진) 수."""
    return sum(1 for p in sheet.get("pages", []) for a in p.get("acts", []) for it in a.get("items", []) if it.get("kind") in TABLET_ONLY)


def clean_sheet(raw):
    """AI 답이나 화면에서 온 블록 JSON → 저장할 모양(모르는 칸은 버림). 틀린 모양이면 WbError."""
    if not isinstance(raw, dict):
        raise WbError("평가 모양이 맞지 않아요.")
    used = set()
    pages = []
    for p in raw.get("pages") if isinstance(raw.get("pages"), list) else []:
        if not isinstance(p, dict):
            continue
        acts = []
        for a in p.get("acts") if isinstance(p.get("acts"), list) else []:
            if not isinstance(a, dict):
                continue
            items = [clean_item(x, used) for x in (a.get("items") if isinstance(a.get("items"), list) else [])][:12]
            acts.append({"t": _s(a.get("t"), 120), "d": _s(a.get("d"), 600), "items": items})
        pages.append({"per": _s(p.get("per"), 40), "acts": acts[:40]})
    if not pages:
        pages = [{"per": "", "acts": []}]
    rules = raw.get("rules") if isinstance(raw.get("rules"), dict) else {}
    out = {"v": 1, "mode": clean_mode(raw.get("mode")), "title": _s(raw.get("title"), 80), "subject": _s(raw.get("subject"), 120),
           "intro": _s(raw.get("intro"), 1000),
           "rules": {"noPaste": rules.get("noPaste") is not False, "noCopy": rules.get("noCopy") is not False},
           "ai": studentai.settings(raw),   # 옛 평가는 첫 AI 블록의 limit·qMin·qMax 를 옮겨 옴
           "pages": pages[:10], "rubric": clean_rubric(raw.get("rubric"))}
    n_el = len(out["rubric"])
    for p in out["pages"]:
        for a in p["acts"]:
            for it in a["items"]:
                if "el" in it:
                    it["el"] = [e for e in it["el"] if e <= n_el]
                    if not it["el"]:
                        del it["el"]
    return out


def blank_sheet(title="", mode="tablet"):
    return clean_sheet({"title": title, "mode": mode, "pages": [{"per": "", "acts": []}]})


def student_sheet(sheet, title):
    """올릴 모양: 기준표(rubric)·정답(ans)·교사 메모(note)를 뺀 사본. 채점 요소 번호(el)는 남김(채점 때 씀)."""
    s = clean_sheet(sheet)
    s.pop("rubric", None)
    s["title"] = s.get("title") or title
    for p in s["pages"]:
        for a in p["acts"]:
            a["items"] = [it for it in a["items"] if not (it.get("kind") == "ai" and it.get("off"))]   # 꺼 둔 AI 칸은 안 보냄
            for it in a["items"]:
                it.pop("ans", None)
                it.pop("note", None)
    return s


def count_blocks(sheet):
    return sum(len(a["items"]) for p in sheet.get("pages", []) for a in p.get("acts", []))


# ---------------------------------------------------------------- 저장 (data/desk.db 의 eval_draft)
def _now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _mode_of(text):
    try:
        return clean_mode(json.loads(text).get("mode"))
    except (ValueError, AttributeError):
        return "tablet"


def _row(r):
    return {"id": r["id"], "title": r["title"], "plan_name": r["plan_name"], "eval_id": r["eval_id"], "updated_at": r["updated_at"],
            "mode": _mode_of(r["sheet"]), "area_id": r.get("area_id"), "subject_id": r.get("subject_id")}


def list_drafts(db):
    return [_row(r) for r in db.query("SELECT id, title, plan_name, eval_id, updated_at, sheet, area_id, subject_id FROM eval_draft ORDER BY updated_at DESC, id DESC")]


def get_draft(db, did):
    r = db.one("SELECT * FROM eval_draft WHERE id = ?", (did,))
    if not r:
        raise WbError("없는 평가예요. 목록에서 다시 골라 주세요.")
    from . import evalexport   # evalexport → evalplan → evalwb 차례라 여기서 부름
    return {**_row(r), "sheet": json.loads(r["sheet"]), "ws": evalexport.linked_ws(db, r.get("area_id"), [r["id"]])}   # ws: 이어 둔 채점 평가(④ 채점이 바로 엶)


SELF_ITEMS = (   # 선생님 2026-12-09: 학기에 한 번, 과목 수업 전체를 돌아봄 → 세특(생기부) 참고 자료
    ("한 학기 수업을 들은 소감", "이 과목 수업을 한 학기 동안 들으며 든 생각을 자유롭게 써 주세요."),
    ("새로 알게 된 내용", "새로 알게 되었거나 생각이 바뀐 내용을 구체적으로 써 주세요(어느 단원·활동에서인지도)."),
    ("발전시킨 나의 능력", "이 수업으로 키운 나의 능력(탐구·글쓰기·발표·자료 해석 등)과 그렇게 생각한 까닭을 써 주세요."),
    ("협업 경험", "친구와 함께한 활동에서 내가 맡은 일과 함께하며 느낀 점을 써 주세요."),
    ("의미 있었던 경험", "가장 기억에 남거나 의미 있었던 수업·활동과 그 까닭을 써 주세요."),
)


def self_template(title):
    """학생 자기 평가서 기본 틀(2026-12-09 바꿈): 과목·학기 단위 돌아보기 글쓰기 다섯 칸. 채점 기준표 없음."""
    return clean_sheet({"title": title, "mode": "self",
                        "intro": "한 학기 이 과목 수업을 돌아보며 솔직하게 써 주세요. 점수에 들어가지 않고, 선생님이 생활기록부를 쓸 때 참고해요.",
                        "pages": [{"per": "", "acts": [
                            {"t": f"{n}. {t}", "d": "", "items": [{"id": f"s{n}", "kind": "lines", "ask": ask, "n": 5, "min": 30, "max": 800}]}
                            for n, (t, ask) in enumerate(SELF_ITEMS, 1)]}]})


def create_draft(db, title, sheet=None, mode=None, plan_name="", area_id=None, subject_id=None):
    title = _s(title, 80) or ("자기 평가서" if mode == "self" else "새 수행평가")
    s = clean_sheet(sheet) if sheet else self_template(title) if mode == "self" else blank_sheet(title)
    if mode is not None:
        s["mode"] = clean_mode(mode)
    s["title"] = s["title"] or title
    did = db.execute("INSERT INTO eval_draft (title, sheet, plan_name, updated_at, area_id, subject_id) VALUES (?,?,?,?,?,?)",
                     (title, json.dumps(s, ensure_ascii=False), _s(plan_name, 160), _now(), area_id, subject_id))
    return get_draft(db, did)


# ---------------------------------------------------------------- 붙여 둔 원본 문서 (D3b: 문서 작성에서 보낸 것)
def src_dir(data_dir):
    return Path(data_dir) / "eval_src"


def src_file(data_dir, did):
    """이 평가에 붙여 둔 원본 문서 경로(없으면 None)."""
    d = src_dir(data_dir)
    for ext in SRC_EXTS:
        p = d / f"{int(did)}{ext}"
        if p.is_file():
            return p
    return None


def attach_src(data_dir, did, name, data):
    ext = Path(name or "").suffix.lower()
    if ext not in SRC_EXTS:
        raise WbError("한글(.hwp·.hwpx)·워드(.docx)·PDF·글(.txt) 문서만 수행평가로 보낼 수 있어요.")
    if not data or len(data) > MAX_SRC:
        raise WbError("문서가 비었거나 너무 커요(30MB 이하).")
    d = src_dir(data_dir)
    d.mkdir(parents=True, exist_ok=True)
    drop_src(data_dir, did)
    (d / f"{int(did)}{ext}").write_bytes(data)


def drop_src(data_dir, did):
    p = src_file(data_dir, did)
    while p is not None:
        p.unlink()
        p = src_file(data_dir, did)


def save_draft(db, did, title=None, sheet=None, plan_name=None):
    cur = get_draft(db, did)
    title = _s(title, 80) if title is not None else cur["title"]
    if not title:
        raise WbError("평가 이름을 써 주세요.")
    s = clean_sheet(sheet) if sheet is not None else cur["sheet"]
    text = json.dumps(s, ensure_ascii=False)
    if len(text) > MAX_SHEET:
        raise WbError("평가 자료가 너무 커요(안내 그림을 줄여 주세요).")
    plan = _s(plan_name, 160) if plan_name is not None else cur["plan_name"]
    db.execute("UPDATE eval_draft SET title = ?, sheet = ?, plan_name = ?, updated_at = ? WHERE id = ?",
               (title, text, plan, _now(), did))
    return get_draft(db, did)


def set_eval_id(db, did, eval_id):
    db.execute("UPDATE eval_draft SET eval_id = ? WHERE id = ?", (eval_id, did))


# ---------------------------------------------------------------- AI: 초안·고치기·검토
SYSTEM = ("너는 고등학교 교사의 수행평가 제작 도우미다. 교사가 준 평가계획서와 지금 평가(JSON)를 보고 학생 태블릿에서 풀 "
          "수행평가 페이지와 채점 기준표를 만들거나 고친다. 사실을 지어내지 말고, 계획서에 없는 성취기준 번호는 쓰지 않는다. "
          "답은 반드시 JSON 객체 하나만 쓴다(설명·코드 울타리 없이).")

SCHEMA = """[평가 JSON 모양]
{"title": 평가 이름, "subject": 단원·주제 한 줄, "intro": 학생 안내 한두 문장,
 "ai": {"n": 평가 전체 질문 횟수, "minAsk": 최소 질문 수, "qMin": 질문 최소 글자, "qMax": 질문 최대 글자} (ai 블록이 있을 때만),
 "pages": [{"per": "1차시", "acts": [{"t": "1. 활동 제목", "d": "활동 설명", "items": [블록, ...]}]}],
 "rubric": [{"n": 1, "name": "채점 요소 이름", "levels": [{"lv": "상", "desc": "기준(관찰 가능한 말로, 예시 포함)", "pts": 5}, {"lv": "중", ...}, {"lv": "하", ...}]}]}
블록(items) 종류 kind 와 칸:
- info: 안내 글 {"text"}
- lines: 서술 칸 {"ask", "n"(줄 수), "min", "max"(글자 수), "ex"(예시 문장), "el": [채점 요소 번호]}
- choice: 선택형 {"ask", "opts": [보기], "multi": 여러 개 고르기면 true, "ans": [정답 보기 번호(0부터)], "el"}
- scale: 척도 {"ask", "rows": [학생이 스스로 답할 문장], "lv": [단계 이름, 기본 아주 그렇다·그렇다·아니다·전혀 아니다]} (자기 평가용)
- table: 표 채우기 {"ask", "cols": [열 이름], "rows": [행 이름], "el"}
- sort: 분류 끌어 놓기 {"ask", "cards": [카드], "bins": [칸 이름], "el"}
- photo: 사진 올리기 {"ask", "max"(장 수)}
- draw: 그리기 {"ask"}
- ai: 학생이 AI 에게 질문하는 과제(기본 형식: 질문 자체를 평가) {"ask", "goal"(과제 목표), "el"}. AI 답하는 규칙은 고정이라 쓰지 않는다.
- submit: 제출 (마지막에 하나)
규칙: 블록마다 채점 요소 번호 el 을 rubric 의 n 과 맞춘다. 기준표 '상'에는 예시 답이나 예시 발화를 붙여 모호하지 않게 한다.
기본 형식은 'AI 대화 과제(ai) → 자기 말로 정리(lines, 붙여넣기 막힘) → 돌아보기(lines)' 이고, 계획서가 다른 방법을 말하면 그것을 따른다.
학생 이름·학번 칸은 만들지 않는다(인증코드로 들어옴)."""

MODES = {
    "draft": ("아래 문서를 읽고 이 수행평가의 첫 초안(블록과 채점 기준표)을 만들어 줘. 문서가 평가계획서이면 계획에 맞게 블록을 짜고, "
              "활동지·문제지(양식)이면 그 문항을 순서대로 알맞은 블록으로 옮긴다(문항 글은 그대로, 채점 기준표는 새로). "
              "계획서에 여러 평가가 있으면 [이 평가] 에 적힌 줄의 평가 하나만(없으면 교사 요청, 그것도 없으면 맨 앞 수행평가). "
              "계획서 파일 없이 [이 평가] 줄만 있으면 그 줄(이름·비율·시기·방법)에 맞게 짠다."),
    "edit": "교사 요청대로 지금 평가를 고쳐 줘. 요청과 관계없는 블록·기준은 그대로 둔다.",
    "review": ("지금 평가를 검토해 줘: 사실 오류, 논란이 될 내용, 모호한 채점 기준(상·중·하가 겹치거나 관찰할 수 없는 말), "
               "채점 요소가 없는 블록, 기준표에만 있고 블록이 없는 요소, 학생 태블릿에서 어려울 점. 고칠 것이 있으면 고친 평가도 준다."),
}
MODE_NOTE = {
    "tablet": "[치르는 방식] 태블릿: 학생이 태블릿에서 답한다. 블록 9종 모두 쓸 수 있다.",
    "paper": ("[치르는 방식] 종이 활동지: 인쇄해서 손으로 쓰고 스캔해 채점한다. ai(AI 대화)·photo(사진) 블록은 쓰지 않는다. "
              "AI 대화 과제 대신 '질문 계획 쓰기' lines 칸을 쓰고, 그림은 draw 빈 칸으로 둔다. 서술 칸 줄 수(n)는 손글씨에 맞게 넉넉히."),
    "self": ("[종류] 학생 자기 평가서: 점수·채점이 없는 돌아보기다. rubric 은 빈 목록 [], el 은 쓰지 않는다. "
             "학기에 한 번 과목 수업 전체를 돌아보는 글쓰기(lines) 위주로 짜고(기본: 한 학기 소감·새로 알게 된 내용·발전시킨 나의 능력·협업 경험·의미 있었던 경험), "
             "답은 교사가 생활기록부(세특)를 쓸 때 참고한다. scale(척도)은 교사가 원할 때만, ai·photo·sort 블록은 쓰지 않는다."),
}
ANSWER = ('답 모양: {"reply": "교사에게 할 말(쉬운 한국어, 5줄 이내, 검토면 ✅/⚠ 목록)", "sheet": 고친 평가 JSON 전체 또는 고칠 것이 없으면 null}')


def target_text(db, did):
    """12-10 점검 고-1: 이 평가가 붙은 계획서 줄 — AI 가 계획서 맨 앞 수행평가로 만들지 않게 이름·영역 줄을 같이 보냄."""
    try:
        d = db.one("SELECT title, area_id, subject_id FROM eval_draft WHERE id = ?", (int(did),))
    except (TypeError, ValueError):
        return ""
    if not d:
        return ""
    sub = db.one("SELECT name, grade FROM eval_subject WHERE id = COALESCE(?, (SELECT p.subject_id FROM eval_area a JOIN eval_plan p ON p.id = a.plan_id WHERE a.id = ?))",
                 (d["subject_id"], d["area_id"]))
    a = db.one("SELECT label, title, ratio, when_text, method FROM eval_area WHERE id = ?", (d["area_id"],)) if d["area_id"] else None
    rows = [f"과목: {sub['name']}" + (f" · {sub['grade']} 학생" if sub["grade"] else "")] if sub else []   # 학년·과목을 모르면 다른 수준의 문항을 씀(점검 30)
    rows += [f"평가 이름: {d['title']}"] if d["title"] else []
    if a:
        rows.append("계획서 줄: " + " · ".join(x for x in (a["label"], a["title"], f"반영 {a['ratio']:g}%" if a["ratio"] else "",
                                                       f"시기 {a['when_text']}" if a["when_text"] else "", f"방법 {a['method']}" if a["method"] else "") if x))
    return "\n".join(rows)


def build_prompt(mode, question="", sheet=None, plan_name="", plan_text="", history=(), target=""):
    parts = [SCHEMA, f"[할 일]\n{MODES[mode]}", MODE_NOTE[clean_mode((sheet or {}).get("mode"))]]
    if target:
        parts.append(f"[이 평가]\n{target}")
    if question:
        parts.append(f"[교사 요청]\n{question.strip()}")
    if plan_text:
        text = plan_text.strip()
        cut = len(text) > PLAN_CHARS
        parts.append(f"[평가계획서: {plan_name or '파일'}]\n{text[:PLAN_CHARS]}" + (" …(이하 생략)" if cut else ""))
    if sheet is not None and count_blocks(sheet) + len(sheet.get("rubric", [])):
        parts.append("[지금 평가]\n" + json.dumps(sheet, ensure_ascii=False)[:SHEET_CHARS])
    lines = []
    for h in list(history)[-6:]:
        if isinstance(h, dict):
            if h.get("q"):
                lines.append(f"교사: {str(h['q'])[:400]}")
            if h.get("a"):
                lines.append(f"도우미: {str(h['a'])[:400]}")
    if lines:
        parts.append("[앞 대화]\n" + "\n".join(lines))
    parts.append(ANSWER)
    return "\n\n".join(parts)


def _cut_reply(t):
    m = re.search(r'"reply"\s*:\s*"((?:[^"\\]|\\.)*)"', t)
    said = ""
    if m:
        try:
            said = json.loads(f'"{m.group(1)}"')
        except ValueError:
            said = m.group(1)
    return ("AI 답이 길어서 끝까지 오지 않아 [적용] 카드를 만들지 못했어요. 한 번 더 해 보거나, 고칠 곳을 나눠서 말해 보세요."
            + (f"\n\n{said[:2000]}" if said else ""))


def parse_answer(text):
    """AI 답 → (reply, sheet|None). JSON 앞뒤 군말·코드 울타리는 떼고, 못 읽으면 글 그대로 reply."""
    t = (text or "").strip()
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", t)
    start, end = t.find("{"), t.rfind("}")
    if start < 0 or (end <= start and '"reply"' not in t):
        return t[:2000] or "AI 답이 비어 있어요.", None
    try:
        data = json.loads(t[start:end + 1])
    except ValueError:   # 12-10 점검 고-3: 답이 길어 끊긴 JSON — 원문 대신 읽을 수 있는 말(reply)만
        return _cut_reply(t), None
    if isinstance(data, dict) and "pages" in data and "reply" not in data:
        data = {"reply": "평가를 만들었어요.", "sheet": data}
    if not isinstance(data, dict):
        return t[:2000], None
    reply = _s(data.get("reply"), 3000) or "평가를 고쳤어요."
    raw = data.get("sheet")
    if not isinstance(raw, dict):
        return reply, None
    try:
        sheet = clean_sheet(raw)
    except WbError:
        return reply, None
    if not count_blocks(sheet) and not sheet["rubric"]:
        return reply, None
    if not isinstance(raw.get("ai"), dict):
        sheet["_no_ai"] = True   # AI 가 학생 AI 설정을 안 줌 → ask 가 교사 값을 그대로 둠(아래)
    return reply, sheet


def ask(db, config, mode, question="", sheet=None, plan_name="", plan_text="", history=(), eval_mode=None, draft_id=None):
    """데스크 AI 설정 하나로 묻고 → {reply, sheet|None, model}."""
    if mode not in MODES:
        raise WbError("알 수 없는 요청이에요.")
    target = target_text(db, draft_id) if draft_id else ""
    if mode == "draft" and not (plan_text or "").strip() and not (question or "").strip() and "계획서 줄" not in target:
        raise WbError("계획서 글을 읽지 못했어요. 한글·PDF·워드 파일을 끌어 놓아 주세요.")
    if mode == "edit" and not (question or "").strip():
        raise WbError("무엇을 바꿀지 써 주세요.")
    if not config["ai_enabled"]:
        raise WbError("AI 가 꺼져 있어요. ⚙ 설정 → AI 에서 'AI 쓰기'를 켜 주세요.")
    cur = clean_sheet(sheet) if isinstance(sheet, dict) else None
    if eval_mode in EVAL_MODES:
        cur = cur or blank_sheet()
        cur["mode"] = eval_mode
    prompt = build_prompt(mode, question, cur, plan_name, plan_text, history, target)
    if not _LOCK.acquire(blocking=False):
        raise WbError("앞의 AI 요청을 아직 처리하는 중이에요. 끝나면 다시 해 주세요.")
    try:
        if ai.work_provider(config) == "local":
            ai.check_local(config["ai_base"])
        model = ai.pick_model(config)
        text = ai.ask(config["ai_base"], model, prompt, timeout=600, system=SYSTEM, max_tokens=8000, db=db)
    except ai.AIError as e:
        raise WbError(str(e)) from e
    finally:
        _LOCK.release()
    reply, new = parse_answer(text)
    if new is not None and cur is not None:
        new["title"] = new["title"] or cur.get("title", "")
        new["mode"] = cur["mode"]   # 방식은 교사가 고른 것 그대로 (AI 가 바꾸지 않음)
        if new.pop("_no_ai", False) and any(it.get("kind") == "ai" for p in cur["pages"] for a in p["acts"] for it in a["items"]):
            new["ai"] = cur["ai"]   # 🤖 학생 AI 설정은 AI 가 따로 말하지 않으면 교사가 정한 값 그대로
        elif cur["ai"].get("process"):
            new["ai"]["process"] = True   # '과정을 묻는 질문만'은 AI 가 고치지 않음
    if new is not None:
        new.pop("_no_ai", None)
    return {"reply": reply, "sheet": new, "model": ai.model_label(model)}
