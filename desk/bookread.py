"""교과서 PDF 받기 (차시 슬라이드 PR 2a, 2026-12-24): 사본 보관, 쪽별 글 뽑기, 책에 찍힌 쪽 번호, 소단원 나누기.

- 사본은 이 PC 의 data/books/ 에만 둔다. 업무 폴더·백업·드라이브 동기화·저장소·사용 기록에는 넣지 않는다(교과서 글도 기록에 안 남김).
  <지문>.pdf 원본 사본, <지문>.json 이름·쪽 수·책갈피·고친 쪽 번호, <지문>.text.json 쪽별 글.
- 책 번호 = 파일 내용 지문이라 같은 파일을 다시 넣어도 한 권이고, 다른 PC 에 같은 파일을 놓으면 고른 쪽이 그대로 이어진다.
- 330쪽 글을 뽑는 데 1분이 넘으므로 뒤에서 읽고(Job) 20쪽마다 적어 둔다. 창을 닫아도 계속하고, 앱을 끄면 다음에 책을 열 때 이어 읽는다.
  고른 쪽은 먼저 읽는다. 글이 없는 쪽(스캔)은 화면이 그림으로 보여 주고, 원고를 쓸 때도 쪽 그림을 쓴다.
- 여기서 '쪽' 은 PDF 의 몇 번째 장인지(1부터), '찍힌 번호' 는 책에 인쇄된 번호. 표지·별지 때문에 둘이 다르다.
"""

import hashlib
import json
import logging
import re
import threading
import time
from collections import Counter

from . import docs, safezip, scanread
from .db import now_str

BOOK_ID = re.compile(r"[0-9a-f]{16}")
SAVE_EVERY = 20
MAX_PICK = 80          # 차시 하나에 고를 수 있는 쪽
MAX_PAGES = 2000
MAX_NO = 1500          # 책에 찍힌 번호로 볼 가장 큰 수(단원별로 나뉜 PDF 는 58쪽짜리가 68쪽부터 시작하기도 함)
TOC_LOOK = 30          # 차례는 앞에서 이만큼만 찾음
FIX_WEIGHT = 1000      # 선생님이 고친 쪽 번호는 앱이 찾은 것보다 늘 앞섬
SHIFT_COST = 3         # 쪽 차이가 바뀌었다고 보려면 새 차이가 이보다 많이 맞아야 함


class BookError(Exception):
    pass


# ---------------------------------------------------------------- 찍힌 쪽 번호
P_EDGE = re.compile(r"^(\d{1,4})(?=\s|$)|(?<!\S)(\d{1,4})$")


def _edge_numbers(text):
    """쪽 위·아래 몇 줄의 맨 앞·맨 뒤 숫자 = 찍힌 번호일 수 있는 것."""
    lines = [s for s in (x.strip() for x in text.split("\n")) if s]
    out = set()
    for line in {*lines[:4], *lines[-4:]}:
        for m in P_EDGE.finditer(line):
            n = int(m.group(1) or m.group(2))
            if n:
                out.add(n)
    return out


def labels(texts, total, fixes=None):
    """쪽마다 책에 찍힌 번호(모르면 None). texts: {쪽: 글}, fixes: {쪽: 선생님이 고친 번호}.
    한 쪽만 보면 식·문제 번호와 헷갈리므로 '쪽 - 번호' 차이가 이어지는 쪽끼리 같은 것을 고른다(별지가 끼면 차이가 바뀜)."""
    fixes = fixes or {}
    seen = {p: {p - n for n in _edge_numbers(t) if n <= MAX_NO} for p, t in texts.items() if 1 <= p <= total}
    votes = Counter(d for s in seen.values() for d in s)
    states = [d for d, n in votes.most_common(12) if n >= 3]
    states += [d for d in dict.fromkeys(p - n for p, n in fixes.items()) if d not in states]
    if not states:
        return [None] * total
    score, back = {d: 0 for d in states}, []
    for p in range(1, total + 1):
        best = max(states, key=lambda d: score[d])
        step, new = {}, {}
        for d in states:
            step[d] = d if score[d] >= score[best] - SHIFT_COST else best
            got = (d in seen.get(p, ())) + (FIX_WEIGHT if p in fixes and p - fixes[p] == d else 0)
            new[d] = max(score[d], score[best] - SHIFT_COST) + got
        back.append(step)
        score = new
    d, path = max(states, key=lambda x: score[x]), []
    for step in reversed(back):
        path.append(d)
        d = step[d]
    path.reverse()
    out = [p - d if p - d > 0 else None for p, d in enumerate(path, 1)]
    # 별지처럼 번호 없는 쪽이 끼면 앞뒤와 같은 번호가 두 번 나옴 → 그 번호가 정말 찍힌 쪽만 남김
    many = {n for n, c in Counter(x for x in out if x).items() if c > 1}
    return [None if n in many and path[i] not in seen.get(i + 1, ()) and (i + 1) not in fixes else n for i, n in enumerate(out)]


# ---------------------------------------------------------------- 차례 → 소단원
P_TOC_LINE = re.compile(r"^(.*?[^\W\d_].*?)[\s.·…‥⋯-]*[\s.·…‥⋯](\d{1,4})$")
P_TOC_WORD = re.compile(r"차\s*례|목\s*차|contents", re.I)
P_BIG = re.compile(r"^(?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]|[IVX]{1,4}[.\s]|제?\s*\d+\s*(?:부|편|장|단원|과)(?=\s|$)|부록)")
P_MID = re.compile(r"^(?:\d{1,2}[.\s]|[가-하][.)]|\(\d+\))")


def _squash(s):
    return re.sub(r"\s+", " ", s).strip(" .·…‥⋯-•*")[:80]


def _toc_page(text):
    """(차례 줄 목록, 번호 붙은 줄 수). 줄 = (제목, 번호 또는 None). 제목과 번호가 딴 줄이면 잇는다."""
    rows, n = [], 0
    for line in (x.strip() for x in text.split("\n")):
        if re.fullmatch(r"\d{1,4}", line):
            if rows and rows[-1][1] is None:
                rows[-1] = (rows[-1][0], int(line))
                n += 1
            continue
        m = P_TOC_LINE.match(line)
        if m:
            rows.append((_squash(m.group(1)), int(m.group(2))))
            n += 1
        elif _squash(line):
            rows.append((_squash(line), None))
    return rows, n


def toc(texts, total):
    """앞쪽 차례에서 [{title, unit, sub, no}] (no: 찍힌 번호). 못 찾으면 빈 목록."""
    got, on = [], False
    for p in range(1, min(total, TOC_LOOK) + 1):
        rows, n = _toc_page(texts.get(p, ""))
        if n >= 3 and n * 2.5 >= len(rows) and (on or P_TOC_WORD.search(texts.get(p, "")[:200])):
            got += rows
            on = True
        elif on:
            break
    out, unit, sub = [], "", ""
    for title, no in got:
        big, mid = P_BIG.match(title), P_MID.match(title)
        if big:
            unit, sub = title, ""
        elif mid and no is None:
            sub = title
        if no and no <= MAX_NO and len(title) > 1:
            out.append({"title": title, "unit": "" if big else unit, "sub": sub, "no": no})
    # 두 단으로 짠 차례는 글 순서가 뒤섞임 → 찍힌 번호 차례로
    return sorted(out, key=lambda x: x["no"]) if len(out) >= 3 else []


def sections(texts, total, nos, marks=()):
    """소단원마다 PDF 쪽 범위 [{title, unit, sub, first, last}]. 차례를 못 읽으면 PDF 책갈피(marks)로."""
    where = {}
    for p, n in enumerate(nos, 1):
        if n:
            where.setdefault(n, p)
    rows = [{**r, "first": where[r["no"]]} for r in toc(texts, total) if r["no"] in where]
    if not rows or (len(rows) < 3 and marks):   # 나뉜 PDF 에는 차례의 소단원 가운데 한둘만 들어 있을 수 있음
        rows = [{"title": m["title"], "unit": m.get("unit", ""), "sub": "", "first": m["page"]} for m in marks]
    out = []
    for i, r in enumerate(rows):
        after = next((x["first"] for x in rows[i + 1:] if x["first"] > r["first"]), total + 1)
        out.append({"title": r["title"], "unit": r["unit"], "sub": r["sub"], "first": r["first"], "last": after - 1})
    return out


# ---------------------------------------------------------------- 보관
_LOCK = threading.RLock()   # 책 파일 읽고 쓰기·읽는 일 목록
_JOBS = {}                  # 책 파일 자리 → Job


def _dir(data_dir):
    return data_dir / "books"


def _path(data_dir, bid, ext):
    if not isinstance(bid, str) or not BOOK_ID.fullmatch(bid):
        raise BookError("교과서를 다시 골라 주세요")
    return _dir(data_dir) / f"{bid}{ext}"


def _write(path, data):
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def _meta(data_dir, bid):
    path = _path(data_dir, bid, ".json")
    try:
        got = json.loads(path.read_text(encoding="utf-8"))
        if path.with_suffix(".pdf").is_file():
            return got
    except (OSError, ValueError):
        pass
    raise BookError("이 PC 에 없는 교과서예요. 같은 PDF 를 다시 놓아 주세요")


def _texts(data_dir, bid):
    """지금까지 읽은 {쪽: 글}. 읽는 중이면 메모리의 것."""
    with _LOCK:
        job = _JOBS.get(str(_path(data_dir, bid, ".pdf")))
        if job:
            return dict(job.texts)
        try:
            got = json.loads(_path(data_dir, bid, ".text.json").read_text(encoding="utf-8"))
            return {int(k): v for k, v in got.items()}
        except (OSError, ValueError, AttributeError):
            return {}


def _open_pdf(data):
    try:
        from pypdf import PdfReader
    except ImportError:
        raise BookError("이 PC 에 PDF 를 읽는 부품(pypdf)이 없어요. 설정에서 앱을 새 판으로 바꿔 주세요")
    logging.getLogger("pypdf").setLevel(logging.ERROR)   # 글꼴마다 나오는 긴 알림을 막음(책 하나에 수백 줄)
    try:
        reader = PdfReader(data)
        locked = reader.is_encrypted
        total = 0 if locked else len(reader.pages)
    except Exception as e:   # pypdf 내부 오류는 종류가 많아 한 번에 처리
        raise BookError(f"PDF 를 읽을 수 없어요. 파일이 깨지지 않았는지 봐 주세요 ({type(e).__name__})")
    if locked:
        raise BookError("암호가 걸린 PDF 라 읽을 수 없어요. 암호를 푼 파일을 놓아 주세요")
    if not 0 < total <= MAX_PAGES:
        raise BookError(f"쪽이 없거나 너무 많은 PDF 예요({MAX_PAGES}쪽까지)")
    return reader, total


def _bookmarks(reader, total):
    """PDF 책갈피 → [{title, unit, page}]. 하위 항목이 있으면 윗 항목은 단원 이름으로만."""
    out = []

    def walk(items, unit):
        for i, it in enumerate(items):
            if isinstance(it, list):
                walk(it, _squash(str(items[i - 1].title)) if i and not isinstance(items[i - 1], list) else unit)
            elif not (i + 1 < len(items) and isinstance(items[i + 1], list)):
                page = reader.get_destination_page_number(it)
                if page is not None and 0 <= page < total:
                    out.append({"title": _squash(str(it.title)), "unit": unit, "page": page + 1})
    try:
        walk(reader.outline, "")
    except Exception:   # 책갈피가 깨져도 책은 씀
        return []
    return sorted(out[:500], key=lambda x: x["page"])


def add(data_dir, name, raw):
    """교과서 PDF 를 보관하고 뒤에서 읽기 시작. 책 번호를 돌려줌."""
    if not raw.startswith(b"%PDF") and b"%PDF" not in raw[:1024]:
        raise BookError("교과서는 PDF 파일로 놓아 주세요")
    bid = hashlib.sha256(raw).hexdigest()[:16]
    path = _path(data_dir, bid, ".pdf")
    reader, total = _open_pdf(safezip.as_file(raw))
    title = re.sub(r"\.pdf$", "", str(name or "").strip(), flags=re.I).replace("_", " ")
    title = re.sub(r"(?:[ -]+\d{6,8})+$", "", title)[:80] or "교과서"   # 파일 이름 끝에 붙은 날짜·시각은 뺌(그림 출처에 그대로 나오므로)
    with _LOCK:
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            _meta(data_dir, bid)
        except BookError:
            tmp = path.with_name(path.name + ".tmp")
            tmp.write_bytes(raw)
            tmp.replace(path)
            _write(path.with_suffix(".json"), {"title": title, "pages": total, "added": now_str(), "marks": _bookmarks(reader, total), "fixes": {}})
    read(data_dir, bid)
    return bid


def books(data_dir):
    """보관 중인 교과서 [{id, title, pages, bytes, added}] 새것부터."""
    out = []
    for path in _dir(data_dir).glob("*.pdf"):
        if BOOK_ID.fullmatch(path.stem):
            try:
                m = _meta(data_dir, path.stem)
                out.append({"id": path.stem, "title": m["title"], "pages": m["pages"], "bytes": path.stat().st_size, "added": m["added"]})
            except (BookError, OSError, KeyError):
                continue
    return sorted(out, key=lambda b: b["added"], reverse=True)


def view(data_dir, bid):
    """화면에 보일 책 한 권: 찍힌 번호, 소단원, 읽은 쪽 수, 글이 없는 쪽. 교과서 글은 넣지 않음."""
    m, texts = _meta(data_dir, bid), _texts(data_dir, bid)
    total = m["pages"]
    nos = labels(texts, total, {int(k): v for k, v in m["fixes"].items()})
    return {"id": bid, "title": m["title"], "pages": total, "read": len(texts), "nos": nos,
            "sections": sections(texts, total, nos, m["marks"]),
            "blank": sorted(p for p, t in texts.items() if len(t.strip()) < scanread.SCAN_MIN_CHARS)}


def title(data_dir, bid):
    return _meta(data_dir, bid)["title"]


def file(data_dir, bid):
    _meta(data_dir, bid)
    return _path(data_dir, bid, ".pdf").read_bytes()


def update(data_dir, bid, title=None, page=None, no=None):
    """이름 바꾸기, 또는 page 쪽에 찍힌 번호는 no 라고 알려 주기(no 가 None 이면 고친 것 지우기)."""
    with _LOCK:
        m = _meta(data_dir, bid)
        if title is not None:
            title = str(title).strip()[:80]
            if not title:
                raise BookError("교과서 이름을 적어 주세요")
            m["title"] = title
        if page is not None:
            if not 1 <= page <= m["pages"] or (no is not None and not 1 <= no <= 9999):
                raise BookError("쪽 번호를 다시 적어 주세요")
            m["fixes"].pop(str(page), None)
            if no is not None:
                m["fixes"][str(page)] = no
        _write(_path(data_dir, bid, ".json"), m)


def delete(data_dir, bid):
    """사본·글·쪽 번호를 모두 지움(원본 파일은 선생님 것이라 되돌리기 사본을 남기지 않음)."""
    path = _path(data_dir, bid, ".pdf")
    with _LOCK:
        job = _JOBS.pop(str(path), None)
        if job:
            job.stop = True
        for ext in (".json", ".text.json", ".pdf"):
            _path(data_dir, bid, ext).unlink(missing_ok=True)


def page_texts(data_dir, bid, pages):
    """원고를 쓸 때 쓸 쪽 글 [(쪽, 찍힌 번호, 글)]. 아직 안 읽은 쪽은 그 자리에서 읽음."""
    m, texts = _meta(data_dir, bid), _texts(data_dir, bid)
    missing = [p for p in pages if p not in texts and 1 <= p <= m["pages"]]
    if missing:
        reader, _ = _open_pdf(str(_path(data_dir, bid, ".pdf")))
        texts.update({p: _extract(reader, p) for p in missing})
    nos = labels(texts, m["pages"], {int(k): v for k, v in m["fixes"].items()})
    return [(p, nos[p - 1], texts[p]) for p in pages if p in texts]


# ---------------------------------------------------------------- 뒤에서 읽기
def _extract(reader, page):
    try:
        return docs.tidy(reader.pages[page - 1].extract_text() or "")
    except Exception:   # 한 쪽이 깨져도 나머지는 읽음 (그 쪽은 그림으로 씀)
        return ""


def read(data_dir, bid, first=()):
    """덜 읽은 쪽이 있으면 뒤에서 읽기 시작(이미 읽는 중이면 first 쪽을 앞으로)."""
    total = _meta(data_dir, bid)["pages"]
    path = _path(data_dir, bid, ".pdf")
    with _LOCK:
        job = _JOBS.get(str(path))
        if not job:
            texts = _texts(data_dir, bid)
            if len(texts) >= total:
                return
            job = _JOBS[str(path)] = Job(path, total, texts)
            threading.Thread(target=job.run, name="book-read", daemon=True).start()
        job.first = [p for p in first if 1 <= p <= total]


class Job:
    """책 한 권 읽기. 앞에서부터 읽되 first 의 쪽을 먼저."""

    def __init__(self, path, total, texts):
        self.path, self.total, self.texts = path, total, texts
        self.first, self.stop = [], False

    def _next(self):
        with _LOCK:
            return next((p for p in (*self.first, *range(1, self.total + 1)) if p not in self.texts), None)

    def _save(self):
        with _LOCK:
            if not self.stop:   # 읽는 동안 책을 지웠으면 다시 만들지 않음
                _write(self.path.with_suffix(".text.json"), self.texts)

    def run(self):
        try:
            reader, _ = _open_pdf(str(self.path))
            n = 0
            while not self.stop and (p := self._next()) is not None:
                text = _extract(reader, p)
                with _LOCK:
                    self.texts[p] = text
                n += 1
                if n % SAVE_EVERY == 0:
                    self._save()
                time.sleep(0.005)   # 읽는 동안 화면·알림이 밀리지 않게 자리를 내줌
            self._save()
        except (BookError, OSError):   # 그사이 파일이 지워짐·디스크 가득 → 다음에 책을 열 때 다시 읽음
            pass
        finally:
            with _LOCK:
                if _JOBS.get(str(self.path)) is self:
                    del _JOBS[str(self.path)]


# ---------------------------------------------------------------- 차시가 쓰는 쪽
def pick(db, step):
    """이 차시에 고른 {book, pages}. 없으면 None."""
    r = db.one("SELECT book, pages FROM lesson_book_picks WHERE step_id = ?", (step,))
    return {"book": r["book"], "pages": json.loads(r["pages"])} if r else None


def last_pick(db, step):
    """같은 과목에서 이 차시보다 앞선 차시가 고른 마지막 {book, page}: 새 차시를 열 때 그다음 쪽부터 보이게."""
    r = db.one("""SELECT p.book, p.pages FROM lesson_steps me JOIN lesson_steps s ON s.course_id = me.course_id AND s.id != me.id
                  JOIN lesson_book_picks p ON p.step_id = s.id WHERE me.id = ?
                  ORDER BY s.ord < me.ord DESC, ABS(s.ord - me.ord) LIMIT 1""", (step,))
    return {"book": r["book"], "page": json.loads(r["pages"])[-1]} if r else None


def set_pick(db, data_dir, step, bid, pages):
    """차시에 쓸 쪽을 적고 그 쪽부터 읽게 함. 빈 목록이면 고른 것 지우기."""
    if not isinstance(pages, list) or not all(isinstance(p, int) and not isinstance(p, bool) for p in pages):
        raise BookError("쪽을 다시 골라 주세요")
    pages = sorted(set(pages))
    if len(pages) > MAX_PICK:
        raise BookError(f"한 차시에는 {MAX_PICK}쪽까지 고를 수 있어요")
    if not db.one("SELECT 1 FROM lesson_steps WHERE id = ?", (step,)):
        raise BookError("없는 차시예요. 진도표를 새로 고쳐 주세요")
    if not pages:
        db.execute("DELETE FROM lesson_book_picks WHERE step_id = ?", (step,))
        return
    if not 1 <= pages[0] <= pages[-1] <= _meta(data_dir, bid)["pages"]:
        raise BookError("쪽을 다시 골라 주세요")
    db.execute("INSERT OR REPLACE INTO lesson_book_picks(step_id, book, pages) VALUES(?, ?, ?)", (step, bid, json.dumps(pages)))
    read(data_dir, bid, pages)
