"""모양 의견: 디자인을 입힌 장에 의견을 달면 AI 가 그 장의 디자인 조각만 고침 (디자인 입히기 PR 4, 2026-12-28 선생님 "다음 단계").

내용 의견(desk/slidenotes.py)과 같은 칸·같은 표를 쓰고, 다른 것은 셋:
- 의견의 state 가 'shape'. 고치는 것은 조각뿐이라 글과 식은 바뀔 수 없음(slideclean 이 글자리가 모두 있는지 봄).
- 고친 것은 화면이 그려서 재 본 뒤에야 답이 됨(desk/slidedress.py 의 재기). 글이 넘치면 답 대신 까닭을 알림.
- 답은 고침 하나({"op": "dress", "html"}). 전과 후를 보고 [적용] 하면 판 하나라 ↶ 한 번에 돌아감.
"""
import json

from . import slidedress, slideedit, slidenotes, slidestore
from .lessonslides import SlideError


def _where(s, item):
    """의견을 단 곳을 AI 에게 말하는 글."""
    if m := slidenotes.P_SPOT.fullmatch(item):
        return f"누른 곳: 왼쪽 {m[1]}, 위 {m[2]}"
    return f"항목 {item}" if item else "장 전체"


def put(db, config, sid, page, sizes, say, pic=None):
    """그 장의 모양 의견을 한 번에 보냄. sizes·say·pic: 화면이 잰 글 크기, 지금 있는 문제, 지금 모습."""
    doc = json.loads(slidestore._row(db, sid)["doc"])
    s = doc["slides"][slideedit._index(doc, page)]
    slidenotes.can_shape(s)
    notes = db.query("SELECT id, item, text FROM lesson_slide_notes WHERE slide_id = ? AND page = ? AND state = 'shape' ORDER BY id", (sid, page))
    if not notes:
        raise SlideError("보낼 모양 의견이 없어요")
    slidenotes.free(db, config, sid, page, "dress")
    html = s["design"]["html"]

    def end(new, reply):
        with db.lock:
            slidestore._row(db, sid)
            slidenotes.answer(db, sid, page, s, [n["id"] for n in notes], reply[:1500], [{"op": "dress", "slide": page, "html": new, "need": False, "why": ""}] if new else [])

    slidedress.dresser(db, config).wish(sid, s, html, sizes, [(_where(s, n["item"]), n["text"]) for n in notes], say, pic, end)
