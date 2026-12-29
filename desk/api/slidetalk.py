"""서버 API: 연수·회의·학부모 안내 슬라이드 (desk/slidetalk.py).

만든 뒤에는 수업 슬라이드와 같은 API 를 씀(차시 자리에 -(슬라이드 번호)). 지우기는 DELETE /api/lesson-slides/<id>.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)
from .. import slidetalk
from .aichat import attachment_list, path_list
from .lessonslides import _run, _show


@api("GET", "/api/slide-talk")
def talk_list(app, q, body):
    return {"decks": slidetalk.decks(app.db, app.config), "ai": slidetalk.who(app.config)}


@api("POST", "/api/slide-talk")
def talk_make(app, q, body):
    """{task, who, size, files?, attachments?, src?, request?, talk?, talk_must?} → {id}. 쓰기는 뒤에서(상태는 /api/slide-draft/status?step=-id)."""
    from .docsource import source_field
    return {"id": _run(slidetalk.make, app.db, app.config, text_field(body.get("task"), "어떤 슬라이드인지", 1000, required=True), body.get("who") or "연수", body.get("size") or "mid",
                       files=path_list(body.get("files")), attachments=attachment_list(body.get("attachments")), src=source_field(body.get("src")),
                       request=text_field(body.get("request"), "부탁", 2000) or "", talk=text_field(body.get("talk"), "나눈 대화", 20000) or "", must=body.get("talk_must") is True)}


@api("GET", r"/api/slide-talk/(\d+)")
def talk_info(app, q, body, sid):
    return _run(slidetalk.info, app.db, sid)


@api("POST", r"/api/slide-talk/(\d+)/again")
def talk_again(app, q, body, sid):
    _run(slidetalk.again, app.db, app.config, sid, text_field(body.get("task"), "어떤 슬라이드인지", 1000, required=True), body.get("who"), body.get("size"))
    return {"ok": True}


@api("POST", r"/api/slide-talk/(\d+)/okay")
def talk_okay(app, q, body, sid):
    return _show(app, _run(slidetalk.okay, app.db, sid, body.get("slide")))
