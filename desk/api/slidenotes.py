"""서버 API: 슬라이드에 의견 달아 고치기 (PR 4, desk/slidenotes.py). 개발 중 — 화면은 개발자 모드에서만.

- GET    /api/slide-notes/<슬라이드>          : 의견·답·묻는 상태 {notes, answers, ai, asking, errors}
- POST   /api/slide-notes/<슬라이드>          : {pages, item?, text, shape?} 의견 달기(여러 장이면 장마다 하나씩). shape 면 디자인만 고치는 모양 의견
- DELETE /api/slide-notes/<슬라이드>/<의견>   : 의견 지우기
- POST   /api/slide-notes/<슬라이드>/ask      : {page} 그 장의 의견을 AI 에게(뒤에서)
- POST   /api/slide-notes/<슬라이드>/shape    : {page, sizes, say, pic?} 그 장의 모양 의견을 AI 에게(desk/slidewish.py). 고친 것은 화면이 재서 /api/slide-dress/seen 으로
- POST   /api/slide-notes/<슬라이드>/look     : {page, pick} 고른 고침을 적용한 모습(저장 안 함)
- POST   /api/slide-notes/<슬라이드>/use      : {page, pick, rev} 고른 고침을 새 판으로
- POST   /api/slide-notes/<슬라이드>/<의견>/take : 점검이 찾은 것을 의견으로 하고 바로 물음
- GET    /api/slide-notes/<슬라이드>/check    : 내용 점검에 보낼 것 {n: 장 수, pages, covers, book}
- POST   /api/slide-notes/<슬라이드>/check    : {texts: {쪽: 가린 쪽의 글}} 점검 시작(뒤에서). 쪽 그림은 /api/slide-draft/page 로 먼저
- DELETE /api/slide-notes/<슬라이드>/check    : 남은 점검 멈추기
- POST   /api/slide-notes/<슬라이드>/close    : {page, done} 답 거두기. done 이면 의견도 끝난 것으로
"""

import json

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)
from .. import slidecheck, slidenotes, slidestore, slidewish
from .lessonslides import _run, _show
from .slidedress import picture, says, sizes_of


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
    _run(slidenotes.add, app.db, sid, body.get("pages"), body.get("item"), body.get("text"), body.get("shape") is True)
    return _view(app, sid)


@api("DELETE", r"/api/slide-notes/(\d+)/(\d+)")
def notes_drop(app, q, body, sid, note):
    slidenotes.drop(app.db, sid, note)
    return _view(app, sid)


@api("POST", r"/api/slide-notes/(\d+)/ask")
def notes_ask(app, q, body, sid):
    _run(slidenotes.asker(app.db, app.config).put, int(sid), _page(body))
    return _view(app, sid)


@api("POST", r"/api/slide-notes/(\d+)/shape")
def notes_shape(app, q, body, sid):
    page = _page(body)
    _run(slidewish.put, app.db, app.config, int(sid), page, sizes_of({page: body.get("sizes")})[page], says(body), picture(body))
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


@api("POST", r"/api/slide-notes/(\d+)/(\d+)/take")
def notes_take(app, q, body, sid, note):
    page = _run(slidenotes.take, app.db, sid, note)
    if app.db.one("SELECT state FROM lesson_slide_notes WHERE id = ?", (note,))["state"] == "open":
        _run(slidenotes.asker(app.db, app.config).put, int(sid), page)
    return _view(app, sid)


@api("GET", r"/api/slide-notes/(\d+)/check")
def check_plan(app, q, body, sid):
    row = _run(slidestore._row, app.db, sid)
    groups, book = _run(slidecheck.plan, app.db, app.config, sid, json.loads(row["doc"]), row["step_id"])
    return {"n": sum(len(g["look"]) for g in groups), "pages": sorted({p for g in groups for p in g["pages"]}), "covers": book.get("covers", []), "book": book.get("book")}


@api("POST", r"/api/slide-notes/(\d+)/check")
def check_start(app, q, body, sid):
    texts = body.get("texts") or {}
    need(isinstance(texts, dict) and all(str(k).isdigit() and isinstance(v, str) for k, v in texts.items()), "교과서 글이 잘못되었습니다")
    _run(slidenotes.asker(app.db, app.config).check, int(sid), {int(k): v for k, v in texts.items()})
    return _view(app, sid)


@api("DELETE", r"/api/slide-notes/(\d+)/check")
def check_stop(app, q, body, sid):
    slidenotes.asker(app.db, app.config).stop(int(sid))
    return _view(app, sid)
