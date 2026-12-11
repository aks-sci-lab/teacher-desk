"""업무 데스크에서 쪽지를 열면 쿨메신저에서도 '읽음'으로 (선생님 2026-12-11 "쪽지 읽으면 쿨메신저에서 읽음으로 표시하도록 해").

어떻게: 쿨메신저 쪽지 파일(.udb)의 '안 읽음' 칸(IsUnRead)을 고치지 않습니다. 쿨메신저가 그 파일을 WAL 방식으로 쓰는 중이라
깨질 수 있고, 파일만 고치면 보낸 분 쪽 '수신확인'도 가지 않기 때문입니다 (docs/COOLMSG-FEATURES.md '하면 안 되는 것').
대신 쿨메신저 메시지관리함에서 그 쪽지 줄을 한 번 눌러 고릅니다 — 선생님이 쿨메신저에서 직접 누른 것과 같아서
쿨메신저가 스스로 읽음 처리(와 수신확인)를 합니다. 첨부 받기(coolfetch)·쪽지 두 번 누르기와 같은 길(find_row)을 씀.

- 데스크에서 처음 여는(안 읽은) 받은 쪽지만, 뒤에서 하나씩 차례로. 화면은 기다리지 않음.
- 이 앱이 연 메시지관리함은 화면 밖에서 열고 끝나면 닫음 (선생님이 열어 둔 창은 그대로). 입력 자리는 쓰던 창에 돌려줌.
- 쪽지 보내기·첨부 받기 중이면 끝날 때까지 기다렸다가 함 (같은 자물쇠).
- 쿨메신저가 꺼져 있거나 윈도우가 아니면 아무것도 하지 않음. 설정 cool_mark_read 로 끌 수 있음.
- '모두 읽음' 단추·새 쪽지 알림의 [모두 읽음]은 선생님이 실제로 본 것이 아니므로 쿨메신저에 옮기지 않음.
"""

import os
import queue
import threading

from . import extract, winui
from .coolwin import EXE, SendError, _lock

LOCK_WAIT = 120.0   # 쪽지 보내기·첨부 받기가 끝나길 기다리는 초 (넘으면 이번 것은 건너뜀)
QUEUE_MAX = 30      # 한꺼번에 많이 열어도 이만큼만 (나머지는 쿨메신저에서 그대로 안 읽음)
UI_FACTORY = None   # 시험에서 가짜 쿨메신저 창을 끼움

_q = queue.Queue(maxsize=QUEUE_MAX)
_worker = {"thread": None}
_guard = threading.Lock()


def memo_of(it):
    """받은 쿨메신저 쪽지면 (제목, 받은 시각, 보낸 사람). 아니면 None (보낸 쪽지·공문·보낸 사람 모름)."""
    if not it or it.get("source") != "cool":
        return None
    m = extract.P_MEMO_FROM.search((it.get("body") or "").rstrip())
    sender = m.group(1).strip() if m else ""
    if not sender or not it.get("received_at"):
        return None
    return it.get("title") or "", it["received_at"], sender


def _ui():
    if UI_FACTORY:
        return UI_FACTORY()
    from .coolcompose import ComposeUI
    return ComposeUI()


def _cool_running():
    if UI_FACTORY:
        return True
    if not winui.IS_WINDOWS or os.environ.get("DESK_NO_COOL_UI"):   # 시험 중(tests/__init__.py)에는 진짜 창을 건드리지 않음
        return False
    try:
        return bool(winui.top_windows(EXE, visible_only=False))
    except Exception:
        return False


def mark_read(title, received_at, sender, ui=None, log=None, wait=LOCK_WAIT):
    """메시지관리함에서 그 쪽지를 골라 쿨메신저가 읽음으로 바꾸게 함. 골랐으면 True.
    다른 쿨메신저 일이 wait 초 안에 안 끝나면 False (기록만)."""
    from .coolfetch import _close_opened
    ui = ui or _ui()
    if not _lock.acquire(timeout=wait):
        if log:
            log("쿨메신저 읽음 표시: 다른 쿨메신저 일이 길어져 이번 쪽지는 건너뜀 (쿨메신저에서는 안 읽음으로 남음)", "warn")
        return False
    manager, stop_guard = None, (lambda: None)
    try:
        ui.require()
        before = getattr(ui, "foreground", lambda: None)()
        stop_guard = getattr(ui, "guard_focus", lambda f: (lambda: None))(before)   # 관리함이 입력 자리를 가져가면 돌려줌
        main = ui.main_window()
        manager, _ = ui.find_row(main, title, received_at, sender)   # 찾아서 그 줄을 눌러 고름 = 쿨메신저가 읽음 처리
        return True
    except (SendError, winui.Unsupported) as e:
        if log:
            log(f"쿨메신저 읽음 표시 못 함: {e} (쿨메신저에서는 안 읽음으로 남음)", "warn")
        return False
    finally:
        stop_guard()
        _close_opened(ui, manager if manager is not None else getattr(ui, "opened_manager", None))
        _lock.release()


def _run(db):
    while True:
        try:
            title, received_at, sender = _q.get(timeout=60)
        except queue.Empty:
            with _guard:
                if _q.empty():
                    _worker["thread"] = None
                    return
            continue
        try:
            mark_read(title, received_at, sender, log=getattr(db, "log", None))
        except Exception as e:   # 뒤에서 도는 일: 무슨 일이 있어도 앱은 그대로 (기록만)
            try:
                db.log(f"쿨메신저 읽음 표시 멈춤: {type(e).__name__}", "warn")
            except Exception:
                pass


def request(app, it):
    """데스크에서 처음 연 받은 쪽지 → 뒤에서 쿨메신저 읽음 표시. 맡겼으면 True."""
    if not app.config.get("cool_mark_read", True):
        return False
    memo = memo_of(it)
    if not memo or not _cool_running():
        return False
    try:
        _q.put_nowait(memo)
    except queue.Full:
        return False
    with _guard:
        if _worker["thread"] is None:
            t = threading.Thread(target=_run, args=(app.db,), name="cool-mark-read", daemon=True)
            _worker["thread"] = t
            t.start()
    return True
