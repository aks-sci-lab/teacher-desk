## CHANGELOG
- 미사용 기능 정리·처음 설정 도우미 간소화(선생님 "사용하지 않는 기능인데 남아있는 것 있는지 확인 / 처음 사용자 설정도 최대한 간소화"): 옛 'AI 질문' 화면(`views/ai.js`)·브라우저 내장 AI(`browser-ai.js`, `browser` 모드 — `desk/providers.py` 두 줄은 #1004 뒤 정리)·옛 '받은 자료' 목록 화면(`views/inbox.js` 중 미사용 부분·`initInbox`)·`/api/messenger/compose`·예전 1회성 실험 도구(`tools/trial_folder_index/`, `tools/web_h0_test.html`, `tools/coolsend_selftest.py`) 제거, 처음 실행 설정 도우미를 6+1단계에서 3단계(① 학교·학급 ② 업무 폴더·시간표·명단 ③ AI 쓰기+마치기)로 줄이고 낡은 설정 안내 경로 고침 — 안티그래비티

## WHATSNEW
- 처음 실행할 때 뜨는 설정 도우미를 7단계에서 3단계(학교·학급 → 업무 폴더·시간표·명단 → AI 쓰기)로 줄였어요. 쿨메신저 이름은 저절로 찾고, 에듀파인 공문 폴더는 업무 폴더를 고르면 함께 정해져요.
- 더 이상 쓰지 않는 옛 'AI 질문'·'받은 자료' 목록 화면과 브라우저 내장 AI 코드를 정리했어요.
