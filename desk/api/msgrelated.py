"""서버 API: 쪽지 창 '🔗 관련 자료' (선생님 2026-12-07 "관련 문서나 파일이 나오게").

- POST /api/messenger/related {item_id} : 그 쪽지 낱말로 고른 업무 폴더 파일 2~3개 (desk/memorelated.py, 색인만 읽음).
  맞는 파일이 없으면 빈 목록 → 화면은 줄을 보이지 않음. 연 파일·붙인 파일은 원래 API(문서 창·attach-work)를 그대로 씀.
- POST /api/messenger/related-feedback {item_id, path, good, how} : 선생님이 고른 것 기록 (12-08 "학습시키는건 가능해?").
  열어 봄·붙임 = 맞음, ✕ = 관련 없음. 이 PC 의 desk.db 에만 (desk/filefeedback.py), 다음 추천 순서에 반영.
"""

import re

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)


def _memo(app, body):
    from .. import extract
    item_id = body.get("item_id")
    need(isinstance(item_id, int) and not isinstance(item_id, bool), "쪽지가 잘못되었습니다")
    it = app.db.one("SELECT id, source, title, body FROM items WHERE id = ?", (item_id,))
    need(it, "없는 쪽지입니다", 404)
    need(it["source"] in ("cool", "cool_sent"), "쿨메신저 쪽지만 관련 자료를 찾습니다")
    m = extract.P_MEMO_FROM.search((it["body"] or "").rstrip())
    return it, (m.group(1).strip() if m else "")


def _sender_name(sender):
    """'(김가온)8661(교무기획2)' 같은 보낸 사람 글에서 이름만 (배우기 기록은 이름으로 맞춰 봄)."""
    m = re.search(r"[가-힣]{2,4}", sender or "")
    return m.group(0) if m else ""


@api("POST", "/api/messenger/related")
def messenger_related(app, q, body):
    return related_for(app, body.get("item_id"))


def related_for(app, item_id):
    """쪽지 하나의 관련 자료 (쪽지 창 '자료' 탭과 답장 칸 [어떤 파일을 붙일까요?] 맨 위가 같은 목록 — 12-08)."""
    from .. import attachfile, coolmsg, memorelated
    it, sender = _memo(app, {"item_id": item_id})
    text = it["body"] or ""
    names = list(coolmsg.files_in_text(text)) + [r["name"] for r in attachfile.for_item(app.db, it["id"])]
    return memorelated.related(app.db, app.config["folderdoc_folder"], it["title"] or "", text,
                               attach_names=names, sender=sender, item_id=it["id"])


@api("POST", "/api/messenger/related-feedback")
def messenger_related_feedback(app, q, body):
    from .. import filefeedback, memorelated
    it, sender = _memo(app, body)
    path = text_field(body.get("path"), "파일", 500, required=True)
    how = text_field(body.get("how"), "무엇을 했는지", 20) or ""
    need(how in ("open", "attach", "send", "dismiss"), "무엇을 했는지가 잘못되었습니다")
    who = _sender_name(sender)
    terms, _title, _years = memorelated.memo_terms(it["title"] or "", it["body"] or "", skip=(who, sender))
    ok = filefeedback.record(app.db, path, how != "dismiss", "memo", terms, sender=who, item_id=it["id"], how=how)
    return {"ok": ok}
