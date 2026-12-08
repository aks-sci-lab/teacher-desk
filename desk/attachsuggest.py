"""쪽지 첨부를 어느 폴더에 둘지 추천 (0.6.181, 선생님 2026-12-07 "좀 더 간소화시켜").

끌어 놓기로만 되던 '첨부 → 업무 폴더 저장' 을 단추 한 번으로 바꾸려고, 쪽지 글·파일 이름·지난 저장 자리를 보고
가장 그럴듯한 폴더 하나(와 그 까닭)를 고릅니다. AI 를 부르지 않아 바로 답합니다(규칙만).

점수를 주는 까닭 네 가지:
- 쪽지 글이나 제목에 폴더 이름이 그대로 나옴 ("학년부로 제출해 주세요" → 2026학년도/학년부)
- 설정 '파일 자동 정리' 의 낱말 규칙에 맞음 (파일 이름·쪽지 제목·요약)
- 같은 선생님이 보낸 첨부를 지난번에 둔 폴더
- 최근에 첨부를 저장한 폴더
같은 점수면 올해 학년도 폴더를 먼저 올립니다.
"""
import re
import time
from pathlib import Path

from . import fileorg

MAX_SUGGEST = 3      # 팝업 맨 위에 보여 줄 추천 수
MAX_RECENT = 4       # '최근 저장한 곳'
_YEAR_ONLY = re.compile(r"\s*20\d\d\s*(학년도|년)?\s*")   # '2026' · '2026학년도' 처럼 해만 있는 폴더 이름


def _place_ok(d, year=None):
    """추천·목록에 올려도 되는 폴더 (12-08 학교 PC "너무 이질적인데"): 오래된 문서('오래된 문서' 폴더·올해-2 이하 학년도),
    이전 판·격리·정리 도구 폴더는 빼기 (오래된 문서는 추천·참고에서 빼기로 한 12-07 원칙)."""
    from .tidy import _skip_dir
    parts = [x for x in (d or "").split("/") if x]
    return bool(parts) and not fileorg.old_place(parts, year) and not any(_skip_dir(x) for x in parts)


def _dirs_in_use(db):
    """색인에 있는 파일 경로로 만든 폴더 목록 (업무 폴더 기준 상대 경로, 맨 위 '' 는 뺌)."""
    from . import filetags
    filetags.ensure_schema(db)
    out = {}
    year = fileorg.school_year(time.time())
    for r in db.query("SELECT path FROM folder_files"):
        parts = Path(r["path"]).parts[:-1]
        acc = []
        for x in parts:
            acc.append(x)
            d = "/".join(acc)
            if d not in out and not _place_ok(d, year):
                break   # 오래된 문서 등은 그 아래도 모두 뺌
            out[d] = out.get(d, 0) + 1
    return out


def _recent_dirs(db, limit=MAX_RECENT):
    """최근에 쪽지 첨부를 저장한 업무 폴더 자리 (새 것부터, 겹치지 않게)."""
    from . import attachfile
    attachfile.ensure_schema(db)
    out = []
    for r in db.query("SELECT category FROM attach_files WHERE category <> '' ORDER BY id DESC LIMIT 200"):
        d = (r["category"] or "").replace("\\", "/").strip("/")
        if d and d not in out and _place_ok(d):
            out.append(d)
        if len(out) >= limit:
            break
    return out


def _sender_dirs(db, sender, limit=2):
    """같은 선생님이 보낸 쪽지의 첨부를 전에 둔 폴더."""
    if not sender:
        return []
    from . import attachfile
    attachfile.ensure_schema(db)
    rows = db.query(
        "SELECT a.category AS c FROM attach_files a JOIN items i ON i.id = a.item_id "
        "WHERE a.category <> '' AND i.body LIKE ? ORDER BY a.id DESC LIMIT 60", (f"%(보낸 사람: {sender})%",))
    out = []
    for r in rows:
        d = (r["c"] or "").replace("\\", "/").strip("/")
        if d and d not in out and _place_ok(d):
            out.append(d)
        if len(out) >= limit:
            break
    return out


def _leaf(d):
    return d.rsplit("/", 1)[-1] if d else ""


def _this_year(db=None, now=None):
    import time
    return f"{fileorg.school_year(now or time.time())}학년도"


def suggest(db, config, org, name="", title="", body="", sender="", now=None):
    """{'best': {'dir','why'} | None, 'suggest': [{'dir','why'}], 'recent': [dir], 'dirs': [dir]}"""
    dirs = _dirs_in_use(db)
    year = _this_year(now=now)
    text = fileorg._norm(f"{title} {body} {name}")
    scores = {}      # dir → (점수, 까닭)

    def add(d, score, why):
        d = (d or "").replace("\\", "/").strip("/")
        if not d:
            return
        old = scores.get(d)
        if not old or score > old[0]:
            scores[d] = (score, why)

    # ① 쪽지 글·제목에 폴더 이름이 그대로 (가장 믿을 만함)
    for d in dirs:
        leaf = _leaf(d)
        if len(leaf) >= 2 and not _YEAR_ONLY.fullmatch(leaf) and fileorg._norm(leaf) in text:
            add(d, 100 + (10 if d.startswith(year) else 0), f"쪽지에 '{leaf}'")

    # ② 설정의 낱말 규칙 (파일 자동 정리와 같은 규칙)
    try:
        folders = fileorg.parse_rules(org.ai_settings()["folders"]) if org else []
    except Exception:       # 규칙이 잘못되어 있으면 이 까닭만 건너뜀
        folders = []
    hit = fileorg.match_folder(name, folders) or fileorg.match_folder(f"{title} {body}", folders)
    if hit:
        for d in dirs:
            if _leaf(d) == hit:
                add(d, 80 + (10 if d.startswith(year) else 0), f"'{hit}' 낱말 규칙")

    # ③ 같은 선생님 첨부를 지난번에 둔 곳
    for i, d in enumerate(_sender_dirs(db, sender)):
        add(d, 60 - i, f"{sender} 선생님 첨부를 지난번에 둔 곳" if sender else "지난번에 둔 곳")

    # ④ 최근 저장한 곳
    recent = _recent_dirs(db)
    for i, d in enumerate(recent):
        add(d, 40 - i, "최근 저장한 곳")

    ranked = sorted(scores.items(), key=lambda kv: (-kv[1][0], kv[0]))
    out = [{"dir": d, "why": why} for d, (_, why) in ranked][:MAX_SUGGEST]
    return {"best": out[0] if out else None, "suggest": out, "recent": recent,
            "dirs": sorted(dirs, key=lambda d: (not d.startswith(year), d))}
