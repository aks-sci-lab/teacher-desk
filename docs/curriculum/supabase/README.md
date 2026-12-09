# 교육과정 웹 수강신청 서버 규칙 (Supabase, 참고용)

> **2026-12-09 교육과정 C2-4 부터 업무 데스크는 이 서버를 쓰지 않습니다.** 웹 수강신청은 평가 클라우드(Firebase, 규칙 `desk/evalcloud.rules` 의 courses)로 옮겼습니다. 아래는 기록용입니다(공개 사이트 curriculum-planner 는 아직 이 서버를 씀).

교육과정 앱의 웹 수강신청이 예전에 쓰던 Supabase 서버 규칙(SQL)입니다. 2026-12-08 예전 저장소 `aks-sci-lab/curriculum-planner`(main b4d4cda)에서 **문서로만** 옮겨 왔습니다.

- 선생님 결정(2026-12-08): 수강신청 서버는 첫 실제 수강신청 전에 Firebase 로 옮깁니다(교육과정 C2). 이 SQL 은 그때 '무엇을 어떻게 막고 허락했는지'를 옮길 기준으로 읽습니다.
- 그래서 이 SQL 을 고치거나 서버에 다시 실행하지 않습니다(옛 SQL 다시 실행 금지 — 각 파일 머리 경고). SQL 시험(PGlite, npm 필요)도 가져오지 않았습니다. 필요하면 curriculum-planner b4d4cda 의 `tests/` 를 읽기 전용으로 봅니다.
- `proposed/` 는 서버에 적용하지 않은 초안입니다.
- 학생 이름·명렬은 서버로 보내지 않는 것이 원래 설계입니다(`../data-flow.md`).
