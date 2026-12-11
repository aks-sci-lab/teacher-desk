"""F3 '🧹 정리 N' — 정리 기다리는 파일 (파일 정리 한 곳 안 A, 선생님 2026-12-08, 검토 12).

정리 기다리는 파일 = 아직 제자리를 못 찾은 파일 셋:
- 묻는 파일: 새 파일 자동 정리·첨부 자동 분류가 AI·비슷한 파일로만 정해 승인을 기다리는 것 (auto_tidy 'pending')
- 들어오는 자리에 있는 파일: 업무 폴더 맨 위, 학년도 폴더 안 '받은 파일', 업무 폴더 안 쿨메신저 받은 파일 폴더
- 예전부터 있던 파일: 자료 정리를 켤 때 이미 있던 것(기준 목록)이나 그보다 먼저 고친 것 — 숫자에 세지 않고 접힌 한 줄로만

count() 는 AI·업무 폴더 전체 훑기 없이 들어오는 자리 몇 곳의 이름·시각만 봄 (단추 숫자·금요일 알림).
waiting() 은 팝업을 열 때: 같은 정하는 법(Decider.rank, AI 없이)으로 줄마다 추천 폴더 2개와 까닭.
"""
import time
from datetime import datetime

from . import fileorg, tidyplace
from .tidybase import AUTO_META_SINCE, INBOX_DIR, _dir, _name, _root, _skip_dir, ensure_schema, listing

LIST_MAX = 120          # 팝업에 한 번에 보여 줄 줄 (넘으면 '더 있음')
CHIPS = 2               # 줄마다 추천 폴더 수
HOW = {"AI": "AI 가 고름", "비슷한 파일": "비슷한 파일", "새 폴더": "새 폴더"}
KEEP_HOW = "그대로"
# 선생님이 거기 두기로 정한 파일은 다시 세지 않음: 묻는 파일 [그대로](거절)·새 파일 [그대로]·직접 옮겨 둠.
# 되돌림은 셈 (잘못 옮겨 되돌린 파일은 아직 제자리를 못 찾은 것, 자동 정리는 다시 옮기지 않으니 선생님이 고름)
DECIDED = ("거절", "직접", KEEP_HOW)


def _places(root, cool):
    """들어오는 자리 [(상대 경로, 종류)] — 맨 위, 학년도 폴더 안 '받은 파일', 쿨메신저 받은 파일 폴더."""
    out = [("", "top")]
    try:
        firsts = sorted(p for p in root.iterdir() if p.is_dir() and not p.is_symlink())
    except OSError:
        firsts = []
    year = fileorg.school_year(time.time())
    for p in firsts:
        if _skip_dir(p.name) or fileorg.old_place((p.name,), year):
            continue
        if tidyplace.COOL_IN.match(p.name) and p.name != cool:
            out.append((p.name, "cool"))   # 레지스트리를 못 읽어도 이름으로 (F2 칩 고침과 같은 규칙)
        if (p / INBOX_DIR).is_dir():
            out.append((f"{p.name}/{INBOX_DIR}", "inbox"))
    if cool:
        out.append((cool, "cool"))
    return out


def _pending(db, root):
    rows = db.query("SELECT id, src, dst, how, at FROM auto_tidy WHERE root = ? AND state = 'pending' ORDER BY id DESC LIMIT 200",
                    (str(root),))
    return [dict(r) for r in rows if (root / r["src"]).is_file()]


def _scan(db, org, auto):
    """(root, 묻는 파일, 새 파일, 예전 파일) — 새·예전 파일은 [(rel, size, 들어온 시각, 자리 종류)].
    들어온 시각 = 고친 시각과 만든 시각 중 늦은 것: 윈도우는 복사·내려받기 때 고친 시각을 원본대로 두고 만든 시각만 새로
    잡으므로(쿨메신저 첨부·USB 복사), 고친 시각만 보면 새로 온 파일을 예전 파일로 잘못 봄."""
    root = _root(org)
    if not auto:
        ensure_schema(db)   # 자동 정리를 아직 만들지 않은 곳(텔레그램 /정리·시험)에서 불러도 표가 있게
    cool = auto.cool_sub(root) if auto else None
    pend = _pending(db, root)
    asked = {p["src"] for p in pend}
    base = {r["dst"] for r in db.query("SELECT dst FROM auto_tidy WHERE root = ? AND state = 'base'", (str(root),))}
    # 선생님이 거기 두기로 한 파일 (자동 정리가 '모름' 으로 둔 것·되돌린 것은 아직 기다림)
    marks = ",".join("?" * len(DECIDED))
    decided = {r["dst"] for r in db.query(f"SELECT dst FROM auto_tidy WHERE root = ? AND state = 'kept' AND how IN ({marks})",
                                          (str(root), *DECIDED))}
    mark = db.get_meta(AUTO_META_SINCE)
    since = mark.get("at", 0) if isinstance(mark, dict) and mark.get("root") == str(root) else None
    new, old, seen = [], [], set()
    for sub, kind in _places(root, cool):
        for rel, size, mtime in listing(root, sub, recursive=False):
            if rel in seen or rel in asked or rel in decided:
                continue
            seen.add(rel)
            # 자료 정리를 켤 때 있던 파일(기준 목록)·켠 적이 없으면(기준 시각 없음) 예전 파일: 숫자가 갑자기 커지지 않게
            if rel in base or since is None:
                old.append((rel, size, mtime, kind))
                continue
            try:
                at = max(mtime, (root / rel).stat().st_ctime)
            except OSError:
                continue
            (old if at < since else new).append((rel, size, at, kind))
    new.sort(key=lambda x: -x[2])
    old.sort(key=lambda x: -x[2])
    return root, pend, new, old


def count(db, org, auto):
    """{n, pending, new, old} — n = 묻는 파일 + 새로 온 파일 (예전 파일은 세지 않음). 업무 폴더가 없으면 0."""
    try:
        _root_, pend, new, old = _scan(db, org, auto)
    except fileorg.OrgError:
        return {"n": 0, "pending": 0, "new": 0, "old": 0}
    return {"n": len(pend) + len(new), "pending": len(pend), "new": len(new), "old": len(old)}


def _chips(dec, rel, now):
    """같은 정하는 법(AI 없이)으로 업무 폴더에 실제 있는 폴더 2개 [{dir, why}]."""
    out = []
    for c in dec.rank(_name(rel), rel=rel, ts=now, limit=0):
        if (dec.root / c["dir"]).is_dir():
            out.append({"dir": c["dir"], "why": c["why"]})
        if len(out) >= CHIPS:
            break
    return out


def _row(rel, size, mtime, kind, where_cool):
    here = _dir(rel)
    return {"path": rel, "name": _name(rel), "size": size, "at": mtime, "kind": kind,
            "where": here.replace("/", " › ") if here else "업무 폴더 맨 위", "from_cool": kind == "cool" or here == where_cool}


def waiting(db, org, auto, old=False, now=None):
    """팝업 '정리 기다리는 파일' 칸: {n, pending:[{id, path, name, dst, how, at}], files:[{path, name, where, kind, chips}],
    old: 예전 파일 수, old_files: (old=True 일 때) 예전 파일 줄, more: 넘쳐서 안 보인 줄 수}."""
    from .tidydecide import Decider
    now = now or time.time()
    root, pend, new, olds = _scan(db, org, auto)
    cool = auto.cool_sub(root) if auto else None
    shown = new[:LIST_MAX]
    rows_old = olds[:LIST_MAX] if old else []
    dec = Decider(db, org.config, org, root) if shown or rows_old or pend else None
    pending = [{"id": p["id"], "path": p["src"], "name": _name(p["src"]), "dst": _dir(p["dst"]),
                "how": HOW.get(p["how"], p["how"] or "AI 가 고름"), "at": p["at"],
                "where": _dir(p["src"]).replace("/", " › ") or "업무 폴더 맨 위",
                "new_dir": not (root / _dir(p["dst"])).is_dir()} for p in pend]   # F-c: [옮기기]를 누르면 이 폴더를 새로 만듦
    files = [{**_row(rel, size, mtime, kind, cool), "chips": _chips(dec, rel, now)} for rel, size, mtime, kind in shown]
    old_files = [{**_row(rel, size, mtime, kind, cool), "chips": _chips(dec, rel, now)} for rel, size, mtime, kind in rows_old]
    return {"n": len(pend) + len(new), "pending": pending, "files": files, "more": max(0, len(new) - len(shown)),
            "old": len(olds), "old_files": old_files, "old_more": max(0, len(olds) - len(rows_old)) if old else 0,
            "dirs": _dirs_by_year(dec.dirs, now) if dec else []}


def _dirs_by_year(dirs, now):
    """폴더 고르기 창 목록: 현재 학년도(3월 시작, 날짜로 계산) 폴더 먼저, 해가 없는 폴더, 지난 학년도는 아래로 (선생님 12-11 "현재 학년도 위주로 뜨게")."""
    from .attachsuggest import _year_rank
    year = fileorg.school_year(now)
    return sorted(dirs, key=lambda d: (_year_rank(d, year), d))


def keep(auto, paths):
    """[그대로]: 그 자리에 두고 다시 세지 않음 (자동 정리도 다시 옮기지 않음). 놓친 경로는 건너뜀. 둔 수."""
    n = 0
    with auto.lock:
        root = _root(auto.org)
        at = datetime.now().strftime("%Y-%m-%d %H:%M")
        for rel in paths[:200]:
            rel = str(rel or "").replace("\\", "/").strip("/")
            if not rel or ".." in rel.split("/") or not (root / rel).is_file():
                continue
            auto._keep(root, rel, at, how=KEEP_HOW)
            n += 1
    return n


def weekly_text(c):
    """금요일 알림 글 (정할 것 ③: AI 미리보기 대신 '정리 기다리는 파일 N개'). 기다리는 파일이 없으면 None."""
    if not c or not c.get("n"):
        return None
    parts = []
    if c.get("pending"):
        parts.append(f"옮기기 전에 묻는 파일 {c['pending']}개")
    if c.get("new"):
        parts.append(f"새로 들어온 파일 {c['new']}개")
    return (f"🧹 정리 기다리는 파일 {c['n']}개 ({', '.join(parts)})\n"
            "업무 데스크 📂 업무 폴더 창 위 [🧹 정리 {n}] 을 누르면 추천 폴더와 함께 보여요. "
            "줄을 왼쪽 폴더에 끌어 놓아도 옮겨져요.").replace("{n}", str(c["n"]))

