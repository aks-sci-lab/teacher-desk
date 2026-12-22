"""서버 API: 되돌리기 기록 하나 (F5, 2026-12-08 '파일 정리 한 곳', desk/tidyhist.py).

- GET  /api/tidy/history?days=30 : 정리 기록·자동 정리·격리·첨부 자동 분류를 한 목록으로 (새것부터).
  줄마다 can_undo·why — 그 뒤 다시 옮겨진 파일은 '되돌릴 수 없음' 과 까닭.
- POST /api/tidy/history/undo {id} : 그 줄 되돌리기 (원래 되돌리기 함수로 넘김).
- POST /api/tidy/recent/open : 업무 폴더 맨 위 '_최근 정리된 파일' 바로 가기 폴더를 윈도우 탐색기로 엶 (12-16, desk/recentlinks.py).
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)


@api("GET", "/api/tidy/history")
def get_tidy_history(app, q, body):
    from .. import tidyhist
    try:
        days = max(1, min(int(q.get("days") or tidyhist.DAYS), 365))
    except ValueError:
        days = tidyhist.DAYS
    if not folder_on(app.config):   # F4 업무 폴더 쓰기 끔
        return {"items": [], "days": days}
    return {"items": tidyhist.entries(app.db, app.fileorg, days=days), "days": days,
            "can_open": os.name == "nt", "recent": _recent(app)}


def _recent(app):
    """'_최근 정리된 파일' 바로 가기 폴더: 켜져 있는지·지금 담길 파일 수 (화면의 [탐색기에서 보기] 단추)."""
    from .. import fileorg, recentlinks, tidy
    if not recentlinks.enabled(app.config):
        return {"on": False, "n": 0}
    try:
        root = tidy._root(app.fileorg)
    except fileorg.OrgError:
        return {"on": False, "n": 0}
    return {"on": True, "n": len(recentlinks.wanted(app.db, root)), "name": recentlinks.DIR_NAME}


@api("POST", "/api/tidy/recent/open")
def post_tidy_recent_open(app, q, body):
    """[탐색기에서 최근 정리된 파일 보기]: 바로 가기를 지금 목록에 맞춘 뒤 그 폴더를 윈도우 탐색기로 엶."""
    from .. import fileorg, recentlinks, tidy
    need(recentlinks.enabled(app.config), "자료 정리 또는 '최근 정리된 파일 바로 가기'가 꺼져 있어요 (⚙ 설정 › 📂 업무 폴더)", 400)
    try:
        root = tidy._root(app.fileorg)
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))
    need(os.name == "nt", "폴더 열기는 윈도우에서만 됩니다")
    recentlinks.refresh(app.db, app.config, root, force=True)
    d = recentlinks.folder(root)
    need(d.is_dir(), "최근 7일 동안 저절로 정리한 파일이 없어요", 404)
    import subprocess
    subprocess.Popen(["explorer", str(d)])   # noqa: S603 S607 — 업무 폴더 안 바로 가기 폴더만
    return {"ok": True}


@api("POST", "/api/tidy/history/undo")
def post_tidy_history_undo(app, q, body):
    from .. import fileorg, tidy, tidyhist
    eid = text_field(body.get("id"), "기록", 300, required=True)
    try:
        r = tidyhist.undo(app.db, app.fileorg, app.auto_tidy, eid)
    except fileorg.OrgError as e:
        raise ApiError(400, str(e))
    tidy._summary_cache.clear()
    return r
