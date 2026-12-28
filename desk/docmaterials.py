"""문서 쓰기·빈칸 채우기에 같이 줄 참고 자료 고르기 (고4, 선생님 2026-12-22 '문서 만들기 창 하나로' 첫 단계).

예전에는 업무 폴더에서 이름이 비슷한 파일 셋을 그대로 붙여, 채우려는 양식 자신과 그 사본이 자료로 들어갔음.
차례: ① 선생님이 채팅창에 붙인 파일(화면이 글을 보냄) ② 쪽지·공문에서 열었으면 그 쪽지·공문의 붙임
③ 업무 폴더에서 정말 관계있는 것(docrelate.py: 확정본을 '안'보다, 올해 것을 먼저. 같은 문서면 최신 먼저 — desk/newest.py).
열린 문서 자신·그 사본·글이 똑같은 빈 서식은 뺌. 찾기는 업무 폴더 색인만 봄(파일을 새로 열지 않음).
"""

import re
from pathlib import Path, PurePosixPath

from . import ai, chatattach, docfit, docrelate, filegroup, folderdoc, studentdoc

LIMIT = 3
MIN_SCORE = 0.5           # 남은 것 가운데 맨 위 점수의 절반은 넘어야 (sidechat.FOLDER_MIN 과 같음)
FLOOR = 0.25              # 찾은 것이 양식 자신뿐이면(점수 1) 나머지가 이보다 낮을 때 안 씀
CHARS_LOCAL = 3000        # 이 PC 의 LM Studio
CHARS_CLI = 24000         # 외부 AI: 협의록·계획서 한두 개는 통째로 (9,000자일 때 뒤쪽 결정 사항이 빠졌음, 2026-12-24)
POOL = 40                 # 관계·판을 따지기 전 후보 수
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
    keys = docrelate.words(task)
    found = {f["path"]: f["score"] for f in folderdoc.search(db, task, limit=POOL, one_copy=True) if f["score"] >= FLOOR}
    mine_too, good, drafts = [], [], []
    for p in dict.fromkeys([*own, *found]):
        r = db.one("SELECT text, error, mtime, summary FROM folder_files WHERE path = ?", (p,))
        if not r or r["error"] or not (r["text"] or "").strip():
            continue
        if (mine and doc_key(p) == mine) or same_form(r["text"], doc_text):
            continue   # 열린 문서 자신·사본
        if p in own:
            mine_too.append(p)
            continue
        if not docrelate.related(p, r["text"], keys):
            continue   # 1등이라도 관계없으면 안 씀 — 없으면 없다고 하는 게 나음
        if studentdoc.has_students(p, r["text"], names):
            if left is not None:
                left.append(p)
            continue   # 학생 개인 자료는 저절로 고르지 않음(쪽지에 붙어 온 것·선생님이 고른 것만)
        year, want = docrelate.year_and_want(p, r, task)
        (drafts if docrelate.stage(p) == "안" else good).append((found[p] * docrelate.weight(p, year, want), r["mtime"] or 0, p))
    # 확정본이 있으면 '안' 은 뒤로 (점수가 높아도 자리가 남을 때만)
    good.sort(key=lambda x: (-x[0], -x[1]))
    drafts.sort(key=lambda x: (-x[0], -x[1]))
    best = max((x[0] for x in good + drafts), default=0)
    ranked = [p for w, _, p in good + drafts if w >= best * MIN_SCORE]
    return [*mine_too, *ranked[:max(0, limit - len(mine_too))]][:8]


def _head(i, r, sent, total, want=None):
    """자료마다 붙이는 머리: 언제 것인지·확정본인지·일부만 보이는지. want: 쓰는 문서의 학년도 — 그보다 앞의 자료는 짜임만 본뜨게."""
    from datetime import datetime

    from . import oldvalues
    bits = [f"{datetime.fromtimestamp(r['mtime']):%Y-%m-%d} 고친 파일"] if r["mtime"] else []
    year = oldvalues.year_of(r) if want else None
    if year and year < want:
        bits.append(f"{year}학년도 자료 — {want}학년도 것이 아니다. 항목·차례·말투만 본뜨고 날짜·숫자·이름·실적은 옮기지 않는다. {want}학년도 값을 다른 자료에서 못 찾으면 '(확인 필요)'")
    if docrelate.stage(r["path"]) == "안":
        bits.append("확정 전 '안' — 확정된 자료와 다르면 확정된 자료를 따른다")
    if sent < total:
        bits.append(f"원문 {total:,}자 가운데 관계있는 {sent:,}자만 보임. '{docfit.GAP}' 자리에 내용이 더 있으니 없다고 단정하지 않는다")
    return f"[자료 {i}] {PurePosixPath(r['path']).stem[:60]}" + (f" ({' · '.join(bits)})" if bits else "")


def text(db, config, paths, task, attachments=(), info=None, want=None):
    """고른 자료 → AI 에게 줄 글. 몫 안이면 통째로, 넘으면 관계있는 곳만(docfit). 이름은 가림.
    info(사전)를 주면 파일마다 {경로: (보낸 글자, 모두 글자)} 를 담음 — 화면이 잘렸다고 알릴 수 있게."""
    room = budget(config)
    names = [s["name"] for s in db.students()]
    att = chatattach.attach_context(attachments, task, room) if attachments else ""
    rows = [r for r in (db.one("SELECT path, text, mtime, summary FROM folder_files WHERE path = ?", (p,)) for p in paths) if r and (r["text"] or "").strip()]
    shares = chatattach._shares([len(r["text"]) for r in rows], max(1200, room - len(att)))
    out = []
    for i, (r, share) in enumerate(zip(rows, shares), 1):
        body, sent, total = docfit.fit(r["text"], task, share)
        if info is not None:
            info[r["path"]] = (sent, total)
        out.append(f"{_head(i, r, sent, total, want)}\n{body}")
    return "\n\n".join(ai.mask_names(x, names) for x in (att, *out) if x)


def known(db, paths):
    """화면이 보낸 경로 가운데 색인에 있는 것만 (차례 그대로, 8개까지)."""
    folderdoc.ensure_schema(db)
    return [p for p in dict.fromkeys(paths) if db.one("SELECT 1 FROM folder_files WHERE path = ?", (p,))][:8]


def view(paths, info=None):
    """화면 칩 [{path, name, sent?, total?}] — sent·total 은 일부만 보냈을 때만."""
    out = []
    for p in paths:
        sent, total = (info or {}).get(p, (0, 0))
        out.append({"path": p, "name": PurePosixPath(p.replace("\\", "/")).name, **({"sent": sent, "total": total} if sent < total else {})})
    return out
