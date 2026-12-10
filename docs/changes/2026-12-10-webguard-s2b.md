## CHANGELOG
- 요청 받기·보안 검사를 `desk/webguard.py` 로 옮김 — 뼈대 줄기 S2b(선생님 "현시점에서 리빌딩 한번 하는게 어떨까" → 카드 '뼈대만 단계적으로', 규칙 7 검토 반영): `desk/server.py` 의 HTTP 처리(make_handler·CSP·길 등록 @api·ApiError·읽기 전용 중 여는 길)를 자리만 옮기고 server.py 는 그 이름을 그대로 다시 내보냄(1,557 → 1,170줄, 천장 1,200). 지킴이 `tests/test_server_names.py`(공개 이름 184개·같은 물건·거꾸로 안 부름·시험이 새 모듈을 바꿔 끼움) — Claude Code
