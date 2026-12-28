---
trigger: always_on
description: "교사 업무 데스크를 안티그래비티로 작업할 때만 덧붙는 것 (규칙은 AGENTS.md)"
---

# 안티그래비티 덧붙임

규칙은 `AGENTS.md`(저절로 읽음) 한 곳, 지금 상태는 `docs/HANDOFF.md`. **일을 시작하기 전에 `docs/HANDOFF.md` 를 읽는다.**

- 선생님 윈도우 PC 에서 돈다. 명령은 PowerShell 기준(`python` 이 없으면 `py`).
- **실제 앱 폴더·그 안의 `data/`·`config.json`·쿨메신저 설치 폴더는 열지도 고치지도 않는다.** 개발은 저장소를 따로 받은 폴더에서.
- 화면 확인도 가짜 자료로 띄운 개발용 앱만. 나이스·에듀파인·쿨메신저에 로그인하거나 무언가를 보내지 않는다.
- 다른 AI 가 연 PR 을 고칠 때는 그 브랜치에 이어서 커밋, 강제 푸시 금지.
- 바뀐 점 조각(`docs/changes/`, 모양은 그 폴더 `README.md`)의 CHANGELOG 줄 끝은 `— 안티그래비티`.
- 머지하지 않고 PR 까지. `VERSION`·CHANGELOG·WHATSNEW 는 고치지 않는다(머지·판 올리기는 Claude 머지 전용 스레드, `AGENTS.md` '일하는 흐름').
- 마치거나 선생님이 멈추라 하면 `docs/HANDOFF.md` 의 그 줄기 칸(3줄)을 바꿔 써서 커밋(나중에 Claude Code 가 이 칸만 보고 이어받음).
- 디자인 개선은 12-28 부터 안티그래비티가 맡는다. 디자인 일은 `docs/DESIGN-HANDOFF.md`(된 것·남은 일·피할 파일·선생님 취향)부터 읽고, 화면 규칙은 `docs/UI-RULES.md`·`DESIGN.md` 를 따른다.
