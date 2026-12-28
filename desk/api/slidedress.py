"""서버 API: AI 가 슬라이드에 디자인 입히기 (PR 3, desk/slidedress.py). 개발 중 — 화면은 개발자 모드에서만.

모두 슬라이드 번호 id 를 함께 보냄.
- GET  /api/slide-dress?id=   : 진행 {ai, run, rev}. run.see 는 화면이 그려서 재야 할 장들
- POST /api/slide-dress       : {sizes: {장: {자리표: [너비, 높이]}}} 그 장들에 입히기 시작(뒤에서)
- POST /api/slide-dress/seen : {page, round, say: [문제], pic?: 찍은 장(base64)} 화면이 재 본 결과
- POST /api/slide-dress/stop : 남은 것 멈추기
- POST /api/slide-dress/clear : 알림 줄 지우기
"""
import base64
import binascii

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)
from .. import slidedress, slidestore
from .lessonslides import _run


def _id(v):
    v = int(v) if isinstance(v, str) and v.isdigit() else v
    need(isinstance(v, int) and not isinstance(v, bool), "슬라이드가 잘못되었습니다")
    return v


def _view(app, sid):
    row = _run(slidestore._row, app.db, sid)
    return {"ai": slidedress.who(app.config), "run": slidedress.dresser(app.db, app.config).status(sid), "rev": row["rev"]}


@api("GET", "/api/slide-dress")
def dress_get(app, q, body):
    sid = _id(q.get("id"))
    return _view(app, sid)


@api("POST", "/api/slide-dress")
def dress_start(app, q, body):
    sid = _id(body.get("id"))
    sizes = body.get("sizes")
    num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
    need(isinstance(sizes, dict) and all(isinstance(m, dict) and all(isinstance(v, list) and len(v) == 2 and all(map(num, v)) for v in m.values()) for m in sizes.values()), "글 크기가 잘못되었습니다")
    _run(slidedress.dresser(app.db, app.config).start, int(sid), sizes)
    return _view(app, sid)


@api("POST", "/api/slide-dress/seen")
def dress_seen(app, q, body):
    sid = _id(body.get("id"))
    say, pic = body.get("say"), body.get("pic")
    need(isinstance(body.get("page"), str) and isinstance(body.get("round"), int) and isinstance(say, list) and all(isinstance(t, str) for t in say), "재 본 결과가 잘못되었습니다")
    if pic is not None:
        try:
            pic = base64.b64decode(pic, validate=True)
        except (TypeError, ValueError, binascii.Error):
            pic = b""
        need(pic.startswith((b"\x89PNG", b"\xff\xd8\xff")) and len(pic) <= slidedress.MAX_PIC, "찍은 그림이 잘못되었습니다")
    slidedress.dresser(app.db, app.config).seen(sid, body["page"], body["round"], [t[:200] for t in say], pic)
    return _view(app, sid)


@api("POST", "/api/slide-dress/stop")
def dress_stop(app, q, body):
    sid = _id(body.get("id"))
    slidedress.dresser(app.db, app.config).stop(sid)
    return _view(app, sid)


@api("POST", "/api/slide-dress/clear")
def dress_clear(app, q, body):
    sid = _id(body.get("id"))
    slidedress.dresser(app.db, app.config).clear(sid)
    return _view(app, sid)
