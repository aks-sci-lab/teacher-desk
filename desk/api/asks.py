"""서버 API: 선생님께 여쭐 것(확인·결정)에 앱에서 답하기 (2026-12-09). 동작은 desk/asks.py.

답은 이 PC 의 data/asks-answers.json 에만 저장(밖으로 보내지 않음). 개발자 모드에서만 받음.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(api·ApiError 등)
from .. import asks


def _dev(app):
    return bool(app.config.get("dev_mode"))


@api("GET", "/api/asks")
def asks_list(app, q, body):
    if not _dev(app):
        return {"off": True, "checks": [], "decisions": [], "counts": {"urgent": 0, "checks": 0, "decisions": 0}}
    return asks.listing(app.config.data_dir)


@api("POST", "/api/asks/answer")
def asks_answer(app, q, body):
    if not _dev(app):
        raise ApiError(403, "개발자 모드에서만 답할 수 있어요.")
    try:
        r = asks.answer(app.config.data_dir, str(body.get("id", "")), body.get("status"), body.get("choice"), body.get("memo", ""))
    except asks.AsksError as e:
        raise ApiError(400, str(e))
    app.db.log(f"확인해 주실 것: 답 저장 ({body.get('id', '')})")
    return r
