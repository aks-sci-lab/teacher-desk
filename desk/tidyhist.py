"""되돌리기 기록 하나 (F5, 2026-12-08 '파일 정리 한 곳').

되돌리기 자리가 여러 군데(정리 도우미 '최근 정리 기록', 자동 정리 '최근 7일', 격리 폴더, 쪽지 첨부 기록)라
앱이 남긴 네 가지 기록을 한 목록으로 모음 (앱 밖 bat 로 옮긴 것은 앱이 모르니 뺌):
- 정리 기록 (fileorg JSON: 같은 문서 여러 판·받은 파일 출처로·이 폴더 정리·한꺼번에 나누기) — 한 번에 옮긴 것은 한 줄
- 한 파일 기록 (auto_tidy: 자동 정리·직접 옮김·승인한 것) — 파일마다 한 줄
- 격리·이름 바꾸기 (auto_tidy '삭제'·'중복격리'·'이름변경') — 같은 때 한 것은 한 줄
- 첨부 자동 분류 (attach_files: 업무 폴더 밖 쿨메신저 받은 폴더 → 업무 폴더) — 파일마다 한 줄
그 뒤 다시 옮겨진 파일은 '되돌릴 수 없음' 과 까닭을 보여 줌 (검토 10).
되돌리기는 원래 함수(fileorg.undo · AutoTidy.undo)를 그대로 부르고, 첨부만 여기서 받은 폴더로 돌려 놓음.
"""

import json
import os
import shutil
import time
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path

from . import attachfile, fileorg
from .tidybase import TidyError, _root, ensure_schema

DAYS = 30            # 자동 정리 기록(auto_tidy)이 30일 남으므로 같게
LIMIT = 200
CHECK_BUDGET = 4000  # 목록 한 번에 '지금 그 자리에 있는지' 확인하는 파일 수 상한 (넘으면 확인 없이 [되돌리기])
SHOW_FILES = 5
UNDONE = "되돌림"
GROUP = {"삭제": "삭제 (격리 폴더로)", "중복격리": "중복 격리", "이름변경": "이름 바꾸기"}
HOW = {"AI": "AI 가 고름", "비슷한 파일": "비슷한 파일", "AI(승인)": "AI 가 고른 자리 (승인)",
       "비슷한 파일(승인)": "비슷한 파일 (승인)", "새 폴더": "새 폴더 (묻기)",
       "새 폴더(승인)": "새 폴더 만들어 옮김 (승인)", "직접": "직접 옮김"}
ATTACH_SKIP = {attachfile.FAILED, attachfile.PENDING, "그대로", UNDONE}
# 큰 옮기기 기록은 20개(fileorg.KEEP_LOGS) 밖으로 밀려도 오래 둠 (검토 10 — 많이 옮긴 정리를 나중에 되돌릴 수 있게)
BIG_MOVES = 50       # 이만큼 넘게 옮긴 정리 기록
KEEP_BIG_DAYS = 365  # 그런 기록은 1년 (되돌린 것은 20개 밖이면 지움)
KEEP_BIG_LOGS = 30   # 그래도 30개까지만 (기록 폴더가 너무 커지지 않게)
WHY = {"moved": "그 뒤 다른 곳으로 다시 옮겨졌거나 지워졌어요",
       "taken": "원래 자리에 같은 이름 파일이 있어요",
       "nodir": "원래 폴더가 없어졌어요",
       "root": "업무 폴더가 바뀌어 되돌릴 수 없어요",
       "purged": "격리 폴더에서 영구 삭제했어요"}


def _norm(p):
    return os.path.normcase(os.path.normpath(str(p)))


def _cut(days):
    return datetime.fromtimestamp(time.time() - days * 86400).strftime("%Y-%m-%d")


class _Budget:
    def __init__(self, n):
        self.n = n

    def take(self):
        self.n -= 1
        return self.n >= 0


def _place(src, dst, need_dir=False):
    """옮긴 파일(dst)을 원래 자리(src)로 돌릴 수 있는지: 'ok' 또는 WHY 의 열쇠."""
    if not Path(dst).exists():
        return "moved"
    if Path(src).exists():
        return "taken"
    if need_dir and not Path(src).parent.is_dir():
        return "nodir"
    return "ok"


def _check(base, pairs, budget):
    """[(원래 자리, 옮긴 자리)] (base 기준) → (되돌릴 수 있는 수, 가장 많은 까닭, 다 확인했는지)."""
    ok, why, checked = 0, Counter(), 0
    for src, dst in pairs:
        if not budget.take():
            return ok + (len(pairs) - checked), (why.most_common(1)[0][0] if why else ""), False
        st = _place(base / src, base / dst)
        checked += 1
        if st == "ok":
            ok += 1
        else:
            why[st] += 1
    return ok, (why.most_common(1)[0][0] if why else ""), True


def _entry(eid, kind, at, title, how, pairs, ok, why, undone=False, big=False):
    total = len(pairs)
    return {"id": eid, "kind": kind, "at": at, "title": title, "how": how, "count": total,
            "files": [{"name": Path(d).name, "src": s, "dst": d} for s, d in pairs[:SHOW_FILES]],
            "undone": undone, "can_undo": not undone and ok > 0, "undoable": 0 if undone else ok,
            "why": "" if undone or ok >= total else WHY.get(why, ""), "big": big}


# ---------------- 정리 기록 남기기 ----------------
def trim_logs(log_dir, keep):
    """최근 keep 개는 늘 남기고, 그 밖은 1년 안의 큰 옮기기 기록(되돌리지 않은 것)만 30개까지 남김."""
    cut = (datetime.now() - timedelta(days=KEEP_BIG_DAYS)).strftime("%Y-%m-%d")
    big = []
    for old in sorted(Path(log_dir).glob("*.json"))[:-keep]:
        ok = False
        if old.name[:10] >= cut:   # 이름이 '2026-12-08-153000_id.json' 꼴
            try:
                r = json.loads(old.read_text(encoding="utf-8"))
                ok = len(r.get("moves", [])) >= BIG_MOVES and not r.get("undone")
            except (OSError, ValueError):
                ok = False
        if ok:
            big.append(old)
        else:
            old.unlink(missing_ok=True)
    for old in big[:-KEEP_BIG_LOGS]:
        old.unlink(missing_ok=True)


# ---------------- 옮기는 도중 기록 ----------------
PART = ".part"   # 옮기는 동안만 있는 파일: 첫 줄 = 기록 틀, 그 뒤 한 줄 = 옮기려는 파일 하나 (옮기기 '전'에 씀)


class Journal:
    """정리 한 번의 도중 기록 — 기록을 끝에 한 번만 쓰면, 옮기다 앱이 꺼졌을 때 거기까지 옮긴 것을 되돌릴 길이 없음."""

    def __init__(self, log_dir, head):
        self.path = Path(log_dir) / f"{head['at'].replace(':', '').replace(' ', '-')}_{head['id']}{PART}"
        self.head, self.f = head, None

    def add(self, **row):
        if self.f is None:     # 옮길 것이 하나도 없으면 파일도 만들지 않음
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.f = open(self.path, "w", encoding="utf-8")
            self.f.write(json.dumps(self.head, ensure_ascii=False) + "\n")
        self.f.write(json.dumps(row, ensure_ascii=False) + "\n")
        self.f.flush()

    def sync(self):
        if self.f:
            os.fsync(self.f.fileno())   # 전원이 나가도 남게 (파일마다 하면 느려서 쉬는 틈에만)

    def close(self, done=False):
        """done: 보통 기록(.json)이 써졌으니 도중 기록은 지움. 아니면 남겨 둠 (다음에 recover 가 살림)."""
        if self.f:
            self.f.close()
            self.f = None
        if done:
            self.path.unlink(missing_ok=True)


def recover(log_dir, live=lambda: None):
    """남아 있는 도중 기록(.part)을 보통 기록(.json)으로 바꿈 → [살린 기록]. 실제로 옮겨진 파일만 담음.
    live(): 지금 옮기는 중인 도중 기록 자리 (그것은 건드리지 않음)."""
    out = []
    for part in sorted(Path(log_dir).glob("*" + PART)):
        if part == live():
            continue
        rows = []
        try:
            for line in part.read_text(encoding="utf-8").splitlines():
                try:
                    rows.append(json.loads(line))
                except ValueError:      # 쓰다 끊긴 마지막 줄
                    continue
        except OSError:
            continue
        head = rows[0] if rows and isinstance(rows[0], dict) and rows[0].get("id") else None
        if head is None or any(Path(log_dir).glob(f"*_{head['id']}.json")):   # 틀이 없거나, 보통 기록이 이미 써짐
            part.unlink(missing_ok=True)
            continue
        root = Path(head.get("folder") or "")
        if not root.is_dir():           # 업무 폴더가 지금 안 보임 (USB·네트워크): 지우지 않고 다음에 다시
            continue
        rows = [r for r in rows[1:] if isinstance(r, dict)]
        moves = [{"src": r["src"], "dst": r["dst"]} for r in rows
                 if r.get("src") and r.get("dst") and (root / r["dst"]).exists() and not (root / r["src"]).exists()]
        if moves:
            record = {**head, "moves": moves, "made_dirs": [r["dir"] for r in rows if r.get("dir")],
                      "undone": False, "partial": True}
            part.with_suffix(".json").write_text(json.dumps(record, ensure_ascii=False, indent=1), encoding="utf-8")
            out.append(record)
        part.unlink(missing_ok=True)
    return out


# ---------------- 목록 ----------------
def entries(db, org, days=DAYS, limit=LIMIT, budget=CHECK_BUDGET):
    """한 목록 [{id, kind, at, title, how, count, files, undone, can_undo, undoable, why, big}] (새것부터).
    kind: org(정리 기록) · auto(한 파일) · group(격리·이름 바꾸기 묶음) · attach(첨부 자동 분류)."""
    ensure_schema(db)
    attachfile.ensure_schema(db)
    try:
        root = _root(org)
    except fileorg.OrgError:
        return []
    b = _Budget(budget)
    out = _org_entries(org, root, b) + _auto_entries(db, root, days, b)
    seen = {k for e in out if e["kind"] in ("auto", "group") for k in e.pop("_keys", ())}
    out += _attach_entries(db, root, days, seen, b)
    for e in out:
        e.pop("_keys", None)
    out.sort(key=lambda e: e["at"], reverse=True)
    return out[:limit]


def _org_entries(org, root, budget):
    out = []
    real = _norm(root.resolve())
    for _p, r in org.records():
        base = Path(r.get("folder") or "")
        try:
            inside = _norm(base.resolve()) == real or real in [_norm(x) for x in base.resolve().parents]
        except OSError:
            inside = False
        if not inside:   # 다른 업무 폴더에서 한 정리 (업무 폴더를 바꾼 뒤): 보이지 않음
            continue
        pairs = [(m["src"], m["dst"]) for m in r.get("moves", [])]
        if not pairs:
            continue
        undone = bool(r.get("undone"))
        ok, why = (0, "") if undone else _check(base, pairs, budget)[:2]
        mode = fileorg.MODES.get(r.get("mode"), r.get("mode") or "정리")
        title = f"파일 {len(pairs)}개"
        out.append(_entry(f"org:{r['id']}", "org", r.get("at", ""), title, mode, pairs, ok, why, undone,
                          big=len(pairs) >= BIG_MOVES))
    return out


def _auto_entries(db, root, days, budget):
    rows = db.query("SELECT * FROM auto_tidy WHERE root = ? AND at >= ? AND state IN ('moved', 'undone', 'purged') "
                    "ORDER BY id DESC LIMIT 2000", (str(root), _cut(days)))
    out, groups = [], {}
    for r in rows:
        r = dict(r)
        if r["how"] in GROUP:
            groups.setdefault((r["how"], r["at"]), []).append(r)
            continue
        undone = r["state"] == "undone"
        ok, why = (0, "") if undone else _check(root, [(r["src"], r["dst"])], budget)[:2]
        name = Path(r["dst"]).name
        e = _entry(f"auto:{r['id']}", "auto", r["at"], name, HOW.get(r["how"], r["how"] or "자동 정리"),
                   [(r["src"], r["dst"])], ok, why, undone)
        e["_keys"] = (_norm(root / r["src"]), _norm(root / r["dst"]))
        out.append(e)
    for (how, at), rs in groups.items():
        pairs = [(r["src"], r["dst"]) for r in rs]
        live = [(r["src"], r["dst"]) for r in rs if r["state"] == "moved"]
        undone = all(r["state"] == "undone" for r in rs)
        ok, why = _check(root, live, budget)[:2] if live else (0, "")
        if ok == len(live) and any(r["state"] == "purged" for r in rs):
            why = "purged"   # 남은 것은 되돌릴 수 있고, 모자란 것은 영구 삭제한 파일
        title = f"파일 {len(pairs)}개" if len(pairs) > 1 else Path(pairs[0][0]).name
        e = _entry(f"grp:{how}|{at}", "group", at, title, GROUP[how], pairs, ok, why, undone)
        if not undone and not live:   # 일부는 되돌리고 나머지는 영구 삭제: 더 할 것 없음
            e["why"] = WHY["purged"]
        e["_keys"] = [_norm(root / p) for pr in pairs for p in pr]
        out.append(e)
    return out


def _attach_entries(db, root, days, seen, budget):
    """첨부 자동 분류: 업무 폴더 밖(쿨메신저 받은 폴더)에서 옮겨 온 것. 자동 정리 기록과 같은 파일이면 그쪽 한 줄만."""
    out = []
    # 12-10 점검 부장 고-10: 에듀파인 공문 파일도 '쪽지 첨부'로 보였음 → 자료 출처(what)를 같이
    for r in db.query("SELECT a.*, i.source AS item_source FROM attach_files a LEFT JOIN items i ON i.id = a.item_id "
                      "WHERE a.at >= ? AND a.src IS NOT NULL ORDER BY a.id DESC LIMIT 1000", (_cut(days),)):
        r = dict(r)
        undone = r["how"] == UNDONE
        if r["how"] in ATTACH_SKIP - {UNDONE} or (not undone and _norm(r["src"]) == _norm(r["path"])):
            continue
        if _norm(r["path"]) in seen or _norm(r["src"]) in seen:
            continue
        st = "ok"
        if not undone:
            st = _place(r["src"], r["path"], need_dir=True) if budget.take() else "ok"
        how = "되돌림" if undone else HOW.get(r["how"], r["how"] or "분류")
        e = _entry(f"attach:{r['id']}", "attach", r["at"] or "", r["name"], how,
                   [(_short(root, r["src"]), _short(root, r["path"]))], 1 if st == "ok" else 0, st, undone)
        e["what"] = "공문 파일" if r.get("item_source") == "edufine" else "쪽지 첨부"
        out.append(e)
    return out


def attach_count(db, org, days=7):
    """최근 며칠 쪽지 첨부·공문 파일을 자동으로 옮긴 수 (정리 창 '최근 7일' 칸이 이것도 같이 셈 — 12-10 점검 부장 고-10).
    업무 폴더 안 쿨메신저 폴더에서 자동 정리가 옮긴 것(auto_tidy 에 있는 것)은 거기서 이미 세므로 뺌."""
    try:
        root = _root(org)
    except Exception:  # noqa: BLE001 — 업무 폴더 없음
        return 0
    seen = set()
    for r in db.query("SELECT src, dst FROM auto_tidy WHERE root = ? AND at >= ?", (str(root), _cut(days))):
        seen.update((_norm(root / r["src"]), _norm(root / r["dst"])))
    n = 0
    for r in db.query("SELECT src, path, how FROM attach_files WHERE at >= ? AND src IS NOT NULL", (_cut(days),)):
        if r["how"] in ATTACH_SKIP or _norm(r["src"]) == _norm(r["path"]) or {_norm(r["src"]), _norm(r["path"])} & seen:
            continue
        n += 1
    return n


def _short(root, p):
    """업무 폴더 안이면 상대 경로, 밖이면 '쿨메신저 받은 폴더/이름' 처럼 마지막 폴더와 이름만 (전체 경로는 화면에 안 보임)."""
    try:
        return Path(p).relative_to(root).as_posix()
    except ValueError:
        x = Path(p)
        return f"{x.parent.name}/{x.name}" if x.parent.name else x.name


# ---------------- 되돌리기 ----------------
def undo(db, org, auto, eid):
    """한 목록의 [되돌리기]. {restored, skipped, why} — 원래 함수로 넘김."""
    kind, _, key = str(eid or "").partition(":")
    if kind == "org" and key:
        r = org.undo(key)
        return {"restored": r["restored"], "skipped": r["skipped_count"],
                "why": r["skipped"][0]["why"] if r["skipped"] else ""}
    if kind == "auto" and key.isdigit():
        auto.undo(int(key))
        return {"restored": 1, "skipped": 0, "why": ""}
    if kind == "grp" and "|" in key:
        return _undo_group(db, org, auto, *key.split("|", 1))
    if kind == "attach" and key.isdigit():
        return _undo_attach(db, org, int(key))
    raise TidyError("되돌릴 기록을 찾지 못했습니다")


def _undo_group(db, org, auto, how, at):
    if how not in GROUP:
        raise TidyError("되돌릴 기록을 찾지 못했습니다")
    root = _root(org)
    rows = db.query("SELECT id FROM auto_tidy WHERE root = ? AND how = ? AND at = ? AND state = 'moved' ORDER BY id DESC",
                    (str(root), how, at))
    if not rows:
        raise TidyError("이미 되돌렸거나 되돌릴 파일이 없습니다")
    done, why = 0, ""
    for r in rows:
        try:
            auto.undo(r["id"])
            done += 1
        except (TidyError, fileorg.OrgError) as e:
            why = why or str(e)
    return {"restored": done, "skipped": len(rows) - done, "why": why}


def _undo_attach(db, org, rid):
    """첨부 자동 분류 되돌리기: 업무 폴더로 옮긴 첨부를 받은 자리(쿨메신저 받은 폴더)로 돌려 놓음.
    기록은 지우지 않고 '되돌림' 으로 남겨 자동 분류가 같은 파일을 다시 옮기지 않게 함 (같은 자리·크기·시각)."""
    r = db.one("SELECT * FROM attach_files WHERE id = ?", (rid,))
    if not r or not r["src"] or r["how"] in ATTACH_SKIP:
        raise TidyError("이미 되돌렸거나 되돌릴 첨부 기록이 없습니다")
    st = _place(r["src"], r["path"], need_dir=True)
    if st != "ok":
        raise TidyError(WHY[st])
    with org.lock:
        if org.running or (org.busy and org.busy()):
            raise TidyError("파일 정리·색인·문서 만들기가 진행 중입니다. 끝난 뒤 다시 누르세요")
        org.running = True
    try:
        root = _root(org)
        real = root.resolve()
        a, b = attachfile._rel_in(real, r["path"]), attachfile._rel_in(real, r["src"])
        try:
            shutil.move(str(r["path"]), str(r["src"]))   # 다른 드라이브면 복사 뒤 지움 (시각은 그대로)
        except PermissionError as e:
            raise TidyError("파일이 열려 있습니다. 닫은 뒤 다시 누르세요") from e
        except OSError as e:
            raise TidyError(f"되돌리지 못했습니다 ({e.strerror or type(e).__name__})") from e
        db.execute("UPDATE attach_files SET path = ?, category = '', how = ?, at = ? WHERE id = ?",
                   (r["src"], UNDONE, datetime.now().strftime("%Y-%m-%d %H:%M"), rid))
        if a and b:   # 업무 폴더 안에서 옮긴 것(에듀파인 받은 공문 등): 색인·태그도 제자리로
            org._moved(root, [(a, b)])
    finally:
        with org.lock:
            org.running = False
    db.log("첨부 자동 분류 되돌리기: 1개 받은 자리로")
    return {"restored": 1, "skipped": 0, "why": ""}
