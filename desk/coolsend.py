"""쿨메신저로 쪽지 보내기·첨부 받기 — 예전 이름 그대로 부르는 입구 (0.6.5, 0.6.115 에 나눔).

텔레그램(desk/tg/cool.py·notify.py)·AI 채팅창(desk/api/ai.py)·점검 도구가 `coolsend.○○` 로 부르던 것을 그대로 둡니다.
실제 코드는 나눈 파일에 있습니다 (600줄 넘는 파일은 나눔):
- coolwin.py     쿨메신저 창 찾기·조직도·쓰기 창 누르기 (WinUI, 오류 종류, 이름 고르기)
- coolfetch.py   받은 쪽지 첨부 받기 (WinAttachUI, fetch_attachments)
- coolcompose.py 쓰기 창 채우기 하나로 (fill, Draft, ComposeUI) — 보내기는 모두 여기를 지남 (메신저 개편 0단계)
"""

from .coolcompose import ComposeUI, Draft, check_attachment, clean_file_name, fill, prepare_file  # noqa: F401
from .coolfetch import (ATTACH_LIMIT, DOWNLOAD_KEY, KEEP_PREFIX, LIST_WAIT, SAVE_WAIT, SETTLE,  # noqa: F401
                        WinAttachUI, dated_name, fetch_attachments, match_rows)
from .coolwin import *  # noqa: F401,F403
from .coolwin import _lock, _squash  # noqa: F401
from .coolwin import WinUI, clean_name, label_name


def find_people(name, ui=None):
    """조직도에서 이름이 같은 사람들 [{'label', 'dept', 'name'}] (부서로 구분)."""
    ui = ui or WinUI()
    ui.require(allow_locked=True)   # 잠금 중에도 받는 사람은 찾아 둠 (보내기는 잠금이 풀린 뒤, 0.6.28)
    want = clean_name(name)
    if not want:
        return []
    main = ui.main_window()
    return [{"label": label, "dept": dept, "name": want}
            for _, label, dept in ui.people(main) if label_name(label) == want]


def send(person, title, body, ui=None, log=None, via="텔레그램"):
    """person({'label','dept','name'})에게 쪽지 한 통을 [보내기]까지. 보냈으면 안내 글, 못 보냈으면 SendError.
    via: 기록에 남길 확인한 곳 (텔레그램 / AI 채팅창, 0.6.38). 0.6.115: 쓰기 창 채우기(coolcompose.fill) 하나로."""
    return fill(Draft(people=[person], title=title, body=body), ui=ui or WinUI(), send=True, log=log, via=via)["message"]


def find_dept(dept, me="", ui=None):
    """조직도에서 그 부서 사람 모두 [{'label','dept','name'}] — 나(me)는 뺌 (12-10 점검 부장 바 '○○부 선생님들께', 선생님 '한번에 보내게')."""
    ui = ui or WinUI()
    ui.require(allow_locked=True)
    want = "".join((dept or "").split())
    if not want:
        return []
    mine = clean_name(me) if me else ""
    out = [{"label": label, "dept": d, "name": label_name(label)}
           for _, label, d in ui.people(ui.main_window()) if "".join((d or "").split()) == want]
    return [p for p in out if not mine or p["name"] != mine]


def send_many(people, title, body, ui=None, log=None, via="AI 채팅창"):
    """여러 명에게 한 통 (부서 전체). 쓰기 창 채우기 하나(coolcompose.fill)로, 받는 사람 칩을 하나하나 확인한 뒤 [보내기]."""
    return fill(Draft(people=list(people), title=title, body=body), ui=ui or WinUI(), send=True, full=True, log=log, via=via)["message"]
