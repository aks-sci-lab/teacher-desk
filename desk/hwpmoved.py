"""업무 폴더에서 옮기거나 이름을 바꾼 한글 문서를 판 기록이 따라가게 (2026-12-24 점검).

편집기는 문서 번호로 이어 저장하고, 어디에 쓸지는 판 기록(meta.json)의 자리를 봄. 열어 둔 채 업무 폴더 창·자동 정리가 파일을
옮기면 그 자리가 옛것이라, 저장할 때 옛 이름 파일이 새로 생기고 옮긴 파일엔 옛 글이 남았음.
"""

from pathlib import Path

from .fileorg import QUARANTINE_DIR


def follow(data_dir, folder, pairs):
    """pairs = [(옛 절대 경로, 새 절대 경로)]. 지워서 격리 폴더로 간 것은 따라가지 않음 — [되돌리기] 하면 옛 자리 그대로 맞음."""
    from .api import hwpedit as hwp
    vers = Path(data_dir) / "hwpedit_versions"
    if not folder or not vers.is_dir():
        return
    base, to = Path(folder).resolve(), {}
    for a, b in pairs:
        try:
            a, b = (Path(x).resolve().relative_to(base).as_posix() for x in (a, b))
        except ValueError:
            continue
        if hwp._ext_ok(b) and not b.startswith(QUARANTINE_DIR + "/"):
            to[a] = b
    if not to:
        return
    with hwp._SAVE_LOCK:   # 옮기는 순간의 자동 저장과 겹치지 않게
        for d in vers.iterdir():
            meta = hwp._read_meta(d) if d.is_dir() and hwp.DOC_ID.match(d.name) else None
            if meta and meta.get("where") == "folder" and meta.get("rel") in to:
                meta["rel"] = to[meta["rel"]]
                hwp._write_meta(d, meta)
