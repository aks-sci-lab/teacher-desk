"""서버 API: 차시 슬라이드에 쓸 교과서 PDF (PR 2a, desk/bookread.py). 개발 중 — 화면은 개발자 모드에서만 단추가 보임.

- GET    /api/lesson-books?step=       : 보관 중인 교과서, 이 차시가 고른 쪽(pick), 앞 차시가 고른 마지막 쪽(last). step 은 없어도 됨
- POST   /api/lesson-books/add (파일 그대로): 교과서 PDF 넣기 {name}
- PUT    /api/lesson-books/pick        : {step, book, pages} 차시에 쓸 쪽(PDF 의 몇 번째 장인지)
- GET    /api/lesson-books/<id>        : 찍힌 번호·소단원·읽은 쪽 수. 덜 읽었으면 이어서 읽기 시작
- GET    /api/lesson-books/<id>/file   : PDF 그대로(화면이 쪽 그림을 그림)
- PUT    /api/lesson-books/<id>        : {title} 또는 {page, no} 쪽 번호 맞추기
- DELETE /api/lesson-books/<id>        : 사본 지우기
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)
from .. import bookread, lessons

ID = r"([0-9a-f]{16})"


def _run(fn, *a, **k):
    try:
        return fn(*a, **k)
    except bookread.BookError as e:
        raise ApiError(400, str(e))


def _whole(v):
    return isinstance(v, int) and not isinstance(v, bool)


@api("GET", "/api/lesson-books")
def books_get(app, q, body):
    step = q.get("step", "")
    need(not step or step.isdigit(), "차시가 잘못되었습니다")
    got = {"books": bookread.books(app.config.data_dir)}
    if step:
        lessons.ensure_schema(app.db)
        got.update(pick=bookread.pick(app.db, int(step)), last=bookread.last_pick(app.db, int(step)))
    return got


@api("POST", "/api/lesson-books/add", raw=True)
def books_add(app, q, body):
    raw = body.get(RAW_KEY)
    need(isinstance(raw, bytes), "교과서 PDF 를 보내 주세요")
    bid = _run(bookread.add, app.config.data_dir, body.get("name"), raw)
    app.db.log("교과서 PDF 넣음")   # 책 이름·글은 기록에 안 남김
    return {"book": _run(bookread.view, app.config.data_dir, bid)}


@api("PUT", "/api/lesson-books/pick")
def books_pick(app, q, body):
    need(_whole(body.get("step")), "차시가 잘못되었습니다")
    lessons.ensure_schema(app.db)
    _run(bookread.set_pick, app.db, app.config.data_dir, body["step"], body.get("book"), body.get("pages"))
    return {"ok": True}


@api("GET", f"/api/lesson-books/{ID}")
def books_view(app, q, body, bid):
    _run(bookread.read, app.config.data_dir, bid)
    return {"book": _run(bookread.view, app.config.data_dir, bid)}


@api("GET", f"/api/lesson-books/{ID}/file")
def books_file(app, q, body, bid):
    return (200, _run(bookread.file, app.config.data_dir, bid), "application/pdf", {"Cache-Control": "no-store"})


@api("PUT", f"/api/lesson-books/{ID}")
def books_update(app, q, body, bid):
    page, no = body.get("page"), body.get("no")
    need(page is None or _whole(page), "쪽이 잘못되었습니다")
    need(no is None or _whole(no), "쪽 번호는 숫자로 적어 주세요")
    _run(bookread.update, app.config.data_dir, bid, title=body.get("title"), page=page, no=no)
    return {"book": _run(bookread.view, app.config.data_dir, bid)}


@api("DELETE", f"/api/lesson-books/{ID}")
def books_delete(app, q, body, bid):
    _run(bookread.delete, app.config.data_dir, bid)
    app.db.log("교과서 PDF 사본 지움")
    return {"ok": True}
