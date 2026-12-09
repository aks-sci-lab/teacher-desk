---
name: td-embed-app
description: 다른 저장소의 웹앱을 teacher-desk 안에 새로 들여오거나(iframe), 들여오는 계획을 세울 때. "○○ 앱을 데스크 안에 통합" 같은 말을 들었을 때. 이미 들여온 채점 앱(web/exam)·교육과정 앱(web/curriculum, 스킬 td-curriculum)은 2026-12-08 부터 데스크에서 직접 고치므로 이 스킬 대상이 아님.
---

# 다른 웹앱을 데스크 안에 넣기 (점검·계획·동기화)

앞선 예: 교육과정(0.6.79 에 `tools/sync_curriculum.py` 로 들여왔다가 2026-12-08 끊음 — 지금은 스킬 `td-curriculum`), 수행평가 채점 앱(0.6.124, `docs/archive/REVAMP.md` 부록 H).

**들여온 뒤 원본과 끊기(2026-12-08 채점 앱 예)**: 선생님이 "여기서 독립적으로" 라고 하면 동기화 도구·`version.json`·지문 시험을 지우고, 판 표시는 데스크 판으로, 원본 저장소에서 아직 안 들어온 PR 은 patch 로 붙여 넣는다(`git diff origin/main...<갈래> -- app/index.html` 의 경로만 바꿔 `patch -p1`). 원본 저장소 PR 닫기·보관은 선생님께 따로 여쭙고 하지 않는다. 그 뒤 web/exam 고치는 법은 평가 앱 옮기기 계획(M1 에서 만들 td-exam-app 스킬).

## 1. 먼저 읽을 것 (그 앱 저장소는 읽기 전용으로)
아래 항목을 표로 만든다. 빠지면 나중에 깨진다.
```bash
A=<그 앱 폴더>; F=$A/app/index.html   # 단일 HTML 이면
grep -o '<script[^>]*src="[^"]*"' $F                       # 외부 스크립트·판
grep -n 'Content-Security-Policy' $F | cut -c1-1500          # 앱이 연결하는 곳(connect-src)
grep -oE "localStorage(\.[a-zA-Z_0-9]+|\.(get|set)Item\([^,)]{0,40})" $F | sort | uniq -c
grep -oE "(indexedDB\.open|dbOpen)\([^)]{0,60}|BroadcastChannel\([^)]*\)|navigator\.locks" $F | sort -u
grep -o 'fetch([^,)]\{0,80\}' $F | sort | uniq -c           # 밖으로 보내는 곳
for p in 'alert\(' 'confirm\(' 'prompt\(' 'showModal\(' 'document\.title' 'body\.classList' 'window\.(parent|top)'; do echo "$p $(grep -oE "$p" $F | wc -l)"; done
```
- 긴 한 줄짜리 코드는 `grep -n` 대신 작은 파이썬으로 앞뒤 200자씩 잘라 본다(scratchpad 에 스크립트, `python3 -I`).
- AI 호출이 한 곳으로 모이는지(감싸개 함수), API 키를 어디 두는지, 그림을 밖으로 보내는지, 가림이 몇 쪽까지인지 꼭 본다 → 데스크 규칙(AGENTS.md 'AI', '사진은 LM Studio')과 부딪히면 **선생님 질문으로** 적는다(조용히 정하지 않음).

## 2. 정해 둔 방법
- **가져오기 = 복사 + 동기화 도구**(`tools/sync_<이름>.py`). git subtree·빌드 단계는 안 씀(데스크는 빌드 도구 없음, 남의 저장소 기록·큰 zip 이 딸려 옴). 도구는 ① 원본 지문 확인 ② 복사 ③ 데스크용 패치(CSP·브리지 스크립트) — **고칠 자리를 못 찾으면 멈춤** ④ `version.json` 에 판 기록. 가짜 작은 파일로 시험(`tests/test_<이름>_sync.py`).
- **같은 주소(iframe `/<이름>/`)로 넣어도 되는 앱**: 우리 쪽에서 관리하는 코드, `script-src 'self'`(인라인 스크립트 없음), 학생 글을 화면에 많이 그리지 않음 — 교육과정이 이 경우(전용 CSP `CURRICULUM_CSP`, `X-Frame-Options: SAMEORIGIN`).
- **주소(출처)를 나눠야 하는 앱**: 인라인 스크립트·`onclick` 때문에 `'unsafe-inline'` 이 필요하거나, 학생 글·AI 답을 많이 그리는 큰 앱. 같은 출처 iframe 은 부모 화면(데스크 토큰)을 만질 수 있으므로 데스크가 `127.0.0.1:<포트+1>` 두 번째 문으로 그 앱만 주고, 데스크 토큰과 다른 토큰·좁은 API 만 연다. 브라우저 저장소도 저절로 나뉨. `sandbox`(allow-same-origin 없이)는 저장소가 안 돼서 못 씀.
- 앱이 직접 밖으로 못 나가게 CSP `connect-src` 는 `'self'`(+ jsdelivr 받기)만. AI 는 데스크 서버의 OpenAI 호환 주소 → `ai.ask`(가림) 로.

## 3. 함정
- 이 작업 PC 의 프록시가 `cdn.jsdelivr.net` 을 막는다(curl 이 000/403). jsdelivr `npm/` 주소의 판이 있는지는 **`npm view <패키지>@<판> version`** 으로 본다(npm 에 있으면 jsdelivr 에도 있음).
- SheetJS `xlsx` 0.19 이후(예: 0.20.3)는 npm 에 없다(npm 은 0.18.5 가 끝, 보안 문제 있음 → 내리지 말 것). `web/vendor/` 에 넣고 지문 확인 + AGENTS.md 예외는 선생님 확인 뒤.
- 원래 앱과 데스크 안 앱은 주소가 달라 **자료가 저절로 넘어오지 않는다** → 앱의 백업 저장·불러오기로 옮기는 안내를 계획에 넣는다. API 키는 백업에 없는지 확인.
- 다른 출처 iframe 안의 `alert`·`confirm`·`prompt` 는 지금 크롬·엣지에서 되지만, 실제 브라우저에서 한 번 확인(예전에 크롬이 막으려 한 적 있음). 안 되면 '↗ 새 창에서 열기'.
- 실제 학생 이름·학교 이름·PC 경로·드라이브 ID 를 문서·PR 에 쓰지 않는다.
