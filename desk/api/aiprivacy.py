"""서버 API: 설정 → AI ② '보내기 전 개인정보 가리기' 에 보일 숫자 (2026-12-14) — 동작은 desk/privacynames.py.
desk/api/__init__.py 의 MODULES 목록으로 불러 길(@api)을 등록합니다."""

from ..server import *  # noqa: F401,F403
from .. import privacynames


@api("GET", "/api/ai/privacy")
def ai_privacy(app, q, body):
    """이 PC 가 이름을 알고 있어 가릴 수 있는 학생 수(명단별 개수만 — 이름·학번은 돌려주지 않음)."""
    return {"known": privacynames.counts(app.db, app.config)}
