"""서버 API: 파일 올리는 곳에 업무 폴더 파일 추천 (선생님 2026-12-07 "업로드할 파일이 있으면 자동으로 파일 추천").

- /api/uploadpick/suggest?kind=&accept=&q= : 추천 파일 (desk/uploadsuggest.py, 색인만 읽음)
- /api/uploadpick/file?path=&kind= : 고른 업무 폴더 파일의 내용. 화면이 그 바이트로 File 을 만들어 원래 '파일 올리기' 칸에 넣음.
  색인에 있는 업무 폴더 파일만(filetags.file_path), 50MB 까지, 내려받기 꼴(attachment·nosniff)로만 보냄.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)

FILE_MAX = 50 * 1024 * 1024


@api("GET", "/api/uploadpick/suggest")
def get_uploadpick_suggest(app, q, body):
    from .. import uploadsuggest
    return uploadsuggest.suggest(app.db, app.config["folderdoc_folder"],
                                 kind=text_field(q.get("kind"), "종류", 30) or "",
                                 accept=text_field(q.get("accept"), "파일 종류", 200) or "",
                                 q=text_field(q.get("q"), "찾을 말", 100) or "")


@api("GET", "/api/uploadpick/file")
def get_uploadpick_file(app, q, body):
    from urllib.parse import quote

    from .. import fileopened, filetags
    rel = text_field(q.get("path"), "파일", 500, required=True)
    try:
        p = filetags.file_path(app.db, app.config["folderdoc_folder"], rel)
    except filetags.TagError as e:
        raise ApiError(400, str(e))
    need(p.stat().st_size <= FILE_MAX, "파일이 너무 큽니다 (50MB 초과)", 413)
    fileopened.record(app.db, rel, "upload")
    kind = text_field(q.get("kind"), "종류", 30) or ""
    if kind:   # 12-08 배우기: 이 올리는 곳에서 고른 파일은 다음 추천에서 앞으로 (이 PC 에만 기록)
        from .. import filefeedback, uploadsuggest
        filefeedback.record(app.db, rel, True, "upload", uploadsuggest.feedback_terms(kind), how="pick")
    return 200, p.read_bytes(), "application/octet-stream", {
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "attachment; filename*=UTF-8''" + quote(p.name)}
