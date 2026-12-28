"""밖에서 쓴 세특(엑셀·한글·다른 AI)을 [세특 쓰기]에 한 번에 불러오기 (선생님 2026-12-28 "엑셀이나 한글 파일, 다른 AI에서 작성한 세특이야").

1. 읽기(read_table·read_text): 표(엑셀·CSV·엑셀에서 복사한 글)는 칸으로, 한글·워드·붙여 넣은 글은 '10103 김가온'·'3번 김가온' 같은
   학생 줄마다 끊음. 한글 표는 칸마다 한 줄로 뽑히므로 번호 줄·이름 줄이 따로 있어도 읽음.
2. 맞추기(match): 이 PC 명렬(seteuk_who.refs)과 **이름이 맞는 학생만** 저절로 고름. 이름·번호가 다르거나 이름이 없거나 같은 학생 글이
   둘이면 고르지 않고 까닭(why)을 붙여 보여 줌. 이미 글이 있는 학생도 고르지 않음.
3. 넣기(save): 화면이 보여 준 옛 글(old)이 그사이 바뀌었으면 넣지 않음. 되돌리기(undo)도 넣은 글이 그대로일 때만.
글은 이 PC desk.db(eval_seteuk)에만 두고 AI 로 보내지 않음. 파일도 저장하지 않음.
"""

import re

from . import evalplan, evalrun, seteuk, seteuk_src, tsvtext, xlsx
from .seteuk import SeteukError
from .seteuk_text import TEXT_MAX
from .seteuk_who import name_key

ROWS_MAX = 600
FILES = (".hwp", ".hwpx", ".docx", ".txt", ".md")   # 표 파일(.xlsx·.csv)은 칸으로 따로 읽음
PASTE_MAX = 600_000
LONE_MIN = 20          # 학생 줄 없이 시작한 글이 이보다 길면 '학생을 골라 주세요' 로 보여 줌(짧으면 제목으로 봄)
_NAME = r"[가-힣]{2,5}"
_H_CLSNO = re.compile(r"반\s*[/·,\-]?\s*번호?")
_H_TEXT = (re.compile(r"세특|세부\s*능력"), re.compile(r"특기\s*사항"), re.compile(r"내용|글|초안|작성"))
_MARK = re.compile(r"^[\s#>*■□●○◆◇▶▷•·\-–—\[(<【「]+")
_COUNT = re.compile(r"^[(\[]?\s*(?:공백\s*(?:포함|제외)|글자\s*수|총|약)?[\s:]*[\d,]+\s*(?:자|바이트|bytes?)[^가-힣]*(?:공백\s*(?:포함|제외))?\s*[)\]]?$", re.I)


def _int(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return 0


def _cls(text, grade=None):
    """반 칸 글 → '2-3'. 숫자만 있으면(3) 과목 학년을 붙임. 모르면 ''(선택 과목 반 이름은 명렬과 견줄 수 없어 안 씀)."""
    t = str(text or "").strip()
    if re.fullmatch(r"\d{1,2}", t):
        t += "반"
    c = evalrun.norm_class(t, grade)
    return c if re.fullmatch(r"[1-3]-\d{1,2}", c) else ""


def _sid(text):
    """학번 5자리 → (반, 번호)."""
    m = re.fullmatch(r"([1-3])(\d{2})(\d{2})", re.sub(r"\D", "", str(text or "")))
    return (f"{m[1]}-{int(m[2])}", int(m[3])) if m and int(m[2]) and int(m[3]) else ("", 0)


def clean(text):
    """세특 한 편: 한 문단으로(줄바꿈·겹친 빈칸), 다른 AI 가 붙인 굵은 글씨 표시·글자 수 줄을 뺌. 문장은 고치지 않음."""
    lines = [x.strip() for x in str(text or "").replace("**", "").splitlines()]
    return re.sub(r"\s+", " ", " ".join(x for x in lines if x and not _COUNT.match(x) and not re.fullmatch(r"[-=_*~]{3,}", x))).strip()


# ---------------------------------------------------------------- 표 읽기
def _head(rows):
    """머리 줄 자리와 칸 자리 {sid, cls, no, clsno, name, text}. 없으면 (None, {})."""
    for i, r in enumerate(rows[:10]):
        c = {}
        for j, h in enumerate(re.sub(r"\s+", " ", x).strip() for x in r):
            key = ("sid" if h == "학번" else "clsno" if _H_CLSNO.fullmatch(h) else "grade" if h == "학년" else "cls" if h in ("반", "학급") else
                   "no" if h in ("번호", "번") else "name" if h in ("이름", "성명", "학생", "학생명") else "")
            if key:
                c.setdefault(key, j)
        if len(c) >= 2 or c and any(p.search(h) for h in r if len(h) <= 30 for p in _H_TEXT):
            for pat in _H_TEXT:
                j = next((j for j, h in enumerate(r) if j not in c.values() and len(h) <= 30 and pat.search(h)), None)
                if j is not None:
                    c["text"] = j
                    break
            return i, c
    return None, {}


def _guess(rows, c):
    """머리 줄로 모르는 칸을 내용으로 짐작."""
    n = max(map(len, rows))
    cols = [[r[j].strip() for r in rows if j < len(r) and r[j].strip()] for j in range(n)]
    free = lambda: [j for j in range(n) if j not in c.values() and cols[j]]   # noqa: E731
    most = lambda j, pat: sum(bool(re.fullmatch(pat, v)) for v in cols[j]) * 2 > len(cols[j])   # noqa: E731
    if "text" not in c:
        long = [(sum(map(len, cols[j])) / len(cols[j]), j) for j in free()]
        if long and max(long)[0] >= 15:
            c["text"] = max(long)[1]
    if c.keys() - {"text"}:
        return c
    nums = []
    for j in free():
        if "sid" not in c and most(j, r"[1-3]\d{4}"):
            c["sid"] = j
        elif "clsno" not in c and most(j, r"\d{1,2}\s*/\s*\d{1,2}"):
            c["clsno"] = j
        elif "name" not in c and most(j, _NAME):
            c["name"] = j
        elif most(j, r"\d{1,2}|\d{1,2}\s*[반번]|[1-3]-\d{1,2}|[1-3]학년(?: ?\d{1,2}반)?"):
            nums.append(j)
    for key, j in zip(("no", "cls", "grade"), reversed(nums[:3])):
        c[key] = j
    return c


def read_table(rows, grade=None, hint=""):
    """줄마다 칸 목록 → [{cls, no, name, text}]. hint 는 시트 이름(반 칸이 없을 때 '2-1'·'1반' 이면 씀)."""
    rows = [[str(v).strip() for v in r] for r in rows if any(str(v).strip() for v in r)][:ROWS_MAX + 10]
    if not rows:
        return []
    hi, c = _head(rows)
    rows = rows[hi + 1:] if hi is not None else rows
    if not rows:
        return []
    c = _guess(rows, c)
    if "text" not in c or not c.keys() - {"text", "grade"}:
        return []
    base = _cls(hint, grade)
    out = []
    for r in rows:
        v = lambda k: r[c[k]] if k in c and c[k] < len(r) else ""   # noqa: B023,E731
        cls, no = _sid(v("sid"))
        m = re.fullmatch(r"(\d{1,2})\s*[/\-]\s*(\d{1,2})", v("clsno"))
        g = _int(re.sub(r"\D", "", v("grade"))) or grade
        if m:
            cls, no = _cls(m[1], g), int(m[2])
        cls = _cls(v("cls"), g) or cls or base
        no = _int(re.sub(r"\D", "", v("no"))[:3]) or no
        name, text = v("name"), clean(v("text"))
        if text and (cls or no or name):
            out.append({"cls": cls, "no": no, "name": name[:30], "text": text})
    return out


# ---------------------------------------------------------------- 글 읽기
_SEP = r"\s*[)\]】」>]*\s*(?:학생)?\s*[:：\-–—.]?\s*"
_HEAD_NUM = re.compile(
    r"(?:(?P<sid>[1-3]\d{4})|(?:(?P<g>[1-3])\s*학년\s*)?(?P<c>\d{1,2})\s*반\s*(?P<n>\d{1,2})\s*번|(?P<gc>[1-3]-\d{1,2})[\s\-]+(?P<n3>\d{1,2})\s*번?"
    r"|(?P<c2>\d{1,2})\s*/\s*(?P<n2>\d{1,2})|(?P<n1>\d{1,2})\s*번|(?P<n0>\d{1,2})\s*[.)]?)(?![\d가-힣%~,/])")
_CLASS_LINE = re.compile(r"(?:([1-3])\s*학년\s*)?(\d{1,2})\s*반|([1-3])-(\d{1,2})")
_REST_NAME = re.compile(rf"\s*[.)\]:：\-]?\s*[(\[【「]?\s*(?P<name>{_NAME})(?![가-힣])(?P<rest>.*)", re.S)


def _line_head(line, names, grade):
    """학생 줄이면 (cls, no, name, 남은 글). 아니면 None. 글 속 '1. 탐구를 …' 같은 줄은 아는 이름이 아니면 학생 줄로 보지 않음."""
    s = _MARK.sub("", line.replace("**", "")).strip()
    m = _HEAD_NUM.match(s)
    cls, no, rest = "", 0, s
    if m:
        rest = s[m.end():]
        if m["sid"]:
            cls, no = _sid(m["sid"])
        elif m["gc"]:
            cls, no = _cls(m["gc"]), int(m["n3"])
        elif m["c"]:
            cls, no = _cls(m["c"], _int(m["g"]) or grade), int(m["n"])
        elif m["c2"]:
            cls, no = _cls(m["c2"], grade), int(m["n2"])
        else:
            no = int(m["n1"] or m["n0"])
    k = _REST_NAME.match(rest)
    name = k["name"] if k else ""
    tail = re.sub(rf"^{_SEP}", "", k["rest"]).strip() if k else re.sub(rf"^{_SEP}", "", rest).strip()
    known = name_key(name) in names if name else False
    sep = bool(k) and (not k["rest"].strip() or re.match(r"\s*[)\]】」>:：\-–—\t]|\s+학생\s*(?:[:：]|$)", k["rest"]))
    if m and not (m["n0"] and not known) and (known or not rest.strip() or (name and sep)):
        return cls, no, name, tail
    if m and (m["sid"] or m["c"] or m["n1"]) and not name and re.match(r"\s*[)\]】」>]*\s*[:：]", rest):   # '3번: 글'
        return cls, no, "", tail
    if m and m["n0"] and name and not tail and s == line.strip():   # '3. 홍길동' (명렬에 없는 이름)
        return cls, no, name, ""
    if not m and known and (not tail or sep):
        return "", 0, name, tail
    return None


def read_text(text, names=(), grade=None):
    """글 → [{cls, no, name, text}]. names 는 명렬 이름(name_key) 모음. 학생 줄 앞의 긴 글은 학생 없이 하나로."""
    out, cur, base, loose = [], {"cls": "", "no": 0, "name": "", "buf": []}, "", []

    def close():
        t = clean("\n".join(cur["buf"]))
        if t and (cur["name"] or cur["no"] or len(t) >= LONE_MIN):
            out.append({"cls": cur["cls"], "no": cur["no"], "name": cur["name"], "text": t})

    for line in str(text or "").replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        s = _MARK.sub("", line.replace("**", "")).strip(" \t)]】」>:：")
        m = _CLASS_LINE.fullmatch(s)
        if m:                                             # '2학년 3반' 줄: 다음 학생들의 반
            base = _cls(f"{m[3]}-{m[4]}" if m[3] else m[2], _int(m[1]) or grade) or base
            loose = []
            continue
        if re.fullmatch(r"\d{1,5}|\d{1,2}\s*번", s):       # 숫자만 있는 줄: 한글 표의 번호·학번·글자 수 칸
            loose.append(s)
            continue
        h = _line_head(line, names, grade)
        if h:
            close()
            cls, no, name, tail = h
            if not no and loose:
                sid = next((x for x in reversed(loose) if _sid(x)[1]), "")
                small = [_int(re.sub(r"\D", "", x)) for x in loose if len(re.sub(r"\D", "", x)) <= 2]
                if sid:
                    cls, no = _sid(sid)
                elif small:
                    no = small[-1]
                    cls = (_cls(str(small[-2]), grade) if len(small) > 1 else "")
            cur = {"cls": cls or base, "no": no, "name": name, "buf": [tail] if tail else []}
            loose = []
            continue
        loose = []
        if s:
            cur["buf"].append(line)
    close()
    return out[:ROWS_MAX]


# ---------------------------------------------------------------- 파일·붙여 넣은 글
def read(name, data, text, names, grade):
    """파일(name·data)이나 붙여 넣은 글(text) → 학생 줄 목록."""
    if data is None:
        if len(text) > PASTE_MAX:
            raise SeteukError("붙여 넣은 글이 너무 길어요. 반마다 나눠서 넣어 주세요.")
        rows = [x.split("\t") for x in tsvtext.one_line_cells(text).split("\n")]
        got = read_table(rows, grade) if sum(len(r) > 1 for r in rows) else []
        return got or read_text(text, names, grade)
    low = name.lower()
    try:
        if low.endswith(".xlsx"):
            sheets = [(s["name"], [[seteuk_src._cell(v) for v in r] for r in s["rows"]]) for s in xlsx.read(data)]
            return [r for nm, rows in sheets for r in read_table(rows, grade, nm)][:ROWS_MAX]
        if low.endswith(".csv"):
            return read_table(seteuk_src._table(name, data), grade)
    except (xlsx.XlsxError, ValueError, KeyError) as e:
        raise SeteukError("엑셀 파일을 읽지 못했어요. 엑셀에서 .xlsx 로 다시 저장해 주세요.") from e
    from . import docs, docwrite
    if not low.endswith(FILES):
        raise SeteukError("엑셀(.xlsx)·CSV·한글(.hwp·.hwpx)·워드(.docx)·텍스트(.txt) 파일만 읽을 수 있어요. 다른 파일은 글을 복사해 붙여 넣어 주세요.")
    try:
        got = docwrite.docx_text(data) if low.endswith(".docx") else docs.read_bytes(re.sub(r"\.md$", ".txt", name, flags=re.I), data)
    except docs.DocError as e:
        raise SeteukError(str(e)) from e
    except Exception as e:   # 깨진 워드 파일: zip·xml 오류 종류가 많음
        raise SeteukError("워드 파일을 읽지 못했어요. 글을 복사해 붙여 넣어 주세요.") from e
    if "앞부분 미리보기만 읽었습니다" in got:   # 배포용 한글 문서: 뒷부분 학생이 말없이 빠지지 않게
        raise SeteukError("배포용 한글 문서라 끝까지 읽지 못해요. 글을 복사해 붙여 넣어 주세요.")
    return read_text(got, names, grade)


# ---------------------------------------------------------------- 명렬과 맞추기
def match(rows, refs, saved, limit):
    """→ 화면 줄 [{i, cls, no, name(쓴 이름), text, chars, bytes, over, to: {cls, no}|None, ok, why, old, same}].
    ok(저절로 고름)는 이름이 맞고, 옛 글이 없고, 같은 학생 글이 하나일 때만. to 는 넣을 학생(다르면 짐작한 학생이나 None)."""
    home = {}
    for k, n in refs.items():
        home.setdefault(name_key(n), []).append(k)
    out, seen = [], set()
    for r in rows:
        nk, key = name_key(r["name"]), (r["cls"], r["no"])
        same = [k for k in home.get(nk, []) if nk]
        fit = [k for k in same if (not r["cls"] or k[0] == r["cls"]) and (not r["no"] or k[1] == r["no"])]
        why, to = "", None
        if len(fit) == 1:
            to = fit[0]
        elif not refs:
            why, to = "noroster", key if all(key) else None
        elif len(fit) > 1:
            why = "twins"
        elif not nk:
            why, to = ("noname", key) if key in refs else ("who", None)
        elif same:
            why, to = "number", same[0] if len(same) == 1 else None
        else:
            why = "name"
        sig = (r["cls"], r["no"], nk, r["text"])
        if sig in seen:
            continue
        seen.add(sig)
        n, b = len(r["text"]), seteuk.neis_bytes(r["text"])
        out.append({"i": len(out), "cls": r["cls"], "no": r["no"], "name": r["name"], "text": r["text"], "chars": n, "bytes": b,
                    "over": n > limit or b > limit * 3, "to": {"cls": to[0], "no": to[1]} if to else None, "why": why})
    count = {}
    for x in out:
        if x["to"] and not x["why"]:
            k = (x["to"]["cls"], x["to"]["no"])
            count[k] = count.get(k, 0) + 1
    for x in out:
        k = (x["to"]["cls"], x["to"]["no"]) if x["to"] else None
        if not x["why"] and count[k] > 1:
            x["why"] = "dup"
        x["old"] = saved.get(k, "") if k else ""
        x["same"] = bool(x["old"]) and x["old"] == x["text"]
        x["ok"] = not x["why"] and not x["old"].strip() and x["chars"] <= TEXT_MAX
    return out


def _saved(db, sid, year, term):
    return {(r["cls"], r["no"]): r for r in db.query("SELECT * FROM eval_seteuk WHERE subject_id = ? AND year = ? AND term = ?", (sid, year, term))}


def _texts(rows):
    """옛 AI 답이 컴퓨터용 글째 저장된 것(seteuk._out 과 같은 규칙)은 빈칸으로 침."""
    return {k: "" if r["text"].startswith("{") and not r["edited"] else r["text"] for k, r in rows.items()}


def preview(db, config, sid, year, term, name="", data=None, text=""):
    """읽고 맞춰 본 결과(아직 저장하지 않음) → {rows, students: 고를 수 있는 학생, roster: 명렬이 있는지}."""
    year, term = int(year), int(term)
    ctx = seteuk.collect(db, sid, year, term, config)
    grade = ctx["grade"]
    refs = {k: n for k, n in ctx["refs"].items() if not grade or str(k[0]).startswith(f"{grade}-")}
    rows = read(name, data, text, {name_key(n) for n in refs.values()}, grade)
    if not rows:
        raise SeteukError("학생 글을 찾지 못했어요. 표에는 반·번호·이름과 세특 칸이, 글에는 학생마다 '3번 김가온' 같은 줄이 있어야 해요.")
    saved = _texts(_saved(db, sid, year, term))
    return {"rows": match(rows, refs, saved, seteuk.get_opts(db, sid, year, term)["chars"]), "roster": bool(refs), "max": TEXT_MAX,
            "students": [{"cls": c, "no": n, "name": refs[(c, n)], "old": saved.get((c, n), "")}
                         for c, n in sorted(refs, key=lambda k: (seteuk.cls_key(k[0]), k[1]))]}


# ---------------------------------------------------------------- 넣기·되돌리기
_KEEP = ("text", "basis", "edited", "sig", "model")


def _where(x):
    cls, no = str(x.get("cls") or "").strip(), x.get("no")
    if not 0 < len(cls) <= 40 or not isinstance(no, int) or not 0 < no < 1000:
        raise SeteukError("반이나 번호가 맞지 않아요.")
    return cls, no


def save(db, sid, year, term, rows):
    """[{cls, no, text, old}] 넣기 → {saved, skipped: 그사이 글이 바뀐 학생, undo}. 메모는 그대로 둠."""
    year, term = int(year), int(term)
    evalplan.get_subject(db, sid)
    now, jobs = _saved(db, sid, year, term), []
    cur = _texts(now)
    for x in rows[:ROWS_MAX]:
        text = str(x.get("text") or "").strip()
        if not text or len(text) > TEXT_MAX:
            raise SeteukError(f"빈 글이나 {TEXT_MAX}자가 넘는 글은 넣을 수 없어요.")
        jobs.append((_where(x), text, str(x.get("old") or "")))
    if len({k for k, _, _ in jobs}) != len(jobs):
        raise SeteukError("한 학생에게 글을 두 개 넣을 수 없어요. 하나만 골라 주세요.")
    undo, skipped = [], []
    for (cls, no), text, old in jobs:
        if cur.get((cls, no), "") != old:
            skipped.append({"cls": cls, "no": no})
            continue
        r = now.get((cls, no))
        undo.append({"cls": cls, "no": no, "put": text, "was": {k: r[k] for k in _KEEP} if r else None})
        seteuk._save(db, sid, year, term, cls, no, text=text, basis=[], edited=1, sig="", model="")
    return {"saved": len(undo), "skipped": skipped, "undo": undo}


def undo(db, sid, year, term, items):
    """넣기 되돌리기. 그 뒤 선생님이 고친 학생은 그대로 둠 → {restored, kept}."""
    year, term = int(year), int(term)
    evalplan.get_subject(db, sid)
    now, n, kept = _saved(db, sid, year, term), 0, 0
    for x in items[:ROWS_MAX]:
        cls, no = _where(x)
        r, was = now.get((cls, no)), x.get("was")
        if not r or r["text"] != x.get("put"):
            kept += 1
            continue
        n += 1
        if not isinstance(was, dict):   # 없던 줄은 메모를 그사이 적지 않았으면 줄째 지움(목록에 빈 학생으로 남지 않게)
            if not r["memo"]:
                db.execute("DELETE FROM eval_seteuk WHERE subject_id = ? AND year = ? AND term = ? AND cls = ? AND no = ?", (sid, year, term, cls, no))
                continue
            was = {}
        seteuk._save(db, sid, year, term, cls, no, text=str(was.get("text") or "")[:TEXT_MAX], basis=str(was.get("basis") or "[]"),
                     edited=int(bool(was.get("edited"))), sig=str(was.get("sig") or ""), model=str(was.get("model") or ""))
    return {"restored": n, "kept": kept}
