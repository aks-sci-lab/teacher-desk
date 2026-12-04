"""서버 API: 💬 메신저 (0.6.115~, 메신저 개편 1단계 — 선생님 2026-12-04 "수신함을 메신저함으로… 기능은 쿨메신저 사용").

- 주소록: 켜진 쿨메신저 조직도를 읽기만 해서 앱 DB(cool_people)에 담아 둠. 쿨메신저가 꺼져 있어도 목록은 보임.
  [↻ 새로 읽기]를 누르거나, 하루 지난 목록이면 화면을 열 때 저절로 다시 읽음.
- 쪽지 쓰기: 사람을 두 번 누르면 쿨메신저 쓰기 창을 엶 (coolcompose.fill, send=False → [보내기]는 선생님이 쿨메신저에서).
  0.6.131 파일 탐색기에서 고른 파일(files, 업무 폴더 색인 안 경로)도 함께 붙여 둠.
- 쪽지 목록은 /api/items?source=cool(받은)·cool_sent(보낸) 를 그대로 씀. 공문·직접 넣은 자료는 '받은 일'.
"""

import re
from pathlib import Path

from ..server import *  # noqa: F401,F403  공통 도우미(need·api·ApiError 등)

FRESH_HOURS = 20
P_LABEL = re.compile(r"^\(([^)]*)\)\s*([\d-]*)\s*(?:\((.*)\))?\s*$")   # '(이름)8661(교무기획2)'
UI_FACTORY = None   # 시험에서 가짜 쿨메신저 창을 끼움
RESTART = None      # 시험에서 가짜 [쿨메신저 다시 켜기]를 끼움


def _ui():
    from .. import coolcompose
    if UI_FACTORY:
        return UI_FACTORY()
    need(os.name == "nt", "쿨메신저 창 조작은 학교 PC(윈도우)에서만 됩니다")
    return coolcompose.ComposeUI()


def _split(label):
    """조직도 글 → (내선, 메모). '(홍길동)8661(교무기획2)' → ('8661', '교무기획2')."""
    m = P_LABEL.match(label or "")
    return (m.group(2) or "", m.group(3) or "") if m else ("", "")


def people_rows(db):
    rows = db.query("SELECT pos, label, dept, name FROM cool_people ORDER BY pos")
    for r in rows:
        r["ext"], r["note"] = _split(r["label"])
    return rows


def save_people(db, people):
    """[(글, 부서)] 를 통째로 바꿔 담음 (조직도 차례대로)."""
    from .. import coolsend
    with db.lock:
        db.conn.execute("DELETE FROM cool_people")
        db.conn.executemany("INSERT INTO cool_people(pos, label, dept, name) VALUES(?, ?, ?, ?)",
                            [(i, label, dept, coolsend.label_name(label)) for i, (label, dept) in enumerate(people)])
        db.conn.commit()
    db.set_meta("cool_people_at", datetime.now().strftime("%Y-%m-%d %H:%M"))


def _stale(db):
    at = db.get_meta("cool_people_at", "")
    try:
        return datetime.now() - datetime.strptime(at, "%Y-%m-%d %H:%M") > timedelta(hours=FRESH_HOURS)
    except (TypeError, ValueError):
        return True


@api("GET", "/api/messenger/people")
def messenger_people(app, q, body):
    return {"people": people_rows(app.db), "read_at": app.db.get_meta("cool_people_at", ""),
            "stale": _stale(app.db), "can_read": bool(UI_FACTORY) or os.name == "nt"}


@api("POST", "/api/messenger/people/refresh")
def messenger_people_refresh(app, q, body):
    """켜진 쿨메신저 조직도를 다시 읽음 (읽기만, 아무것도 누르지 않음)."""
    from .. import coolsend
    ui = _ui()
    try:
        ui.require(allow_locked=True)
        main = ui.main_window()
        ui.preflight(main)
        people = [(label, dept) for _, label, dept in ui.people(main)]
    except coolsend.SendError as e:
        raise ApiError(400, str(e)) from e
    except Exception as e:   # 창 읽기 실패는 종류만
        applog.exception("server", "쿨메신저 조직도 읽기 실패", e)
        raise ApiError(400, "쿨메신저 조직도를 읽지 못했습니다. 쿨메신저가 켜져 있는지 확인해 주세요.") from e
    need(people, "쿨메신저 조직도에서 사람을 찾지 못했습니다. 쿨메신저 메인 창의 조직도를 한 번 펼쳐 본 뒤 다시 눌러 주세요.")
    save_people(app.db, people)
    app.db.log(f"쿨메신저 주소록을 새로 읽었습니다 ({len(people)}명)")
    return messenger_people(app, q, body)


MAX_FILES = 20


def _work_files(app, rels):
    """파일 탐색기·문서 창에서 고른 업무 폴더 파일(업무 폴더 안 경로) → 실제 경로 (0.6.131 '쪽지에 첨부').
    색인에 있는 파일, 또는 한글 편집기로 방금 업무 폴더에 저장해 아직 색인 전인 파일만 받음 (업무 폴더 밖은 안 됨). 없으면 []."""
    if rels in (None, []):
        return []
    from .. import filetags
    need(isinstance(rels, list) and len(rels) <= MAX_FILES, f"첨부는 한 번에 {MAX_FILES}개까지 고를 수 있습니다")
    out = []
    for rel in rels:
        rel = text_field(rel, "첨부 파일", 500, True)
        try:
            out.append(str(filetags.file_path(app.db, app.config["folderdoc_folder"], rel)))
        except filetags.TagError as e:
            p = _fresh_work_file(app.config["folderdoc_folder"], rel)
            if not p:
                raise ApiError(400, str(e)) from e
            out.append(str(p))
    return out


def _fresh_work_file(folder, rel):
    """색인 전 파일 (한글 편집기 [저장] 직후): 업무 폴더 안의 실제 파일일 때만 경로, 아니면 None."""
    if not folder:
        return None
    clean = rel.replace("\\", "/").strip("/")
    if not clean or ".." in clean.split("/"):
        return None
    base = Path(folder).resolve()
    p = (base / clean).resolve()
    try:
        p.relative_to(base)
    except ValueError:
        return None
    return p if p.is_file() else None


@api("POST", "/api/messenger/compose")
def messenger_compose(app, q, body):
    """주소록 사람(들)에게 쿨메신저 쓰기 창을 열어 둠. [보내기]는 선생님이 쿨메신저 창에서."""
    from .. import coolcompose, coolsend
    picks = body.get("people")
    need(isinstance(picks, list) and 0 < len(picks) <= 30, "받는 사람을 골라 주세요")
    people = []
    for p in picks:
        need(isinstance(p, dict), "받는 사람이 잘못되었습니다")
        row = app.db.one("SELECT label, dept, name FROM cool_people WHERE label = ? AND dept = ?",
                         (text_field(p.get("label"), "받는 사람", 120, True), text_field(p.get("dept"), "부서", 120)))
        need(row, "주소록에 없는 사람입니다. [↻ 새로 읽기] 뒤 다시 눌러 주세요.")
        people.append(row)
    draft = coolcompose.Draft(people=people, title=text_field(body.get("title"), "제목", coolsend.TITLE_LIMIT),
                              body=text_field(body.get("body"), "내용", coolsend.BODY_LIMIT),
                              files=_work_files(app, body.get("files")))
    try:
        got = coolcompose.fill(draft, ui=_ui(), send=False, log=app.db.log, via="메신저")
    except coolsend.Busy as e:
        raise ApiError(409, str(e)) from e
    except coolsend.A11yOff as e:   # 0.6.125 본문을 넣으려다 쿨메신저 접근성이 꺼져 있음
        raise ApiError(423, str(e)) from e
    except coolsend.SendError as e:
        raise ApiError(400, str(e) + (" 쪽지 창은 PC 에 열어 두었습니다." if e.left_open else "")) from e
    return {"text": "쿨메신저 쪽지 창을 열었습니다. 쓰고 [보내기]를 눌러 주세요.", "notes": got["notes"]}


@api("POST", "/api/cool/restart")
def cool_restart(app, q, body):
    """[🔄 쿨메신저 다시 켜기] (0.6.125): 쪽지 본문을 못 넣었다(423)는 알림에서 누름.
    쓰기 창이 열려 있으면 손대지 않고, [종료] 신호로 끈 뒤 크롬 접근성 옵션을 붙여 켬 (1~2분, coolpower.restart_with_a11y)."""
    from .. import coolpower
    if not RESTART:
        need(os.name == "nt", "쿨메신저 다시 켜기는 학교 PC(윈도우)에서만 됩니다")
    ok, text = (RESTART or coolpower.restart_with_a11y)()
    app.db.log(f"쿨메신저 다시 켜기(접근성 옵션): {text}", "info" if ok else "warn")
    need(ok, text, 409)
    return {"text": text}
