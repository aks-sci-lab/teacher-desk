"""서버 API: 파일 올리는 곳에 업무 폴더 파일 추천 (선생님 2026-12-07 "업로드할 파일이 있으면 자동으로 파일 추천").

- /api/uploadpick/suggest?kind=&accept=&q=&item=&year= : 추천 파일 (desk/uploadsuggest.py, 색인만 읽음).
  year(입학생 학년도, kind=cur-plan)는 어느 입학생 편제표 자리인지.
  item(쪽지 번호, kind=msg 답장 칸)이 있으면 그 쪽지의 관련 자료(desk/memorelated.py)를 memo 로 맨 위에.
- /api/uploadpick/file?path=&kind= : 고른 업무 폴더 파일의 내용. 화면이 그 바이트로 File 을 만들어 원래 '파일 올리기' 칸에 넣음.
  색인에 있는 업무 폴더 파일만(filetags.file_path), 50MB 까지, 내려받기 꼴(attachment·nosniff)로만 보냄.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)

FILE_MAX = 50 * 1024 * 1024


@api("GET", "/api/uploadpick/suggest")
def get_uploadpick_suggest(app, q, body):
    from .. import folderfresh, uploadsuggest
    kind = text_field(q.get("kind"), "종류", 30) or ""
    folderfresh.before_search(app.db, app.config, q.get("q") or "", () if q.get("q") else uploadsuggest.KINDS.get(kind, ((), 0))[0])
    memo = None
    item = text_field(q.get("item"), "쪽지", 20) or ""
    if kind == "msg" and item.isdigit():   # 12-08 답장 칸: 그 쪽지의 관련 자료를 맨 위에 (쪽지 창 '자료' 탭과 같은 목록)
        from .msgrelated import related_for
        try:
            memo = related_for(app, int(item))
        except ApiError:
            memo = None   # 없는 쪽지·쿨메신저 쪽지가 아니면 그냥 추천만
    year = text_field(q.get("year"), "학년도", 4) or ""
    return uploadsuggest.suggest(app.db, app.config["folderdoc_folder"], kind=kind,
                                 accept=text_field(q.get("accept"), "파일 종류", 200) or "",
                                 q=text_field(q.get("q"), "찾을 말", 100) or "", memo=memo,
                                 year=int(year) if re.fullmatch(r"20\d\d", year) else None)


@api("GET", "/api/uploadpick/file")
def get_uploadpick_file(app, q, body):
    from urllib.parse import quote

    from .. import cloudfs, fileopened, filetags
    rel = text_field(q.get("path"), "파일", 500, required=True)
    try:
        p = filetags.file_path(app.db, app.config["folderdoc_folder"], rel)
    except filetags.TagError as e:
        raise ApiError(400, str(e))
    need(p.stat().st_size <= FILE_MAX, "파일이 너무 큽니다 (50MB 초과)", 413)
    data = cloudfs.read_bytes(p)   # 먼저 읽고, 읽힌 파일만 '연 파일'·배우기에 적음
    fileopened.record(app.db, rel, "upload")
    kind = text_field(q.get("kind"), "종류", 30) or ""
    if kind:   # 12-08 배우기: 이 올리는 곳에서 고른 파일은 다음 추천에서 앞으로 (이 PC 에만 기록)
        from .. import filefeedback, uploadsuggest
        filefeedback.record(app.db, rel, True, "upload", uploadsuggest.feedback_terms(kind), how="pick")
    return 200, data, "application/octet-stream", {
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "attachment; filename*=UTF-8''" + quote(p.name)}
