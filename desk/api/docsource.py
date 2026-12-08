"""서버 API: 업무 폴더에서 문서 만들기 (선생님 2026-12-08 '파일·폴더 둘 다').

- POST /api/docmake/source {path} 또는 {dir}: 색인에 읽어 둔 글로 '자료' 를 만들어 줌 (desk/docsource.py).
  화면(web/js/docmake.js)이 이 자료로 새 한글 문서를 열고 AI 채팅창이 글을 써 넣음 — AI 로 보내는 건 /api/ai/chat(ai.ask 가림).
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)


@api("POST", "/api/docmake/source")
def docmake_source(app, q, body):
    from .. import docsource
    folder = app.config.get("folderdoc_folder") or ""
    try:
        if body.get("path"):
            return docsource.file_source(app.db, folder, text_field(body.get("path"), "파일", 500, required=True))
        return docsource.folder_source(app.db, folder, text_field(body.get("dir"), "폴더", 500) or "")
    except docsource.SourceError as e:
        raise ApiError(400, str(e)) from e
