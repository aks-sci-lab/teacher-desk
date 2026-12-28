"""서버 API: AI 가 차시 슬라이드 원고 쓰기 (PR 2b, desk/slidedraft.py). 개발 중 — 화면은 개발자 모드에서만 단추가 보임.

- GET  /api/slide-draft?step=         : 고른 쪽을 소단원으로 묶은 것, 가린 문제, 쓸 AI, 지금 쓰는 상태
- GET  /api/slide-draft/status?step=  : 쓰는 상태만(화면이 몇 초마다 물음) {job, rev, fit, said}
- PUT  /api/slide-draft               : {step, levels, covers, cuts, link?} 고른 것 저장
- POST /api/slide-draft/page (그림 그대로): {step, page} 쪽 그림 하나. 메모리에만 둠
- POST /api/slide-draft/start         : {step, units: [묶음 번호], texts: {쪽: 글}} 쓰기 시작(뒤에서)
- POST /api/slide-draft/stop          : {step} 남은 것 멈추기
- POST /api/slide-draft/fit           : {step, rev, ok, swap, asks} 화면이 재 본 결과
- POST /api/slide-draft/seen          : {step} 알림 지우기
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)
from .. import bookread, slidedraft, slidestore


def _run(fn, *a, **k):
    try:
        return fn(*a, **k)
    except slidestore.SlideConflict as e:
        raise ApiError(409, str(e))
    except (slidestore.SlideError, bookread.BookError) as e:
        raise ApiError(400, str(e))


def _step(v):
    v = int(v) if isinstance(v, str) and v.isdigit() else v
    need(isinstance(v, int) and not isinstance(v, bool) and v > 0, "차시가 잘못되었습니다")
    return v


def _any(v):
    """차시 번호, 또는 차시 없는 발표 원고의 -(슬라이드 번호)."""
    return -_step(v[1:]) if isinstance(v, str) and v.startswith("-") else -_step(-v) if type(v) is int and v < 0 else _step(v)


def _status(app, step):
    return {**slidedraft.brief(app.db, step), "job": slidedraft.writer(app.db, app.config).status(step)}


@api("GET", "/api/slide-draft")
def draft_get(app, q, body):
    step = _step(q.get("step"))
    v = _run(slidedraft.view, app.db, app.config, step)
    if v["book"] and v["read"] < v["total"]:   # 책을 덜 읽었으면 소단원을 아직 모름 → 화면이 다 읽을 때까지 기다림 (12-28 점검 51)
        bookread.read(app.config.data_dir, v["book"], v["picked"])
    return {**v, "ai": slidedraft.who(app.config), **_status(app, step)}


@api("GET", "/api/slide-draft/status")
def draft_status(app, q, body):
    return _status(app, _any(q.get("step")))


@api("PUT", "/api/slide-draft")
def draft_plan(app, q, body):
    _run(slidedraft.set_plan, app.db, _step(body.get("step")), body.get("levels"), body.get("covers"), body.get("cuts"), body.get("link"))
    return {"ok": True}


@api("POST", "/api/slide-draft/page", raw=True)
def draft_page(app, q, body):
    need(isinstance(body.get("page"), int), "쪽이 잘못되었습니다")
    _run(slidedraft.writer(app.db, app.config).put_page, _step(body.get("step")), body["page"], body.get(RAW_KEY))
    return {"ok": True}


@api("POST", "/api/slide-draft/start")
def draft_start(app, q, body):
    step, keys, texts = _step(body.get("step")), body.get("units"), body.get("texts") or {}
    need(isinstance(keys, list) and all(isinstance(k, str) for k in keys), "쓸 소단원을 골라 주세요")
    need(isinstance(texts, dict) and all(k.isdigit() and isinstance(v, str) for k, v in texts.items()), "쪽의 글이 잘못되었습니다")
    _run(slidedraft.writer(app.db, app.config).start, step, keys, {int(k): v for k, v in texts.items()})
    return _status(app, step)


@api("POST", "/api/slide-draft/stop")
def draft_stop(app, q, body):
    step = _any(body.get("step"))
    slidedraft.writer(app.db, app.config).stop(step)
    return _status(app, step)


@api("POST", "/api/slide-draft/fit")
def draft_fit(app, q, body):
    step = _any(body.get("step"))
    _run(slidedraft.fitted, app.db, app.config, step, body.get("rev"), body.get("ok"), body.get("swap"), body.get("asks"))
    return _status(app, step)


@api("POST", "/api/slide-draft/seen")
def draft_seen(app, q, body):
    step = _any(body.get("step"))
    _run(slidedraft.seen, app.db, app.config, step)
    return _status(app, step)
