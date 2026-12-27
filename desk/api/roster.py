"""서버 API: 학교 전체 명렬 한 곳(2026-12-16 선생님 "앱 자체에 명렬 업로드 기능을 만들고 필요하면 명렬을 읽어 오도록").

명렬은 하나 — 채점 앱의 학년 명렬(exam_kv 'ROSTER', 학번·학년·반·번호·이름)을 앱 전체가 같이 씀.
평가·설문 반 채우기(desk/evalroster.py)·채점 앱·세특 초안(평가 자리 이름)이 여기서 읽음. 이 PC 의 desk.db 에만 있고
클라우드·AI·기록(log)에는 이름을 보내지 않음. 화면은 web/js/views/roster.js(설정 '일반'(학교 기본 정보)·평가 진행 화면에서 엶).
"""

import base64
import csv
import io

from ..server import *  # noqa: F401,F403  공통 도우미(need·api 등)
from .. import evalroster, xlsx

MAX_FILE = 5 * 1024 * 1024


def _table(body):
    """올린 파일(엑셀·CSV) 또는 붙여 넣은 글 → 줄마다 칸."""
    if body.get("file"):
        try:
            raw = base64.b64decode(body["file"], validate=True)
        except (ValueError, TypeError):
            raise ApiError(400, "파일을 읽지 못했어요.")
        need(len(raw) <= MAX_FILE, "명렬 파일이 너무 커요(5MB 까지).")
        name = str(body.get("name") or "").lower()
        if name.endswith(".xlsx"):
            try:
                sheets = xlsx.read(raw)
            except Exception:
                raise ApiError(400, "엑셀 파일을 읽지 못했어요. .xlsx 로 저장했는지 확인해 주세요.")
            return [r for sh in sheets for r in sh["rows"]]
        need(name.endswith((".csv", ".txt")), "엑셀(.xlsx)·CSV 파일만 올릴 수 있어요. .xls 는 엑셀에서 .xlsx 로 저장해 주세요.")
        for enc in ("utf-8-sig", "cp949"):
            try:
                text = raw.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        else:
            raise ApiError(400, "글자를 읽지 못했어요.")
        return list(csv.reader(io.StringIO(text))) if name.endswith(".csv") else evalroster.text_rows(text)
    text = body.get("text")
    need(isinstance(text, str) and 0 < len(text) <= 300_000, "명렬을 붙여 넣거나 파일을 골라 주세요.")
    return evalroster.text_rows(text)


@api("GET", "/api/roster")
def roster_state(app, q, body):
    """전체 명렬 요약(학년마다 반 수·학생 수) — 이름은 주지 않음."""
    evalroster.migrate(app.db, app.config, app.config.data_dir)
    return evalroster.summary(app.db, app.config)


@api("GET", "/api/roster/names")
def roster_names(app, q, body):
    """한 학년 명렬(반·번호·이름) — 이 PC 의 교육과정 창이 명렬 엑셀을 또 받지 않으려고 읽음. 밖으로 나가지 않음."""
    grade = str((q.get("grade") or [""])[0])
    need(grade in ("1", "2", "3"), "학년은 1~3 이에요")
    evalroster.migrate(app.db, app.config, app.config.data_dir)
    return {"students": [{"grade": grade, "classroom": str(r["ban"]), "number": str(r["no"]), "name": r["name"]}
                         for r in evalroster.desk_rows(app.db, app.config) if str(r["g"]) == grade]}


@api("POST", "/api/roster")
def roster_save(app, q, body):
    """전체 명렬 올리기: {text} 또는 {file(base64), name}, grade(학년이 없는 줄에 붙일 학년). 올린 학년만 바뀜."""
    grade = body.get("grade")
    need(grade in (None, "", 1, 2, 3), "학년은 1~3 이에요")
    rows = evalroster.parse_whole(_table(body), grade or None)
    need(rows, "명렬에서 학생을 찾지 못했어요. 한 줄에 '학번 이름' 또는 '학년 반 번호 이름'이 있어야 해요.")
    grades = evalroster.save_whole(app.db, app.config.data_dir, rows)
    app.db.log(f"전체 명렬: {'·'.join(f'{g}학년' for g in grades)} {len(rows)}명 올림")   # 이름은 남기지 않음
    return {**evalroster.summary(app.db, app.config), "saved": len(rows), "saved_grades": grades}
