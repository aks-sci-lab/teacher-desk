---
name: td-usage-count
description: 계획을 세우거나 일의 순서를 정하기 전에 선생님 학교 PC 의 실제 앱 자료에서 기능별 쓰임새를 '개수만' 세어 볼 때. "실제로 얼마나 쓰는지 보고 순서를 정해", "쓰임새", "많이 쓰는 기능부터" 같은 말을 들었을 때. 클라우드 세션에서 선생님 PC 를 읽기만으로 이어, 이름·점수·글은 읽지 않고 표의 줄 수만 세는 순서·명령·함정.
---

# 학교 PC 실제 쓰임새를 개수만 세기

어떤 기능이 실제로 쓰이는지 알면 계획의 순서가 달라진다. 2026-12-28 에 세어 보니 손으로 넣어야 쓸모가 생기는 기능은 거의 0줄이고 저절로 채워지는 기능은 천 줄대였다. 그래서 그 계획은 저절로 채워지는 연결을 앞에 두었다.
가짜 자료 앱(스킬 `td-ui-check`)으로는 알 수 없는 것만 여기서 본다. 화면이 되는지는 가짜 자료로 본다.

## 지킬 선
- **읽기만, 개수만.** `COUNT(*)` 와, 앱이 정한 종류 값이 든 열(`kind`·`source`·`status`·`picked` 같은 것)별 개수만 뽑는다. 줄 내용(`SELECT *`)과 이름·제목·본문·사유·점수 열은 뽑지 않는다.
- **자료는 PC 밖으로 나가지 않는다.** 세는 명령은 선생님 PC 안에서 돌린다(`device_bash`). DB 파일을 클라우드로 가져오는 것(`device_stage_files`)은 하지 않는다.
- 숫자는 계획 문서에만 적는다(센 날짜와 함께). 저장소·시험·PR 에는 넣지 않는다.
- 실제 앱 폴더에는 아무것도 쓰지 않는다(`AGENTS.md` '선생님 PC').

## 순서
1. 선생님 PC 가 이어져 있는지 본다: `device_bash` 로 `ls "$HOME/mnt/"`. 앱 폴더가 안 보이면 `device_request_folder_access` 로 `AGENTS.md` '선생님 PC' 줄의 실제 앱 폴더를 **`read_only: true`** 로 한 번만 청한다(까닭 한 줄: 기능별 쓰임새를 개수만 세려고). PC 가 꺼져 있으면 선생님께 말씀드리고 기다린다.
2. 앱은 그 폴더 **안의 `teacher-desk/`** 에 있고, DB 는 `teacher-desk/data/desk.db` 이다.
3. 아래 명령으로 표마다 줄 수를 센다. 앱이 켜져 있어도 된다.
4. 더 가를 것이 있으면 그 표의 **열 이름만** 보고(`PRAGMA table_info(표)`), 종류 열로 나눠 센다.
5. '기능 · 센 수 · 뜻' 표로 계획 문서에 옮긴다. 숫자에서 순서 원칙을 한두 줄로 뽑는다.

## 명령 (선생님 PC 에서)
```bash
cd "$HOME/mnt/<앱 폴더 이름>/teacher-desk" && python3 - <<'EOF'
import sqlite3, pathlib
db = pathlib.Path("data/desk.db").resolve()
con = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=5)   # 읽기 전용으로 엶
names = [r[0] for r in con.execute(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
rows = [(n, con.execute(f'SELECT COUNT(*) FROM "{n}"').fetchone()[0]) for n in names]
print(" ".join(f"{n}={c}" for n, c in rows))
q = lambda s: con.execute(s).fetchall()
# 종류 열로 가르기: 값이 짧은 것만(앱이 정한 낱말) 보이게 길이로 한 번 더 막음
print(q("SELECT source, COUNT(*) FROM items WHERE length(source) <= 12 GROUP BY source"))
print(q("SELECT i.source, COUNT(*) FROM events e JOIN items i ON i.id = e.item_id WHERE length(i.source) <= 12 GROUP BY i.source"))
EOF
```
PC 쪽에는 `python3` 만 있고 `sqlite3` 명령은 없다(2026-12-28).

## 표 읽는 법
| 알고 싶은 것 | 표와 조건 |
|---|---|
| 받은 쪽지·보낸 쪽지·공문·학사일정 자료 | `items` 의 `source` 별(`cool`·`cool_sent`·`edufine`·`school`). AI 요약은 `ai_summary` 가 빈 것이 아닌 줄, 읽음·끝냄은 `status` 별 |
| 자료에서 나온 날짜와 일정 | `events`. 고른 날짜는 `picked = 1`, 통째로 달력에 넣은 자료는 `items.registered = 1` |
| 할 일 | `todos` |
| [수업] | `lesson_courses`(과목)·`lesson_steps`(차시)·`lesson_done`(진도 체크)·`lesson_evals`(평가 줄) |
| [평가] | `eval_subject`(과목)·`eval_area`(영역)·`eval_run`(반별 평가 날짜)·`eval_answer`(태블릿 답)·`eval_absent`(결시)·`eval_seteuk`(세특) |
| 학급·출결 | `students`·`passes`(증)·`absences`(결석계)·`class_tasks`(제출물)·`class_counsel`(상담)·`attendance_marks`(출석 체크) |
| 그 밖 | `pumui_drafts`(품의)·`chat_log`와 `chat_memo`(AI 채팅과 기억)·`folder_files`(업무 폴더 색인)·`cool_people`(조직도)·`agent_runs`(에이전트) |

## 함정
- DB 는 앱 폴더 바로 아래가 아니라 `teacher-desk/data/` 에 있다. 자리가 틀리면 `unable to open database file` 이 난다.
- **`meta` 와 `*_kv` 표는 줄 수만 센다.** 열쇠 이름에도 파일 경로가 들어 있어, 찍으면 폴더 이름에 든 사람 이름이 따라 나온다(2026-12-28 에 겪음).
- 종류 열이 아닌 열(`title`·`text`·`category` 처럼 사람이 적는 열)로는 묶어 세지 않는다. 가짓수만 필요하면 `COUNT(DISTINCT 열)`.
- 표의 전체 줄 수를 그대로 기능의 쓰임새로 읽지 않는다. `events` 에는 쪽지·공문에서 나온 날짜 후보, 학사일정, 직접 넣은 일정이 한데 있다. 쪽지 것만 세려면 `items` 와 묶어 `source` 로 가른다(처음에 전체 줄 수를 쪽지 날짜로 적었다가 고쳤다).
- 학교 PC 의 앱은 main 보다 한두 판 늦을 수 있어 새 표가 아직 없기도 하다. 표 이름을 박아 넣은 줄은 위 줄 수 목록에 그 표가 있는지 보고 쓴다.
- 줄 수가 0 이면 '안 쓰는 기능'일 수도, '아직 내보내지 않은 기능(개발자 모드)'일 수도 있다. 뜻을 적기 전에 그 기능이 쓰는 화면에 나와 있는지 본다.
