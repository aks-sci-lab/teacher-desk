"""추천 파일 목록 정리: 같은 파일은 한 줄로, 같은 문서의 여러 판은 하나로 접기 (선생님 2026-12-08 "쿨메신저 답장 관련 파일
보내는게 많이 미흡" — 같은 시수표가 쿨메신저 받은 폴더와 정리된 폴더에 겹쳐 나오고, 0202·0204(배부)·3차 수정·최종이 줄마다 나옴).

- 같은 파일: 색인의 지문(folder_files.hash)이 같으면 한 줄. 쿨메신저 받은 폴더보다 정리된 폴더 쪽을 보여 줌.
- 여러 판: 이름에서 판 표시(괄호 안 글·최종·수정·배부·N차·날짜 숫자)를 떼고 학년도·학기·확장자가 같으면 같은 문서.
  (이름에 해가 없어도 파일 학년도가 다르면 다른 문서.) 대표는 전에 골랐던 판(learned), 그다음
  가장 최근에 고친 것(선생님 12-22 "가장 최신을 우선"), 고친 날이 같을 때만 '최종'이 든 것(desk/newest.py). 나머지는 대표의 others 에 (화면은 '다른 판 N개 ▸' 로 접음).
- 목록 순서는 들어온 순서(점수 순)를 그대로 지키고, 묶음 자리는 그 묶음에서 가장 앞에 있던 줄 자리.
파일을 새로 열지 않고 색인만 읽음.
"""

import re
from pathlib import PurePosixPath

from . import newest

KEEP = re.compile(r"20\d\d\s*학년도|20\d\d|\d\s*학기|\d\s*학년")
BRACKETS = re.compile(r"[\(\[\{（【][^\)\]\}）】]*[\)\]\}）】]")
MARKS = re.compile(r"최종본?|수정본?|배부용?|확정본?|초안|사본|복사본|고침|\d+\s*차|v\d+(?:\.\d+)*|ver\.?\s*\d*", re.I)
NOISE = re.compile(r"[^0-9a-z가-힣]")   # 자리표(사용자 영역 글자)도 여기 전에 되돌림
INBOX = ("받은파일", "쿨메신저", "다운로드")


def version_key(path):
    """'2026학년도 교과 및 창체 시수표-0204(배부).xlsx' → '2026학년도교과및창체시수표.xlsx' (판 표시를 뗀 이름)."""
    p = PurePosixPath(str(path).replace("\\", "/"))
    stem = BRACKETS.sub(" ", p.stem.lower())
    keep = []
    stem = KEEP.sub(lambda m: keep.append(m.group(0).replace(" ", "")) or chr(0xE000 + len(keep) - 1), stem)
    stem = MARKS.sub(" ", stem)
    stem = re.sub(r"\d+", " ", stem)                      # 날짜·판 번호 숫자 (학년도·학기는 위에서 지켜 둠)
    stem = re.sub("[\ue000-\ue0ff]", lambda m: keep[ord(m.group(0)) - 0xE000], stem)
    return NOISE.sub("", stem) + p.suffix.lower()


def in_inbox(path):
    """쿨메신저 받은 파일 폴더·다운로드처럼 아직 정리 안 된 자리인지 (폴더 이름으로만 봄)."""
    parts = PurePosixPath(str(path).replace("\\", "/")).parts[:-1]
    return any(any(w in x.replace(" ", "") for w in INBOX) for x in parts)


def hashes(db, paths):
    out = {}
    paths = list(dict.fromkeys(paths))
    for i in range(0, len(paths), 200):
        part = paths[i:i + 200]
        for r in db.query(f"SELECT path, hash FROM folder_files WHERE path IN ({','.join('?' * len(part))})", part):
            if r["hash"]:
                out[r["path"]] = r["hash"]
    return out


def drop_same(db, files, shown):
    """files 에서 shown(맨 위에 이미 보인 파일과 그 다른 판)과 같은 파일·같은 문서를 뺌 (지문 또는 학년도+판 열쇠)."""
    if not shown:
        return files
    all_shown = [x for f in shown for x in (f, *(f.get("others") or []))]
    hs = hashes(db, [f["path"] for f in files] + [f["path"] for f in all_shown]) if db is not None else {}
    paths = {f["path"] for f in all_shown}
    hset = {hs[p] for p in paths if p in hs}
    keys = {(f.get("year"), version_key(f["path"])) for f in all_shown}
    return [f for f in files if f["path"] not in paths and hs.get(f["path"]) not in hset
            and (f.get("year"), version_key(f["path"])) not in keys]


def collapse(db, files):
    """files: [{path, name, mtime?, ...}] 점수 순 → 겹침을 한 줄로, 여러 판은 대표 하나(+others). 새 목록을 돌려줌."""
    if not files:
        return []
    hs = hashes(db, [f["path"] for f in files]) if db is not None else {}
    # ① 같은 지문: 처음 나온 자리에 두되 정리된 폴더 쪽 파일로
    same, order = {}, []
    for f in files:
        h = hs.get(f["path"])
        key = ("h", h) if h else ("p", f["path"])
        if key not in same:
            same[key] = f
            order.append(key)
        elif in_inbox(same[key]["path"]) and not in_inbox(f["path"]):
            same[key] = f
    uniq = [same[k] for k in order]
    # ② 여러 판: 같은 판 열쇠끼리 묶고 대표를 고름
    groups, gorder = {}, []
    for f in uniq:
        k = (f.get("year"), version_key(f["path"]))   # 이름이 같아도 학년도가 다르면 다른 문서
        if k not in groups:
            groups[k] = []
            gorder.append(k)
        groups[k].append(f)
    out = []
    for k in gorder:
        g = groups[k]
        best = max(g, key=lambda f: (not f.get("empty"), bool(f.get("learned")), newest.key(f["path"], f.get("year"), f.get("mtime"))[:4],
                                        not in_inbox(f["path"]), f.get("mtime") or 0, f["name"]))
        rest = [f for f in g if f is not best]
        rep = dict(best)
        rep.pop("learned", None)
        rep["others"] = [{x: f.get(x) for x in ("path", "name", "dir", "mtime", "year", "ext") if x in f} for f in rest]
        out.append(rep)
    return out
