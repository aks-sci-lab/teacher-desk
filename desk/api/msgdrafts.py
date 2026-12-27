"""서버 API: 쓰던 쪽지 저장·되살리기 (desk/msgdrafts.py). 글 내용은 사용 기록에 남기지 않음."""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)


@api("GET", "/api/messenger/drafts", quiet=True)
def messenger_drafts(app, q, body):
    from .. import msgdrafts
    from .messenger import _outbox
    return {"drafts": msgdrafts.load(app.db, _outbox(app))}


@api("POST", "/api/messenger/drafts", quiet=True)
def messenger_drafts_save(app, q, body):
    """{key, draft, waiting}: 둘 다 비었으면 저장해 둔 것을 지움."""
    from .. import msgdrafts
    waiting = body.get("waiting") or []
    need(isinstance(waiting, list) and len(waiting) <= 30, "남긴 쪽지가 잘못되었습니다")
    try:
        msgdrafts.save(app.db, body.get("key"), body.get("draft"), waiting)
    except ValueError as e:
        raise ApiError(400, str(e)) from e
    return {"ok": True}
