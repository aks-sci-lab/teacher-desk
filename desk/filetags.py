"""파일 태그와 태그로 찾는 파일 탐색기 (0.6.37).

선생님 2026-12-01 "파일별로 태그를 붙여서 연관 태그 파일 찾을 수 있도록 파일 탐색기 기능을 넣는건 어떨까"
+ "처음 색인을 붙일때는 안에 내용도 확인해서 하는 게 어때".

- 태그는 **이 PC 의 data/desk.db 에만** 저장 (파일 이름·속성·폴더는 건드리지 않음).
- 자동 태그는 문서 작성 색인(folder_files)에 이미 읽어 둔 내용으로 정함 → 태그 붙이기 자체는 파일을 새로 열지 않음.
  내용을 처음 읽는 것은 [색인 만들기]가 하고, 거기에 동기화 폴더 과부하 막기(한 번에 100개, 500MB 넘으면 건너뜀(0.6.60, 예전 30MB),
  다시 누르면 이어서, 낮은 우선순위)가 있음.
  · 학년도: 'NNNN학년도' 폴더 또는 고친 날 (3월 시작)
  · 분류: 정리 폴더 이름 (0.6.35)
  · 업무: AI 요약의 '업무 이름' (같은 업무를 해마다 묶어 작년 파일 찾기)
  · 낱말: 파일 이름·폴더 이름에 있거나, **내용**에 여러 번 나오는 학교 업무 낱말 (아래 목록 + 선생님이 만든 태그)
          + AI 요약의 '핵심어'
- 선생님이 태그를 더하고 뺄 수 있음. 뺀 자동 태그는 기억해서 다시 붙이지 않음.
- 태그가 다 바뀌지 않은 파일은 다시 계산하지 않음 (파일 지문·요약·낱말 목록이 같으면 건너뜀).
"""

import hashlib
import math
import re
import threading
import time
from pathlib import Path

from . import ai, folderdoc

SCHEMA = """
CREATE TABLE IF NOT EXISTS file_tags (
    path TEXT NOT NULL,            -- folder_files.path (업무 폴더 안의 상대 경로)
    tag TEXT NOT NULL,
    kind TEXT NOT NULL,            -- year | category | work | word | user
    hidden INTEGER NOT NULL DEFAULT 0,   -- 1: 선생님이 뺀 자동 태그 (다시 붙이지 않음)
    PRIMARY KEY (path, tag)
);
CREATE INDEX IF NOT EXISTS file_tags_tag ON file_tags(tag);
CREATE TABLE IF NOT EXISTS file_tag_state (
    path TEXT PRIMARY KEY,
    sig TEXT                       -- 자동 태그를 계산한 재료의 지문 (같으면 다시 계산하지 않음)
);
CREATE TABLE IF NOT EXISTS file_search (
    path TEXT PRIMARY KEY,         -- 0.6.59 찾기 빠르게: 이름·요약·내용 앞쪽을 미리 norm 해 둔 것 (태그 계산 때 함께)
    body TEXT
);
"""
# 0.6.99 태그·찾기 자료가 바뀌어도 색인 판 번호(folderdoc.index_version)를 올림 → 메모리 캐시를 새로
for _t in ("file_tags", "file_search"):
    for _ev, _short in (("INSERT", "ins"), ("UPDATE", "upd"), ("DELETE", "del")):
        SCHEMA += (f"CREATE TRIGGER IF NOT EXISTS {_t}_v_{_short} AFTER {_ev} ON {_t} "
                   "BEGIN UPDATE folder_index_version SET n = n + 1 WHERE id = 1; END;\n")

# 학교 업무에서 자주 쓰는 낱말 (파일 이름·내용에서 찾아 태그로). 너무 흔한 말(계획·결과·안내 등)은 뺌.
WORDS = (
    "교육과정", "교과협의회", "협의회", "회의록", "학업성적", "성적", "평가계획", "수행평가", "지필평가", "시험", "출제",
    "학교생활기록부", "생활기록부", "생기부", "출결", "현장체험학습", "체험학습", "수학여행", "수련활동", "소규모테마",
    "체육대회", "축제", "학예회", "졸업", "입학", "신입생", "전입", "전출", "진로", "진학", "상담", "학부모", "학부모총회",
    "가정통신문", "동아리", "방과후", "봉사활동", "자율활동", "창체", "창의적체험활동", "독서", "학교폭력", "학폭",
    "안전교육", "성교육", "인성교육", "보건", "감염병", "급식", "예산", "품의", "정산", "회계", "물품", "기자재",
    "연수", "장학", "수업공개", "공개수업", "수업나눔", "컨설팅", "공문", "정보공시", "개인정보", "학교운영위원회",
    "학운위", "교원평가", "교원능력개발평가", "다면평가", "근무평정", "시간표", "교육계획", "학급경영", "생활지도",
    "선도위원회", "대회", "경시대회", "과학탐구", "실험", "영재", "발명", "기초학력", "특수교육", "통합교육",
    "다문화", "교육급여", "장학금", "설문", "만족도", "포상", "표창", "공모", "보고서", "계획서", "결과보고",
)
MAX_WORD_TAGS = 6
CONTENT_CHARS = 20000   # 내용은 앞쪽 이만큼만 봄 (아주 긴 파일도 빨리)
TAG_MAX = 20
YEAR_TAG = re.compile(r"^20\d\d학년도$")
KIND_WEIGHT = {"work": 3.5, "user": 2.8, "word": 1.5, "category": 1.0}
KIND_ORDER = {"year": 0, "category": 1, "work": 2, "user": 3, "word": 4}
# 0.6.78 비슷한/연관된 파일 정밀도 개선: 문서 종류·흔한 행정 낱말이나 여러 파일이 모이는 폴더 하나만 겹쳐서는 묶지 않음
GENERIC_TAGS = frozenset({
    "공문", "보고서", "계획서", "결과보고", "안내", "서식", "양식", "자료", "문서", "목록", "명단",
    "신청서", "동의서", "확인서", "설문", "만족도", "회의", "운영", "실시", "추진", "제출",
    "학교", "학생", "학부모", "교사", "교원", "교육", "학급", "학년", "학기", "기타", "일반",
})
BROAD_CATEGORIES = frozenset({
    "받은 파일", "양식", "기타", "이전 판", "새 폴더", "공문", "자료", "문서", "백업", "임시",
})
FILENAME_STOP = GENERIC_TAGS | frozenset({
    "학년도", "계획", "보고", "결과", "안내문", "운영계획", "추진계획", "실시계획", "결과보고서",
    "최종", "최종본", "수정", "수정본", "고침", "사본", "복사", "복사본", "초안", "작성", "정리",
    "붙임", "첨부", "별지", "참고", "참고자료", "관련", "파일", "양식지", "서식지",
    "초등학교", "중학교", "고등학교", "교육청", "교육지원청",
    "관련자료", "기본계획", "세부계획", "안내자료", "배부", "발송", "회신", "취합", "현황",
})
_TOKEN_RE = re.compile(r"[가-힣]{2,}|[a-zA-Z]{3,}")
MIN_RELATED_SCORE = 1.8
_retag_lock = threading.Lock()


class TagError(Exception):
    """화면에 그대로 보여 줄 한국어 메시지."""


def ensure_schema(db):
    if getattr(db, "_filetags_schema", False):   # 0.6.59 요청마다 표 만들기 문장을 다시 돌리지 않게 (한 번이면 됨)
        return
    folderdoc.ensure_schema(db)
    with db.lock:
        db.conn.executescript(SCHEMA)
        db.conn.commit()
    try:
        db._filetags_schema = True
    except AttributeError:
        pass


def clean_tag(text):
    """'#협의회 ' → '협의회'. 너무 길거나 글자가 없으면 ''."""
    t = re.sub(r"\s+", " ", str(text or "")).strip().lstrip("#").strip()
    t = t.strip(" .,·:;\"'()[]")
    if not folderdoc.norm(t) or len(t) > TAG_MAX:
        return ""
    return t


def _work_tag(summary):
    """AI 요약의 '업무 이름' → 태그. 앞의 'NNNN학년도'·'NNNN년'은 학년도 태그가 따로 있으니 뺌 (해마다 같은 업무로 묶이게)."""
    w = ai.folder_field(summary, "업무 이름")
    w = re.sub(r"^\s*20\d\d\s*(학년도|년)\s*", "", w or "")
    return clean_tag(w)


def _ai_words(summary):
    raw = ai.folder_field(summary, "핵심어")
    out = []
    for x in re.split(r"[,，、/·]+", raw or ""):
        t = clean_tag(x)
        if t and 2 <= len(folderdoc.norm(t)) <= 12 and t not in out:
            out.append(t)
    return out[:5]


def _vocab(db):
    """찾을 낱말: 기본 목록 + 선생님이 만든 태그 (두 글자 이상)."""
    words = list(WORDS)
    for r in db.query("SELECT DISTINCT tag FROM file_tags WHERE kind = 'user' AND hidden = 0"):
        if len(folderdoc.norm(r["tag"])) >= 2 and r["tag"] not in words:
            words.append(r["tag"])
    return words


def auto_tags(path, text, summary, mtime, vocab):
    """한 파일의 자동 태그 {태그: 종류}. 파일을 열지 않고 색인에 읽어 둔 글만 봄."""
    tags = {}
    year = folderdoc.year_of(path, mtime)
    if year:
        tags[f"{year}학년도"] = "year"
    cat = folderdoc.category_of(path)
    if cat:
        c = clean_tag(cat)
        if c:
            tags[c] = "category"
    work = _work_tag(summary)
    if work and work not in tags:
        tags[work] = "work"
    name = folderdoc.norm(folderdoc._path_words(path))
    body = folderdoc.norm((text or "")[:CONTENT_CHARS])
    head = body[:300]   # 문서 맨 앞(제목 자리)
    found = []
    for w in vocab:
        nw = folderdoc.norm(w)
        if len(nw) < 2:
            continue
        in_name = nw in name
        n = body.count(nw) if body else 0
        need = 3 if len(nw) <= 2 else 2   # 두 글자 낱말은 우연히 나오기 쉬움
        if in_name or nw in head or n >= need:
            found.append((0 if in_name else 1, -n, len(found), w))
    found.sort()
    picked = []
    for _, _, _, w in found:
        nw = folderdoc.norm(w)
        # '협의회' 와 '교과협의회' 가 함께 걸리면 긴 쪽만 (같은 뜻 두 번 막기)
        if any(nw in folderdoc.norm(p) or folderdoc.norm(p) in nw for p in picked):
            continue
        picked.append(w)
    for w in _ai_words(summary) + picked:
        if len([k for k, v in tags.items() if v == "word"]) >= MAX_WORD_TAGS:
            break
        if w not in tags:
            tags[w] = "word"
    return tags


def _sig(row, vocab_sig):
    h = hashlib.sha256()
    for x in (row["path"], row["hash"] or "", str(row["mtime"] or ""), row["summary"] or "", vocab_sig):
        h.update(x.encode("utf-8", "replace"))
        h.update(b"\0")
    return h.hexdigest()[:24]


def retag(db, stop=None, budget=None):
    """색인된 파일마다 자동 태그를 맞춤 (바뀐 파일만). 파일을 새로 열지 않음. {'files', 'tagged', 'removed'}.
    budget(초): 화면 요청에서 부를 때 이만큼만 하고 {'more': True} (나머지는 retag_later 로 뒤에서)."""
    ensure_schema(db)
    v0 = folderdoc.index_version(db)
    if budget and v0 is not None and getattr(db, "_retag_clean_v", None) == v0:
        return {"files": None, "tagged": 0, "removed": 0, "fresh": True}   # 0.6.99 지난번 뒤로 색인·태그가 그대로: 볼 것 없음
    if not _retag_lock.acquire(blocking=False):
        return {"busy": True}
    deadline = time.monotonic() + budget if budget else None
    try:
        vocab = _vocab(db)
        vocab_sig = hashlib.sha256("\n".join(vocab).encode("utf-8")).hexdigest()[:12]
        state = {r["path"]: r["sig"] for r in db.query("SELECT path, sig FROM file_tag_state")}
        searchable = {r["path"] for r in db.query("SELECT path FROM file_search")}
        rows = db.query("SELECT path, hash, mtime, summary FROM folder_files")
        tagged = 0
        for r in rows:
            if stop and stop():
                break
            if deadline and time.monotonic() > deadline:
                return {"files": len(rows), "tagged": tagged, "removed": 0, "more": True}
            sig = _sig(r, vocab_sig)
            if state.get(r["path"]) == sig and r["path"] in searchable:
                continue
            text = (db.one("SELECT substr(text, 1, ?) AS t FROM folder_files WHERE path = ?",
                           (CONTENT_CHARS, r["path"])) or {"t": ""})["t"]
            body = _search_body(r["path"], r["summary"], text)
            if state.get(r["path"]) == sig:   # 태그는 그대로, 찾기 자료만 없음 (0.6.59 로 올린 뒤 처음)
                with db.lock:
                    db.conn.execute("INSERT OR REPLACE INTO file_search(path, body) VALUES(?,?)", (r["path"], body))
                    db.conn.commit()
                continue
            new = auto_tags(r["path"], text, r["summary"], r["mtime"], vocab)
            with db.lock:
                c = db.conn
                old = {x[0]: (x[1], x[2]) for x in c.execute(
                    "SELECT tag, kind, hidden FROM file_tags WHERE path = ?", (r["path"],))}
                for tag, (kind, hidden) in old.items():
                    if kind != "user" and not hidden and tag not in new:
                        c.execute("DELETE FROM file_tags WHERE path = ? AND tag = ?", (r["path"], tag))
                for tag, kind in new.items():
                    if tag not in old:
                        c.execute("INSERT INTO file_tags(path, tag, kind) VALUES(?,?,?)", (r["path"], tag, kind))
                    elif old[tag][0] != "user" and old[tag][0] != kind and not old[tag][1]:
                        c.execute("UPDATE file_tags SET kind = ? WHERE path = ? AND tag = ?", (kind, r["path"], tag))
                c.execute("INSERT INTO file_tag_state(path, sig) VALUES(?,?) ON CONFLICT(path) DO UPDATE SET sig = excluded.sig",
                          (r["path"], sig))
                c.execute("INSERT OR REPLACE INTO file_search(path, body) VALUES(?,?)", (r["path"], body))
                c.commit()
            tagged += 1
        removed = 0
        if not (stop and stop()):
            with db.lock:
                # 색인에서 빠진 파일(지웠거나 다른 폴더로 바꿈). 계산 도중 파일 정리가 경로를 바꿨을 수 있으니
                # 시작 때 목록이 아니라 지금 색인과 잠금 안에서 바로 대조
                c = db.conn
                removed = c.execute("SELECT COUNT(DISTINCT path) FROM file_tags "
                                    "WHERE path NOT IN (SELECT path FROM folder_files)").fetchone()[0]
                c.execute("DELETE FROM file_tags WHERE path NOT IN (SELECT path FROM folder_files)")
                c.execute("DELETE FROM file_tag_state WHERE path NOT IN (SELECT path FROM folder_files)")
                c.execute("DELETE FROM file_search WHERE path NOT IN (SELECT path FROM folder_files)")
                c.commit()
            from . import fileopened
            fileopened.prune(db)
            if not tagged and not removed and v0 is not None:
                try:   # 아무것도 고치지 않고 끝까지 봄: 판 번호가 그대로인 동안 화면 요청은 다시 보지 않음
                    db._retag_clean_v = v0
                except AttributeError:
                    pass
        return {"files": len(rows), "tagged": tagged, "removed": removed}
    finally:
        _retag_lock.release()


_later = threading.Event()


def retag_later(db):
    """남은 태그 계산을 뒤에서 (낮은 우선순위). 이미 하는 중이면 그냥 둠. 선생님이 새 태그를 만들면 낱말 목록이 바뀌어
    모든 파일을 다시 보는데, 예전엔 그것을 탐색기를 여는 요청 안에서 해 몇 초씩 멈췄음 (0.6.59)."""
    if _retag_lock.locked() or _later.is_set():
        return
    _later.set()

    def run():
        try:
            with folderdoc.low_priority():
                retag(db)
        except Exception:   # noqa: BLE001 — 다음에 탐색기를 열 때 다시 함
            pass
        finally:
            _later.clear()
    threading.Thread(target=run, name="filetags-retag", daemon=True).start()


def retagging():
    return _retag_lock.locked() or _later.is_set()


def clear_all(db):
    """업무 폴더를 바꿔 옛 색인을 지울 때: 태그·계산 상태·열어본 목록도 모두 지움."""
    ensure_schema(db)
    with db.lock:
        db.conn.execute("DELETE FROM file_tags")
        db.conn.execute("DELETE FROM file_tag_state")
        db.conn.execute("DELETE FROM file_search")
        db.conn.commit()
    from . import fileopened
    fileopened.remove(db)


def rename_path(db, old, new):
    """색인이 옮긴 파일을 알아봤을 때(folderdoc): 태그·열어본 기록도 따라가게."""
    ensure_schema(db)
    if old == new:
        return
    with db.lock:
        c = db.conn
        c.execute("DELETE FROM file_tags WHERE path = ? AND tag IN (SELECT tag FROM file_tags WHERE path = ?)", (new, old))
        c.execute("UPDATE file_tags SET path = ? WHERE path = ?", (new, old))
        c.execute("DELETE FROM file_tag_state WHERE path IN (?, ?)", (old, new))   # 폴더가 바뀌면 분류·학년도도 다시
        c.execute("DELETE FROM file_search WHERE path IN (?, ?)", (old, new))
        c.commit()
    from . import fileopened, sidechat
    fileopened.rename_path(db, old, new)
    sidechat.rename_doc(db, old, new)


# ---------------- 화면 ----------------
def _need_file(db, path):
    r = db.one("SELECT path FROM folder_files WHERE path = ?", (path or "",))
    if not r:
        raise TagError("색인에 없는 파일입니다. 파일 탐색기에서 [다시 읽기]를 눌러 보세요")
    return r["path"]


def add_tag(db, path, tag):
    ensure_schema(db)
    path = _need_file(db, path)
    t = clean_tag(tag)
    if not t:
        raise TagError(f"태그는 1~{TAG_MAX}자로 적어 주세요")
    if YEAR_TAG.match(t):
        kind = "year"
    else:
        kind = "user"
    db.execute("INSERT INTO file_tags(path, tag, kind, hidden) VALUES(?,?,?,0) "
               "ON CONFLICT(path, tag) DO UPDATE SET hidden = 0, kind = CASE WHEN file_tags.hidden = 1 "
               "THEN file_tags.kind ELSE excluded.kind END", (path, t, kind))
    return t


def remove_tag(db, path, tag):
    """선생님이 만든 태그는 지우고, 자동 태그는 '뺌'으로 기억 (다시 계산해도 안 붙게)."""
    ensure_schema(db)
    r = db.one("SELECT kind FROM file_tags WHERE path = ? AND tag = ?", (path or "", tag or ""))
    if not r:
        return False
    if r["kind"] == "user":
        db.execute("DELETE FROM file_tags WHERE path = ? AND tag = ?", (path, tag))
    else:
        db.execute("UPDATE file_tags SET hidden = 1 WHERE path = ? AND tag = ?", (path, tag))
    return True


def tag_list(db):
    """모든 태그와 파일 수 (종류별로 보기 좋게). 0.6.99 색인 판 번호가 같으면 지난 결과를 그대로."""
    ensure_schema(db)
    return [dict(x) for x in folderdoc.cached(db, "tag_list", lambda: _tag_list(db))]


def _tag_list(db):
    rows = db.query("SELECT tag, MIN(kind) AS kind, COUNT(*) AS n FROM file_tags t "
                    "WHERE hidden = 0 AND path IN (SELECT path FROM folder_files) GROUP BY tag")
    out = [{"tag": r["tag"], "kind": r["kind"], "n": r["n"]} for r in rows]
    out.sort(key=lambda x: (KIND_ORDER.get(x["kind"], 9), -x["n"] if x["kind"] != "year" else 0,
                            x["tag"] if x["kind"] != "year" else "~" + str(9999 - int(x["tag"][:4]))))
    return out


def _tags_of(db, paths):
    out = {p: [] for p in paths}
    if not paths:
        return out
    for i in range(0, len(paths), 500):
        part = paths[i:i + 500]
        q = ",".join("?" * len(part))
        for r in db.query(f"SELECT path, tag, kind FROM file_tags WHERE hidden = 0 AND path IN ({q})", part):
            out[r["path"]].append({"tag": r["tag"], "kind": r["kind"]})
    for v in out.values():
        v.sort(key=lambda x: (KIND_ORDER.get(x["kind"], 9), x["tag"]))
    return out


def _snippet(text, terms=(), size=130):
    """AI 요약이 아직 없는 파일에 보여 줄 본문 미리 보기 한 줄."""
    flat = re.sub(r"\s+", " ", text or "").strip()
    if not flat:
        return ""
    for t in terms or ():
        i = flat.find(t)
        if i >= 0:
            a = max(0, i - 24)
            end = a + size
            return ("…" if a else "") + flat[a:end].strip() + ("…" if end < len(flat) else "")
    return flat[:size].strip() + ("…" if len(flat) > size else "")


def _file_info(r, tags, snippet=""):
    p = Path(r["path"])
    out = {"path": r["path"], "name": p.name, "dir": p.parent.as_posix() if str(p.parent) != "." else "",
           "ext": p.suffix.lower(), "year": folderdoc.year_of(r["path"], r["mtime"]),
           "summary": ai.summary_line(r["summary"]) if r["summary"] else "",
           "error": r["error"], "tags": tags, "mtime": r["mtime"], "size": r.get("size")}
    if snippet:
        out["snippet"] = snippet
    return out


def folder_tree(db, extra=()):
    """업무 폴더 나무 (0.6.41 안 2 '폴더와 태그'): [{'path', 'name', 'n', 'children': [...]}]. 'n' 은 안의 모든 파일 수.
    학년도 폴더는 최근 것부터, 나머지는 이름 순. 색인에 있는 파일 경로로 만들고,
    extra 는 폴더 창에서 이름만 보이는 파일의 경로 (otherfiles.py)."""
    ensure_schema(db)
    root = {"path": "", "name": "", "n": 0, "children": {}}
    for path in [*(r["path"] for r in db.query("SELECT path FROM folder_files")), *extra]:
        parts = Path(path).parts[:-1]
        node = root
        root["n"] += 1
        acc = []
        for x in parts:
            acc.append(x)
            node = node["children"].setdefault(x, {"path": "/".join(acc), "name": x, "n": 0, "children": {}})
            node["n"] += 1

    def out(node):
        kids = list(node["children"].values())
        years = sorted((k for k in kids if folderdoc.YEAR_DIR.match(k["name"])), key=lambda k: k["name"], reverse=True)
        rest = sorted((k for k in kids if not folderdoc.YEAR_DIR.match(k["name"])), key=lambda k: k["name"])
        return [{"path": k["path"], "name": k["name"], "n": k["n"], "children": out(k)} for k in years + rest]
    from . import fileopened
    return {"total": root["n"], "loose": root["n"] - sum(k["n"] for k in root["children"].values()),
            "folders": out(root), "recent_count": fileopened.count(db)}


def _past_dir(d):
    """'2026학년도/과학과·협의회' → '2025학년도/과학과·협의회' (학년도 폴더가 없으면 None)."""
    parts = list(Path(d).parts) if d else []
    for i, x in enumerate(parts):
        m = folderdoc.YEAR_DIR.match(x)
        if m:
            parts[i] = f"{int(m.group(1)) - 1}학년도"
            return "/".join(parts)
    return None


def _search_body(path, summary, text):
    """찾기용 한 덩어리: 이름(경로)·요약·내용 앞쪽을 norm (대소문자·띄어쓰기 무시). 사이에 | 를 넣어 경계를 넘는 일치를 막음."""
    return "|".join((folderdoc.norm(path), folderdoc.norm(summary), folderdoc.norm((text or "")[:CONTENT_CHARS])))


def _query_rows(db, tags, d, q):
    nq = folderdoc.norm(q)
    sql = "SELECT f.path, f.mtime, f.size, f.summary, f.error FROM folder_files f"
    args, where = [], []
    if nq:   # 0.6.59 미리 norm 해 둔 찾기 자료에서 SQLite 로 바로 (예전: 찾을 때마다 파일마다 내용 2만 자를 파이썬에서 norm)
        sql += " LEFT JOIN file_search s ON s.path = f.path"
    if d:
        where.append("substr(f.path, 1, ?) = ?")
        args += [len(d) + 1, d + "/"]
    for t in tags:
        where.append("EXISTS (SELECT 1 FROM file_tags x WHERE x.path = f.path AND x.tag = ? AND x.hidden = 0)")
        args.append(t)
    if nq:   # 이름·요약·내용(앞쪽만): 대소문자·띄어쓰기 무시 ('2학기' 로 '2 학기' 도). 찾기 자료가 아직 없는 파일은 이름으로만
        where.append("(instr(s.body, ?) > 0 OR (s.body IS NULL AND instr(lower(replace(f.path, ' ', '')), ?) > 0))")
        args += [nq, nq]
    return db.query(sql + (" WHERE " + " AND ".join(where) if where else "") + " ORDER BY f.mtime DESC", args)


SORTS = ("mtime", "name", "ext", "size")


def _sort_rows(rows, sort, desc):
    """0.6.63 정렬 (선생님 "폴더에서 정렬 기능도"): 이름·수정한 날짜·종류·크기, 오름/내림. 같으면 이름 순.
    이름은 대소문자 구분 없이, 숫자는 크기대로 ('2학기' < '10학기')."""
    def name_key(r):
        n = Path(r["path"]).name.lower()
        return [(0, int(x), "") if x.isdigit() else (1, 0, x) for x in re.split(r"(\d+)", n) if x]
    rows = sorted(rows, key=name_key)   # 같은 값일 때 이름 순이 되게 먼저 이름으로
    if sort == "name":
        return rows[::-1] if desc else rows
    key = {"mtime": lambda r: r["mtime"] or 0, "size": lambda r: r.get("size") or 0,
           "ext": lambda r: Path(r["path"]).suffix.lower()}[sort]
    return sorted(rows, key=key, reverse=desc)


def _snippets_of(db, rows, size=110):
    """요약이 아직 없는 파일들만 한 번에 본문 앞부분 미리 보기(snippet)를 뽑음."""
    need = [r["path"] for r in rows if not r.get("summary")]
    out = {}
    if not need:
        return out
    for i in range(0, len(need), 500):
        part = need[i:i + 500]
        q = ",".join("?" * len(part))
        for t in db.query(f"SELECT path, substr(text, 1, 500) AS head_text FROM folder_files WHERE path IN ({q})", part):
            s = _snippet(t.get("head_text"), size=size)
            if s:
                out[t["path"]] = s
    return out


def files(db, tags=(), q="", limit=300, folder="", include="", sort="mtime", desc=True):
    """폴더(그 아래 모두)·태그(모두 가진 것)·찾을 말로 거른 파일, 정렬(기본: 최근에 고친 것부터).
    + 이 파일들에 많이 붙은 태그(좁히기 칩) + 학년도 폴더 안이면 작년 같은 폴더의 같은 조건 파일."""
    ensure_schema(db)
    tags = [t for t in tags if t]
    d = (folder or "").strip("/")
    sort = sort if sort in SORTS else "mtime"
    rows = _query_rows(db, tags, d, q)
    if sort != "mtime" or not desc:   # 정렬은 '최근 300개' 로 자르기 전에 (그래야 이름순일 때 맨 앞이 정말 맨 앞)
        rows = _sort_rows(rows, sort, desc)
    total = len(rows)
    counts = {}
    if rows:
        allp = [r["path"] for r in rows]
        for i in range(0, len(allp), 500):
            part = allp[i:i + 500]
            for r in db.query("SELECT tag, kind FROM file_tags WHERE hidden = 0 AND kind NOT IN ('year', 'category') "
                              f"AND path IN ({','.join('?' * len(part))})", part):
                if r["tag"] not in tags:
                    counts[r["tag"]] = counts.get(r["tag"], 0) + 1
    top = sorted(counts.items(), key=lambda x: (-x[1], x[0]))[:30]
    keep = rows[:limit]
    if include and include not in {r["path"] for r in keep}:   # [비슷한 파일]로 고른 파일은 최근 limit 개 밖이어도 보이게
        keep += [r for r in rows[limit:] if r["path"] == include]
    rows = keep
    tg = _tags_of(db, [r["path"] for r in rows])
    snips = _snippets_of(db, rows)
    past = None
    pd = _past_dir(d)
    if pd and (tags or d):
        prow = _query_rows(db, tags, pd, q)[:10]   # 작년 것은 최근 10개를 고른 뒤 같은 정렬로
        if sort != "mtime" or not desc:
            prow = _sort_rows(prow, sort, desc)
        ptg = _tags_of(db, [r["path"] for r in prow])
        psnips = _snippets_of(db, prow)
        past = {"folder": pd, "files": [_file_info(r, ptg[r["path"]], snippet=psnips.get(r["path"], "")) for r in prow]}
    return {"total": total, "files": [_file_info(r, tg[r["path"]], snippet=snips.get(r["path"], "")) for r in rows],
            "top_tags": [{"tag": k, "n": n} for k, n in top],
            "near": [{"tag": k, "n": n} for k, n in top[:15]] if tags else [], "past": past}


def _stem_tokens(path):
    """파일 이름(확장자 제외)에서 의미 있는 낱말만 추출 (연도·숫자·흔한 행정 보일러플레이트 제외)."""
    name = path.rsplit("/", 1)[-1]
    stem = name.rsplit(".", 1)[0] if "." in name else name
    out = []
    seen = set()
    for raw in _TOKEN_RE.findall(stem):
        tok = raw.lower()
        if tok in FILENAME_STOP or tok in seen:
            continue
        seen.add(tok)
        out.append(tok)
    return out


def _idf_mult(df, total):
    """문서 빈도(df)에 따른 희소도 가중치: 드물게 나오는 태그·낱말일수록 높게, 흔할수록 낮게."""
    if total <= 10:
        return 1.15
    spec = math.log((total + 1) / (df + 1)) / math.log(total + 1)
    return 0.5 + 1.0 * max(0.0, min(1.0, spec))


def _related_files(db, path, year, shown, limit):
    """진짜 연관된 파일만 골라 관련도순으로 반환 (0.6.78).
    - 받은 파일·양식·기타 같은 넓은 폴더나 공문·계획서·보고서 같은 흔한 낱말 하나만 겹친 파일은 제외.
    - 전체 파일의 25% 넘게 붙은 흔한 태그도 단독 기준에서 제외하고 희소도(IDF)로 점수 차등.
    - 같은 업무 이름(work)·사용자 태그(user)·희소 낱말 태그·2개 이상 주제 태그·파일명 핵심 낱말을 기준으로 선별."""
    total = (db.one("SELECT COUNT(*) AS n FROM folder_files") or {"n": 0})["n"]
    score = {}
    strong = {}
    word_hits = {}
    reasons = {}
    matched_norm = {}

    for t in shown:
        kind = t["kind"]
        if kind == "year":
            continue
        tag = t["tag"]
        if kind == "category" and tag in BROAD_CATEGORIES:
            continue
        others = [o["path"] for o in db.query(
            "SELECT path FROM file_tags WHERE tag = ? AND hidden = 0 AND path != ?", (tag, path))]
        if not others:
            continue
        df = len(others) + 1
        ubiquitous = total > 10 and df > 15 and (df / total) > 0.25
        generic = tag in GENERIC_TAGS
        mult = _idf_mult(df, total)

        if kind == "work":
            if generic or ubiquitous:
                w, is_strong, prio = 0.35, False, 5
            else:
                w, is_strong, prio = KIND_WEIGHT["work"] * mult, True, 0
        elif kind == "user":
            if ubiquitous:
                w, is_strong, prio = 0.4, False, 5
            else:
                w, is_strong, prio = KIND_WEIGHT["user"] * mult, True, 1
        elif kind == "category":
            if ubiquitous:
                continue
            # 같은 구체 폴더는 보조 가산점만 — 주제·업무·파일명 공통 없이 폴더만 같으면 묶지 않음
            w, is_strong, prio = KIND_WEIGHT["category"] * mult, False, 4
        else:
            if generic or ubiquitous:
                w, is_strong, prio = 0.25, False, 6
            else:
                w = KIND_WEIGHT["word"] * mult
                rare = total <= 10 or df <= max(8, int(total * 0.08))
                is_strong, prio = rare, 2

        ntag = folderdoc.norm(tag)
        for p in others:
            score[p] = score.get(p, 0.0) + w
            if is_strong:
                strong[p] = True
            if kind == "word" and not generic and not ubiquitous:
                word_hits[p] = word_hits.get(p, 0) + 1
                if word_hits[p] >= 2:
                    strong[p] = True
            if prio <= 4:
                reasons.setdefault(p, []).append((prio, tag))
            matched_norm.setdefault(p, set()).add(ntag)

    # 파일명 핵심 낱말 비교 (AI 요약 전이나 사전 밖 사업명·대회명도 같은 업무끼리 연결)
    t_tokens = _stem_tokens(path)
    if t_tokens:
        all_paths = [o["path"] for o in db.query("SELECT path FROM folder_files")]
        name_df_max = max(15, int(total * 0.12)) if total > 10 else 10
        name_hits = {}
        for tok in t_tokens:
            hits = []
            for p in all_paths:
                if p == path:
                    continue
                fname = p.rsplit("/", 1)[-1]
                stem = (fname.rsplit(".", 1)[0] if "." in fname else fname).lower()
                if tok in stem and tok in _stem_tokens(p):
                    hits.append(p)
            df = len(hits) + 1
            if not hits or (total > 10 and df > name_df_max):
                continue
            ntok = folderdoc.norm(tok)
            mult = _idf_mult(df, total)
            for p in hits:
                if ntok in matched_norm.get(p, ()):
                    score[p] = score.get(p, 0.0) + 0.5
                    strong[p] = True
                elif name_hits.get(p, 0) < 3:
                    name_hits[p] = name_hits.get(p, 0) + 1
                    score[p] = score.get(p, 0.0) + 2.0 * mult
                    strong[p] = True
                    reasons.setdefault(p, []).append((3, tok))
                    matched_norm.setdefault(p, set()).add(ntok)

    kept = [p for p, s in score.items() if strong.get(p) and s >= MIN_RELATED_SCORE]
    if not kept:
        return []
    top_score = max(score[p] for p in kept)
    floor = max(MIN_RELATED_SCORE, min(top_score * 0.25, 3.0))
    kept = [p for p in kept if score[p] >= floor]
    kept.sort(key=lambda p: (-score[p], p))
    from . import foldersearch   # 0.6.182 비슷한 파일 추천에 2년 넘은 오래된 문서는 넣지 않음
    old = foldersearch.old_set(db, kept[:limit * 4])
    picked = [p for p in kept[:limit * 4] if p not in old][:limit * 2]

    rows = {x["path"]: x for x in db.query(
        "SELECT path, mtime, size, summary, error FROM folder_files WHERE path IN (%s)" % ",".join("?" * len(picked)),
        picked)} if picked else {}
    rsnips = _snippets_of(db, list(rows.values())) if rows else {}
    work_set = {t["tag"] for t in shown if (t["kind"] == "work" and t["tag"] not in GENERIC_TAGS)
                or (t["kind"] == "category" and t["tag"] not in BROAD_CATEGORIES)}
    rel = []
    for p in picked:
        o = rows.get(p)
        if not o:
            continue
        seen_r = set()
        shared_list = []
        for _, lbl in sorted(reasons.get(p, ()), key=lambda x: (x[0], x[1])):
            if lbl not in seen_r:
                seen_r.add(lbl)
                shared_list.append(lbl)
        info = _file_info(o, [], snippet=rsnips.get(p, ""))
        info["shared"] = shared_list
        info["score"] = round(score[p], 1)
        info["past_same_work"] = bool(year and info["year"] and info["year"] < year and (work_set & seen_r))
        rel.append(info)
    rel.sort(key=lambda x: (-x["score"], 0 if x["past_same_work"] else 1, -(x["mtime"] or 0)))
    return rel[:limit]


def detail(db, path, limit=12):
    """한 파일: 태그(뺀 것 포함)·요약·본문 앞부분·관련 파일 (관련도순, 다른 학년도 같은 업무는 '작년 같은 업무')."""
    ensure_schema(db)
    path = _need_file(db, path)
    r = db.one("SELECT path, mtime, size, summary, error, substr(text, 1, 1000) AS head_text FROM folder_files WHERE path = ?", (path,))
    mine = db.query("SELECT tag, kind, hidden FROM file_tags WHERE path = ?", (path,))
    shown = [x for x in mine if not x["hidden"]]
    year = folderdoc.year_of(path, r["mtime"])
    rel = _related_files(db, path, year, shown, limit)
    rtags = []
    if rel:
        seen = set()
        got = {}
        for t in db.query("SELECT path, tag, kind FROM file_tags WHERE hidden = 0 AND kind != 'year' AND path IN (%s)"
                          % ",".join("?" * len(rel)), [x["path"] for x in rel]):
            got.setdefault(t["path"], []).append(t)
        for x in rel:
            for t in sorted(got.get(x["path"], []), key=lambda t: (KIND_ORDER.get(t["kind"], 9), t["tag"])):
                if t["tag"] not in seen:
                    seen.add(t["tag"])
                    rtags.append({"tag": t["tag"], "kind": t["kind"], "mtime": x["mtime"]})
    head_text = (r.get("head_text") or "").strip()
    snip = "" if r["summary"] else _snippet(head_text, size=160)
    info = _file_info(r, sorted([{"tag": x["tag"], "kind": x["kind"]} for x in shown],
                                key=lambda x: (KIND_ORDER.get(x["kind"], 9), x["tag"])), snippet=snip)
    info["summary_full"] = r["summary"] or ""
    info["body_preview"] = head_text[:500]
    info["hidden"] = sorted(x["tag"] for x in mine if x["hidden"])
    info["related"] = rel
    info["related_tags"] = rtags[:12]
    return info


def related_all(db, path, limit=50):
    """연관된 파일 모두 보기 팝업 (0.6.74 → 0.6.78 정밀 선별·관련도순, 요약·미리 보기 포함)."""
    d = detail(db, path, limit=limit)
    tg = _tags_of(db, [r["path"] for r in d["related"]])
    for r in d["related"]:
        r["tags"] = tg[r["path"]]
    return {"file": {k: d[k] for k in ("path", "name", "dir", "ext", "mtime")}, "files": d["related"], "total": len(d["related"])}


def file_path(db, folder, path):
    """열기·폴더 보기: 색인에 있는 파일만, 업무 폴더 밖으로 못 나가게."""
    if not folder:
        raise TagError("업무 폴더가 정해지지 않았습니다")
    from . import examlock
    if examlock.is_locked(db, path):   # 🔒 시험 잠금 폴더: 앱의 열기·첨부·미리 보기 길 모두 여기서 막음
        raise TagError(examlock.BLOCKED)
    path = _need_file(db, path)
    if not db.one("SELECT 1 FROM folder_files WHERE path = ? AND folder = ?", (path, folderdoc.index_key(folder))):
        raise TagError("업무 폴더를 바꾼 뒤 색인을 아직 다시 만들지 않았습니다")
    base = Path(folder).resolve()
    p = (base / path).resolve()
    try:
        p.relative_to(base)
    except ValueError:
        raise TagError("업무 폴더 밖의 파일은 열 수 없습니다")
    if not p.is_file():
        raise TagError("파일이 그 자리에 없습니다 (옮겼거나 지웠을 수 있음). 색인을 다시 만들어 보세요")
    return p


def dir_path(folder, rel_dir):
    """탐색기에서 폴더 열기: 업무 폴더 안의 실제 폴더만 (바깥 경로·.. 차단)."""
    if not folder:
        raise TagError("업무 폴더가 정해지지 않았습니다")
    rel = (rel_dir or "").strip().replace("\\", "/").strip("/")
    if ".." in rel.split("/"):
        raise TagError("업무 폴더 밖의 폴더는 열 수 없습니다")
    base = Path(folder).resolve()
    p = (base / rel).resolve() if rel else base
    try:
        p.relative_to(base)
    except ValueError:
        raise TagError("업무 폴더 밖의 폴더는 열 수 없습니다")
    if not p.is_dir():
        raise TagError("폴더가 그 자리에 없습니다 (옮겼거나 지웠을 수 있음)")
    return p


# ---------------- AI 채팅창 "○○ 양식 찾아줘" (0.6.37) ----------------
# AI 없이 이 PC 에서 규칙으로: 색인(파일 이름·내용·요약) 점수 + 태그가 맞으면 더하고, '양식'·'작년' 같은 말을 알아봄.
FIND_ASK = re.compile(r"(찾아|찾기|찾을|찾고|어디\s*(있|에|야|지)|보여\s*줘|보여\s*주|열어\s*줘|있어\?|있나|있을까)")
FIND_THING = re.compile(r"(양식|서식|파일|문서|자료|회의록|계획서|보고서|공문|hwp|한글|엑셀|pdf|워드)", re.I)
FORM_WORDS = re.compile(r"(양식|서식)")
FIND_DROP = re.compile(r"(찾아\s*줘|찾아\s*주세요|찾아\s*봐|찾아|찾기|찾을래|찾고\s*싶어|보여\s*줘|보여\s*주세요|열어\s*줘|"
                       r"어디\s*(에\s*)?(있어|있지|있나|있을까|야)\??|있어\?|있나\??|있을까\??|좀|파일|문서|자료|"
                       r"작년|재작년|올해|이번\s*년도|올\s*해|20\d\d\s*학년도|20\d\d\s*년|양식|서식|[?？!.]|저번)")
FIND_LIMIT = 8


def is_find(question):
    """'협의회 회의록 양식 찾아줘' 처럼 업무 폴더 파일을 찾아 달라는 말인지."""
    q = question or ""
    return bool(FIND_ASK.search(q) and FIND_THING.search(q)) or bool(re.search(r"(양식|서식)\s*(좀\s*)?(줘|주세요)", q))


def find(db, question, today_year=None):
    """채팅창 질문 → {'terms', 'form', 'year', 'files': [...]} (파일을 새로 열지 않음)."""
    ensure_schema(db)
    q = question or ""
    this_year = today_year or folderdoc.school_year()
    year = None
    m = re.search(r"(20\d\d)\s*학년도", q)
    if m:
        year = int(m.group(1))
    elif "재작년" in q:
        year = this_year - 2
    elif "작년" in q or "저번" in q:
        year = this_year - 1
    elif re.search(r"올해|올\s*해|이번\s*년도|이번\s*학년도", q):
        year = this_year
    form = bool(FORM_WORDS.search(q))
    rest = FIND_DROP.sub(" ", q)
    terms = folderdoc.query_terms(rest)
    # 1) 색인 점수 (이름·내용·요약)
    score = {}
    if terms:
        for f in folderdoc.search(db, " ".join(terms), limit=2000 if year else 60, skip_old=False):   # 학년도는 거른 뒤에 자름
            score[f["path"]] = f["score"]
    # 2) 태그가 낱말과 맞으면 더함 (내 태그·업무 이름 등)
    nterms = [folderdoc.norm(t) for t in terms if len(folderdoc.norm(t)) >= 2]
    if nterms:
        for r in db.query("SELECT path, tag, kind FROM file_tags WHERE hidden = 0 AND kind != 'year'"):
            nt = folderdoc.norm(r["tag"])
            hit = sum(1 for t in nterms if t == nt or (len(nt) >= 2 and (t in nt or nt in t)))
            if hit:
                score[r["path"]] = score.get(r["path"], 0) + 0.5 * hit * KIND_WEIGHT.get(r["kind"], 1.0) / 2
    if not terms and form:   # '양식 찾아줘' 만: 양식 폴더 전체
        for r in db.query("SELECT path FROM folder_files"):
            if folderdoc.category_of(r["path"]) == folderdoc.FORM_CATEGORY:
                score[r["path"]] = 1.0
    if not score:
        return {"terms": terms, "form": form, "year": year, "files": []}
    rows = {r["path"]: r for r in db.query(
        "SELECT path, mtime, summary, error FROM folder_files WHERE path IN (%s)" % ",".join("?" * len(score)), list(score))}
    out = []
    for p, s in score.items():
        r = rows.get(p)
        if not r:
            continue
        y = folderdoc.year_of(p, r["mtime"])
        if year and y != year:
            continue
        if form:
            ext = Path(p).suffix.lower()
            if folderdoc.category_of(p) == folderdoc.FORM_CATEGORY:
                s += 1.0
            elif ext in folderdoc.EDITABLE_FORMS:
                s += 0.3
            else:
                s *= 0.5   # pdf 등은 서식으로 쓰기 어려움
        out.append((s, r["mtime"] or 0, r))
    # 0.6.182 오래된 문서(2년 넘음)는 이름 찾기에만 맨 뒤에 흐리게
    from . import foldersearch
    years = foldersearch.years_of(db, [r["path"] for _, _, r in out])
    old = foldersearch.old_set(db, list(years), this_year, years)
    out.sort(key=lambda x: (x[2]["path"] in old, -x[0], -x[1]))
    out = out[:FIND_LIMIT]
    paths = [r["path"] for _, _, r in out]
    tg = _tags_of(db, paths)
    need_snip = [r["path"] for _, _, r in out if not r["summary"]]
    snips = {}
    if need_snip:
        for t in db.query(
            "SELECT path, substr(text, 1, 4000) AS body_text FROM folder_files WHERE path IN (%s)" % ",".join("?" * len(need_snip)),
            need_snip,
        ):
            snips[t["path"]] = _snippet(t["body_text"], terms, size=120)
    files = [_file_info(r, tg[r["path"]], snippet=snips.get(r["path"], "")) for _, _, r in out]
    for f in files:
        y, how = years.get(f["path"], (None, ""))
        if y:   # 업무 비서와 같은 학년도(본문 학년도·발행일 먼저)
            f["year"], f["year_from"] = y, how
        if f["path"] in old:
            f["old"] = True
    return {"terms": terms, "form": form, "year": year, "files": files}


def brief_sources(db, paths):
    """AI 채팅 참고 파일 목록 → 이름·경로·학년도·요약(없으면 본문 미리 보기)."""
    if not paths:
        return []
    ensure_schema(db)
    uniq = list(dict.fromkeys(paths))
    rows = {r["path"]: r for r in db.query(
        "SELECT path, mtime, summary, error, substr(text, 1, 1000) AS head_text FROM folder_files WHERE path IN (%s)"
        % ",".join("?" * len(uniq)), uniq)}
    out = []
    for p in uniq:
        r = rows.get(p)
        if not r:
            out.append({"path": p, "name": Path(p).name})
            continue
        snip = "" if r["summary"] else _snippet(r.get("head_text"), size=120)
        out.append(_file_info(r, [], snippet=snip))
    return out
