"""서버 API: 슬라이드에 의견 달아 고치기 (PR 4, desk/slidenotes.py). 개발 중 — 화면은 개발자 모드에서만.

- GET    /api/slide-notes/<슬라이드>          : 의견·답·묻는 상태 {notes, answers, ai, asking, errors}
- POST   /api/slide-notes/<슬라이드>          : {pages, item?, text} 의견 달기(여러 장이면 장마다 하나씩)
- DELETE /api/slide-notes/<슬라이드>/<의견>   : 의견 지우기
- POST   /api/slide-notes/<슬라이드>/ask      : {page} 그 장의 의견을 AI 에게(뒤에서)
- POST   /api/slide-notes/<슬라이드>/look     : {page, pick} 고른 고침을 적용한 모습(저장 안 함)
- POST   /api/slide-notes/<슬라이드>/use      : {page, pick, rev} 고른 고침을 새 판으로
- POST   /api/slide-notes/<슬라이드>/close    : {page, done} 답 거두기. done 이면 의견도 끝난 것으로
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)
from .. import slidenotes
from .lessonslides import _run, _show


def _page(body):
    need(isinstance(body.get("page"), str), "장이 잘못되었습니다")
    return body["page"]


def _view(app, sid):
    return _run(slidenotes.view, app.db, app.config, int(sid))


@api("GET", r"/api/slide-notes/(\d+)")
def notes_get(app, q, body, sid):
    return _view(app, sid)


@api("POST", r"/api/slide-notes/(\d+)")
def notes_add(app, q, body, sid):
    _run(slidenotes.add, app.db, sid, body.get("pages"), body.get("item"), body.get("text"))
    return _view(app, sid)


@api("DELETE", r"/api/slide-notes/(\d+)/(\d+)")
def notes_drop(app, q, body, sid, note):
    slidenotes.drop(app.db, sid, note)
    return _view(app, sid)


@api("POST", r"/api/slide-notes/(\d+)/ask")
def notes_ask(app, q, body, sid):
    _run(slidenotes.asker(app.db, app.config).put, int(sid), _page(body))
    return _view(app, sid)


@api("POST", r"/api/slide-notes/(\d+)/look")
def notes_look(app, q, body, sid):
    return {"slides": _run(slidenotes.look, app.db, sid, _page(body), body.get("pick"))}


@api("POST", r"/api/slide-notes/(\d+)/use")
def notes_use(app, q, body, sid):
    return _show(app, _run(slidenotes.use, app.db, app.config.data_dir, sid, _page(body), body.get("pick"), body.get("rev")))


@api("POST", r"/api/slide-notes/(\d+)/close")
def notes_close(app, q, body, sid):
    _run(slidenotes.seen if body.get("done") is True else slidenotes.close, app.db, sid, _page(body))
    return _view(app, sid)
