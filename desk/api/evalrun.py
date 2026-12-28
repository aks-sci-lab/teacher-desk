"""반별 평가 시행 날짜 API (2026-12-09, desk/evalrun.py). 나이스 결시 조회·수업 메뉴가 같이 씀."""
from ..server import *  # noqa: F401,F403
from .. import evaldaypick, evalexport, evalplan, evalrun


def _run(fn, *a, **k):
    try:
        return fn(*a, **k)
    except (evalrun.RunError, evalplan.PlanError) as e:
        raise ApiError(400, str(e)) from e


@api("GET", "/api/evalrun")
def evalrun_list(app, q, body):
    """?area=영역 줄 번호 → 맡은 반마다 예정·시행 날짜·교시."""
    try:
        area = int(q.get("area") or 0)
    except ValueError:
        area = 0
    need(area > 0, "영역 줄을 골라 주세요")
    return _run(evalrun.runs, app.db, area)


@api("PUT", "/api/evalrun")
def evalrun_set(app, q, body):
    area = body.get("area_id")
    need(isinstance(area, int) and area > 0, "영역 줄을 골라 주세요")
    need(isinstance(body.get("cls"), str), "반 이름을 넣어 주세요")
    for k in ("planned", "done", "period"):
        need(body.get(k) is None or isinstance(body.get(k), str), "날짜·교시는 글로 보내 주세요")
    r = _run(evalrun.set_run, app.db, area, body["cls"], body.get("planned"), body.get("done"), body.get("period"))
    app.db.log("평가 시행 날짜 고침")
    return r


@api("GET", "/api/evalrun/picks")
def evalrun_picks(app, q, body):
    """?areas=3,4 → {영역 줄: 반마다 내 수업 날 후보}. 읽기만 (desk/evaldaypick.py)."""
    ids = [x for x in str(q.get("areas") or "").split(",") if x]
    need(ids and len(ids) <= 60 and all(x.isdigit() for x in ids), "영역 줄을 골라 주세요")
    return {"areas": {x: _run(evaldaypick.picks, app.db, int(x)) for x in dict.fromkeys(ids)}}


def _items(value):
    need(isinstance(value, list) and 0 < len(value) <= 300 and all(
        isinstance(x, dict) and isinstance(x.get("area_id"), int) and isinstance(x.get("cls"), str) and isinstance(x.get("planned"), str) for x in value),
        "넣을 반과 날짜를 골라 주세요")
    return value


@api("POST", "/api/evalrun/fill")
def evalrun_fill(app, q, body):
    """{items: [{area_id, cls, planned, period, over}]} 후보 날짜 넣기, {undo: 앞의 답 done} 되돌리기."""
    if "undo" in body:
        need(all(isinstance(x.get("was"), dict) for x in _items(body["undo"])), "되돌릴 것이 없습니다")
        n = _run(evaldaypick.undo, app.db, body["undo"])
        app.db.log(f"평가 예정일 {n}개 되돌림")
        return {"undone": n}
    done = _run(evaldaypick.fill, app.db, _items(body.get("items")))
    app.db.log(f"평가 예정일 {len(done)}개 넣음 (내 수업 날 후보에서)")
    return {"done": done}


@api("GET", "/api/evalexport")
def evalexport_get(app, q, body):
    """평가 자료 꺼내기(읽기만): ?ws=채점 앱 평가 id[&area=영역 줄] → 학생마다 점수·결시·보내도 되는지(state·why)·세특 초안·자기 평가서.
    ws 가 없으면 채점 앱 평가 목록. 나이스 점수 파일·세특 넣기가 씀(이 PC 안에서만)."""
    ws = q.get("ws") or ""
    if not ws:
        return {"evals": evalexport.list_evals(app.db)}
    try:
        area = int(q.get("area") or 0) or None
    except ValueError:
        area = None
    try:
        return evalexport.export(app.db, ws, area, app.config)
    except evalexport.ExportError as e:
        raise ApiError(400, str(e)) from e
