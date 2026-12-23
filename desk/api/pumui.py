"""서버 API: 🧾 품의 바구니 (에듀파인 품의 E1a, 2026-12-09, desk/pumui.py).

- GET    /api/pumui                 : 지금 품의 {draft, items, sum}
- PATCH  /api/pumui                 : 제목·예산·개요·언제까지 {title, budget, summary, due}
- POST   /api/pumui/items           : 물건 하나 더하기 {name, spec, unit, qty, price, ship, seller, url}
- PATCH  /api/pumui/items/<id>      : 칸 고치기·순서(sort)·지우기/되돌리기(deleted)
- POST   /api/pumui/paste           : 엑셀·한글 표 붙여 넣기 {text, preview?, fresh?} — preview 면 읽은 줄만 돌려주고 넣지 않음.
                                      fresh(쪽지 [품의로])면 지금 품의가 이미 넣은·결재 올린 것일 때 새 품의를 열어 담음 {started: 앞 품의 번호}
- POST   /api/pumui/new             : 지금 품의를 끝내 두고 새 품의 → {undo: 끝낸 품의 번호}
- POST   /api/pumui/reopen          : [되돌리기] {id}
- GET    /api/pumui/table           : 엑셀·산출기초조사서에 붙일 탭 표 글
- POST   /api/pumui/edufine-xlsx    : 에듀파인 품목 [파일] 올리기 양식(품목내역통합.xls, 옛 엑셀) — 만든 문서에 저장 {output}, {download:true} 면 파일 바이트
- POST   /api/pumui/open            : 링크를 선생님 평소 크롬 새 탭으로 {url} (데스크는 쇼핑몰에 접속하지 않음)
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)
from .. import pumui, window as window_mod


def _body_items(body):
    need(isinstance(body, dict), "잘못된 요청입니다")
    return body


@api("GET", "/api/pumui")
def get_pumui(app, q, body):
    return pumui.state(app.db)


@api("PATCH", "/api/pumui")
def patch_pumui(app, q, body):
    try:
        pumui.set_draft(app.db, _body_items(body))
    except ValueError as e:
        raise ApiError(400, str(e))
    return pumui.state(app.db)


@api("POST", "/api/pumui/items")
def post_pumui_item(app, q, body):
    try:
        iid = pumui.add(app.db, _body_items(body))
    except ValueError as e:
        raise ApiError(400, str(e))
    return {"id": iid, **pumui.state(app.db)}


@api("PATCH", r"/api/pumui/items/(\d+)")
def patch_pumui_item(app, q, body, iid):
    try:
        pumui.update(app.db, int(iid), _body_items(body))
    except KeyError:
        raise ApiError(404, "없는 물건입니다")
    except ValueError as e:
        raise ApiError(400, str(e))
    return pumui.state(app.db)


@api("POST", "/api/pumui/paste")
def post_pumui_paste(app, q, body):
    text = text_field(body.get("text"), "붙여 넣은 표", 100000, required=True)
    rows = pumui.parse_table(text)
    need(rows, "표에서 품명을 찾지 못했어요. 엑셀에서 품명·규격·수량·단가 칸을 골라 복사해 주세요")
    # 쪽지 표는 다른 일이므로, 이미 에듀파인에 넣었거나 결재 올린 품의에 더하지 않음 (12-23 눌러 보기)
    stage = pumui.current(app.db)["stage"]
    fresh = bool(body.get("fresh")) and stage != "write"
    if body.get("preview"):
        return {"rows": rows, "fresh": pumui.STAGE_NAMES.get(stage, stage) if fresh else ""}
    started = pumui.new_draft(app.db) if fresh else None
    added = []
    try:
        for r in rows:
            added.append(pumui.add(app.db, r, source="붙여넣기"))
    except ValueError as e:
        if not added:
            raise ApiError(400, str(e))
    return {"added": added, "started": started, **pumui.state(app.db)}


@api("POST", "/api/pumui/new")
def post_pumui_new(app, q, body):
    old = pumui.new_draft(app.db)
    return {"undo": old, **pumui.state(app.db)}


@api("POST", "/api/pumui/reopen")
def post_pumui_reopen(app, q, body):
    did = body.get("id")
    need(isinstance(did, int), "되돌릴 품의가 없습니다")
    try:
        pumui.reopen(app.db, did)
    except KeyError:
        raise ApiError(404, "없는 품의입니다")
    return pumui.state(app.db)


@api("GET", "/api/pumui/table")
def get_pumui_table(app, q, body):
    return {"text": pumui.table_text(pumui.state(app.db))}


@api("POST", "/api/pumui/open")
def post_pumui_open(app, q, body):
    url = text_field(body.get("url"), "주소", 500, required=True)
    need(window_mod.PAGE_URL_RE.match(url), "http:// 또는 https:// 로 시작하는 주소만 열 수 있어요")
    need(window_mod.open_normal(url), "브라우저를 열지 못했어요", 503)
    return {"ok": True}


@api("POST", "/api/pumui/edufine-xlsx")
def post_pumui_edufine_xlsx(app, q, body):
    """에듀파인 품목 [파일] 올리기용 옛 엑셀(.xls)을 '만든 문서' 폴더에 저장(주소 이름은 그대로 둠)."""
    from .xlsxedit import _SAVE_LOCK, _atomic_write, _record_created
    from .files import _folderdoc_dir
    st = pumui.state(app.db)
    need(st["items"], "먼저 물건을 담아 주세요")
    data = pumui.edufine_xls(st)
    if body.get("download"):
        return (200, data, "application/vnd.ms-excel", {"Cache-Control": "no-store"})
    out_dir = Path(_folderdoc_dir(app))
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = pumui.edufine_name(st)
    with _SAVE_LOCK:
        target = next(p for p in (out_dir / f"{stem}{'' if i == 1 else f'_{i}'}.xls" for i in range(1, 1000)) if not p.exists())
        _atomic_write(target, data)
        _record_created(app, "output", target.name)
    pumui.mark_xlsx(app.db, target.name)
    return {"output": target.name, "rows": len(pumui.edufine_rows(st)), "total": st["sum"]["total"]}
