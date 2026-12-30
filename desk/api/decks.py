"""서버 API: 밖에서 만든 HTML 슬라이드 묶음(desk/decks.py). 개발 중 — 화면은 개발자 모드에서만 단추가 보임.

- GET    /api/lesson-decks               : 넣어 둔 슬라이드 목록
- POST   /api/lesson-decks (파일 그대로) : 묶음(ZIP) 넣기 → {deck, said, undo}
- GET    /api/lesson-decks/<id>          : 거른 장·그림·글꼴·발표자 메모. 화면은 스크립트를 못 쓰는 틀(web/deck.html)에만 넣음
- DELETE /api/lesson-decks/<id>          : 빼기 → {undo}
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)
from .. import decks


def _run(fn, *a):
    try:
        return fn(*a)
    except decks.DeckError as e:
        raise ApiError(400, str(e))


@api("GET", "/api/lesson-decks")
def decks_list(app, q, body):
    return {"decks": decks.all_decks(app.db)}


@api("POST", "/api/lesson-decks", raw=True)
def decks_put(app, q, body):
    raw = body.get(RAW_KEY)
    need(isinstance(raw, bytes), "슬라이드 묶음 파일을 보내 주세요")
    deck, said, token = _run(decks.put, app.db, app.config.data_dir, raw)
    app.db.log(f"슬라이드 묶음 넣음 ({deck['n']}장)")
    return {"deck": deck, "said": said, "undo": token}


@api("GET", r"/api/lesson-decks/(\d+)")
def decks_view(app, q, body, deck_id):
    return _run(decks.view, app.db, app.config.data_dir, deck_id)


@api("DELETE", r"/api/lesson-decks/(\d+)")
def decks_delete(app, q, body, deck_id):
    return {"undo": _run(decks.delete, app.db, app.config.data_dir, deck_id)}
