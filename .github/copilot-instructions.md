# GitHub Copilot 작업 안내 (교사 업무 데스크)

**규칙은 모두 저장소 맨 위 `AGENTS.md` 한 곳에 있습니다. 먼저 끝까지 읽고 따르세요.** 지금 상태는 `docs/HANDOFF.md`.
여기에는 Copilot 에만 해당하는 것과, 코드 리뷰 때 꼭 볼 것만 적습니다.

## 리뷰·작업 때 꼭 볼 것 (어기면 PR 을 닫습니다)

1. 학생 이름·조퇴 사유·공문·쪽지가 로그·오류 문구·시험 자료·PR 설명에 들어가지 않았는지. `config.json`·`data/` 커밋 금지.
2. 외부 AI 로 가는 글은 `desk/ai.py` 의 `ai.ask` 한 곳으로만(직접 `urllib` 금지).
3. 텔레그램: 조퇴·외출 사유는 보내지 않음. 기능을 바꾸면 `desk/tg/common.py` 의 `BOT_MENU`·`SUBMENUS`·`HELP` 도.
4. 나이스 칸 채우기는 저장·제출 단추를 누르지 않음.
5. 서버 `127.0.0.1`·토큰·Host·Origin 검사를 약하게 하지 않음. Python 표준 라이브러리만, 화면은 빌드 도구 없이.
6. Copilot 은 PR 까지. 머지·버전은 `AGENTS.md` '일하는 흐름'대로(머지는 Claude 머지 전용 스레드가 함, `VERSION` 은 올리지 않음, 머지 = 바로 배포).

## Copilot 만

- 바뀐 점 조각(`docs/changes/`, 모양은 그 폴더 `README.md`)의 CHANGELOG 줄 끝은 `— Copilot`.
- 이슈 하나 = PR 하나. 관련 없는 파일 고치기·큰 이름 바꾸기·일괄 포맷 정리 금지(다른 PR 과 충돌).
- 선생님이 일 맡기는 법·맡길 거리 목록은 `docs/COPILOT.md`(사람용 안내라 작업 때 읽을 필요 없음).
