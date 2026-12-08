"""서버 API: 정리 기다리는 파일 (F3 '🧹 정리 N', 2026-12-09 '파일 정리 한 곳', desk/tidywait.py).

- GET  /api/tidy/waiting?count=1 : 단추 숫자만 {n, pending, new, old} (AI·업무 폴더 전체 훑기 없음)
- GET  /api/tidy/waiting[?old=1] : 팝업 칸 — 묻는 파일·새로 들어온 파일(줄마다 추천 폴더 2개)·예전 파일 수(old=1 이면 줄도)
- POST /api/tidy/waiting/keep {paths:[…]} : 새로 들어온 파일 [그대로] — 그 자리에 두고 다시 세지 않음
- POST /api/tidy/waiting/move {moves:[{path, dir}]} : [추천대로 모두 옮기기]·폴더 나무에 끌어 놓기. 한 줄씩 '직접 옮김'으로
  기록(다음 추천이 배움, 되돌리기 기록에 보임). 묻는 파일 승인·다른 곳·그대로 두기는 /api/tidy/auto/* 그대로.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)

MOVE_MAX = 200


@api("GET", "/api/tidy/waiting")
def get_tidy_waiting(app, q, body):
    from .. import tidywait
    if not (folder_on(app.config) and tidy_on(app.config)):   # F4 업무 폴더 쓰기·자료 정리 끔
        return {"n": 0, "pending": 0 if q.get("count") else [], "new": 0, "old": 0, "files": [], "off": True}
    if q.get("count"):
        return tidywait.count(app.db, app.fileorg, app.auto_tidy)
    try:
        return tidywait.waiting(app.db, app.fileorg, app.auto_tidy, old=bool(q.get("old")))
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))


@api("POST", "/api/tidy/waiting/move")
def post_tidy_waiting_move(app, q, body):
    from .. import tidy
    moves = body.get("moves")
    need(isinstance(moves, list) and moves and len(moves) <= MOVE_MAX, "옮길 파일을 고르세요")
    done, failed = [], []
    for m in moves:
        if not isinstance(m, dict):
            continue
        path = text_field(m.get("path"), "파일", 500, required=True)
        d = text_field(m.get("dir"), "폴더", 500) or ""
        try:
            if m.get("new_name"):   # [다른 곳…] › '＋ 새 폴더 만들어 저장': 올해 학년도 폴더 아래 새 폴더 (쪽지 첨부 저장과 같은 규칙)
                from .messenger import _new_folder, _work_dir
                root, dst = _work_dir(app, _new_folder(app, m), make=True)
                d = dst.relative_to(root).as_posix()
            r = app.auto_tidy.move_file(path, d)
            row = app.db.one("SELECT id FROM auto_tidy WHERE dst = ? AND state = 'moved' AND how = '직접' ORDER BY id DESC LIMIT 1",
                             (r["path"],))
            done.append({"from": path, "path": r["path"], "undo": f"auto:{row['id']}" if row else ""})   # 알림의 [되돌리기]
        except (fileorg.OrgError, ApiError) as e:
            failed.append({"path": path, "why": str(e)})
    if done:
        tidy._summary_cache.clear()
    return {"moved": len(done), "done": done, "failed": failed}


@api("POST", "/api/tidy/waiting/keep")
def post_tidy_waiting_keep(app, q, body):
    from .. import tidywait
    paths = body.get("paths")
    need(isinstance(paths, list) and paths and len(paths) <= MOVE_MAX, "그대로 둘 파일을 고르세요")
    try:
        return {"kept": tidywait.keep(app.auto_tidy, [str(p) for p in paths if isinstance(p, str)])}
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))
