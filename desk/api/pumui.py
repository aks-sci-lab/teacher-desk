"""서버 API: 🧾 품의 바구니 (에듀파인 품의 E1a, 2026-12-09, desk/pumui.py).

- GET    /api/pumui                 : 지금 품의 {draft, items, sum}
- PATCH  /api/pumui                 : 제목·예산·개요·언제까지 {title, budget, summary, due}
- POST   /api/pumui/items           : 물건 하나 더하기 {name, spec, unit, qty, price, ship, seller, url}. 결재 올린 품의면 409, fresh 면 새 품의를 열어 담음
- PATCH  /api/pumui/items/<id>      : 칸 고치기·순서(sort)·지우기/되돌리기(deleted)
- POST   /api/pumui/paste           : 엑셀·한글 표 붙여 넣기 {text, preview?, fresh?, pick?} — preview 면 읽은 줄·뺀 줄·물을 칸만 돌려주고 넣지 않음.
                                      pick 은 선생님이 고른 칸 {name|qty|price: 자리, -1 은 없음}. 물을 칸이 남으면 400.
                                      fresh(쪽지 [품의로])면 지금 품의가 이미 넣은·결재 올린 것일 때 새 품의를 열어 담음 {started: 앞 품의 번호}
- POST   /api/pumui/new             : 지금 품의를 끝내 두고 새 품의 → {undo: 끝낸 품의 번호}
- POST   /api/pumui/copy            : 지난 품의를 본떠 새 품의 {id} → {undo, made: [번호, 판]}
- POST   /api/pumui/reopen          : [되돌리기] {id, made?: 본뜬 품의(고치지 않았으면 지움)}. id 가 null 이면 made 만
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
    need(str(_body_items(body).get("name") or "").strip(), "품명을 적어 주세요")
    old = pumui.fresh_draft(app.db) if body.get("fresh") else None
    try:
        iid = pumui.add(app.db, body)
    except pumui.Locked as e:
        raise ApiError(409, str(e))
    except ValueError as e:
        raise ApiError(400, str(e))
    return {"id": iid, "started": old["id"] if old else None, **pumui.state(app.db)}


@api("PATCH", r"/api/pumui/items/(\d+)")
def patch_pumui_item(app, q, body, iid):
    was = app.db.one("SELECT source, name, price, ship FROM pumui_items WHERE id = ?", (int(iid),))
    try:
        now = pumui.update(app.db, int(iid), _body_items(body))
        if was and was["source"] == "확장" and any(now[k] != was[k] for k in ("name", "price", "ship")):
            app.db.log("쇼핑몰에서 담은 물건을 고쳐 쓰심")   # 확장이 잘못 읽었다는 신호(앱 점검). 품명·값은 안 적음
    except KeyError:
        raise ApiError(404, "없는 물건입니다")
    except ValueError as e:
        raise ApiError(400, str(e))
    return pumui.state(app.db)


@api("POST", "/api/pumui/paste")
def post_pumui_paste(app, q, body):
    text = text_field(body.get("text"), "붙여 넣은 표", 100000, required=True)
    pick = body.get("pick") or {}
    need(isinstance(pick, dict), "잘못된 요청입니다")
    got = pumui.read_table(text, pick)
    rows = got["rows"]
    need(rows or got["ask"] or got["skipped"], "표에서 품명을 찾지 못했어요. 엑셀에서 품명·규격·수량·단가 칸을 골라 복사해 주세요")
    # 쪽지 표는 다른 일이므로, 이미 에듀파인에 넣었거나 결재 올린 품의에 더하지 않음 (12-23 눌러 보기). 직접 붙인 표도 결재 올린 뒤에는
    stage = pumui.current(app.db)["stage"]
    fresh = stage in pumui.LOCKED or bool(body.get("fresh")) and stage != "write"
    if body.get("preview"):
        return {**got, "fresh": pumui.STAGE_NAMES.get(stage, stage) if fresh else ""}
    need(not got["ask"], "어느 칸이 품명·수량·단가인지 골라 주세요")
    need(rows, "담을 물건이 없어요")
    have = 0 if fresh else len(pumui.state(app.db)["items"])
    need(have + len(rows) <= pumui.MAX_ITEMS, f"한 품의에 물건은 {pumui.MAX_ITEMS}개까지예요 (지금 {have}개)")   # 앞쪽만 담기지 않게
    old = pumui.fresh_draft(app.db) if fresh else None
    try:
        added = [pumui.add(app.db, r, source="붙여넣기") for r in rows]
    except ValueError as e:
        raise ApiError(400, str(e))
    app.db.log(f"품의 칸에 붙여 넣은 물건 {len(added)}개 담음")
    return {"added": added, "started": old["id"] if old else None, **pumui.state(app.db)}


@api("POST", "/api/pumui/new")
def post_pumui_new(app, q, body):
    old = pumui.new_draft(app.db)
    return {"undo": old, **pumui.state(app.db)}


@api("POST", "/api/pumui/copy")
def post_pumui_copy(app, q, body):
    did = body.get("id")
    need(type(did) is int, "본뜰 품의가 없습니다")
    try:
        made = pumui.copy_draft(app.db, did)
    except KeyError:
        raise ApiError(404, "없는 품의입니다")
    return {**made, **pumui.state(app.db)}


@api("POST", "/api/pumui/reopen")
def post_pumui_reopen(app, q, body):
    did, made = body.get("id"), body.get("made")
    if made is not None:
        need(isinstance(made, list) and len(made) == 2 and all(type(x) is int for x in made), "잘못된 요청입니다")
        pumui.drop_copy(app.db, *made)
        if did is None:
            return pumui.state(app.db)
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
