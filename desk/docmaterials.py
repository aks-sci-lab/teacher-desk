"""문서 쓰기·빈칸 채우기에 같이 줄 참고 자료 고르기 (고4, 선생님 2026-12-22 '문서 만들기 창 하나로' 첫 단계).

예전에는 업무 폴더에서 이름이 비슷한 파일 셋을 그대로 붙여, 채우려는 양식 자신과 그 사본이 자료로 들어갔음.
차례: ① 선생님이 채팅창에 붙인 파일(화면이 글을 보냄) ② 쪽지·공문에서 열었으면 그 쪽지·공문의 붙임
③ 업무 폴더에서 비슷한 것(같은 문서면 최신 먼저 — folderdoc.search 가 desk/newest.py 로, 오래된 문서는 빠짐).
열린 문서 자신·그 사본·글이 똑같은 빈 서식은 뺌. 찾기는 업무 폴더 색인만 봄(파일을 새로 열지 않음).
"""

import re
from pathlib import Path, PurePosixPath

from . import ai, chatattach, filegroup, folderdoc, studentdoc

LIMIT = 3
MIN_SCORE = 0.5           # 남은 것 가운데 맨 위 점수의 절반은 넘어야 (sidechat.FOLDER_MIN 과 같음)
FLOOR = 0.25              # 찾은 것이 양식 자신뿐이면(점수 1) 나머지가 이보다 낮을 때 안 씀
CHARS_LOCAL = 3000        # 이 PC 의 LM Studio
CHARS_CLI = 9000          # 외부 AI: 표가 든 집계 파일이 잘리지 않게
SAME_LINES = 0.95         # 줄의 95% 가 열린 문서에도 있으면 같은 서식의 빈 사본
_MADE = re.compile(r"(?:_(?:채움|고침)(?:_[\d-]+)?|_\d{8}-\d{4,6}|\s*\(복사본\))+$")


def budget(config):
    return CHARS_LOCAL if ai.work_provider(config) == "local" else CHARS_CLI


def _norm(text):
    return re.sub(r"[^0-9a-z가-힣]", "", str(text or "").lower())


def doc_key(name):
    """'회의록_채움_20261222-1030.hwp'·'회의록 (2).hwpx' → 같은 열쇠 (학년도·학기는 남아 작년 문서와는 다름)."""
    p = PurePosixPath(str(name or "").replace("\\", "/"))
    stem = _MADE.sub("", p.stem if p.suffix.lower() in folderdoc.SUPPORTED else p.name)
    return PurePosixPath(filegroup.version_key(f"{stem}.x")).stem


def same_form(text, doc_text):
    """열린 문서와 글이 거의 똑같은지 (이름만 다른 빈 서식)."""
    whole = _norm(doc_text)
    lines = [n for n in (_norm(x) for x in str(text or "").splitlines()) if len(n) >= 4]
    if len(whole) < 40 or not lines:
        return False
    return sum(1 for n in lines if n in whole) / len(lines) >= SAME_LINES


def item_paths(db, folder, item_id):
    """그 쪽지·공문의 붙임 가운데 업무 폴더 색인에 있는 것 (자료 정리가 옮긴 기록 → 없으면 붙임 이름으로)."""
    from . import attachfile, coolmsg
    if not item_id or not folder:
        return []
    it = db.one("SELECT body, file_path FROM items WHERE id = ?", (int(item_id),))
    if not it:
        return []
    attachfile.ensure_schema(db)
    root = Path(folder).resolve()
    rels, names = [], list(coolmsg.files_in_text(it["body"]))
    for r in attachfile.for_item(db, int(item_id)):
        try:
            rels.append(Path(r["path"]).resolve().relative_to(root).as_posix())
        except (ValueError, OSError):
            names.append(r["name"])
    out = [r["path"] for x in rels for r in db.query("SELECT path FROM folder_files WHERE path = ?", (x,))]
    for n in names:
        r = db.one("SELECT path FROM folder_files WHERE path = ? OR substr(path, -length(?)) = ? ORDER BY mtime DESC LIMIT 1",
                   (n, "/" + n, "/" + n))
        if r:
            out.append(r["path"])
    return list(dict.fromkeys(out))


def pick(db, config, task, doc="", doc_text="", item_id=None, limit=LIMIT, left=None):
    """참고할 파일 경로들. 색인이 없거나 업무 폴더 쓰기를 껐으면 []. left(목록)를 주면 학생 정보가 있어 뺀 파일을 담음."""
    from .config import folder_on
    folder = config.get("folderdoc_folder") or ""
    if not folder or not folder_on(config):
        return []
    folderdoc.ensure_schema(db)
    names = studentdoc.known_names(db, config)
    mine = doc_key(doc) if doc else ""
    own = item_paths(db, folder, item_id)
    found = {f["path"]: f["score"] for f in folderdoc.search(db, task, limit=limit + 6, one_copy=True) if f["score"] >= FLOOR}
    out, best = [], 0
    for p in dict.fromkeys([*own, *found]):
        r = db.one("SELECT text, error FROM folder_files WHERE path = ?", (p,))
        if not r or r["error"] or not (r["text"] or "").strip():
            continue
        if (mine and doc_key(p) == mine) or same_form(r["text"], doc_text):
            continue   # 열린 문서 자신·사본
        if p not in own:
            if studentdoc.has_students(p, r["text"], names):
                if left is not None:
                    left.append(p)
                continue   # 학생 개인 자료는 저절로 고르지 않음(쪽지에 붙어 온 것·선생님이 고른 것만)
            best = best or found[p]   # 양식 자신을 뺀 뒤의 맨 위 (양식 자신이 늘 1등이라 그것에 견주면 다 빠짐)
            if found[p] < best * MIN_SCORE:
                continue
        out.append(p)
        if len(out) >= max(limit, len(own)):
            break
    return out[:8]


def text(db, config, paths, task, attachments=()):
    """고른 자료 → AI 에게 줄 글 (관계있는 줄만, 표 칸 값도 같이. 이름은 가림)."""
    room = budget(config)
    names = [s["name"] for s in db.students()]
    att = chatattach.attach_context(attachments, task, room) if attachments else ""
    rest = max(1200, room - len(att)) if paths else 0
    files = folderdoc.compact_materials(db, paths, task, names, budget=rest, cap=rest, cells=True) if paths else ""
    return "\n\n".join(x for x in (ai.mask_names(att, names), files) if x)


def known(db, paths):
    """화면이 보낸 경로 가운데 색인에 있는 것만 (차례 그대로, 8개까지)."""
    folderdoc.ensure_schema(db)
    return [p for p in dict.fromkeys(paths) if db.one("SELECT 1 FROM folder_files WHERE path = ?", (p,))][:8]


def view(paths):
    """화면 칩 [{path, name}]"""
    return [{"path": p, "name": PurePosixPath(p.replace("\\", "/")).name} for p in paths]
