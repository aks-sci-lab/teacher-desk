---
trigger: glob
globs: "web/js/hwp/**, web/js/views/hwpedit*.js, desk/api/hwpedit.py, tests/hwp*.mjs"
description: "한글(hwp·hwpx) 편집기(rhwp 엔진)를 고칠 때 알아야 할 것"
---

# 한글 편집기 고칠 때

- 엔진은 rhwp(`@rhwp/core`, Rust+WASM). 28MB WASM 은 jsdelivr 에서 받아 지문(sha256)을 확인한다. 글루 코드는 `web/vendor/rhwp`. `@rhwp/editor`(github.io iframe)는 쓰지 않는다.
- 화면: `web/js/hwp/core.js`(쪽 그리기·칸 묶기), `caret.js`(커서로 바로 쓰기), 서버 `desk/api/hwpedit.py`(저장·자동 저장·판 기록, 판은 이 PC `data/hwpedit_versions` 에만).
- 서식 지키기: 글자만 바뀌면 앞뒤 같은 글자는 두고 가운데만 바꿔 글자 모양을 지킨다. hwpx 는 XML 을 새로 써서 더 많이 바뀐다.
- 알려진 함정: rhwp 가 쪽 SVG 마다 자르기 틀 id 를 같은 번호로 다시 씀 → 쪽마다 앞붙이(`scopeSvgIds`, 0.6.58). 표 칸 안 글상자(칸 번호 65534)는 그림만 보이고 고칠 칸·커서에서 뺌(0.6.62). `createEmpty()` 뒤 `exportHwpx` 는 오류 → 빈 서식 파일로 시작.
- 단축키는 한글 프로그램과 같게: 표 만들기 Ctrl+M, Ctrl+Y 는 한글에서 '줄 지우기'라 다시 실행은 Ctrl+Shift+Z, 글자 모양 Alt+L, 문단 모양 Alt+T. 편집 막대 기본은 왼쪽.
- 고친 곳은 문서 위 색으로만 보이고, AI 제안은 AI 창 [넣기] 로만 들어간다.
- 엔진 시험은 `RHWP_DIR` 이 있을 때만 돈다. 화면 확인은 학교 양식 대신 가짜 hwp·hwpx 로.
- 남은 것: 저장본을 실제 한글 프로그램에서 열어 보기, 새 표 줄 높이 빠듯함, 합친 칸에 표 줄·칸 더하기는 막아 둠, 글상자 글은 아직 고칠 수 없음.
- 자세한 구조·엔진 함수·지난 함정·시험 법은 `.claude/skills/td-hwp-editor/` (SKILL.md 부터).
