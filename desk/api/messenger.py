"""서버 API: 💬 메신저 (0.6.115~, 메신저 개편 1단계 — 선생님 2026-12-04 "수신함을 메신저함으로… 기능은 쿨메신저 사용").

- 주소록: 켜진 쿨메신저 조직도를 읽기만 해서 앱 DB(cool_people)에 담아 둠. 쿨메신저가 꺼져 있어도 목록은 보임.
  [↻ 새로 읽기]를 누르거나, 하루 지난 목록이면 화면을 열 때 저절로 다시 읽음.
- 쪽지 쓰기·답장(0.6.134): 메신저 오른쪽 칸에서 다 쓰고 [보내기] → /api/messenger/send 가 쿨메신저 쓰기 창을 뒤에서 채워
  [보내기]까지 (여러 명·첨부·답장 모두, 선생님 결정 '모두 바로 보내기'). /api/messenger/compose 는 창만 열어 두는 옛 길.
  0.6.136 파일 탐색기·문서 창에서 고른 업무 폴더 파일은 /api/messenger/attach-work 로 보낼 파일 꾸러미에 넣어 쓰기 칸에 붙임.
- 0.6.145 받은 쪽지의 첨부를 끌어 업무 폴더의 폴더에 놓으면 /api/messenger/save-attach 가 그 폴더에 저장
  (받아 둔 첨부는 옮기고, 아직이면 쿨메신저가 받게 한 뒤 — 학교 PC).
- 0.6.146 받은 쪽지의 첨부를 누르면 /api/messenger/open-attach 가 업무 폴더에 둔 그 파일 경로를 줌(아직이면 쿨메신저가 받아
  자동 분류 자리로, 색인에도 바로) → 화면이 떠 있는 문서 창으로 열고 창 머리 [↩ 답장에 첨부] (D-a 에서 이름 바꿈) (선생님 "첨부한 상태로 답장").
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


def recent_people(db, limit=8):
    """최근에 쪽지를 주고받은 선생님 이름 (새 것부터, 0.6.181 [✉ 쪽지로] 작은 창의 첫 줄).
    조직도의 이름과 바로 맞게 이름만('김교사(김교사)'·'(김교사)1234' → '김교사'), 여러 명에게 보낸 쪽지는 한 분씩."""
    from .. import coolsend, extract
    out = []
    for r in db.query("SELECT body FROM items WHERE source IN ('cool', 'cool_sent') ORDER BY received_at DESC LIMIT 120"):
        text = (r["body"] or "").rstrip()
        came, sent = extract.P_MEMO_FROM.search(text), extract.P_MEMO_TO.search(text)
        raw = [came.group(1)] if came else re.split(r"[,;]", re.sub(r"\s*외\s*\d+\s*명\s*$", "", sent.group(1))) if sent else []
        for who in map(coolsend.clean_name, raw):
            if who and who not in out:
                out.append(who)
        if len(out) >= limit:
            break
    return out[:limit]


@api("GET", "/api/messenger/people")
def messenger_people(app, q, body):
    return {"people": people_rows(app.db), "read_at": app.db.get_meta("cool_people_at", ""),
            "recent": recent_people(app.db), "stale": _stale(app.db), "can_read": bool(UI_FACTORY) or os.name == "nt"}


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


def _fresh_work_file(folder, rel):
    """색인 전 파일 (한글 편집기 [저장] 직후): 업무 폴더 안의 실제 파일일 때만 경로, 아니면 None."""
    if not folder:
        return None
    clean = rel.replace("\\", "/").strip("/")
    from .. import examlock
    if not clean or ".." in clean.split("/") or examlock.is_locked_rel(clean, examlock.current()):
        return None   # 🔒 시험 잠금 폴더 파일은 쪽지에 못 붙임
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
    people = _people(app, body.get("people"))
    need(people, "받는 사람을 골라 주세요")
    draft = coolcompose.Draft(people=people, title=text_field(body.get("title"), "제목", coolsend.TITLE_LIMIT),
                              body=text_field(body.get("body"), "내용", coolsend.BODY_LIMIT))
    try:
        got = _a11y_retry(app, lambda: coolcompose.fill(draft, ui=_ui(), send=False, log=app.db.log, via="메신저"))
    except coolsend.Busy as e:
        raise ApiError(409, str(e)) from e
    except coolsend.A11yOff as e:   # 0.6.125 본문을 넣으려다 쿨메신저 접근성이 꺼져 있음
        raise ApiError(423, str(e)) from e
    except coolsend.SendError as e:
        raise ApiError(400, str(e) + (" 쪽지 창은 PC 에 열어 두었습니다." if e.left_open else "")) from e
    return {"text": "쿨메신저 쪽지 창을 열었습니다. 쓰고 [보내기]를 눌러 주세요.", "notes": got["notes"]}


def _a11y_retry(app, send):
    """0.6.173 선생님 "단추를 누르지 않아도 되게": 쿨메신저가 접근성 옵션 없이 켜져 본문을 못 넣었으면(보낸 것 없음)
    묻지 않고 옵션을 붙여 다시 켠 뒤(1~2분, 쓰기 창이 열려 있으면 안 함) 한 번 더. 다시 켜지 못하면 그 까닭으로 A11yOff."""
    from .. import coolpower, coolsend
    try:
        return send()
    except coolsend.A11yOff:
        ok, text = (RESTART or coolpower.restart_with_a11y)()
        app.db.log(f"쿨메신저 다시 켜기(접근성 옵션, 보내다가 저절로): {text}", "info" if ok else "warn")
        if not ok:
            raise coolsend.A11yOff(f"쿨메신저가 접근성 옵션 없이 켜져 있어 다시 켜 보려 했지만 안 됐습니다: {text} 보낸 것은 없습니다.")
    return send()


def _received_memo(app, body, what):
    """화면이 준 item_id → (받은 쿨메신저 쪽지, 보낸 사람 글). 메시지관리함에서 그 쪽지를 찾을 때 씀."""
    from .. import extract
    item_id = body.get("item_id")
    need(isinstance(item_id, int) and not isinstance(item_id, bool), f"{what}할 쪽지가 잘못되었습니다")
    it = app.db.one("SELECT id, source, title, body, received_at FROM items WHERE id = ?", (item_id,))
    need(it, "없는 쪽지입니다", 404)
    need(it["source"] == "cool", f"쿨메신저로 받은 쪽지만 {what}할 수 있습니다")
    m = extract.P_MEMO_FROM.search((it["body"] or "").rstrip())
    sender = m.group(1).strip() if m else ""
    need(sender, "보낸 사람을 모르는 쪽지라 쿨메신저 메시지관리함에서 찾을 수 없습니다. 쿨메신저에서 직접 열어 주세요.")
    return it, sender


@api("POST", "/api/messenger/show")
def messenger_show(app, q, body):
    """쪽지 두 번 누르기 (0.6.134, 선생님 결정 ① '두 번 = 쿨메신저 창'): 쿨메신저 메시지관리함에서 그 쪽지를 골라 앞으로.
    쿨메신저에서 그 쪽지가 '읽음'으로 바뀜(선생님이 직접 연 것과 같음). 쪽지 보내기·첨부 받기와 겹치지 않게 같은 자물쇠."""
    from .. import coolsend
    it, sender = _received_memo(app, body, "열기")
    ui = _ui()
    if not coolsend._lock.acquire(blocking=False):
        raise ApiError(409, "쿨메신저로 쪽지를 보내거나 첨부를 받는 중입니다. 끝나면 다시 눌러 주세요.")
    try:
        ui.require()
        if not ui.show_memo(ui.main_window(), it["title"], it["received_at"], sender):
            raise coolsend.SendError("쿨메신저 메시지관리함을 앞으로 가져오지 못했습니다. 작업 표시줄에서 쿨메신저를 눌러 주세요.")
    except coolsend.SendError as e:
        raise ApiError(400, str(e)) from e
    finally:
        coolsend._lock.release()
    return {"text": "쿨메신저 메시지관리함에서 그 쪽지를 골라 두었습니다."}


OUTBOX = "cool_outbox"       # 보낼 파일을 잠깐 두는 곳 (data/cool_outbox/<번호>/<이름>), 하루 지나면 지움
OUTBOX_KEEP_HOURS = 24
WORK_FILE_MAX = 190 * 1024 * 1024   # 업무 폴더 파일 첨부 한도 (화면 업로드 한도와 같게)
P_UPLOAD_ID = re.compile(r"^[0-9a-f]{12}/[^/\\]{1,140}$")
SENT_CHECK = None   # 시험에서 가짜 보낸 쪽지 확인을 끼움 (replyneed.SentCheck 와 같은 before()/after())


def _outbox(app):
    return Path(app.config.data_dir) / OUTBOX


def _clean_outbox(app, now=None):
    """하루 지난 보낼 파일 꾸러미는 지움 (보낸 뒤 남은 것). 쓰던 쪽지에 붙어 있는 것은 둠."""
    import shutil
    from .. import msgdrafts
    folder, keep = _outbox(app), msgdrafts.kept_files(app.db)
    now = now or time.time()
    if not folder.is_dir():
        return
    for d in folder.iterdir():
        try:
            if d.name not in keep and d.is_dir() and now - d.stat().st_mtime > OUTBOX_KEEP_HOURS * 3600:
                shutil.rmtree(d, ignore_errors=True)
        except OSError:
            pass


@api("POST", "/api/messenger/upload", raw=True)
def messenger_upload(app, q, body):
    """💬 메신저에서 붙일 파일 하나 (0.6.134, 파일 그대로 받음): data/cool_outbox/<번호>/<이름> 에 두고 번호를 돌려줌.
    보낼 때는 이 번호만 받으므로 화면이 PC 의 아무 경로나 쿨메신저로 보내게 할 수 없음."""
    from .. import coolcompose
    raw = body.get(RAW_KEY)
    need(isinstance(raw, bytes) and raw, "붙일 파일이 비었습니다")
    name = coolcompose.clean_file_name(text_field(body.get("name"), "파일 이름", 200, True))
    need(name and Path(name).suffix.lower() != ".udb", "이 파일 이름은 붙일 수 없습니다")
    folder = _outbox(app)
    _clean_outbox(app)
    key = secrets.token_hex(6)
    dest = folder / key / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(raw)
    return {"id": f"{key}/{name}", "name": name, "size": len(raw)}


@api("POST", "/api/messenger/attach-work")
def messenger_attach_work(app, q, body):
    """업무 폴더 파일 하나를 쪽지에 붙이기 (0.6.136, 문서 창 아이콘·파일을 메신저에 끌어 놓을 때): 업로드와 같은 꾸러미
    (data/cool_outbox/<번호>/<이름>)에 복사해 번호를 돌려줌. 색인에 있는 파일, 또는 한글 편집기로 방금 업무 폴더에 저장해
    아직 색인 전인 파일만 받음 (업무 폴더 밖·폴더·.udb 는 안 됨).
    D-a(12-09 흐름 검토 '만든 문서를 쪽지에 못 붙임'): path 대신 output(문서 작성 '만든 문서' 이름)도 받음."""
    import shutil
    from .. import coolcompose, filetags, folderdoc
    from .files import _folderdoc_dir
    output = text_field(body.get("output"), "만든 문서", 200)
    rel = ""
    if output:
        try:
            src = folderdoc.output_path(_folderdoc_dir(app), output)
        except folderdoc.FolderDocError as e:
            raise ApiError(400, str(e)) from e
    else:
        rel = text_field(body.get("path"), "붙일 파일", 500, True)
        folder = app.config["folderdoc_folder"]
        try:
            src = Path(filetags.file_path(app.db, folder, rel))
        except filetags.TagError as e:
            src = _fresh_work_file(folder, rel)
            if not src:
                raise ApiError(400, str(e)) from e
    need(src.is_file(), "붙일 파일을 찾지 못했습니다")
    size = src.stat().st_size
    need(size <= WORK_FILE_MAX, "파일이 너무 큽니다 (190MB 까지)")
    name = coolcompose.clean_file_name(src.name)
    need(name and Path(name).suffix.lower() != ".udb", "이 파일은 붙일 수 없습니다")
    out = _outbox(app)
    _clean_outbox(app)
    key = secrets.token_hex(6)
    dest = out / key / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dest)
    if output:
        return {"id": f"{key}/{name}", "name": name, "size": size, "output": src.name}
    return {"id": f"{key}/{name}", "name": name, "size": size, "path": rel}


def _upload_paths(app, ids):
    need(isinstance(ids, list) and len(ids) <= 20, "붙일 파일은 20개까지입니다")
    out = []
    for i in ids:
        need(isinstance(i, str) and P_UPLOAD_ID.match(i), "붙일 파일이 잘못되었습니다")
        key, name = i.split("/", 1)
        f = _outbox(app) / key / name
        need(f.is_file() and f.parent.parent == _outbox(app), "붙일 파일을 찾지 못했습니다. 다시 붙여 주세요.")
        out.append(f)
    return out


def _people(app, picks, limit=30):
    need(isinstance(picks, list), "받는 사람을 골라 주세요")
    need(len(picks) <= limit, f"받는 사람은 {limit}명까지입니다")
    people = []
    for p in picks:
        need(isinstance(p, dict), "받는 사람이 잘못되었습니다")
        row = app.db.one("SELECT label, dept, name FROM cool_people WHERE label = ? AND dept = ?",
                         (text_field(p.get("label"), "받는 사람", 120, True), text_field(p.get("dept"), "부서", 120)))
        need(row, "주소록에 없는 사람입니다. [↻ 새로 읽기] 뒤 다시 눌러 주세요.")
        if row not in people:
            people.append(row)
    return people


FETCH = None   # 시험에서 가짜 첨부 받기(coolsend.fetch_attachments 와 같은 꼴)를 끼움


def _work_dir(app, sub, make=False):
    """화면이 준 업무 폴더 안 상대 경로 → (업무 폴더, 그 폴더). 바깥·없는 폴더·바로가기는 막음.
    make = 추천 칩 '+ 새 폴더'(업무 폴더에 아직 없는 올해 폴더, 가상 교사 점검 378-3): 없으면 만듦 (4단계까지, 쓸 수 없는 글자 거절)."""
    from .. import fileorg
    folder = app.config["folderdoc_folder"]
    need(folder and Path(folder).is_dir(), folder_off_text(app.config))   # F4: 꺼짐·안 고름을 구별해 알림
    root = Path(folder)
    sub = (sub or "").replace("\\", "/").strip("/")
    need(".." not in sub.split("/"), "업무 폴더 안 폴더에만 놓을 수 있습니다")
    d = root / sub if sub else root
    if make and sub and not d.exists():
        parts = sub.split("/")
        need(len(parts) <= 4, "새 폴더는 4단계 안쪽에만 만들 수 있습니다")
        need(all(x.strip() and not x.endswith((" ", ".")) and not fileorg.BAD_NAME.search(x) for x in parts),
             '폴더 이름에 쓸 수 없는 글자가 있습니다 (\\ / : * ? " < > |, 끝의 점·빈칸)')
        need(fileorg._inside(root.resolve(), d), "업무 폴더 안 폴더에만 놓을 수 있습니다")
        try:
            d.mkdir(parents=True)
        except OSError as e:
            raise ApiError(400, f"새 폴더를 만들지 못했습니다 ({e.strerror or type(e).__name__})") from e
    need(d.is_dir() and not d.is_symlink() and fileorg._inside(root.resolve(), d), "업무 폴더 안 폴더에만 놓을 수 있습니다")
    return root, d


def _new_folder(app, body):
    """폴더 고르기 창의 [＋ 새 폴더 만들어 저장] (0.6.181): 올해 학년도 폴더 아래에 만들고 그 상대 경로를 줌.
    이름에 \\ / : * ? " < > | 가 있거나 너무 길면 거절. 없으면 None (화면이 고른 폴더를 그대로 씀)."""
    from .. import fileorg
    name = text_field(body.get("new_name"), "새 폴더 이름", 60)
    if not name:
        return None
    need(not fileorg.BAD_NAME.search(name) and name not in (".", ".."), '폴더 이름에 쓸 수 없는 글자가 있습니다 (\\ / : * ? " < > |)')
    folder = app.config["folderdoc_folder"]
    need(folder and Path(folder).is_dir(), folder_off_text(app.config))   # F4: 꺼짐·안 고름을 구별해 알림
    org = getattr(app, "fileorg", None)
    by_year = org.ai_settings()["by_year"] if hasattr(org, "ai_settings") else True
    sub = f"{fileorg.school_year(time.time())}학년도/{name}" if by_year else name
    try:
        (Path(folder) / sub).mkdir(parents=True, exist_ok=True)
    except OSError as e:
        raise ApiError(400, f"새 폴더를 만들지 못했습니다 ({e.strerror or type(e).__name__})") from e
    return sub


def _rel(root, p):
    try:
        return Path(p).resolve().relative_to(Path(root).resolve()).as_posix()
    except (ValueError, OSError):
        return None


def _fetch_one(app, it, name, names):
    """아직 받지 않은 첨부: 쿨메신저가 받게 하고(메시지관리함 [모든파일 저장]) 고른 파일 하나.
    같이 받은 나머지 파일은 텔레그램으로 받을 때처럼 업무 폴더로 분류(쿨메신저 첨부 분류가 켜져 있으면)."""
    from .. import attachfile, coolsend, extract
    m = extract.P_MEMO_FROM.search((it["body"] or "").rstrip())
    sender = m.group(1).strip() if m else ""
    need(sender, "보낸 사람을 모르는 쪽지라 쿨메신저에서 첨부를 받을 수 없습니다. 쿨메신저에서 직접 저장해 주세요.")
    if not FETCH:
        need(os.name == "nt", "아직 받지 않은 첨부입니다. 학교 PC(쿨메신저가 켜진 윈도우)에서는 쿨메신저가 받아 옵니다")
    try:
        files = [Path(f) for f in (FETCH or coolsend.fetch_attachments)(it["title"], it["received_at"], sender,
                                                                         log=app.db.log, names=names)]
    except coolsend.SendError as e:
        raise ApiError(409 if isinstance(e, coolsend.Busy) else 400, str(e)) from e
    pick = (next((f for f in files if f.name == name), None)
            or next((f for f in files if attachfile.original_name(f.name) == name), None)
            or (files[0] if len(files) == 1 else None))
    others = [f for f in files if f != pick]
    if others and getattr(app, "attach_filer", None):
        try:
            app.attach_filer.file(others, app.db.one("SELECT id, title, ai_summary FROM items WHERE id = ?", (it["id"],)))
        except Exception as e:   # 분류가 안 돼도 받은 파일은 쿨메신저 받은 파일 폴더에 그대로
            app.db.log(f"쿨메신저 첨부 분류 오류: {type(e).__name__}", "warn")
    need(pick is not None and pick.is_file(), "쿨메신저가 받은 파일 중에 그 첨부를 찾지 못했습니다. 쿨메신저 받은 파일 폴더를 확인해 주세요.")
    return pick


def _attach_of(app, body, what):
    """화면이 준 {item_id, name} → (받은 쿨메신저 쪽지, 첨부 이름, 쪽지 글의 첨부 이름들, 받아 둔 기록 또는 None).
    받아 둔 기록은 파일이 그 자리에 있는 마지막 것. 이 쪽지의 첨부가 아니면 거절."""
    from .. import attachfile, coolmsg
    item_id = body.get("item_id")
    need(isinstance(item_id, int) and not isinstance(item_id, bool), f"첨부를 {what} 쪽지가 잘못되었습니다")
    it = app.db.one("SELECT id, source, title, body, received_at FROM items WHERE id = ?", (item_id,))
    need(it, "없는 쪽지입니다", 404)
    need(it["source"] == "cool", f"쿨메신저로 받은 쪽지의 첨부만 {what} 수 있습니다")
    name = text_field(body.get("name"), "첨부 이름", 255, True)
    names = coolmsg.files_in_text(it["body"])
    recs = [r for r in attachfile.for_item(app.db, it["id"]) if name in (r["name"], attachfile.original_name(r["name"]))]
    rec = next((r for r in reversed(recs) if Path(r["path"]).is_file()), None)
    need(rec or name in names, "이 쪽지의 첨부가 아닙니다")
    return it, name, names, rec


@api("POST", "/api/messenger/attach-suggest")
def messenger_attach_suggest(app, q, body):
    """첨부 옆 [📁 ○○에 저장] 이 가리킬 폴더 (0.6.181, 선생님 2026-12-07 "좀 더 간소화시켜").
    쪽지 글·파일 이름·지난 저장 자리를 보고 추천 폴더와 까닭을 줌 (AI 없이 규칙만, 저장은 save-attach)."""
    from .. import attachsuggest, extract
    it, name, names, rec = _attach_of(app, body, "저장할")
    m = extract.P_MEMO_FROM.search((it["body"] or "").rstrip())
    sender = m.group(1).strip() if m else ""
    return attachsuggest.suggest(app.db, app.config, getattr(app, "fileorg", None), item_id=it["id"],
                                 name=name, title=it["title"] or "", body=it["body"] or "", sender=sender)


@api("POST", "/api/messenger/save-attach")
def messenger_save_attach(app, q, body):
    """받은 쪽지의 첨부를 끌어 업무 폴더의 폴더에 놓기 (0.6.145, 선생님 2026-12-04 "쪽지의 첨부파일 클릭해서 드래그 앤 드롭 해서
    폴더에 저장"). 이미 받아 둔 첨부(attach_files)는 그 폴더로 옮기고(색인·태그 경로도 따라감), 아직이면 쿨메신저가 받게 한 뒤
    그 폴더로. 같은 이름이 있으면 '이름 (2)'. 덮어쓰지 않음."""
    import shutil
    from .. import fileorg
    it, name, names, rec = _attach_of(app, body, "저장할")
    root, dst_dir = _work_dir(app, _new_folder(app, body) or text_field(body.get("dir"), "폴더", 500), make=bool(body.get("make")))
    src = Path(rec["path"]) if rec else _fetch_one(app, it, name, names)
    if src.parent.resolve() == dst_dir.resolve():
        where = _rel(root, src) or src.name
        return {"ok": True, "path": where, "where": where, "fetched": not rec, "same": True}
    st = src.stat()
    dst = fileorg._free_name(dst_dir / src.name, set())
    a = _rel(root, src)
    try:
        if a is not None:   # 업무 폴더 안에서 옮김: 색인·태그·열어본 기록도 새 자리로
            os.rename(src, dst)
        else:               # 쿨메신저 받은 파일 폴더 등 바깥 → 업무 폴더 (다른 드라이브면 복사 뒤 원본 지움)
            shutil.move(str(src), str(dst))
    except PermissionError as e:
        raise ApiError(409, "파일이 열려 있습니다. 닫은 뒤 다시 끌어 놓아 주세요") from e
    except OSError as e:
        raise ApiError(400, f"폴더에 넣지 못했습니다 ({e.strerror or type(e).__name__})") from e
    rel = dst.relative_to(root).as_posix()
    if a is not None:
        app.fileorg._moved(root, [(a, rel)])
    at = datetime.now().strftime("%Y-%m-%d %H:%M")
    cat = rel.rsplit("/", 1)[0] if "/" in rel else ""
    if rec:
        app.db.execute("UPDATE attach_files SET name = ?, path = ?, category = ?, how = '직접', at = ? WHERE id = ?",
                       (dst.name, str(dst), cat, at, rec["id"]))
    else:
        app.db.execute("INSERT INTO attach_files(item_id, name, src, src_size, src_mtime, path, category, how, at) "
                       "VALUES(?, ?, ?, ?, ?, ?, ?, '직접', ?)", (it["id"], dst.name, str(src), st.st_size, st.st_mtime, str(dst), cat, at))
    app.db.log("쿨메신저 첨부를 고른 폴더에 저장함")
    return {"ok": True, "path": rel, "where": rel, "fetched": not rec}


OPEN_ORIGINAL = None   # 시험에서 가짜 '원래 프로그램으로 열기'(os.startfile 과 같은 꼴)를 끼움


def _into_work(app, it, src, root, rec=None):
    """업무 폴더 밖에 있는 첨부(쿨메신저 받은 파일 폴더 등) → 업무 폴더. 쿨메신저 첨부 자동 분류와 같은 자리
    (낱말·AI 분류 → 학년도/분류, 모르면 학년도/받은 파일). 자동 분류 설정이 꺼져 있어도 선생님이 연 첨부라 옮김."""
    import shutil
    from .. import attachfile, fileorg
    filer = getattr(app, "attach_filer", None)
    if filer:
        row = app.db.one("SELECT id, title, ai_summary FROM items WHERE id = ?", (it["id"],))
        for r in filer.file([src], row, on=True):
            p = Path(r["path"])
            if r["how"] != attachfile.FAILED and p.is_file() and _rel(root, p) is not None:
                if rec:   # 예전 기록(업무 폴더 밖)은 새 기록으로 바뀜
                    app.db.execute("DELETE FROM attach_files WHERE id = ?", (rec["id"],))
                return p
    need(src.is_file(), "받은 첨부 파일을 찾지 못했습니다. 쿨메신저 받은 파일 폴더를 확인해 주세요.")
    org = getattr(app, "fileorg", None)
    by_year = org.ai_settings()["by_year"] if hasattr(org, "ai_settings") else True
    year = fileorg.school_year(time.time())
    d = root / (f"{year}학년도/{attachfile.INBOX_DIR}" if by_year else attachfile.INBOX_DIR)
    st = src.stat()
    try:
        d.mkdir(parents=True, exist_ok=True)
        dst = fileorg._free_name(d / src.name, set())
        shutil.move(str(src), str(dst))   # 다른 드라이브면 복사 뒤 원본 지움
    except PermissionError as e:
        raise ApiError(409, "파일이 열려 있습니다. 닫은 뒤 다시 눌러 주세요") from e
    except (OSError, fileorg.OrgError) as e:
        raise ApiError(400, f"업무 폴더에 넣지 못했습니다 ({getattr(e, 'strerror', None) or type(e).__name__})") from e
    at = datetime.now().strftime("%Y-%m-%d %H:%M")
    if rec:
        app.db.execute("UPDATE attach_files SET name = ?, path = ?, category = '', how = ?, at = ? WHERE id = ?",
                       (dst.name, str(dst), attachfile.INBOX_DIR, at, rec["id"]))
    else:
        app.db.execute("INSERT INTO attach_files(item_id, name, src, src_size, src_mtime, path, category, how, at) "
                       "VALUES(?, ?, ?, ?, ?, ?, '', ?, ?)",
                       (it["id"], dst.name, str(src), st.st_size, st.st_mtime, str(dst), attachfile.INBOX_DIR, at))
    return dst


@api("POST", "/api/messenger/open-attach")
def messenger_open_attach(app, q, body):
    """받은 쪽지의 첨부 [열기] (0.6.146, 선생님 2026-12-04 "메신저에서 첨부파일 열면 팝업으로 첨부파일이 열리고 첨부한 상태로
    답장하는 기능"). 업무 폴더에 받아 둔 첨부면 그 자리, 아직 안 받았으면 쿨메신저가 받게 한 뒤(쿨메신저에서 그 쪽지가 '읽음'으로
    바뀜) 자동 분류 자리로 옮김. 색인에 바로 넣어 앱 안에서 열리게 하고 업무 폴더 경로를 돌려줌 → 화면이 떠 있는 문서 창으로 엶.
    original: true 면 앱 안에서 못 보는 종류(그림·hwp 아닌 옛 오피스 등)라 이 PC 의 원래 프로그램으로 엶 (윈도우)."""
    from .. import indexone
    it, name, names, rec = _attach_of(app, body, "열")
    folder = app.config["folderdoc_folder"]
    need(folder and Path(folder).is_dir(), folder_off_text(app.config))
    root = Path(folder)
    p = Path(rec["path"]) if rec else None
    fetched = p is None
    if p is None or _rel(root, p) is None:
        p = _into_work(app, it, p or _fetch_one(app, it, name, names), root, rec)
    rel = _rel(root, p)
    need(rel, "업무 폴더에 넣지 못했습니다")
    out = {"path": rel, "name": p.name, "ext": p.suffix.lower(), "fetched": fetched,
           "viewable": indexone.add(app.db, folder, p)}
    if body.get("original") is True:
        if not OPEN_ORIGINAL:
            need(hasattr(os, "startfile"), "원래 프로그램으로 열기는 학교 PC(윈도우)에서만 됩니다")
        (OPEN_ORIGINAL or os.startfile)(str(p))
        out["opened"] = True
    app.db.log("쿨메신저 첨부를 열었습니다" + (" (쿨메신저에서 받아 옴)" if fetched else ""))
    return out


@api("POST", "/api/messenger/send")
def messenger_send(app, q, body):
    """💬 메신저에서 다 쓴 쪽지를 쿨메신저로 보냄 (0.6.134, 선생님 2026-12-04 "메신저 웹앱 안에서 메신저 형태로다 만든 다음
    정보만 쿨메신저로 보내는건 어때" → 결정 '모두 바로 보내기'). 쿨메신저 쓰기 창을 앞으로 가져오지 않고 채워 [보내기]까지,
    여러 명·첨부·답장도. 보낸 뒤 쿨메신저 보낸 쪽지 기록에서 받는 사람·첨부를 맞춰 봄.
    {people:[{label,dept}], reply_to: 받은 쪽지 번호(있으면 [회신] 창 — 원래 글 인용), title, body, files:[올린 파일 번호],
     in_cool: true 면 [보내기]는 선생님이 쿨메신저 창에서 (선생님 "테스트 해보고 안되면" 되돌릴 길)}"""
    from .. import coolcompose, coolsend, replyneed
    people = _people(app, body.get("people") or [])
    files = _upload_paths(app, body.get("files") or [])
    text = text_field(body.get("body"), "내용", coolsend.BODY_LIMIT)
    title = text_field(body.get("title"), "제목", coolsend.TITLE_LIMIT)
    in_cool = body.get("in_cool") is True
    reply = None
    names = [p["name"] for p in people]
    if body.get("reply_to") is not None:
        it, sender = _received_memo(app, {"item_id": body.get("reply_to")}, "답장")
        reply = {"title": it["title"], "received_at": it["received_at"], "sender": sender}
        first = coolsend.clean_name(sender)
        same = app.db.query("SELECT label, dept, name FROM cool_people WHERE name = ?", (first,))
        more = [p for p in people if p["name"] != first]
        # 0.6.166: 조직도 글(이름·내선 번호)이 똑같으면 한 분이 여러 부서에 있는 것 → [회신]이 안 열릴 때 첫 부서로 새 쪽지
        one = same[:1] if len({r["label"] for r in same}) == 1 else []
        draft = coolcompose.Draft(people=one, more=more, title=title, body=text,
                                  files=[str(f) for f in files], reply_to=reply)
        names = [first] + [p["name"] for p in more]
    else:
        need(people, "받는 사람을 골라 주세요")
        draft = coolcompose.Draft(people=people, title=title, body=text, files=[str(f) for f in files])
    need(in_cool or text.strip(), "보낼 내용을 써 주세요")
    check = (SENT_CHECK() if SENT_CHECK else replyneed.SentCheck(app.config["coolmessenger_name"],
                                                                  app.config["coolmessenger_path"]))
    if not in_cool:
        check.before()
    try:
        got = _a11y_retry(app, lambda: coolcompose.fill(draft, ui=_ui(), send=not in_cool, full=True, log=app.db.log,
                                                        via="메신저 답장" if reply else "메신저"))
    except coolsend.Busy as e:
        raise ApiError(409, str(e)) from e
    except coolsend.A11yOff as e:   # 0.6.125 본문을 넣으려다 쿨메신저 접근성이 꺼져 있음
        raise ApiError(423, str(e)) from e
    except coolcompose.ReplyNotOpened as e:   # 0.6.166 화면이 같은 이름 분들 중 받을 분을 골라 새 쪽지로 다시 보냄
        why = (f"같은 이름이 {len(same)}명이라 받는 분을 골라 새 쪽지로 보내 주세요." if same else
               "보낸 분이 주소록에 없어 새 쪽지로도 보내지 못했습니다. 쿨메신저에서 직접 답장해 주세요.")
        raise ApiError(409, f"{e} 그래서 [회신](원래 글 인용) 대신 새 쪽지로 보내야 하는데, {why}",
                       extra={"new_memo": [{"label": r["label"], "dept": r["dept"], "name": r["name"]} for r in same]}) from e
    except coolsend.SendError as e:
        raise ApiError(400, str(e) + (" 쪽지 창은 PC 에 열어 두었습니다." if e.left_open else "")) from e
    if in_cool:
        return {"sent": False, "text": "쿨메신저 쪽지 창을 채워 두었습니다. 확인하고 [보내기]를 눌러 주세요.",
                "notes": got["notes"]}
    result = check.after(names, [f.name for f in files], text)
    app.db.log(f"메신저에서 보낸 쪽지 맞춰 보기: {result['state']}{f' (첨부 {len(files)}개)' if files else ''}", "info" if result["state"] == "ok" else "warn")
    if result["state"] == "ok":   # 실시간 감시(20~40초 뒤)를 기다리지 않고 대화·보낸 쪽지에 바로 (2026-12-29)
        replyneed.save_sent(app)
    for f in files:   # 보낸 파일 꾸러미는 지움 (쿨메신저가 이미 올렸음)
        try:
            f.unlink()
            f.parent.rmdir()
        except OSError:
            pass
    return {"sent": True, "text": "쿨메신저로 보냈습니다.", "notes": got["notes"], "check": result}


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
