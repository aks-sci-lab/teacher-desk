"""서버 API: 쪽지 창 '🔗 관련 자료' (선생님 2026-12-07 "관련 문서나 파일이 나오게").

- POST /api/messenger/related {item_id} : 그 쪽지 낱말로 고른 업무 폴더 파일 2~3개 (desk/memorelated.py, 색인만 읽음).
  맞는 파일이 없으면 빈 목록 → 화면은 줄을 보이지 않음. 연 파일·붙인 파일은 원래 API(문서 창·attach-work)를 그대로 씀.
"""

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)


@api("POST", "/api/messenger/related")
def messenger_related(app, q, body):
    from .. import attachfile, coolmsg, extract, memorelated
    item_id = body.get("item_id")
    need(isinstance(item_id, int) and not isinstance(item_id, bool), "쪽지가 잘못되었습니다")
    it = app.db.one("SELECT id, source, title, body FROM items WHERE id = ?", (item_id,))
    need(it, "없는 쪽지입니다", 404)
    need(it["source"] in ("cool", "cool_sent"), "쿨메신저 쪽지만 관련 자료를 찾습니다")
    text = it["body"] or ""
    m = extract.P_MEMO_FROM.search(text.rstrip())
    names = list(coolmsg.files_in_text(text)) + [r["name"] for r in attachfile.for_item(app.db, it["id"])]
    return memorelated.related(app.db, app.config["folderdoc_folder"], it["title"] or "", text,
                               attach_names=names, sender=m.group(1).strip() if m else "")
