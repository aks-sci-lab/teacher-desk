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
- `docs/CHANGELOG.md` 맨 아래 줄 끝은 `— 안티그래비티`.
- 마치거나 선생님이 멈추라 하면 `docs/HANDOFF.md` '지금 상태' 를 고쳐 커밋(나중에 Claude Code 가 이 파일만 보고 이어받음).
- 디자인 개편(색·틀·위쪽 탭·상태 줄·시간표 합치기 등)을 맡으면 `docs/DESIGN-HANDOFF.md` 를 먼저 읽는다.
