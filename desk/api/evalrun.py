"""반별 평가 시행 날짜 API (2026-12-09, desk/evalrun.py). 나이스 결시 조회·수업 메뉴가 같이 씀."""
from ..server import *  # noqa: F401,F403
from .. import evalexport, evalplan, evalrun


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


@api("GET", "/api/evalexport")
def evalexport_get(app, q, body):
    """평가 자료 꺼내기(읽기만): ?ws=채점 앱 평가 id[&area=영역 줄] → 학생마다 점수·결시·세특 초안·자기 평가서.
    ws 가 없으면 채점 앱 평가 목록. 나이스 점수 파일·세특 넣기가 씀(이 PC 안에서만)."""
    ws = q.get("ws") or ""
    if not ws:
        return {"evals": evalexport.list_evals(app.db)}
    try:
        area = int(q.get("area") or 0) or None
    except ValueError:
        area = None
    try:
        return evalexport.export(app.db, ws, area)
    except evalexport.ExportError as e:
        raise ApiError(400, str(e)) from e
