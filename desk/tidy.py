"""정리 도우미·새 파일 자동 정리 (0.6.43).

선생님 2026-12-01 "파일 정리 기능을 좀 더 고도화, 태그 말고 다른 방법도" → 시안 중 '정리 도우미' 고름,
"새로 파일을 추가할 때 자동으로 정리", "하위 폴더 정리도 필요할 때는?" → "넣어서 폴더 기능이랑 같이 작업해".

- 같은 문서 여러 판: '회의록_최종', '회의록_최종2', '회의록(수정)', '회의록_2026-03-06' 처럼 이름 끝만 다른 파일을
  한 묶음으로. 가장 최근에 고친 판은 그대로, 옛 판은 같은 폴더 안 '이전 판' 폴더로 (지우지 않음).
  내용이 똑같은 파일(색인의 해시가 같음)도 함께.
- 받은 파일 출처로 분류: '받은 파일' 폴더·업무 폴더 맨 위에 있는 파일을 같은 쪽지·같은 공문 번호끼리 묶고,
  같은 출처(작년 같은 공문 포함) 파일이 이미 들어간 폴더를 먼저 제안.
- 이 폴더 정리: 탐색기에서 고른 폴더 하나만 (여러 판 정리 + 분류 폴더가 아니면 들어갈 곳 제안).
- 새 파일 자동 정리: 업무 폴더 맨 위(+ 선생님이 고른 하위 폴더)에 새로 생긴 파일을 1분 안에 학년도/분류 폴더로.
  이미 있던 파일은 건드리지 않음 (켠 뒤 생긴 파일만). 한 파일씩 [되돌리기]·[다른 폴더로].
- 들어갈 곳 정하는 순서 (`decide`): ① 같은 문서의 다른 판이 있는 분류 폴더 ② 출처(쪽지·공문 번호)
  ③ 폴더 목록 낱말 ④ AI 에 파일 이름(+ 요약 한 줄)만 한 번 ⑤ 모르면 '받은 파일'.
- 모두 파일 이름·크기·시각과 이미 만든 색인(내용·해시)만 씀 — 드라이브 파일을 새로 열지 않음.
  옮기기는 fileorg.Organizer 와 같은 길(미리보기 → 옮기기 → 되돌리기 기록). 자동 정리만 바로 옮김.

(F2 준비 12-08) 파일을 나눔 — 하는 일은 그대로, 밖에서는 예전처럼 `tidy.X` 로 씀:
tidybase(상수·이름·훑기) · tidyquar(격리·같은 파일) · tidydecide(들어갈 곳 정하기) ·
tidyauto + tidyops(새 파일 자동 정리). 이 파일엔 여러 판 찾기·미리보기·첫 화면 숫자만.
"""

import re
import time
import uuid
from pathlib import Path

from . import fileorg
from .tidybase import (
    AUTO_BATCH, AUTO_KEEP_DAYS, AUTO_META_DIRS, AUTO_META_SINCE, AUTO_SCAN, AUTO_SETTLE, IMAGE_EXT, INBOX_DIR,
    MAX_LIST, PREV_DIR, QUARANTINE_DIR, QUAR_LIST_MAX, SCHEMA, SIM_CHARS, SIM_PICK, SKIP_EXT, SUMMARY_TTL,
    TRASH_DIR, TidyError, _DAY, _HEAD, _STRONG, _TAIL, _clean_name, _dir, _free, _grams, _index, _name, _root,
    _skip_dir, _skip_file, _split, _summary_cache, base_name, ensure_schema, has_mark, index_key_for, listing,
    similarity,
)  # noqa: F401
from .tidyquar import (
    DUP_MAX_BYTES, DUP_MAX_HASH, DUP_MAX_TOTAL, _OFFLINE, _guess_original, _is_link, _original, _prune, _sha,
    find_duplicates, quarantine_items, quarantine_path,
)  # noqa: F401
from .tidydecide import (
    Decider, _BUNDLE_PREFIX, _allowed_dst, _title_key, doc_bundle_name, inbox_files, source_entries, source_moves,
)  # noqa: F401
from .tidyauto import AutoTidy  # noqa: F401
from .tidyops import TidyFileOps  # noqa: F401


# ---------------- 같은 문서 여러 판 ----------------
def find_versions(db, root, sub="", files=None):
    """[{kind: 'versions'|'same', title, dir, sim, selected, why, files:[{path, name, size, mtime, keep}]}]."""
    files = files if files is not None else listing(root, sub)
    by_key = {}
    for rel, size, mtime in files:
        stem, ext = _split(rel)
        b = base_name(stem)
        if b and ext.lower() not in IMAGE_EXT:
            by_key.setdefault((_dir(rel), b, ext), []).append((rel, size, mtime))
    groups = [v for v in by_key.values() if len(v) >= 2]
    used = {rel for g in groups for rel, _, _ in g}
    index = _index(db, root, files)
    out = []
    for g in groups:
        g.sort(key=lambda x: -x[2])
        keep = g[0][0]
        sims = [similarity(index.get(keep, (None, ""))[1], index.get(rel, (None, ""))[1]) for rel, _, _ in g[1:]]
        if len(g) >= 3:   # 셋 이상이면 내용이 아주 다른 파일은 묶음에서 뺌 (이름만 같은 다른 문서)
            pairs = [(x, s) for x, s in zip(g[1:], sims) if s is None or s >= 0.5]
            if len(pairs) < len(g) - 1:
                g = [g[0]] + [x for x, _ in pairs]
                sims = [s for _, s in pairs]
                if len(g) < 2:
                    continue
        same_hash = all(index.get(rel, (None,))[0] and index.get(rel)[0] == index.get(keep, (None,))[0] for rel, _, _ in g[1:])
        known = [s for s in sims if s is not None]
        sim = 1.0 if same_hash else (min(known) if len(known) == len(sims) else None)
        strong = any(has_mark(_split(rel)[0]) for rel, _, _ in g)
        if sim is None:
            selected, why = strong, "내용은 아직 읽지 않아 이름으로만 묶음"
        elif sim >= SIM_PICK:
            selected, why = True, ""
        else:
            selected, why = False, "내용이 꽤 달라 다른 문서일 수 있어 기본으로 고르지 않음"
        out.append({"kind": "versions", "title": _split(g[0][0])[0], "dir": _dir(keep), "sim": sim,
                    "selected": selected, "why": why,
                    "files": [{"path": rel, "name": _name(rel), "size": s, "mtime": m, "keep": rel == keep} for rel, s, m in g]})
    # 내용이 똑같은 파일 (이름이 달라도, 다른 폴더여도) — 색인의 해시로
    stat = {rel: (s, m) for rel, s, m in files}
    by_hash = {}
    for rel, (h, _) in index.items():
        if h and rel in stat and rel not in used and stat[rel][0] > 0:
            by_hash.setdefault(h, []).append(rel)
    for rels in by_hash.values():
        if len(rels) < 2:
            continue
        # 남길 것: '받은 파일'·맨 위가 아닌 분류된 곳에 있는 것 먼저, 그다음 최근에 고친 것
        # (1)·사본 같은 판 표시가 붙은 이름은 뒤로(원래 이름을 남김)
        rels.sort(key=lambda r: (INBOX_DIR in r.split("/")[:-1] or "/" not in r, base_name(_split(r)[0]) != re.sub(r"\s+", "", _split(r)[0]).lower(), -stat[r][1]))
        keep = rels[0]
        out.append({"kind": "same", "title": _split(keep)[0], "dir": _dir(keep), "sim": 1.0, "selected": True, "why": "",
                    "files": [{"path": r, "name": _name(r), "size": stat[r][0], "mtime": stat[r][1], "keep": r == keep}
                              for r in rels]})
    out.sort(key=lambda g: (not g["selected"], -max(f["mtime"] for f in g["files"])))
    return out


def version_moves(root, groups, picks=None):
    """고른 묶음의 옛 판을 같은 폴더 '이전 판' 으로. picks = {묶음 번호: 남길 경로 또는 None(빼기)}."""
    moves, taken = [], set()
    for i, g in enumerate(groups):
        if picks is not None:
            if str(i) not in picks or not picks[str(i)]:
                continue
            keep = picks[str(i)]
            if keep not in {f["path"] for f in g["files"]}:
                raise TidyError("남길 판이 묶음에 없습니다. 다시 미리보기를 누르세요")
        else:
            if not g["selected"]:
                continue
            keep = next(f["path"] for f in g["files"] if f["keep"])
        for f in g["files"]:
            if f["path"] == keep:
                continue
            d = _dir(f["path"])
            dst = _free(root, (f"{d}/" if d else "") + f"{PREV_DIR}/{f['name']}", taken)
            moves.append({"src": f["path"], "dst": dst, "size": f["size"], "mtime": f["mtime"],
                          "renamed": _name(dst) != f["name"], "why": "같은 파일" if g["kind"] == "same" else "이전 판"})
    return moves


# ---------------- 미리보기 (fileorg.Organizer 의 미리보기 자리에 넣어 같은 [옮기기]·[되돌리기]) ----------------
def _plan(root, mode, moves, **extra):
    groups = {}
    for m in moves:
        g = _dir(m["dst"])
        groups[g] = groups.get(g, 0) + 1
    return {"id": uuid.uuid4().hex[:10], "folder": str(root), "mode": mode, "mode_name": fileorg.MODES[mode],
            "recursive": True, "moves": moves, "kept": 0, "limit": False, "max": fileorg.MAX_MOVES,
            "groups": sorted(groups.items(), key=lambda x: -x[1]), "created": time.time(),
            "recent": 0, "unsure": 0, "ai_calls": 0, "ttl": fileorg.PLAN_TTL, **extra}


def _set_plan(org, plan):
    with org.lock:
        if org.running or org.ai_job["running"]:
            raise TidyError("파일 정리가 진행 중입니다. 끝난 뒤 다시 하세요")
        org.plan = plan
    return plan


def preview_versions(db, org):
    root = _root(org)
    groups = find_versions(db, root)
    return _set_plan(org, _plan(root, "versions", version_moves(root, groups), vgroups=groups))


def preview_source(db, org, ask=None):
    root = _root(org)
    dec = Decider(db, org.config, org, root)
    entries = source_entries(dec, ask=ask)
    return _set_plan(org, _plan(root, "source", source_moves(dec, entries), entries=entries,
                                options=dec.options()))


def preview_folder(db, org, sub, ask=None):
    """탐색기에서 고른 폴더 하나: 그 안의 여러 판 + (분류 폴더가 아니면) 들어갈 곳."""
    root = _root(org)
    sub = (sub or "").strip("/")
    if (not sub or ".." in sub.split("/") or not (root / sub).is_dir()
            or not fileorg._inside(root.resolve(), root / sub)):
        raise TidyError("정리할 폴더를 찾을 수 없습니다")
    if fileorg.old_place(sub.split("/")):
        raise TidyError("오래된 문서 폴더는 정리하지 않습니다")
    files = listing(root)
    inside = [f for f in files if f[0].startswith(sub + "/")]
    groups = find_versions(db, root, files=inside)
    moves = version_moves(root, groups)
    moving = {m["src"] for m in moves}
    dec = Decider(db, org.config, org, root, files=files)
    entries = []
    if not dec.category_of(sub) or dec.category_of(sub) == INBOX_DIR:
        direct = [rel for rel, _, _ in inside if _dir(rel) == sub and rel not in moving]
        got = dec.decide(direct, ask=ask, max_calls=2)
        stat = {rel: (s, m) for rel, s, m in inside}
        for rel in direct:
            tgt, how = got.get(rel, (None, "모름"))
            if tgt and tgt != sub:
                entries.append({"path": rel, "name": _name(rel), "size": stat[rel][0], "mtime": stat[rel][1],
                                "target": tgt, "how": how})
        moves += source_moves(dec, entries)
    return _set_plan(org, _plan(root, "folder", moves, vgroups=groups, entries=entries, sub=sub,
                                options=dec.options()))


def apply(db, org, plan_id, picks=None):
    """미리보기에서 선생님이 고친 대로(picks) 옮길 목록을 다시 만들고 fileorg 와 같은 [옮기기]."""
    with org.lock:
        plan = org.plan
        if not plan or plan.get("id") != plan_id:
            raise TidyError("미리보기가 바뀌었거나 없습니다. [미리보기]를 다시 누르세요")
        if picks is not None:
            root = Path(plan["folder"])
            if plan["mode"] == "versions":
                plan["moves"] = version_moves(root, plan["vgroups"], picks)
            elif plan["mode"] == "source":
                dec = Decider(db, org.config, org, root, files=[])
                plan["moves"] = source_moves(dec, plan["entries"], picks)
    return org.apply(plan_id)


# ---------------- 정리 도우미 첫 화면 숫자 ----------------


def kept_paths(db, root):
    """선생님이 [되돌리기]로 제자리에 둔 파일 (금요일 AI 정리 미리보기에서도 빼서 다시 옮기자고 하지 않게)."""
    try:
        ensure_schema(db)
        rows = db.query("SELECT dst FROM auto_tidy WHERE root = ? AND state = 'kept' AND how = '되돌림'", (str(root),))
    except Exception:
        return set()
    return {r["dst"] for r in rows}


def summary(db, org, fresh=False):
    """{versions, versions_old, same, inbox, last_year} — 폴더 이름·크기·시각과 색인만 (AI 없음)."""
    folder = org.config["folderdoc_folder"]
    if not folder:
        return None
    hit = _summary_cache.get(folder)
    if hit and not fresh and time.time() - hit[0] < SUMMARY_TTL:
        return hit[1]
    try:
        root = _root(org)
    except fileorg.OrgError:
        return None
    files = listing(root)
    groups = find_versions(db, root, files=files)
    year = fileorg.school_year(time.time())
    out = {"versions": sum(1 for g in groups if g["kind"] == "versions"),
           "same": sum(1 for g in groups if g["kind"] == "same"),
           "old_files": sum(len(g["files"]) - 1 for g in groups if g["selected"]),
           "inbox": len(inbox_files(root, files)),
           "files": len(files),
           "last_year": sum(1 for rel, _, _ in files if rel.startswith(f"{year - 1}학년도/"))}
    _summary_cache[folder] = (time.time(), out)
    return out


# ---------------- 새 파일 자동 정리 ----------------
