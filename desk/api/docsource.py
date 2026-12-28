"""서버 API: 업무 폴더에서 문서 만들기 (선생님 2026-12-08 '파일·폴더 둘 다').

- POST /api/docmake/folder {dir, task?}: 그 폴더에서(task 를 주면 그 일과 관련 있는 것부터) 읽을 파일·뺀 파일(학생 정보, 오래된 문서) — 만들기 전에 보여 주고 고르게.
- POST /api/docmake/source {path} 또는 {dir, files?}: 색인에 읽어 둔 글로 '자료' 를 만들어 줌 (desk/docsource.py).
  화면(web/js/docmake.js)이 이 자료로 새 한글 문서를 열고 AI 채팅창이 글을 써 넣음 — AI 로 보내는 건 /api/ai/chat(ai.ask 가림).
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)


def _out_dir(app):
    from pathlib import Path
    return Path(app.config.data_dir) / "documents"


@api("POST", "/api/docmake/folder")
def docmake_folder(app, q, body):
    from .. import docsource
    try:
        return docsource.folder_choices(app.db, app.config.get("folderdoc_folder") or "", text_field(body.get("dir"), "폴더", 500) or "", task=text_field(body.get("task"), "할 일", 2000) or "")
    except docsource.SourceError as e:
        raise ApiError(400, str(e)) from e


@api("POST", "/api/docmake/source")
def docmake_source(app, q, body):
    from .. import docsource
    from .aichat import path_list
    folder = app.config.get("folderdoc_folder") or ""
    try:
        if body.get("path"):
            return docsource.file_source(app.db, folder, text_field(body.get("path"), "파일", 500, required=True))
        return docsource.folder_source(app.db, folder, text_field(body.get("dir"), "폴더", 500) or "",
                                       files=path_list(body.get("files")))
    except docsource.SourceError as e:
        raise ApiError(400, str(e)) from e


def source_field(raw):
    """화면이 보낸 쪽지·공문·화면 글 {kind, title, from, body, id}. 없으면 None."""
    return {"kind": text_field(raw.get("kind"), "자료 종류", 20), "title": text_field(raw.get("title"), "자료 제목", 500),
            "from": text_field(raw.get("from"), "보낸 분", 100), "body": text_field(raw.get("body"), "자료 글", 20000),
            "id": raw.get("id") if type(raw.get("id")) is int else None} if isinstance(raw, dict) else None


@api("POST", "/api/docmake/write")
def docmake_write(app, q, body):
    """누르면 바로 쓰기 (고1·고2): {task, src?, files?, attachments?} → 학교 문서 모양 한글 파일 {file, title, text, refs, model} (desk/docdraft.py)."""
    from .. import docdraft, hwpown
    from .aichat import attachment_list, path_list
    src = source_field(body.get("src"))
    try:
        made = docdraft.write(app.db, app.config, _out_dir(app), text_field(body.get("task"), "무엇을 쓸지", 1000, required=True),
                              src=src, files=path_list(body.get("files")), attachments=attachment_list(body.get("attachments")),
                              request=text_field(body.get("request"), "부탁", 2000) or "", talk=text_field(body.get("talk"), "나눈 대화", 20000) or "",
                              talk_must=body.get("talk_must") is True)
    except docdraft.DraftError as e:
        raise ApiError(400, str(e)) from e
    if src and src["kind"] in ("쪽지", "공문"):
        try:
            hwpown.start_made(app, made["file"], src["id"])   # 다시 열어도 [↩ 쪽지로] (업무 잇기 가11)
        except (OSError, hwpown.folderdoc.FolderDocError):
            pass   # 판을 못 남겨도 쓴 문서는 그대로 엶
    return made
