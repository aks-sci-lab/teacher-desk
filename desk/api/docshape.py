"""서버 API: 받은 자료(공문·첨부) 원본을 표·문단 모양 그대로 읽기 (선생님 12-08 "서식을 만들어서 잘 읽히도록").

- GET /api/items/<id>/shape : 원본 파일이 한글(.hwp·.hwpx)·ODT 면 {"blocks": [...]} (desk/docshape.py),
  그 밖 형식·파일 없음이면 {"blocks": null} → 화면은 글자(items.body)를 읽기 좋게 다듬어 보여 줌.
  읽기만 하고 아무것도 저장하지 않음.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)


@api("GET", r"/api/items/(\d+)/shape")
def item_shape(app, q, body, item_id):
    from .. import docs, docshape
    it = app.db.one("SELECT file_path FROM items WHERE id = ?", (item_id,))
    need(it, "없는 항목입니다", 404)
    p = item_file(app.config, it["file_path"])
    if not p or p.suffix.lower() not in docshape.SHAPED:
        return {"blocks": None}
    try:
        return {"blocks": docshape.read_shape(p), "name": p.name}
    except (docs.DocError, OSError) as e:
        return {"blocks": None, "error": str(e)}
