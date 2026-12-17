# B안 시안 그림·덧씌우기 도구 (2026-12-17)

맨 위 `DESIGN.md` 와 `docs/DESIGN-HANDOFF.md` 1-0 이 가리키는 그림입니다. 모두 가짜 자료(학생 김가온·이하늘, 교사 정한결, 가짜 날짜 금요일 10:55)로 찍었습니다.

- `{장면}_{크기}_{판}.webp` — 장면 `brief` 브리핑 · `msg` 메신저 · `settings` 설정 · `folder` 업무 폴더 창, 크기 `fhd` 24인치 1920×1080 · `lap` 노트북 150% 1280×640, 판 `0` 지금 앱 · `B` 선생님이 고른 B안.
- `시안도구/`: 지금 앱 위에 덧씌워 B안을 그리는 css·js(`themeB.css` 색·모양, `layout.css`·`layout.js` 오늘 띠·칸 판 채우기·큰 제목 줄, `redesign.css`·`redesign.js` 한글 글자·선 아이콘·칸 바꾸기·얼굴). **앱에 그대로 넣지 않습니다** — 값만 `web/css/tokens.css` 로, 모양은 화면별 css 로 다시 씁니다. 글자 크기는 시안 그대로(36·19px)라 맨 위 `DESIGN.md` '글자'와 다릅니다.
- 찍기: 가짜 자료 앱을 켜고(`docs/mockups/design-0.6.207/시험도구/run.py`, 포트 8851) `node 시안도구/cap_b.cjs <찍을 폴더> brief,msg fhd,lap 0,B`.
- 같은 비교를 한 장으로 본 페이지: https://claude.ai/artifact/7cJwfU2fgk9NHMJJkdrgpK (A안은 고르지 않아 여기 넣지 않음).
