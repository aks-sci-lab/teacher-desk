"""평가계획서에 작년 계획서·학교 양식 넣기 (선생님 2026-12-08 "평가계획서 만들기에서 작년 평가계획서나 평가계획서 양식을 넣을 수 있게").

- 기준은 평가 홈의 계획서 표(eval_area). 넣은 한글 파일은 그 표의 짝으로 data/eval_plan_src/<계획서 번호>.<확장자> 에
  하나만 둠(같은 계획서에 다시 넣으면 바꿈). 파일 이름은 eval_plan.src_name.
- 파일에서 영역·비율을 읽어 미리 보기 줄로 돌려줌: 먼저 규칙(rule_rows), 못 읽으면 선생님이 [AI 로 읽기](ai_rows).
  화면에서 선생님이 고른 줄만 import_rows 로 표에 넣고, 그 줄에 filled('file'·'ai') 표시. 선생님이 고치면 표시가 지워짐.
- 표의 값으로 학교 양식 빈칸을 채워 결재용 파일을 만드는 일은 다음 PR(문서 작성 [🪄 빈칸 모두 채우기] 를 불러 씀).
- 학생 이름은 평가계획서에 보통 없음. AI 로 보낼 때는 ai.ask 한 곳에서 가림(desk/privacy.py).
"""

import json
import os
import re
import threading
import time
from datetime import datetime
from pathlib import Path

from . import ai, evalplan

SRC_EXTS = (".hwp", ".hwpx", ".docx", ".pdf", ".txt", ".md")
MAX_SRC = 12 * 1024 * 1024   # base64 로 받음(서버 JSON 한도 20MB)
MAX_ROWS = evalplan.MAX_AREAS
AI_CHARS = 12000          # AI 에 보내는 글 길이 (계획서 앞부분 표면 충분)
_LOCK = threading.Lock()

# 영역 낱말: 이 낱말이 있는 짧은 칸·줄을 영역 이름으로 봄
WRITTEN_WORDS = ("지필", "중간고사", "기말고사", "중간", "기말", "정기고사", "선택형", "서답형")
PERF_WORDS = ("수행", "보고서", "실험", "발표", "토론", "논술", "서술", "포트폴리오", "프로젝트", "실기", "관찰",
              "탐구", "글쓰기", "활동", "구술", "면접", "과제", "산출물", "작품", "듣기", "말하기", "쓰기", "읽기")
# 머리 칸(영역 이름이 아님): 이것만 있는 칸은 건너뜀
HEADER_CELLS = {"지필평가", "수행평가", "지필 평가", "수행 평가", "평가영역", "평가 영역", "영역", "평가방법", "평가 방법",
                "반영비율", "반영 비율", "비율", "합계", "계", "총계", "소계", "구분", "평가 종류", "평가종류", "횟수"}
PCT = re.compile(r"(\d{1,3}(?:\.\d)?)\s*%")
PCT_CELL = re.compile(r"^\(?\s*(\d{1,3}(?:\.\d)?)\s*%?\s*\)?$")
WHEN = re.compile(r"(\d{1,2}\s*[~∼-]\s*\d{1,2}\s*월|\d{1,2}\s*월(?:\s*\d\s*주)?|\d{1,2}\s*/\s*\d{1,2})")
# 12-10 점검 고-10: 방법 칸(선택형·서술형, 보고서, 발표·동료평가) — 규칙으로 읽어도 방법이 빠지지 않게
METHOD = re.compile(r"선택형|서답형|서술형|논술|보고서|발표|토론|실험|관찰|포트폴리오|동료|자기\s*평가|구술|실기|프로젝트|단답형|면접|산출물")
ROW_HEAD = re.compile(r"^(지필|수행)\s*평가")
TOTAL_LINE = re.compile(r"^(합\s*계|총\s*계|소\s*계|계)\b")


class SrcError(Exception):
    pass


# ---------------------------------------------------------------- 파일
def src_dir(data_dir):
    return Path(data_dir) / "eval_plan_src"


def src_file(data_dir, pid):
    d = src_dir(data_dir)
    for ext in SRC_EXTS:
        p = d / f"{int(pid)}{ext}"
        if p.is_file():
            return p
    return None


def drop_src(data_dir, pid):
    p = src_file(data_dir, pid)
    while p is not None:
        p.unlink()
        p = src_file(data_dir, pid)


def save_src(db, data_dir, pid, name, data):
    """계획서에 파일 하나를 붙여 둠(앞에 넣은 파일은 바꿈) → 고친 계획서 줄."""
    evalplan._plan_row(db, pid)
    clean = Path((name or "").replace("\\", "/")).name[:160]
    ext = Path(clean).suffix.lower()
    if ext not in SRC_EXTS:
        raise SrcError("한글(.hwp·.hwpx)·워드(.docx)·PDF·글(.txt) 파일만 넣을 수 있어요.")
    if not data or len(data) > MAX_SRC:
        raise SrcError("파일이 비었거나 너무 커요(12MB 이하).")
    d = src_dir(data_dir)
    d.mkdir(parents=True, exist_ok=True)
    drop_src(data_dir, pid)
    (d / f"{int(pid)}{ext}").write_bytes(data)
    db.execute("UPDATE eval_plan SET src_name = ? WHERE id = ?", (clean, pid))
    return evalplan._plan_row(db, pid)


def forget_src(db, data_dir, pid):
    evalplan._plan_row(db, pid)
    drop_src(data_dir, pid)
    db.execute("UPDATE eval_plan SET src_name = '' WHERE id = ?", (pid,))
    db.execute("UPDATE eval_area SET filled = '' WHERE plan_id = ?", (pid,))


def src_text(data_dir, pid, name=""):
    """붙여 둔 파일의 글자(없으면 SrcError)."""
    from . import docs, sidechat
    p = src_file(data_dir, pid)
    if p is None:
        raise SrcError("넣은 파일이 없어요. 파일을 다시 넣어 주세요.")
    try:
        ex = sidechat.extract_attachment(name or p.name, p.read_bytes())
    except docs.DocError as e:
        raise SrcError(str(e)) from e
    text = ex.get("text") or ""
    if not text.strip():
        raise SrcError("이 파일에서 글자를 읽지 못했어요. 스캔한 PDF 라면 한글·워드 원본을 넣어 주세요.")
    return text


# ---------------------------------------------------------------- 작년 계획서 찾기 (선생님 12-08 "작년 계획서가 자동으로 표시되게")
PLAN_WORDS = ("평가계획", "평가 계획", "수행평가계획", "평가 운영 계획")
FIND_LIMIT = 3            # 내용 있는 것·'내용 없음' 각각 이만큼까지
OPEN_CHECKS = 12          # 이름만 있는 파일로 의심될 때 실제로 열어 보는 수
WALK_SECONDS = 5          # 색인에 아직 없는 새 파일을 이름으로 찾는 시간 한도
NAME_YEAR = re.compile(r"(20\d\d)\s*학년도")
NAME_TERM = re.compile(r"([12])\s*학기")
VERSION_WORDS = (("최종", 3), ("제출", 2), ("수정", 1))


def _flat(s):
    return re.sub(r"\s+", "", s or "").lower()


def _subject_keys(name):
    """'통합과학1' → ['통합과학1', '통합과학'] (뒤 숫자·Ⅰ·Ⅱ 는 빼고도 찾음)."""
    n = _flat(name)
    base = re.sub(r"[0-9ⅠⅡⅢ]+$", "", n)
    return [k for k in dict.fromkeys((n, base)) if len(k) >= 2]


def _match(rel, keys):
    """평가계획서이고 과목이 맞으면 얼마나 맞는지(4 이름에 그 과목 … 1 폴더에만), 아니면 0."""
    path = Path(rel)
    if path.suffix.lower() not in SRC_EXTS or path.name.startswith("~$"):
        return 0
    name, where = _flat(path.name), _flat(str(path.parent))
    if not any(_flat(w) in name or _flat(w) in where for w in PLAN_WORDS):
        return 0
    if keys and keys[0] in name:
        return 4
    base = keys[-1] if keys else ""
    spaced = r"\s*".join(map(re.escape, base))   # 띄어쓰기를 살려야 '물리학' 과 '고급물리학' 이 나뉨
    if base and re.search(rf"(?<![가-힣]){spaced}", path.name.lower()):
        return 3        # 물리학1 → 물리학 실험
    if base and base in name:
        return 2        # 물리학1 → 고급물리학 (다른 과목일 수 있음)
    return 1 if any(k in where for k in keys) else 0


def _add_new_files(db, folder, keys):
    """색인을 만든 뒤 새로 생긴 계획서도 빠지지 않게: 참고 폴더(하위 폴더까지)를 이름으로만 훑어 색인에 이름을 올림.
    크기를 0 으로 적어 두므로 다음 색인 때 내용까지 읽음."""
    from . import examlock, fileorg, folderdoc
    root = Path(folder)
    if not root.is_dir():
        return
    have = {r["path"] for r in db.query("SELECT path FROM folder_files")}
    locked, end = examlock.lock_dir(db), time.monotonic() + WALK_SECONDS
    for d, dirs, files in os.walk(root):
        if time.monotonic() > end:
            return
        dirs[:] = [x for x in dirs if x not in fileorg.EXCLUDED_DIRS and not x.startswith(".")]
        for n in files:
            p = Path(d) / n
            rel = p.relative_to(root).as_posix()
            if rel in have or not _match(rel, keys) or examlock.is_locked_rel(rel, locked):
                continue
            try:
                mtime = p.stat().st_mtime
            except OSError:
                continue
            db.execute("INSERT OR IGNORE INTO folder_files(path, folder, size, mtime, hash, text, summary, error, chars, indexed_at) "
                       "VALUES(?,?,0,?,NULL,'',NULL,NULL,0,?)",
                       (rel, folderdoc.index_key(folder), mtime, datetime.now().strftime("%Y-%m-%d %H:%M")))


def _no_content(path, error, checks):
    """이름만 있고 내용이 이 PC 에 없는 파일인지. 의심될 때(색인이 못 열었거나 동기화 파일)만 첫 글자를 읽어 봄."""
    from .collect import cloud_only
    failed = (error or "").startswith("열지 못함")
    try:
        if not failed and not cloud_only(path.stat()):
            return False
    except OSError:
        return failed
    if checks[0] <= 0:
        return True
    checks[0] -= 1
    try:
        with path.open("rb") as f:
            f.read(1)
        return False
    except OSError:
        return True


def find_last_year(db, folder, subject, year):
    """참고 폴더(업무 폴더)에서 이 과목 평가계획서 후보. 비슷한 것 가운데 최신을 먼저(선생님 12-22 "비슷한 파일중 가장 최신을 우선 추천"):
    과목이 맞는 정도 → 학년도 → 학기 → 고친 날 → '최종·제출·수정'. 이름만 있는 파일은 empty=True 로 맨 뒤에.
    과목 이름이 맞는 것만(아니면 엉뚱한 과목 계획서가 뜸). 2년 넘은 '오래된 문서' 폴더 안 파일은 뺌."""
    from . import folderdoc, foldersearch
    if not folder:
        return []
    folderdoc.ensure_schema(db)   # 색인을 한 번도 안 만든 PC
    keys = _subject_keys(subject.get("name", ""))
    _add_new_files(db, folder, keys)
    rows = db.query("SELECT path, mtime, summary, error FROM folder_files WHERE folder = ?", (folderdoc.index_key(folder),))
    out = []
    for r in rows:
        fit = _match(r["path"], keys)
        if not fit:
            continue
        path = Path(r["path"])
        named = NAME_YEAR.search(path.name)   # 이름에 적힌 학년도를 폴더·고친 날보다 믿음
        y = int(named.group(1)) if named else foldersearch.file_year(r["path"], r["mtime"], "", r["summary"] or "")[0]
        if y and y < year - 1 or any(foldersearch.OLD_DIR.match(x) for x in path.parts[:-1]):
            continue
        term = NAME_TERM.search(path.name)
        ver = max([n for w, n in VERSION_WORDS if w in path.name], default=0)
        out.append({"path": r["path"], "name": path.name, "dir": str(path.parent).replace("\\", "/") if str(path.parent) != "." else "",
                    "year": y, "_s": (fit, y or 0, int(term.group(1)) if term else 0, r["mtime"] or 0, ver), "_e": r["error"]})
    out.sort(key=lambda f: f["_s"], reverse=True)
    good, gone, checks = [], [], [OPEN_CHECKS]
    for f in out:
        f.pop("_s")
        f["empty"] = _no_content(Path(folder) / f["path"], f.pop("_e"), checks)
        (gone if f["empty"] else good).append(f)
        if len(good) >= FIND_LIMIT and len(gone) >= FIND_LIMIT:
            break
    return good[:FIND_LIMIT] + gone[:FIND_LIMIT]


# ---------------------------------------------------------------- 규칙으로 읽기
def _kind(text):
    if any(w in text for w in WRITTEN_WORDS):
        return "written"
    if any(w in text for w in PERF_WORDS):
        return "perf"
    return ""


def _clean_title(s):
    s = PCT.sub(" ", s)
    s = WHEN.sub(" ", s)
    s = re.sub(r"[|│┃\t]+", " ", s)
    s = re.sub(r"\(\s*\)", " ", s)
    s = re.sub(r"\s+", " ", s).strip(" -:·,[]")
    # 12-09 짝 없는 괄호만 뗌 — 예전엔 '지필평가(중간)' 의 끝 ')' 까지 떼어 '(중간' 이 됐음
    s = s.lstrip(")").rstrip("(").strip()
    while s.endswith(")") and s.count(")") > s.count("("):
        s = s[:-1].rstrip()
    while s.startswith("(") and s.count("(") > s.count(")"):
        s = s[1:].lstrip()
    s = re.sub(r"^(지필|수행)\s*평가\s*(\d\s*차)?\s*[:·-]?\s*", "", s) or s   # 앞의 '지필평가 1차' 는 짧은 이름(label)이 대신함
    s = re.sub(r"^\(([^()]+)\)$", r"\1", s)   # '(중간)' → '중간'
    return s[:80]


def _num(v):
    n = float(v)
    return int(n) if n == int(n) else n


def _first_100(rows):
    """같은 표가 두 번 나오는 문서(요약표+세부표)면 합이 처음 100 이 되는 곳까지만."""
    out, total = [], 0.0
    for r in rows:
        out.append(r)
        total += r["ratio"]
        if abs(total - 100) < 0.05:
            return out
    return rows


def _same_line(lines):
    """한 줄에 영역 낱말과 비율(30%)이 같이 있는 경우: '중간고사 30% 4월', '수행 | 탐구 보고서 | 20%'."""
    rows, seen = [], set()
    for ln in lines:
        if TOTAL_LINE.match(ln):
            continue
        m = PCT.findall(ln)
        if len(m) != 1:
            continue
        ratio = float(m[0])
        if not 0 < ratio < 100:
            continue
        kind = _kind(ln)
        if not kind:
            continue
        title = _clean_title(ln)
        if not title or title in HEADER_CELLS:
            continue
        key = (title, ratio)
        if key in seen:
            continue
        seen.add(key)
        w = WHEN.search(ln)
        rows.append({"kind": kind, "title": title, "ratio": ratio, "when_text": re.sub(r"\s+", "", w.group(1)) if w else ""})
    return rows


def _cells(lines):
    """한 줄 = 한 칸으로 보고 ('pct', 값) · ('name', 종류, 내용) · ('other', 글) 로 나눔."""
    headers = {h.replace(" ", "") for h in HEADER_CELLS}
    out = []
    for ln in lines:
        cell = ln.strip()
        m = PCT_CELL.match(cell)
        if m and "%" in cell:
            out.append(("pct", float(m.group(1)), cell))
            continue
        kind = _kind(cell) if len(cell) <= 30 and cell.replace(" ", "") not in headers and not PCT.search(cell) else ""
        out.append(("name", kind, _clean_title(cell), cell) if kind else ("other", 0, cell))
    return out


def _ok(rows):
    return len(rows) >= 2 and abs(sum(r["ratio"] for r in rows) - 100) < 0.05


def _columns(cells):
    """가로로 놓인 한글 표(영역 이름 줄 → 비율 줄): 영역 칸이 이어진 묶음 중 비율 칸 수와 같은 마지막 묶음과 짝지음."""
    pcts = [c[1] for c in cells if c[0] == "pct" and 0 < c[1] < 100]
    first_pct = next((i for i, c in enumerate(cells) if c[0] == "pct"), len(cells))
    runs, cur = [], []
    for c in cells[:first_pct]:
        if c[0] == "name":
            cur.append(c)
        elif cur:
            runs.append(cur)
            cur = []
    if cur:
        runs.append(cur)
    runs = [r for r in runs if len(r) == len(pcts)]
    if not runs:
        return []
    rows = [{"kind": c[1], "title": c[2], "ratio": p, "when_text": ""} for c, p in zip(runs[-1], pcts)]
    # 비율 줄 다음의 시기 줄(4월·7월 1주…)이 칸 수가 같으면 함께
    whens, cur = [], []
    for c in cells[first_pct:]:
        if c[0] == "other" and len(c[2]) <= 15 and WHEN.fullmatch(c[2].strip()):
            cur.append(re.sub(r"\s+", "", c[2]))
        else:
            if len(cur) == len(rows):
                whens = cur
                break
            cur = []
    if not whens and len(cur) == len(rows):
        whens = cur
    for r, wtext in zip(rows, whens):
        r["when_text"] = wtext
    if len(runs) > 1:   # 위 묶음(지필평가 1차·수행평가 A)이 종류를 더 잘 말함
        for r, c in zip(rows, runs[0]):
            r["kind"] = c[1]
    return rows if _ok(rows) else []


def _row_kind(buf):
    """한 행의 종류: '지필·수행'을 직접 말하는 칸을 먼저 믿음(앞 행의 방법 칸 '선택형·서술형' 이 섞여도 안 흔들리게)."""
    for b in reversed(buf):
        if "수행" in b[3]:
            return "perf"
        if any(w in b[3] for w in ("지필", "중간", "기말", "정기고사")):
            return "written"
    return buf[-1][1]


def _rowwise(cells):
    """세로로 놓인 한글 표(한 행 = 영역 이름·내용·비율·시기): 비율 칸마다 바로 앞 영역 칸들과 바로 뒤 시기 칸."""
    rows, buf = [], []
    for i, c in enumerate(cells):
        if c[0] == "name":
            buf.append(c)
        elif c[0] == "pct":
            if 0 < c[1] < 100 and buf:
                nxt = cells[i + 1][2] if i + 1 < len(cells) and cells[i + 1][0] == "other" else ""
                w = WHEN.search(nxt) if len(nxt) <= 20 else None
                after = [x[-1] if x[0] == "name" else x[2] for x in cells[i + 1:i + 3] if x[0] != "pct"]
                meth = next((t for t in after if len(t) <= 40 and METHOD.search(t) and not ROW_HEAD.match(t) and not WHEN.fullmatch(t.strip())), "")
                rows.append({"kind": _row_kind(buf), "title": buf[-1][2], "ratio": c[1],
                             "when_text": re.sub(r"\s+", "", w.group(1)) if w else "", "method": meth})
            buf = []
    return _first_100(rows) if rows else []


def _labels(rows):
    """짧은 이름: 지필 1차·2차, 수행 A·B (평가 홈 카드와 같은 모양)."""
    w = p = 0
    for r in rows:
        if r["kind"] == "written":
            w += 1
            r["label"] = f"지필 {w}차"
        else:
            r["label"] = f"수행 {chr(ord('A') + p) if p < 26 else p + 1}"
            p += 1
        r["ratio"] = _num(r["ratio"])
    return rows


def rule_rows(text):
    """계획서 글 → 미리 보기 줄 [{kind,label,title,ratio,when_text}] (못 읽으면 빈 목록 → 화면이 [AI 로 읽기] 권함)."""
    lines = [ln.strip() for ln in (text or "").splitlines() if ln.strip()]
    rows = _first_100(_same_line(lines))
    if not _ok(rows):
        cells = _cells(lines)
        for way in (_columns, _rowwise):
            got = way(cells)
            if _ok(got):
                rows = got
                break
    if not rows:
        return []
    return _labels(rows[:MAX_ROWS])


# ---------------------------------------------------------------- AI 로 읽기
AI_SYSTEM = ("너는 학교 평가계획서를 읽어 평가 영역 표를 뽑는 도우미야. 문서에 있는 것만 적고 지어내지 마. "
             "답은 JSON 하나만 써.")


def ai_prompt(text):
    return ("아래는 한 과목의 학기 평가계획서(또는 양식) 글이야. 한글 표는 칸이 한 줄에 하나씩 나올 수 있어.\n"
            "평가 영역(지필평가 1차·2차, 수행평가 각 영역)마다 한 줄씩 뽑아 줘.\n"
            '모양: {"areas":[{"kind":"written 또는 perf","title":"영역 내용(예: 중간고사, 탐구 보고서)",'
            '"ratio":반영비율 숫자,"when":"시기(없으면 빈 글)","method":"방법 한 줄(없으면 빈 글)"}]}\n'
            "비율이 비어 있는 양식이면 ratio 는 0. 합계 줄은 넣지 마.\n\n---\n" + text[:AI_CHARS])


def parse_ai(answer):
    m = re.search(r"\{.*\}", answer or "", re.S)
    if not m:
        raise SrcError("AI 답에서 표를 찾지 못했어요. 한 번 더 해 보거나 직접 적어 주세요.")
    try:
        data = json.loads(m.group(0))
    except ValueError as e:
        raise SrcError("AI 답을 읽지 못했어요. 한 번 더 해 보거나 직접 적어 주세요.") from e
    rows = []
    for a in (data.get("areas") or [])[:MAX_ROWS]:
        if not isinstance(a, dict):
            continue
        kind = a.get("kind") if a.get("kind") in evalplan.KINDS else (_kind(str(a.get("title", ""))) or "perf")
        try:
            ratio = evalplan._ratio(a.get("ratio", 0))
        except Exception:   # noqa: BLE001 숫자가 아니면 0
            ratio = 0
        title = re.sub(r"\s+", " ", str(a.get("title", ""))).strip()[:80]
        if not title and not ratio:
            continue
        rows.append({"kind": kind, "title": title, "ratio": ratio,
                     "when_text": str(a.get("when", "") or "").strip()[:30], "method": str(a.get("method", "") or "").strip()[:120]})
    if not rows:
        raise SrcError("AI 가 영역 줄을 찾지 못했어요. 직접 적어 주세요.")
    return _labels(rows)


def ai_rows(db, config, text):
    if not config["ai_enabled"]:
        raise SrcError("AI 가 꺼져 있어요. ⚙ 설정 → AI 에서 'AI 쓰기'를 켜 주세요.")
    if not _LOCK.acquire(blocking=False):
        raise SrcError("앞의 AI 읽기를 아직 하는 중이에요. 끝나면 다시 해 주세요.")
    try:
        if ai.work_provider(config) == "local":
            ai.check_local(config["ai_base"])
        model = ai.pick_model(config)
        answer = ai.ask(config["ai_base"], model, ai_prompt(text), timeout=300, system=AI_SYSTEM, max_tokens=3000, db=db)
    except ai.AIError as e:
        raise SrcError(str(e)) from e
    finally:
        _LOCK.release()
    return parse_ai(answer)


# ---------------------------------------------------------------- 표에 넣기
def import_rows(db, pid, rows, replace=False, how="file"):
    """고른 줄을 계획서 표에 넣음. replace=True 면 지금 줄을 지우고 넣음(평가가 붙은 줄이 있으면 막음)."""
    evalplan._plan_row(db, pid)
    if how not in ("file", "ai"):
        raise SrcError("넣는 방법이 맞지 않아요.")
    if not isinstance(rows, list) or not rows:
        raise SrcError("넣을 줄을 골라 주세요.")
    if len(rows) > MAX_ROWS:
        raise SrcError(f"영역 줄은 {MAX_ROWS}개까지예요.")
    clean = []
    for r in rows:
        if not isinstance(r, dict):
            raise SrcError("줄 모양이 맞지 않아요.")
        body = {k: r[k] for k in ("kind", "label", "title", "ratio", "when_text", "method") if k in r}
        try:
            evalplan._area_vals(body)   # 미리 검사 (하나라도 틀리면 아무것도 넣지 않음)
        except evalplan.PlanError as e:
            raise SrcError(str(e)) from e
        clean.append(body)
    if replace:
        if db.one("SELECT 1 FROM eval_draft d JOIN eval_area a ON a.id = d.area_id WHERE a.plan_id = ?", (pid,)):
            raise SrcError("평가가 붙은 영역 줄이 있어 바꿀 수 없어요. [아래에 더하기]로 넣어 주세요.")
        db.execute("DELETE FROM eval_area WHERE plan_id = ?", (pid,))
    have = db.one("SELECT COUNT(*) AS n FROM eval_area WHERE plan_id = ?", (pid,))["n"]
    if have + len(clean) > MAX_ROWS:
        raise SrcError(f"영역 줄은 {MAX_ROWS}개까지예요. 지금 {have}줄이 있어요.")
    added = []
    for body in clean:
        a = evalplan.add_area(db, pid, body)
        db.execute("UPDATE eval_area SET filled = ? WHERE id = ?", (how, a["id"]))
        added.append(a["id"])
    return added
