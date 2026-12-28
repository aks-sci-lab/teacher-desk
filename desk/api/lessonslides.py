"""서버 API: 차시 슬라이드 (PR 1, desk/slidestore.py·desk/lessonslides.py). 개발 중 — 화면은 개발자 모드에서만 단추가 보임.

- GET    /api/lesson-slides?step=            : 그 차시 원고(없으면 null. 차시 없는 발표 원고는 -(번호), desk/slidetalk.py)와 '차시 없는 슬라이드' 목록
- POST   /api/lesson-slides/open  (파일 그대로): 원고 묶음(ZIP)·원고.json 열기 {step, rev?} → 원고 + 고친 것·버린 것(said)
- POST   /api/lesson-slides/image (파일 그대로): 그림 자리에 그림 넣기 {id, item, rev, cut?, page?, also?} (cut: 교과서에서 자른 자리)
- POST   /api/lesson-slides/<id>/edit        : {ops, rev} 화면에서 고치기(ops 모양은 desk/slideedit.py)
- GET    /api/lesson-slides/<id>/bundle      : 원고 묶음 ZIP (?plain=1 이면 교과서에서 자른 그림을 뺌)
- POST   /api/lesson-slides/<id>/pptx        : {scenes, notes} 화면이 잰 조각(scene.js) → 파워포인트 파일(base64)과 못 옮긴 것 {장: [...]}
- GET    /api/lesson-slides/<id>/img/<이름>  : 걸러 둔 그림
- GET    /api/lesson-slides/<id>/revs        : 지난 판 목록
- POST   /api/lesson-slides/<id>/revert      : {to, rev} 그 판으로 새 판
- POST   /api/lesson-slides/<id>/attach      : {step} 차시 없는 슬라이드를 차시에
- DELETE /api/lesson-slides/<id>             : 지우기(되돌리기 표 undo, 30일)
"""

import base64

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)
from .. import pptxout, slideedit, slidenotes, slidestore


def _run(fn, *a, **k):
    try:
        return fn(*a, **k)
    except slidestore.SlideConflict as e:
        raise ApiError(409, str(e))
    except slidestore.SlideError as e:
        raise ApiError(400, str(e))


def _show(app, got):
    return {"slides": slidestore.named(got, app.config.data_dir)}


def _int(v, name):
    need(isinstance(v, int) and not isinstance(v, bool), f"{name}이(가) 잘못되었습니다")
    return v


@api("GET", "/api/lesson-slides")
def slides_get(app, q, body):
    need(q.get("step", "").removeprefix("-").isdigit(), "차시가 잘못되었습니다")
    return {**_show(app, slidestore.for_step(app.db, int(q["step"]))), "orphans": slidestore.orphans(app.db)}


@api("POST", "/api/lesson-slides/open", raw=True)
def slides_open(app, q, body):
    raw = body.get(RAW_KEY)
    need(isinstance(raw, bytes), "원고 파일을 보내 주세요")
    got, said = _run(slidestore.open_bundle, app.db, app.config.data_dir, _int(body.get("step"), "차시"), raw, body.get("rev"))
    app.db.log(f"차시 슬라이드 원고 열기 ({len(got['doc']['slides'])}장)")
    return {**_show(app, got), "said": said}


@api("POST", "/api/lesson-slides/image", raw=True)
def slides_image_put(app, q, body):
    raw = body.get(RAW_KEY)
    need(isinstance(raw, bytes), "그림 파일을 보내 주세요")
    also = body.get("also") or []
    need(isinstance(also, list) and all(isinstance(x, str) for x in also), "그림 자리가 잘못되었습니다")
    return _show(app, _run(slidestore.put_image, app.db, app.config.data_dir, _int(body.get("id"), "슬라이드"), body.get("item"), raw, body.get("rev"),
                           cut=body.get("cut"), page=body.get("page"), also=also))


@api("POST", r"/api/lesson-slides/(\d+)/edit")
def slides_edit(app, q, body, sid):
    return _show(app, _run(slideedit.edit, app.db, app.config.data_dir, sid, body.get("ops"), body.get("rev")))


@api("GET", r"/api/lesson-slides/(\d+)/bundle")
def slides_bundle(app, q, body, sid):
    return (200, _run(slidestore.bundle, app.db, app.config.data_dir, sid, q.get("plain") == "1", "" if q.get("plain") == "1" else slidenotes.wish(app.db, sid)), "application/zip", {"Cache-Control": "no-store"})


@api("POST", r"/api/lesson-slides/(\d+)/pptx")
def slides_pptx(app, q, body, sid):
    scenes = body.get("scenes")
    need(isinstance(scenes, list) and scenes and all(isinstance(s, dict) for s in scenes), "슬라이드 조각을 보내 주세요")
    title = _run(slidestore.title, app.db, sid)
    try:
        raw, lost = _run(pptxout.build, scenes, title, notes=body.get("notes") is not False, load=lambda name: slidestore.image(app.db, app.config.data_dir, sid, name))
    except (KeyError, IndexError, TypeError, ValueError, AttributeError, SyntaxError) as e:   # SyntaxError: 식(XML)을 못 읽음
        raise ApiError(400, f"파워포인트로 바꾸지 못했어요 ({type(e).__name__})")
    app.db.log(f"차시 슬라이드 파워포인트로 저장 ({len(scenes)}장)")
    return {"file": base64.b64encode(raw).decode("ascii"), "lost": lost}


@api("GET", r"/api/lesson-slides/(\d+)/img/([0-9a-z.]+)")
def slides_image(app, q, body, sid, name):
    raw, ctype = _run(slidestore.image, app.db, app.config.data_dir, sid, name)
    return (200, raw, ctype, {"Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'"})


@api("GET", r"/api/lesson-slides/(\d+)/revs")
def slides_revs(app, q, body, sid):
    return {"revs": _run(slidestore.revs, app.db, sid)}


@api("POST", r"/api/lesson-slides/(\d+)/revert")
def slides_revert(app, q, body, sid):
    return _show(app, _run(slidestore.revert, app.db, app.config.data_dir, sid, _int(body.get("to"), "판"), body.get("rev")))


@api("POST", r"/api/lesson-slides/(\d+)/attach")
def slides_attach(app, q, body, sid):
    return _show(app, _run(slidestore.attach, app.db, sid, _int(body.get("step"), "차시")))


@api("DELETE", r"/api/lesson-slides/(\d+)")
def slides_delete(app, q, body, sid):
    token = _run(slidestore.delete, app.db, app.config.data_dir, sid)
    app.db.log("차시 슬라이드 지움")
    return {"undo": token}
