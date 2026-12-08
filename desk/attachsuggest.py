"""쪽지 첨부를 어느 폴더에 둘지 추천 (0.6.181, 선생님 2026-12-07 "좀 더 간소화시켜").

F2 '정하는 법 하나' (선생님 12-08 "첨부파일을 저장할 때 저장할 폴더를 추천"): 추천은 이제 새 파일 자동 정리·
첨부 자동 분류와 같은 tidy.Decider.rank() 하나로 정함 — 같은 문서·같은 쪽지·공문의 첨부를 둔 폴더 → 비슷한 이름을 전에 둔 곳 →
같은 선생님 첨부를 둔 곳 → 쪽지 글 속 폴더 이름 → 낱말 규칙 → 최근 저장한 곳. AI 를 부르지 않아 바로 답함.
업무 폴더에 실제로 있는 폴더 경로로 추천(선생님이 만든 '2026 수행평가' 포함). 화면은 추천 2~3개를 칩으로 바로 보여 줌.
"""
import os
import time
from pathlib import Path

from . import fileorg

MAX_SUGGEST = 3      # 칩으로 바로 보여 줄 추천 수
MAX_RECENT = 4       # '최근 저장한 곳'
MAX_DIRS = 3000      # 폴더 고르기 창 목록
MAX_DEPTH = 5


def _year_rank(d, year):
    """올해 폴더 먼저, 해가 없는 폴더 다음, 다른 해는 뒤로."""
    for part in d.split("/"):
        y = fileorg.folder_year(part)
        if y is not None:
            return 0 if y == year else 2
    return 1


def all_dirs(root, year=None):
    """폴더 고르기 창의 '다른 폴더' 목록: 업무 폴더 안의 실제 폴더 (상대 경로, 이전 판·격리·오래된 문서 빼고)."""
    from .tidybase import _skip_dir
    base = Path(root)
    year = year or fileorg.school_year(time.time())
    out = []
    for dirpath, dirs, _ in os.walk(base):
        here = Path(dirpath).relative_to(base).parts
        keep = []
        for d in sorted(dirs):
            parts = here + (d,)
            if _skip_dir(d) or fileorg.old_place(parts, year) or len(parts) > MAX_DEPTH or (Path(dirpath) / d).is_symlink():
                continue
            keep.append(d)
            out.append("/".join(parts))
        dirs[:] = keep
        if len(out) >= MAX_DIRS:
            break
    return sorted(out[:MAX_DIRS], key=lambda d: (_year_rank(d, year), d))


def recent_dirs(db, root, dec, limit=MAX_RECENT):
    """최근에 쪽지 첨부를 둔 업무 폴더 자리 (지금 그 자리에 있는 파일로, 새 것부터, 겹치지 않게)."""
    from . import attachfile
    attachfile.ensure_schema(db)
    real = Path(root).resolve()
    out = []
    for r in db.query("SELECT path FROM attach_files WHERE path IS NOT NULL ORDER BY id DESC LIMIT 200"):
        try:
            rel = Path(r["path"]).resolve().relative_to(real).as_posix()
        except (ValueError, OSError):
            continue
        d = rel.rsplit("/", 1)[0] if "/" in rel else ""
        if d and d not in out and dec.is_place(d) and (real / d).is_dir():
            out.append(d)
        if len(out) >= limit:
            break
    return out


def suggest(db, config, org, name="", title="", body="", sender="", now=None, item_id=None, file_text=""):
    """{'best': {'dir','why'} | None, 'suggest': [{'dir','why'}], 'recent': [dir], 'dirs': [dir]}
    file_text = 그 파일 앞부분(한글 편집기 '업무 폴더로' 처럼 쪽지 없이 파일만 있을 때 닮은 폴더 찾기에). 업무 폴더가 없거나 꺼져 있으면 빈 추천."""
    from .tidydecide import Decider
    root = config["folderdoc_folder"]
    if not root or not Path(root).is_dir() or org is None:
        return {"best": None, "suggest": [], "recent": [], "dirs": []}
    now = now or time.time()
    dec = Decider(db, config, org, root)
    recent = recent_dirs(db, root, dec)
    ranked = dec.rank(name, item_id=item_id, sender=sender, text=f"{title} {body}".strip(), ts=now, limit=0, recent=recent,
                      file_text=file_text)
    got = ranked[:MAX_SUGGEST]
    like = next((c for c in ranked if c["how"] == "비슷한 파일"), None)
    if like and like not in got and len(got) == MAX_SUGGEST:   # 마지막 칩은 이 파일과 닮은 폴더 (쪽지 글 근거는 첨부 모두에 같아서)
        got = got[:-1] + [like]
    out = [{"dir": c["dir"], "why": c["why"]} for c in got]
    return {"best": out[0] if out else None, "suggest": out, "recent": recent,
            "dirs": [d for d in all_dirs(root, fileorg.school_year(now)) if dec.is_place(d)]}
