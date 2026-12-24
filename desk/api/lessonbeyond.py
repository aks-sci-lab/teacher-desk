"""서버 API: 교과서 밖 추천 (PR 2c, desk/slidebeyond.py). 개발 중 — 화면은 개발자 모드에서만 단추가 보임.

- GET  /api/lesson-beyond?step=            : 주제 낱말·종류·마지막에 확인한 카드·지금 찾는 상태, 찾을 수 없으면 까닭(why)
- GET  /api/lesson-beyond/status?step=     : 찾는 상태만(화면이 몇 초마다 물음)
- POST /api/lesson-beyond/find             : {step, topics, kinds} 찾기 시작(뒤에서)
- POST /api/lesson-beyond/stop             : {step}
- POST /api/lesson-slides/<id>/beyond      : {card, at, rev} 카드를 at 번째 자리에 새 장으로
- POST /api/lesson-slides/<id>/recheck     : {slide, rev} 출처를 다시 열어 근거 문장이 그대로인지 봄
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)
from .. import slidebeyond
from .lessonslides import _run, _show
from .slidedraft import _step


@api("GET", "/api/lesson-beyond")
def beyond_get(app, q, body):
    return _run(slidebeyond.view, app.db, app.config, _step(q.get("step")))


@api("GET", "/api/lesson-beyond/status")
def beyond_status(app, q, body):
    return slidebeyond.finder(app.db, app.config).status(_step(q.get("step")))


@api("POST", "/api/lesson-beyond/find")
def beyond_find(app, q, body):
    step, finder = _step(body.get("step")), slidebeyond.finder(app.db, app.config)
    _run(finder.start, step, body.get("topics"), body.get("kinds"))
    return finder.status(step)


@api("POST", "/api/lesson-beyond/stop")
def beyond_stop(app, q, body):
    step, finder = _step(body.get("step")), slidebeyond.finder(app.db, app.config)
    finder.stop(step)
    return finder.status(step)


@api("POST", r"/api/lesson-slides/(\d+)/beyond")
def beyond_put(app, q, body, sid):
    need(isinstance(body.get("card"), str), "넣을 카드가 잘못되었습니다")
    return _show(app, _run(slidebeyond.put, app.db, app.config.data_dir, sid, body["card"], body.get("at"), body.get("rev")))


@api("POST", r"/api/lesson-slides/(\d+)/recheck")
def beyond_recheck(app, q, body, sid):
    got, said = _run(slidebeyond.recheck, app.db, app.config.data_dir, sid, body.get("slide"), body.get("rev"))
    return {**_show(app, got), "said": said}
