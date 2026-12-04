"""쿨메신저 중계 기능 검증 도구 (docs/COOLMSG-VERIFY-PLAN.md 용, 2026-12-04).

쿨메신저가 켜진 학교 PC 의 **개발 폴더**(저장소를 git 으로 받은 폴더)에서만 씁니다. 실제 앱 폴더에서는 쓰지 않습니다.

    py -X utf8 .claude/skills/td-coolmsg-verify/cool_verify.py <명령> [옵션]

읽기만 하는 명령 (아무것도 누르거나 입력하지 않음):
    tree [compose|main|manager|dialog|all]  창 안의 칸: 번호·종류·보임·크기·위치·포커스·기본 단추 (글자는 길이·가림만)
    chips                                    쓰기 창 받는 사람 칩 수·순서·가린 모양·names.txt 몇 번 줄과 맞는지
    watch [초]                               그동안 새로 뜨거나 사라진 쿨메신저 창·칩 수·포커스 변화 (선생님이 손으로 할 때)
    menu [초]                                그동안 뜬 오른쪽 클릭 메뉴의 명령 번호 (메뉴를 고르지 않음)
    udb                                      쪽지 파일(.udb) 읽기 전용 복사본: 받은·보낸 표 줄 수·마지막 줄의 시각·본인/[시험] 여부,
                                             마지막 줄의 예약 시각 채워짐·수신확인(AnswerBack) 모양·안 읽음 값, -wal 바뀐 시각
    where                                    쪽지 폴더·받은 파일 폴더가 있는지, OneDrive 안인지 (경로는 보여 주지 않음)
    lock [초]                                5초마다 화면 잠금·손 안 쓴 시간·맨 앞 창이 쿨메신저인지

    size [show]                              쓰기 창 크기·최소화·[전송]·제목·본문 칸이 잘리거나 가려졌는지

창을 조작하는 명령 (보내지 않음, [전송]은 절대 누르지 않음):
    type <줄번호[,줄번호…]|fake> [--sep semi|semi-tight|space|comma] [--cut K] [--how type|paste|settext]
         [--keys enter,tab,comma,semicolon,down,up] [--nth K] [--wait 초] [--enter-ok]
                                             받는 사람 칸에 names.txt 그 줄(여러 줄이면 구분 글자로 이어서, 또는 없는 이름)을 넣고 칩 변화를 봄
    size small [--w 가로 --h 세로] | min | restore [--reset]
                                             쓰기 창을 작게·최소화·처음 크기로 (처음 크기는 data/verify/size.json 에 기억)
    fill [--title-only]                          제목 칸(4362)에 시험 제목, 본문(크롬 칸)에 가짜 글 붙여넣기
    filebox <파일 경로> [...]                     열려 있는 '파일 열기' 창의 파일 이름 칸에 경로를 넣기만 ([열기]는 선생님이)
    reserve <분>                                 예약 날짜·시각 칸(1711)을 지금 + 분(6 이상)으로, 다시 읽어 확인

실제로 보내는 명령 (선생님이 대화에서 OK 한 뒤에만):
    send --teacher-ok [--expect-chips N] [--how click|key] [--inject sendinput|post] [--focus body|title] [--return-focus]
         칩이 모두 선생님 본인(names.txt 1번 줄)·제목 [시험]·예약 시각 5분 넘게 뒤일 때만 보냄.
         --how click  = [전송] 3249 진짜 마우스 클릭 (지금 coolsend 방법)
         --how key    = Ctrl+Enter: --inject sendinput(맨 앞 창에 진짜 키, 그 칸을 눌러 포커스) / post(그 칸에 키 메시지만, 창 상태 그대로)
         보낸 뒤: 쓰기 창 닫힘·걸린 초·새 창·보낸 쪽지 표 줄 수 변화, --return-focus 면 보내기 전 맨 앞 창으로 되돌려 봄

names.txt: 개발 폴더 data/verify/names.txt (data/ 는 커밋되지 않음). 한 줄에 이름 하나, 빈 줄 없이.
1번 줄 = 선생님 본인 이름, 2번 줄부터 = 선생님이 '쳐 보기만' 허락한 이름 (보내지 않음).
이 도구는 이름·제목·본문을 화면에 내지 않습니다 — 줄 번호와 맞음/안 맞음, 글자 수, 가린 모양(가·a·0)만.
쿨메신저 설치 폴더·쪽지 파일(.udb)·레지스트리에는 쓰지 않습니다 (.udb 는 임시 복사본을 읽기만).
"""

import argparse
import ctypes
import json
import os
import re
import struct
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

HERE = Path(__file__).resolve()
ROOT = Path(os.environ.get("DESK_ROOT") or HERE.parents[3])
sys.path.insert(0, str(ROOT))

from desk import VERSION, coolmsg, coolprofile, coolsend, winui  # noqa: E402

EXE = coolsend.EXE
OUT = ROOT / "data" / "verify"
NAMES = OUT / "names.txt"
FAKE = "검증용없는이름"
TEST_TITLE = "[시험] 업무 데스크 쿨메신저 검증"
TEST_BODY = "업무 데스크 쿨메신저 중계 기능 검증용 가짜 글입니다. 지워도 됩니다."
RICH = ("richedit20w", "richedit20a", "richedit50w")
COUNT_MSG = {"syslistview32": 0x1004, "listbox": 0x018B, "combobox": 0x0146, "systreeview32": 0x1105}
GWL_STYLE = -16
WS_TABSTOP, WS_DISABLED = 0x00010000, 0x08000000
ES_MULTILINE, ES_READONLY, ES_WANTRETURN = 0x0004, 0x0800, 0x1000
DM_GETDEFID, DC_HASDEFID = 0x0400, 0x534B
MN_GETHMENU, MF_BYPOSITION = 0x01E1, 0x0400
DTM_GETSYSTEMTIME, DTM_SETSYSTEMTIME, GDT_VALID = 0x1001, 0x1002, 0
SMTO_ABORTIFHUNG = 0x0002
KEYS = {"enter": 0x0D, "tab": 0x09, "down": 0x28, "up": 0x26, "comma": ",", "semicolon": ";"}
FILE_NAME_IDS = (1148, 1152)   # 윈도우 '파일 열기' 창의 파일 이름 칸 (새 모양 1148, 옛 모양 1152)
UNREAD_WORDS = ("안읽", "안 읽", "읽지 않", "읽지않", "unread")
SEPS = {"semi": "; ", "semi-tight": ";", "space": " ", "comma": ", "}   # 여러 이름을 한 번에 넣을 때 사이 글자
WM_KEYDOWN, WM_KEYUP = 0x0100, 0x0101
IDCANCEL = 2
SW_SHOWNOACTIVATE, SW_SHOWMINNOACTIVE = 4, 7
SWP_NOZORDER, SWP_NOACTIVATE = 0x0004, 0x0010
WS_THICKFRAME, WS_MINIMIZEBOX = 0x00040000, 0x00020000
SIZE_FILE = OUT / "size.json"   # 쓰기 창 처음 위치·크기 (숫자만)


class Stop(Exception):
    """안전 조건이 맞지 않아 아무것도 더 하지 않고 멈춤."""


def say(msg=""):
    print(msg, flush=True)


def yn(v):
    return "예" if v else "아니오"


# ---- 이름 (data/verify/names.txt — 화면에 내지 않음) ----
def names():
    try:
        raw = NAMES.read_bytes()
    except OSError:
        return []
    for enc in ("utf-8-sig", "cp949"):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    else:
        return []
    return [line.strip() for line in text.splitlines() if line.strip()]


def matched(text, people=None):
    """text 안에 들어 있는 names.txt 줄 번호들 (1부터)."""
    people = names() if people is None else people
    return [i + 1 for i, n in enumerate(people) if n and n in (text or "")]


def mask(s, limit=60):
    """글자 모양만: 한글 → 가, 영문 → a, 숫자 → 0, 다른 글자 → ?, 기호는 그대로."""
    out = []
    for c in (s or "")[:limit]:
        if "가" <= c <= "힣":
            out.append("가")
        elif c.isdigit():
            out.append("0")
        elif c.isascii() and c.isalpha():
            out.append("a")
        elif c.isalpha():
            out.append("?")
        else:
            out.append(c)
    return "".join(out) + ("…" if len(s or "") > limit else "")


def shape_of(v, limit=40):
    """글자 모양만 (cool_schema.py 와 같은 규칙): 한글 덩어리 → 가, 영문 → a, 숫자 → 9, 같은 것이 이어지면 하나로.
    이름·길이가 드러나지 않음 — 구분 글자(; , | : 등)만 보임."""
    if v is None:
        return "(없음)"
    s = v.decode("utf-8", "replace") if isinstance(v, bytes) else str(v)
    if not s.strip():
        return "(빈칸)"
    s = re.sub(r"[가-힣]+", "가", s)
    s = re.sub(r"[A-Za-z]+", "a", s)
    s = re.sub(r"[0-9]+", "9", s)
    s = re.sub(r"\s+", " ", s)
    s = re.sub(r"[^가a9 ;,|:()\[\]{}<>=&/\\._@#-]", "?", s)
    s = re.sub(r"\?+", "?", s)
    return s[:limit] + ("…" if len(s) > limit else "")


def pick_text(source, cut=None, sep="semi"):
    """'1' → names.txt 1번 줄, '2,3' → 2·3번 줄을 sep 글자로 이어서, 'fake' → 조직도에 없을 가짜 이름. cut 이면 각각 앞 K 글자만."""
    parts = [x.strip() for x in str(source).split(",") if x.strip()]
    if not parts:
        raise Stop("넣을 것은 names.txt 줄 번호(1, 2, … 또는 2,3) 또는 fake 입니다.")
    if sep not in SEPS:
        raise Stop("구분 글자는 " + ", ".join(SEPS) + " 중 하나입니다.")
    return SEPS[sep].join(pick_one(x, cut) for x in parts)


def pick_one(source, cut=None):
    if source == "fake":
        text = FAKE
    else:
        if not source.isdigit() or int(source) < 1:
            raise Stop("넣을 것은 names.txt 줄 번호(1, 2, …) 또는 fake 입니다.")
        people = names()
        if not people:
            raise Stop("data/verify/names.txt 가 없거나 비어 있습니다. 1번 줄에 선생님 본인 이름을 적어 주세요.")
        if int(source) > len(people):
            raise Stop(f"names.txt 에는 {len(people)}줄뿐입니다.")
        text = people[int(source) - 1]
    if cut:
        text = text[:cut]
    return text


def parse_keys(spec):
    keys = [k.strip().lower() for k in (spec or "").split(",") if k.strip() and k.strip().lower() != "none"]
    bad = [k for k in keys if k not in KEYS]
    if bad:
        raise Stop("모르는 키: " + ", ".join(bad) + " (쓸 수 있는 키: " + ", ".join(KEYS) + ")")
    return keys


# ---- 윈도우 (읽기만 하는 도우미) ----
if winui.IS_WINDOWS:
    from ctypes import wintypes

    u32 = winui.user32
    u32.SendMessageTimeoutW.restype = ctypes.c_ssize_t
    u32.SendMessageTimeoutW.argtypes = [wintypes.HWND, wintypes.UINT, ctypes.c_size_t, ctypes.c_ssize_t,
                                        wintypes.UINT, wintypes.UINT, ctypes.POINTER(ctypes.c_size_t)]
    u32.WindowFromPoint.restype = wintypes.HWND
    u32.WindowFromPoint.argtypes = [wintypes.POINT]
    u32.GetWindow.restype = wintypes.HWND
    u32.GetMenuItemCount.argtypes = [ctypes.c_void_p]
    u32.GetMenuItemID.restype = wintypes.UINT
    u32.GetMenuItemID.argtypes = [ctypes.c_void_p, ctypes.c_int]
    u32.GetMenuStringW.argtypes = [ctypes.c_void_p, wintypes.UINT, wintypes.LPWSTR, ctypes.c_int, wintypes.UINT]
    u32.MapVirtualKeyW.restype = wintypes.UINT
    u32.MapVirtualKeyW.argtypes = [wintypes.UINT, wintypes.UINT]
    u32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                 wintypes.UINT]
    u32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
    u32.IsIconic.argtypes = [wintypes.HWND]
    u32.SetForegroundWindow.argtypes = [wintypes.HWND]

    class GUITHREADINFO(ctypes.Structure):
        _fields_ = [("cbSize", wintypes.DWORD), ("flags", wintypes.DWORD), ("hwndActive", wintypes.HWND),
                    ("hwndFocus", wintypes.HWND), ("hwndCapture", wintypes.HWND), ("hwndMenuOwner", wintypes.HWND),
                    ("hwndMoveSize", wintypes.HWND), ("hwndCaret", wintypes.HWND), ("rcCaret", wintypes.RECT)]


def send_to(h, msg, wp=0, lp=0, timeout=1500):
    """메시지를 보내고 답을 받음 (쿨메신저가 멈춰 있으면 기다리지 않고 None). 포인터 없는 읽기용 메시지에만 씀."""
    res = ctypes.c_size_t()
    if not u32.SendMessageTimeoutW(h, msg, wp, lp, SMTO_ABORTIFHUNG, timeout, ctypes.byref(res)):
        return None
    return res.value


def style(h):
    return u32.GetWindowLongW(h, GWL_STYLE) & 0xFFFFFFFF


def depth(h, top):
    d, p = 0, h
    while p and p != top and d < 40:
        p = u32.GetParent(p)
        d += 1
    return d


def inside(h, top):
    p, n = h, 0
    while p and n < 40:
        if p == top:
            return True
        p = u32.GetParent(p)
        n += 1
    return False


def focus_of(h):
    """그 창을 가진 스레드의 포커스 칸 (읽기만)."""
    if not h:
        return None
    tid = u32.GetWindowThreadProcessId(h, None)
    info = GUITHREADINFO()
    info.cbSize = ctypes.sizeof(GUITHREADINFO)
    if not tid or not u32.GetGUIThreadInfo(tid, ctypes.byref(info)):
        return None
    return info.hwndFocus or None


def default_id(h):
    """대화상자의 기본 단추(Enter 가 누를 수 있는 단추) 번호. 없으면 0, 못 읽으면 None."""
    v = send_to(h, DM_GETDEFID)
    if v is None:
        return None
    return v & 0xFFFF if (v >> 16) & 0xFFFF == DC_HASDEFID else 0


def textlen(h):
    v = send_to(h, winui.WM_GETTEXTLENGTH)
    return -1 if v is None else int(v)


def exact_at(pt):
    return u32.WindowFromPoint(wintypes.POINT(*pt))


def applied_dpi():
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Control Panel\Desktop\WindowMetrics") as k:
            return int(winreg.QueryValueEx(k, "AppliedDPI")[0])
    except (OSError, ValueError, ImportError):
        return None


def tops(visible_only=False):
    return winui.top_windows(EXE, visible_only=visible_only)


def kind(ui, h):
    part = coolprofile.guess_part(ui.profile(), ui._lookup(h))
    return part if part != "other" else ("dialog" if winui.is_visible(h) else "other")


def short(ui, h):
    l, t, r, b = winui.rect(h)
    cls = winui.class_name(h)
    s = f"종류 {cls[:40]} 번호 {winui.ctrl_id(h)} 보임 {yn(winui.is_visible(h))} {r - l}x{b - t}"
    low = cls.lower()
    if low in COUNT_MSG:
        s += f" 항목 {send_to(h, COUNT_MSG[low])}"
    return s


def lists_inside(h):
    out = []
    for c in winui.children(h):
        low = winui.class_name(c).lower()
        if low in COUNT_MSG and winui.is_visible(c):
            out.append(f"{winui.class_name(c)} 항목 {send_to(c, COUNT_MSG[low])}")
    return out


def chip_windows(ui, compose, visible=True):
    """받는 사람·참조 칩 (지우기 단추 8010 이 바로 아래 붙은 창), 화면 순서(위→아래, 왼→오)."""
    cid = ui.ids["chip_delete"]
    out = [h for h in winui.children(compose)
           if winui.item_direct(h, cid) and winui.is_visible(h) == visible]
    return sorted(out, key=lambda h: (winui.rect(h)[1], winui.rect(h)[0]))


def rich_fields(compose):
    """받는 사람·참조 입력칸 후보 (보이는 RichEdit 칸), 위에서부터."""
    out = [h for h in winui.children(compose) if winui.is_visible(h) and winui.class_name(h).lower() in RICH]
    return sorted(out, key=lambda h: (winui.rect(h)[1], winui.rect(h)[0]))


def single_compose(ui):
    comps = ui.compose_windows()
    if len(comps) != 1:
        raise Stop(f"쿨메신저 쪽지 쓰기 창이 {len(comps)}개 열려 있습니다. 하나만 열어 두세요.")
    return comps[0]


def header(ui):
    prof = ui.profile()
    dpi = applied_dpi()
    say(f"업무 데스크 {VERSION} · {prof.describe()} · 화면 배율 "
        f"{str(round(dpi / 96 * 100)) + '%' if dpi else '모름'} · 화면 잠금 {yn(winui.screen_locked())}")


def control_row(ui, h, top, base, focus):
    l, t, r, b = winui.rect(h)
    st = style(h)
    cls = winui.class_name(h)
    row = {"depth": depth(h, top), "id": winui.ctrl_id(h), "class": cls, "visible": winui.is_visible(h),
           "enabled": not st & WS_DISABLED, "tabstop": bool(st & WS_TABSTOP),
           "w": r - l, "h": b - t, "x": l - base[0], "y": t - base[1], "textlen": textlen(h)}
    low = cls.lower()
    if low in RICH or low == "edit":
        row.update(multiline=bool(st & ES_MULTILINE), wantreturn=bool(st & ES_WANTRETURN),
                   readonly=bool(st & ES_READONLY))
    if low in COUNT_MSG:
        row["items"] = send_to(h, COUNT_MSG[low])
    if winui.item_direct(h, ui.ids["chip_delete"]):
        row["chip"] = True
    if focus and h == focus:
        row["focus"] = True
    return row


def row_line(row):
    flags = [k for k in ("chip", "focus", "multiline", "wantreturn", "readonly") if row.get(k)]
    return (f"{'  ' * row['depth']}{row['id']:>6} {row['class'][:34]:<34} 보임 {yn(row['visible'])} "
            f"사용 {yn(row['enabled'])} 탭 {yn(row['tabstop'])} {row['w']}x{row['h']} @({row['x']},{row['y']}) "
            f"글 {row['textlen']}" + (f" 항목 {row['items']}" if row.get("items") is not None else "")
            + (" [" + ",".join(flags) + "]" if flags else ""))


def dump(ui, top, save_as=None):
    base = winui.rect(top)
    focus = focus_of(top)
    rows = [control_row(ui, h, top, base, focus) for h in winui.children(top)]
    defid = default_id(top)
    say(f"\n== {kind(ui, top)} 창: 종류 {winui.class_name(top)} · {base[2] - base[0]}x{base[3] - base[1]} · 칸 {len(rows)}개 · "
        f"기본 단추 {defid if defid else '없음'}" + (" ← [전송] 입니다! Enter 조심" if defid == ui.ids["send"] else ""))
    for row in rows:
        say(row_line(row))
    if save_as:
        OUT.mkdir(parents=True, exist_ok=True)
        path = OUT / save_as
        path.write_text(json.dumps({"made": datetime.now().strftime("%Y-%m-%d %H:%M"), "part": kind(ui, top),
                                    "class": winui.class_name(top), "default_button": defid, "controls": rows},
                                   ensure_ascii=False, indent=1), encoding="utf-8")
        say(f"(저장: data/verify/{save_as} — 글자 없음, 커밋하지 않는 폴더)")
    return rows


def compose_extra(ui, compose):
    kids = [h for h in winui.children(compose) if winui.is_visible(h)]
    kinds = {winui.class_name(h) for h in kids}
    say(f"\n본문 칸: 크롬(Chrome_RenderWidgetHostHWND) {yn('Chrome_RenderWidgetHostHWND' in kinds)} · "
        f"나모(Internet Explorer_Server) {yn('Internet Explorer_Server' in kinds)}")
    base = winui.rect(compose)
    for i, h in enumerate(rich_fields(compose), 1):
        l, t, r, b = winui.rect(h)
        txt = winui.text(h)
        say(f"입력칸 후보 {i}(위에서 {i}번째): 번호 {winui.ctrl_id(h)} 종류 {winui.class_name(h)} {r - l}x{b - t} "
            f"@({l - base[0]},{t - base[1]}) 글 {len(txt)}자 모양 '{mask(txt)}' names 줄 {matched(txt) or '-'}")
    report_chips(ui, compose)


def report_chips(ui, compose):
    shown, hidden = chip_windows(ui, compose), chip_windows(ui, compose, visible=False)
    base = winui.rect(compose)
    say(f"받는 사람·참조 칩: 보임 {len(shown)}개 · 숨김 {len(hidden)}개")
    for i, h in enumerate(shown, 1):
        l, t, r, b = winui.rect(h)
        txt = winui.text(h)
        say(f"  칩 {i}: 글 {len(txt)}자 모양 '{mask(txt)}' · 괄호(부서 등) {yn('(' in txt)} · names 줄 {matched(txt) or '-'}"
            f" · {r - l}x{b - t} @({l - base[0]},{t - base[1]})")
    return shown


# ---- 지켜보기 (읽기만) ----
def state(ui):
    top = {h: winui.is_visible(h) for h in tops()}
    comps = [h for h, vis in top.items() if vis and winui.item(h, ui.ids["send"])]
    kids = {}
    for c in comps:
        for h in winui.children(c):
            kids[h] = (c, winui.is_visible(h))
    chips = sum(len(chip_windows(ui, c)) for c in comps)
    fg = winui.foreground()
    return {"top": top, "kids": kids, "chips": chips, "focus": focus_of(fg) if fg else None, "comps": comps}


def watch_loop(ui, seconds, prev=None, t0=None):
    """seconds 동안 0.2초마다 바뀐 것을 시각과 함께 적음. 마지막 상태와 첫 새 창이 뜬 시각(초)을 돌려줌."""
    t0 = t0 or time.monotonic()
    prev = prev or state(ui)
    first_new = None
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        time.sleep(0.2)
        now = state(ui)
        t = time.monotonic() - t0
        for h, vis in now["top"].items():
            if h not in prev["top"]:
                first_new = first_new if first_new is not None else t
                extra = lists_inside(h)
                say(f"{t:6.2f}초 + 새 쿨메신저 창: {short(ui, h)} · 칸 {len(winui.children(h))}개"
                    + (" · " + ", ".join(extra) if extra else ""))
            elif vis != prev["top"][h]:
                say(f"{t:6.2f}초 ~ 창 {'보임' if vis else '숨김'}: {short(ui, h)}")
        for h in prev["top"]:
            if h not in now["top"]:
                say(f"{t:6.2f}초 - 쿨메신저 창 사라짐")
        for h, (c, vis) in now["kids"].items():
            if h not in prev["kids"]:
                base = winui.rect(c)
                l, t2 = winui.rect(h)[:2]
                say(f"{t:6.2f}초 + 쓰기 창 안 새 칸: {short(ui, h)} @({l - base[0]},{t2 - base[1]})")
            elif vis != prev["kids"][h][1]:
                say(f"{t:6.2f}초 ~ 쓰기 창 안 칸 {'보임' if vis else '숨김'}: {short(ui, h)}")
        gone = [h for h in prev["kids"] if h not in now["kids"]]
        if gone:
            say(f"{t:6.2f}초 - 쓰기 창 안 칸 {len(gone)}개 사라짐")
        if now["chips"] != prev["chips"]:
            say(f"{t:6.2f}초 칩 수 {prev['chips']} → {now['chips']}")
        if now["focus"] != prev["focus"] and now["focus"]:
            f = now["focus"]
            say(f"{t:6.2f}초 포커스 → 번호 {winui.ctrl_id(f)} 종류 {winui.class_name(f)}")
        if prev["comps"] and not now["comps"]:
            say(f"{t:6.2f}초 !! 쓰기 창이 닫혔습니다")
        prev = now
    return prev, first_new


# ---- 명령 ----
def cmd_tree(ui, args):
    header(ui)
    every = tops()
    main = None
    try:
        main = ui.main_window()
    except coolsend.SendError:
        pass
    if args.part == "all":
        say(f"쿨메신저 최상위 창 {len(every)}개 (숨은 창 포함)")
        for h in every:
            l, t, r, b = winui.rect(h)
            own = u32.GetWindow(h, winui.GW_OWNER)
            say(f"  {kind(ui, h):8} 종류 {winui.class_name(h)[:44]:<44} 보임 {yn(winui.is_visible(h))} {r - l}x{b - t} "
                f"칸 {len(winui.children(h))}개 · 주인 창 {winui.class_name(own) if own else '-'}")
        if main:
            own = u32.GetWindow(main, winui.GW_OWNER)
            if own:
                say(f"메인 창의 주인 창(자동 끄기가 닫기를 보낼 창): 종류 {winui.class_name(own)} · 같은 프로그램 "
                    f"{yn(winui.pid_of(own) == winui.pid_of(main))} · 보임 {yn(winui.is_visible(own))} · "
                    f"쓰기 창 아님 {yn(not winui.item(own, ui.ids['send']))} · 관리함 아님 {yn(not winui.item(own, ui.ids['list']))}")
            else:
                say("메인 창의 주인 창: 없음")
        else:
            say("메인 창(조직도 3013)을 찾지 못함 — 로그인 전이거나 꺼져 있음")
        return 0
    if args.part == "main":
        targets = [main] if main else []
    else:
        targets = [h for h in every if winui.is_visible(h) and kind(ui, h) == args.part]
    if not targets:
        raise Stop(f"보이는 {args.part} 창이 없습니다.")
    for i, h in enumerate(targets, 1):
        dump(ui, h, f"tree-{args.part}-{i}-{datetime.now():%H%M%S}.json" if args.json else None)
        if args.part == "compose":
            compose_extra(ui, h)
    return 0


def cmd_chips(ui, args):
    compose = single_compose(ui)
    report_chips(ui, compose)
    for i, h in enumerate(rich_fields(compose), 1):
        txt = winui.text(h)
        say(f"입력칸 {i}: 남은 글 {len(txt)}자 모양 '{mask(txt)}'")
    return 0


def cmd_watch(ui, args):
    header(ui)
    say(f"{args.seconds:.0f}초 동안 지켜봅니다 (읽기만). 지금 쿨메신저에서 할 일을 해 주세요.")
    watch_loop(ui, args.seconds)
    say("끝.")
    return 0


def cmd_menu(ui, args):
    say(f"{args.seconds:.0f}초 안에 쿨메신저에서 오른쪽 클릭 메뉴를 열어 두세요 (항목은 고르지 마세요).")
    end, seen = time.monotonic() + args.seconds, set()
    while time.monotonic() < end:
        for h in tops(visible_only=True):
            if winui.class_name(h) != "#32768" or h in seen:
                continue
            seen.add(h)
            hm = send_to(h, MN_GETHMENU)
            if not hm:
                say("메뉴를 찾았지만 항목을 읽지 못함")
                continue
            n = u32.GetMenuItemCount(ctypes.c_void_p(hm))
            say(f"메뉴 항목 {n}개 (번호 · 글 — 결과 문서에는 번호와 우리 말 요약만):")
            unread = False
            for i in range(max(n, 0)):
                mid = u32.GetMenuItemID(ctypes.c_void_p(hm), i)
                buf = ctypes.create_unicode_buffer(256)
                u32.GetMenuStringW(ctypes.c_void_p(hm), i, buf, 256, MF_BYPOSITION)
                label = buf.value.replace("&", "")
                unread = unread or any(w in label.lower() for w in UNREAD_WORDS)
                say(f"  {('하위 메뉴' if mid == 0xFFFFFFFF else mid if mid else '구분선'):>8} · {label[:40]}")
            say(f"'안읽음' 낱말이 든 항목: {yn(unread)}")
        time.sleep(0.2)
    if not seen:
        say("그동안 오른쪽 클릭 메뉴가 뜨지 않았습니다.")
    return 0


def last_row_flags(conn, q, rowid, when=None):
    """마지막 줄의 깃발·예약·수신확인 (값이 아니라 숫자·채워짐·모양만). 열이 없으면 건너뜀."""
    have = {r[1] for r in conn.execute(f"PRAGMA table_info({q})")}
    cols = [c for c in ("ScheduledDate", "AnswerBack", "IsUnRead", "IsChecked", "MessageCategory", "MessageType", "DeletedDate")
            if c in have]
    if not cols:
        return ""
    vals = dict(zip(cols, conn.execute(f"SELECT {', '.join(coolmsg._q(c) for c in cols)} FROM {q} WHERE rowid = ?",
                                       (rowid,)).fetchone()))
    bits = []
    for c in cols:
        v = vals[c]
        if c in ("ScheduledDate", "DeletedDate"):
            filled = v not in (None, "", 0, "0")
            bit = f"{c} 채워짐 {yn(filled)}"
            sched = coolmsg.parse_when(v) if filled and c == "ScheduledDate" else None
            if sched and when:
                bit += f" (기록 시각보다 {round((sched - when).total_seconds() / 60)}분 뒤)"
            bits.append(bit)
        elif c == "AnswerBack":
            bits.append(f"AnswerBack 모양 '{shape_of(v)}'")
        else:
            bits.append(f"{c} {v if isinstance(v, int) else '?'}")
    return " · " + " · ".join(bits)


def cmd_udb(ui, args):
    folder = coolmsg.memo_dir()
    files = sorted(folder.glob("*.udb"), key=lambda p: p.stat().st_mtime, reverse=True) if folder.is_dir() else []
    say(f"쪽지 폴더: {'있음' if folder.is_dir() else '없음'} · .udb {len(files)}개 (이름은 선생님 이름이라 번호로만)")
    me = names()[:1]
    for n, path in enumerate(files, 1):
        st = path.stat()
        wal = Path(str(path) + "-wal")
        ws = wal.stat() if wal.exists() else None
        say(f"\n파일 {n}: {st.st_size // 1024}KB · 마지막 바뀜 {datetime.fromtimestamp(st.st_mtime):%m-%d %H:%M:%S}"
            + (f" · -wal {ws.st_size // 1024}KB 마지막 바뀜 {datetime.fromtimestamp(ws.st_mtime):%m-%d %H:%M:%S}" if ws else " · -wal 없음"))
        try:
            with coolmsg.Snapshot(path) as conn:   # 임시 폴더에 복사해 읽기만
                recv = coolmsg.detect(conn)
                sent = coolmsg.detect_sent(conn, recv)
                for label, info in (("받은 쪽지 표", recv), ("보낸 쪽지 표", sent)):
                    if not info:
                        say(f"  {label}: 못 찾음")
                        continue
                    q = coolmsg._q(info["table"])
                    top = conn.execute(f"SELECT MAX(rowid), COUNT(*) FROM {q}").fetchone()
                    line = f"  {label}: {top[1]}줄 · 마지막 rowid {top[0]}"
                    cols = [c for c in (info["date"], info["title"], info["sender"], info["receiver"], info["files"]) if c]
                    if cols and top[0]:
                        row = dict(zip(cols, conn.execute(
                            f"SELECT {', '.join(coolmsg._q(c) for c in cols)} FROM {q} WHERE rowid = ?", (top[0],)).fetchone()))
                        when = coolmsg.parse_when(row.get(info["date"])) if info["date"] else None
                        title = coolmsg._decode(row[info["title"]]) if isinstance(row.get(info["title"]), bytes) else str(row.get(info["title"]) or "")
                        line += f" · 마지막 줄 시각 {when:%m-%d %H:%M:%S}" if when else " · 마지막 줄 시각 모름"
                        line += f" · 제목이 [시험] 으로 시작 {yn(title.strip().startswith('[시험]'))}"
                        who = info["receiver"] if label.startswith("보낸") else info["sender"]
                        if who and me:
                            val = row.get(who)
                            val = coolmsg._decode(val) if isinstance(val, bytes) else str(val or "")
                            line += f" · {'받는' if label.startswith('보낸') else '보낸'} 사람에 본인(1번 줄) {yn(me[0] in val)}"
                            if label.startswith("보낸"):
                                parts = coolmsg.RECEIVER_SPLIT.split(coolmsg.clean_body(row.get(who)))
                                line += f" · 받는 사람 칸 조각 수 {len([x for x in parts if x.strip()])}"
                        if info["files"]:
                            line += f" · 첨부 이름 {len(coolmsg.file_names(row.get(info['files'])))}개"
                        line += last_row_flags(conn, q, top[0], when)
                    say(line)
        except coolmsg.CoolError as e:
            say(f"  읽지 못함: {str(e).splitlines()[0][:80]}")
    return 0


def cmd_where(ui, args):
    one = [Path(os.environ[k]) for k in ("OneDrive", "OneDriveCommercial", "OneDriveConsumer") if os.environ.get(k)]

    def under(p, bases):
        if not p:
            return False
        try:
            rp = Path(p).resolve()
        except OSError:
            return False
        for b in bases:
            try:
                rp.relative_to(Path(b).resolve())
                return True
            except (ValueError, OSError):
                pass
        return False

    md = coolmsg.memo_dir()
    udb = list(md.glob("*.udb")) if md.is_dir() else []
    say(f"쪽지 폴더(%LOCALAPPDATA%\\CoolMessenger\\Memo): {'있음' if md.is_dir() else '없음'} · .udb {len(udb)}개 · "
        f"OneDrive 안 {yn(under(md, one))}")
    say(f"OneDrive 폴더 설정(환경 변수): {len(one)}개")
    for i, b in enumerate(dict.fromkeys(one), 1):
        hits = [sub for sub in ("CoolMessenger", "Documents/CoolMessenger", "문서/CoolMessenger") if (b / sub).is_dir()]
        say(f"  OneDrive {i}: 안에 CoolMessenger 폴더 {yn(hits)}")
    appdata = os.environ.get("APPDATA")
    say(f"%APPDATA%\\CoolMessenger 폴더: {yn(appdata and (Path(appdata) / 'CoolMessenger').is_dir())}")
    down = coolsend.WinAttachUI().download_dir()   # 레지스트리 DownPath 읽기만
    ok = bool(down) and down.is_dir()
    say(f"받은 파일 폴더(DownPath): {'있음' if ok else '없음 또는 못 읽음'} · OneDrive 안 {yn(ok and under(down, one))} · "
        f"문서 폴더 안 {yn(ok and under(down, [Path.home() / 'Documents']))} · 바탕 화면 안 {yn(ok and under(down, [Path.home() / 'Desktop']))}")
    return 0


def cmd_lock(ui, args):
    say(f"{args.seconds:.0f}초 동안 5초마다 봅니다 (읽기만).")
    t0, end = time.monotonic(), time.monotonic() + args.seconds
    while time.monotonic() < end:
        fg = winui.foreground()
        mine = bool(fg) and fg in tops()
        say(f"{time.monotonic() - t0:5.0f}초 · 잠금 {yn(winui.screen_locked())} · 손 안 쓴 시간 {winui.idle_seconds():.0f}초 · "
            f"맨 앞 창 쿨메신저 {yn(mine)}")
        time.sleep(5)
    return 0


def check_key_target(ui):
    """키를 누르기 전: 맨 앞 창이 쿨메신저이고 포커스가 단추가 아님 ([전송]·[닫기]에 Enter 가 가지 않게)."""
    fg = winui.foreground()
    if not fg or fg not in tops():
        raise Stop("맨 앞 창이 쿨메신저가 아니라 키를 누르지 않았습니다.")
    f = focus_of(fg)
    if f and (winui.class_name(f).lower() == "button" or winui.ctrl_id(f) in (ui.ids["send"], ui.ids["close"])):
        raise Stop(f"포커스가 단추(번호 {winui.ctrl_id(f)})에 있어 키를 누르지 않았습니다.")


def press(key):
    v = KEYS[key]
    if isinstance(v, str):
        winui.type_text(v)
    else:
        winui.hotkey(v)


def cmd_type(ui, args):
    """받는 사람 칸에 넣어 보기. [전송]은 누르지 않음. Enter 는 선생님이 손으로 먼저 확인한 뒤(--enter-ok)만."""
    keys = parse_keys(args.keys)
    if "enter" in keys and not args.enter_ok:
        raise Stop("Enter 는 선생님이 받는 사람 칸에서 Enter 를 손으로 눌러 보고 '보내지지 않음'을 확인한 뒤에만 "
                   "(--enter-ok). 처음에는 names.txt 1번 줄(선생님 본인)로만 해 보세요.")
    text = pick_text(args.source, args.cut, args.sep)
    many = len([x for x in args.source.split(",") if x.strip()])
    ui.require()                      # 잠금이면 멈춤
    compose = single_compose(ui)
    ui.check_compose(compose)         # 보내기·닫기·제목 칸 번호·종류 점검 (다르면 멈춤)
    fields = rich_fields(compose)
    if args.id:
        fields = [h for h in fields if winui.ctrl_id(h) == args.id]
        if not fields:
            raise Stop(f"번호 {args.id} 인 입력칸이 없습니다.")
        field = fields[0]
    elif args.nth:
        if args.nth > len(fields):
            raise Stop(f"입력칸 후보가 {len(fields)}개뿐입니다.")
        field = fields[args.nth - 1]
    elif len(fields) == 1:
        field = fields[0]
    else:
        raise Stop(f"입력칸 후보가 {len(fields)}개입니다. 'tree compose' 로 받는 사람 칸을 확인하고 --nth 로 골라 주세요.")
    defid = default_id(compose)
    if defid == ui.ids["send"]:
        say("주의: 이 쓰기 창의 기본 단추가 [전송]입니다 (Enter 가 [전송]을 누를 수 있는 구조).")
    before = [winui.text(h) for h in chip_windows(ui, compose)]
    what = "없는 이름" if args.source == "fake" else f"names.txt {args.source}번 줄"
    if many > 1:
        what += f" ({many}개를 '{SEPS[args.sep]}' 로 이어서)"
    say(f"넣을 것: {what}{' (각각 앞 ' + str(args.cut) + '글자)' if args.cut else ''} ({len(text)}자) · 방법 {args.how} · "
        f"키 {keys or '없음'} · 칩 {len(before)}개에서 시작")
    ui.wake()
    if args.how != "settext":
        if not winui.bring_front(compose):
            raise Stop("쓰기 창을 앞으로 가져오지 못했습니다.")
        l, t, r, b = winui.rect(field)
        spots = [(l + int((r - l) * fx), t + int((b - t) * fy)) for fy in (0.5, 0.3, 0.7)
                 for fx in (0.97, 0.92, 0.85, 0.7, 0.5, 0.3, 0.1)]
        pt = next((p for p in spots if exact_at(p) == field), None)   # 칩·지우기 단추가 아닌 그 칸 자체
        if not pt:
            raise Stop("받는 사람 칸에서 칩이 덮지 않은 빈 자리를 찾지 못했습니다.")
        if winui.foreground() != compose:
            raise Stop("다른 창이 앞에 있어 멈췄습니다.")
        winui.click_at(*pt)
        time.sleep(0.3)
        f = focus_of(compose)
        if not f or not inside(f, field):
            raise Stop(f"누른 뒤 포커스가 받는 사람 칸이 아닙니다 (번호 {winui.ctrl_id(f) if f else '-'}).")
    t0 = time.monotonic()
    prev = state(ui)
    if args.how == "type":
        winui.type_text(text)
    elif args.how == "paste":
        saved = winui.get_clipboard_text()
        try:
            if not winui.set_clipboard_text(text):
                raise Stop("클립보드에 넣지 못했습니다.")
            winui.hotkey(winui.VK_CONTROL, ord("V"))
            time.sleep(0.3)
        finally:
            winui.set_clipboard_text(saved)
    else:
        say(f"WM_SETTEXT 뒤 다시 읽어 같음: {yn(winui.set_text(field, text))}")
    say(f"넣음 → {args.wait:.1f}초 지켜봄")
    prev, first = watch_loop(ui, args.wait, prev, t0)
    for key in keys:
        if not winui.is_window(compose) or not winui.is_visible(compose):
            break
        check_key_target(ui)
        say(f"{time.monotonic() - t0:6.2f}초 키 {key}")
        press(key)
        prev, first2 = watch_loop(ui, args.wait, prev, t0)
        first = first if first is not None else first2
    if not winui.is_window(compose) or not winui.is_visible(compose):
        say("!!! 쓰기 창이 닫혔습니다 — 보내졌을 수 있습니다. 더 하지 말고 선생님께 알리세요 (보낸 쪽지함·udb 로 확인).")
        return 3
    say(f"\n결과: 칩 {len(before)} → {len(chip_windows(ui, compose))}개 · 첫 새 창까지 "
        f"{'%.2f초' % first if first is not None else '새 창 없음'}")
    report_chips(ui, compose)
    txt = winui.text(field)
    say(f"입력칸에 남은 글 {len(txt)}자 모양 '{mask(txt)}'")
    return 0


def cmd_fill(ui, args):
    ui.require()
    compose = single_compose(ui)
    ui.check_compose(compose)
    ui.wake()
    say(f"제목 칸({ui.ids['title']})에 시험 제목 넣기(WM_SETTEXT 뒤 다시 읽어 확인): {yn(ui.set_title(compose, TEST_TITLE))}")
    if args.title_only:
        return 0
    ui.paste_body(compose, TEST_BODY)   # 못 하면 SendError (까닭 포함)
    say("본문(크롬 칸)에 가짜 글 붙여넣기: 함 — 크롬 칸이라 읽어서 확인할 수 없으니 화면에서 선생님이 확인")
    return 0


def cmd_filebox(ui, args):
    paths = []
    for p in args.paths:
        why = coolsend.check_attachment(p)
        if why:
            raise Stop(f"{len(paths) + 1}번째 파일: {why}")
        paths.append(str(Path(p).resolve()))
    dialogs = [h for h in tops(visible_only=True) if winui.class_name(h) == "#32770"
               and any(winui.item(h, i) for i in FILE_NAME_IDS) and not winui.item(h, ui.ids["send"])]
    if len(dialogs) != 1:
        raise Stop(f"쿨메신저의 '파일 열기' 창이 {len(dialogs)}개 보입니다. 선생님이 [파일첨부](1449)를 눌러 하나만 열어 두세요.")
    dlg = dialogs[0]
    box = None
    for cid in FILE_NAME_IDS:
        h = winui.item(dlg, cid)
        if h and winui.class_name(h) == "Edit":
            box = h
            break
        if h:
            box = next((c for c in winui.children(h) if winui.class_name(c) == "Edit" and winui.is_visible(c)), None)
            if box:
                break
    if not box:
        raise Stop("'파일 열기' 창에서 파일 이름 칸(Edit)을 찾지 못했습니다. 'tree dialog' 결과를 적어 주세요.")
    value = paths[0] if len(paths) == 1 else " ".join(f'"{p}"' for p in paths)
    ok = winui.set_text(box, value)
    say(f"파일 이름 칸: 번호 {winui.ctrl_id(box)} · 부모 번호 {winui.ctrl_id(u32.GetParent(box))} · 파일 {len(paths)}개 넣음 · "
        f"다시 읽어 같음 {yn(ok)} (경로는 보여 주지 않음). [열기]는 선생님이 눌러 주세요.")
    return 0


def cmd_reserve(ui, args):
    if args.minutes < 6:
        raise Stop("예약은 지금보다 5분 넘게 뒤여야 해서 6분 이상으로 합니다.")
    ui.require()
    compose = single_compose(ui)
    ui.check_compose(compose)
    cid = ui.profile().extra.get("reserve_date")
    dtp = winui.item(compose, cid) if cid else None
    if not dtp or winui.class_name(dtp) != "SysDateTimePick32":
        raise Stop(f"예약 날짜·시각 칸({cid})이 없습니다.")
    if not winui.is_visible(dtp):
        raise Stop(f"예약 칸({cid})이 숨어 있습니다. 먼저 선생님이 쓰기 창에서 [예약전송]을 켜 주세요.")
    when = (datetime.now() + timedelta(minutes=args.minutes)).replace(second=0, microsecond=0)
    st = struct.pack("<8H", when.year, when.month, (when.weekday() + 1) % 7, when.day, when.hour, when.minute, 0, 0)
    with winui.Remote(dtp) as r:   # 쿨메신저 쪽에 잠깐 자리를 잡아 SYSTEMTIME 을 건넴 (목록 읽기와 같은 방법)
        r.write(0, st)
        set_ok = send_to(dtp, DTM_SETSYSTEMTIME, GDT_VALID, r.base)
        r.write(64, b"\x00" * 16)
        got = send_to(dtp, DTM_GETSYSTEMTIME, 0, r.base + 64)
        back = struct.unpack("<8H", r.read(64, 16))
    same = got == GDT_VALID and back[:2] == (when.year, when.month) and back[3:6] == (when.day, when.hour, when.minute)
    say(f"예약 칸({cid})을 지금 + {args.minutes}분({when:%H:%M})으로: 보냄 {yn(set_ok)} · 다시 읽어 같음 {yn(same)}"
        " — 쿨메신저 화면에도 그 시각으로 보이는지 선생님이 확인")
    return 0


# ---- 창 크기 (최종 전달 때 쓰기 창을 작게·짧게 보이게 할 수 있는지) ----
def body_ctrl(ui, compose):
    return next((h for h in winui.children(compose)
                 if winui.class_name(h) == ui.profile().body_class and winui.is_visible(h)), None)


def client_box(h):
    rc = wintypes.RECT()
    u32.GetClientRect(h, ctypes.byref(rc))
    pt = wintypes.POINT(0, 0)
    u32.ClientToScreen(h, ctypes.byref(pt))
    return pt.x, pt.y, pt.x + rc.right, pt.y + rc.bottom


def shown_parts(compose, h):
    """(쓰기 창 안쪽에 다 들어감, 화면 안에 다 들어감, 가운데 점이 그 칸 — 다른 창이 덮지 않음)."""
    l, t, r, b = winui.rect(h)
    cl, ct, cr, cb = client_box(compose)
    vx, vy = u32.GetSystemMetrics(76), u32.GetSystemMetrics(77)
    vw, vh = u32.GetSystemMetrics(78), u32.GetSystemMetrics(79)
    return (cl <= l and ct <= t and r <= cr and b <= cb,
            vx <= l and vy <= t and r <= vx + vw and b <= vy + vh,
            inside(exact_at(((l + r) // 2, (t + b) // 2)), h))


def load_size():
    try:
        d = json.loads(SIZE_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return d if isinstance(d, dict) and all(isinstance(d.get(k), int) for k in ("x", "y", "w", "h")) else None


def window_state(compose):
    if u32.IsIconic(compose):
        return "최소화"
    l, t, r, b = winui.rect(compose)
    saved = load_size()
    small = bool(saved) and (r - l < saved["w"] - 4 or b - t < saved["h"] - 4)
    return ("맨 앞" if winui.foreground() == compose else "뒤(다른 창이 앞)") + (" · 작게" if small else "")


def report_size(ui, compose):
    saved = load_size()
    l, t, r, b = winui.rect(compose)
    st = style(compose)
    say(f"쓰기 창: {window_state(compose)} · {r - l}x{b - t}" + (f" (처음 {saved['w']}x{saved['h']})" if saved else "")
        + f" · 크기 바꾸는 테두리 {yn(st & WS_THICKFRAME)} · 최소화 단추 {yn(st & WS_MINIMIZEBOX)}")
    if u32.IsIconic(compose):
        say("  최소화 중이라 칸이 보이는지는 볼 수 없습니다.")
        return
    fields = rich_fields(compose)
    for label, h in ((f"[전송] {ui.ids['send']}", winui.item(compose, ui.ids["send"])),
                     (f"[닫기] {ui.ids['close']}", winui.item(compose, ui.ids["close"])),
                     (f"제목 {ui.ids['title']}", winui.item(compose, ui.ids["title"])),
                     ("본문", body_ctrl(ui, compose)),
                     ("받는 사람 칸(위 첫째)", fields[0] if fields else None)):
        if not h:
            say(f"  {label}: 없음")
            continue
        a, b2, c = shown_parts(compose, h)
        say(f"  {label}: 창 안쪽에 다 들어감 {yn(a)} · 화면 안 {yn(b2)} · 가운데가 그 칸(가려지지 않음) {yn(c)}")


def cmd_size(ui, args):
    """쓰기 창 크기 보기·바꾸기. 쿨메신저 설정은 바꾸지 않음 (창 위치·크기만). 끝나면 꼭 restore."""
    compose = single_compose(ui)
    if args.action == "show":
        report_size(ui, compose)
        return 0
    flags = SWP_NOZORDER | SWP_NOACTIVATE
    saved = load_size()
    if args.action in ("small", "min") and (not saved or args.reset):
        if u32.IsIconic(compose):
            raise Stop("최소화된 창은 처음 크기를 잴 수 없습니다. 'size restore' 뒤 다시 하세요.")
        l, t, r, b = winui.rect(compose)
        OUT.mkdir(parents=True, exist_ok=True)
        SIZE_FILE.write_text(json.dumps({"x": l, "y": t, "w": r - l, "h": b - t}), encoding="utf-8")
        saved = load_size()
        say(f"처음 크기 기억: {r - l}x{b - t} (data/verify/size.json — 'size restore' 로 되돌림)")
    if args.action == "small":
        if u32.IsIconic(compose):
            raise Stop("최소화되어 있습니다. 먼저 'size restore' 를 하세요.")
        l, t = winui.rect(compose)[:2]
        w, h = args.w or saved["w"] // 2, args.h or saved["h"] // 2
        if w < 120 or h < 80:
            raise Stop("너무 작습니다 (가로 120·세로 80 이상).")
        u32.SetWindowPos(compose, None, l, t, w, h, flags)
    elif args.action == "min":
        u32.ShowWindow(compose, SW_SHOWMINNOACTIVE)   # 최소화 (앞으로 가져오지 않음)
    else:
        if u32.IsIconic(compose):
            u32.ShowWindow(compose, SW_SHOWNOACTIVATE)
            time.sleep(0.3)
        if saved:
            u32.SetWindowPos(compose, None, saved["x"], saved["y"], saved["w"], saved["h"], flags)
        else:
            say("기억한 처음 크기가 없어 최소화만 풀었습니다.")
    time.sleep(0.4)
    report_size(ui, compose)
    return 0


# ---- 실제로 보내기 (선생님 OK 뒤, 본인에게만) ----
def reserve_left(ui, compose):
    """예약 시각 칸(1711)이 보이면 그 시각까지 남은 분, 숨었거나 못 읽으면 None (읽기만)."""
    cid = ui.profile().extra.get("reserve_date")
    dtp = winui.item(compose, cid) if cid else None
    if not dtp or winui.class_name(dtp) != "SysDateTimePick32" or not winui.is_visible(dtp):
        return None
    with winui.Remote(dtp) as r:
        r.write(0, b"\x00" * 16)
        got = send_to(dtp, DTM_GETSYSTEMTIME, 0, r.base)
        y, mo, _, d, hh, mi, ss, _ = struct.unpack("<8H", r.read(0, 16))
    if got != GDT_VALID:
        return None
    try:
        return (datetime(y, mo, d, hh, mi, ss) - datetime.now()).total_seconds() / 60
    except ValueError:
        return None


def sent_rows():
    """보낸 쪽지 표가 있는 가장 최근 .udb 의 보낸 쪽지 줄 수 (읽기 전용 복사본). 못 읽으면 None."""
    folder = coolmsg.memo_dir()
    files = sorted(folder.glob("*.udb"), key=lambda p: p.stat().st_mtime, reverse=True) if folder.is_dir() else []
    for path in files:
        try:
            with coolmsg.Snapshot(path) as conn:
                sent = coolmsg.detect_sent(conn, coolmsg.detect(conn))
                if sent:
                    return conn.execute(f"SELECT COUNT(*) FROM {coolmsg._q(sent['table'])}").fetchone()[0]
        except coolmsg.CoolError:
            continue
    return None


def wait_closed(compose, seconds):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if not winui.is_window(compose) or not winui.is_visible(compose):
            return True
        time.sleep(0.2)
    return False


def focus_into(ui, compose, target, which):
    """그 칸(제목 Edit 또는 본문 크롬 칸)의 빈 자리를 진짜 마우스로 한 번 눌러 포커스를 둠. 단추·받는 사람 칸이면 멈춤."""
    l, t, r, b = winui.rect(target)
    spots = [(l + int((r - l) * fx), t + int((b - t) * fy)) for fy in (0.5, 0.3, 0.7) for fx in (0.5, 0.8, 0.2)]
    pt = next((p for p in spots if inside(exact_at(p), target)), None)
    if not pt:
        raise Stop(f"{'본문' if which == 'body' else '제목'} 칸에서 누를 자리를 찾지 못했습니다 (가려졌거나 창이 작아 잘림).")
    if winui.foreground() != compose:
        raise Stop("다른 창이 앞에 있어 멈췄습니다.")
    winui.click_at(*pt)
    time.sleep(0.3)
    f = focus_of(compose)
    title = winui.item(compose, ui.ids["title"])
    if which == "title" and f != target:
        raise Stop(f"제목 칸을 눌렀는데 포커스가 다른 곳입니다 (번호 {winui.ctrl_id(f) if f else '-'}).")
    if which == "body" and f and (f == title or winui.class_name(f).lower() in RICH + ("button",)):
        raise Stop(f"본문을 눌렀는데 포커스가 본문이 아닙니다 (번호 {winui.ctrl_id(f)} 종류 {winui.class_name(f)}).")
    say(f"포커스: 번호 {winui.ctrl_id(f) if f else '-'} 종류 {winui.class_name(f) if f else '(다른 스레드 — 크롬 칸일 수 있음)'}")


def post_ctrl_enter(h):
    """Ctrl+Enter 를 그 칸에 키 메시지로만 보냄 (PostMessage — 맨 앞 창이 아니어도, 진짜 키보드 상태는 바뀌지 않음)."""
    def lparam(vk, up):
        v = 1 | ((u32.MapVirtualKeyW(vk, 0) & 0xFF) << 16) | (0xC0000000 if up else 0)
        return ctypes.c_int32(v).value
    ok = True
    for msg, vk, up in ((WM_KEYDOWN, winui.VK_CONTROL, False), (WM_KEYDOWN, winui.VK_RETURN, False),
                        (WM_KEYUP, winui.VK_RETURN, True), (WM_KEYUP, winui.VK_CONTROL, True)):
        ok = bool(u32.PostMessageW(h, msg, vk, lparam(vk, up))) and ok
        time.sleep(0.05)
    return ok


def return_focus(prev):
    """보내기 전 맨 앞 창으로 되돌려 봄 (클릭 없이: Alt 한 번 + SetForegroundWindow). 됐으면 True."""
    if not prev or not winui.is_window(prev):
        return None
    u32.keybd_event(winui.VK_MENU, 0, 0, 0)
    u32.keybd_event(winui.VK_MENU, 0, 2, 0)
    u32.SetForegroundWindow(prev)
    time.sleep(0.3)
    return winui.foreground() == prev


def send_guard(ui, args):
    """보내기 전 점검: 칩이 모두 본인·남은 글 없음·제목 [시험]·예약 시각 5분 넘게 뒤. 하나라도 아니면 멈춤."""
    me = names()[:1]
    if not me:
        raise Stop("names.txt 1번 줄(선생님 본인 이름)이 없습니다.")
    ui.require()
    compose = single_compose(ui)
    ui.check_compose(compose)
    shown, hidden = chip_windows(ui, compose), chip_windows(ui, compose, visible=False)
    texts = [winui.text(h) for h in shown]
    if hidden or len(texts) != args.expect_chips or not all(me[0] in t for t in texts):
        raise Stop(f"받는 사람이 선생님 본인만이 아니어서 보내지 않았습니다 (보이는 칩 {len(texts)}개, 숨은 칩 {len(hidden)}개, "
                   f"본인 칩 {sum(me[0] in t for t in texts)}개, 기대 {args.expect_chips}개).")
    for h in rich_fields(compose):
        if winui.text(h).strip():
            raise Stop("받는 사람·참조 입력칸에 칩이 안 된 글이 남아 있어 보내지 않았습니다.")
    title = winui.text(winui.item(compose, ui.ids["title"]))
    if not title.strip().startswith("[시험]"):
        raise Stop("제목이 [시험] 으로 시작하지 않아 보내지 않았습니다.")
    left = reserve_left(ui, compose)
    if left is None and not args.reserve_seen:
        raise Stop("예약 시각 칸(1711)이 보이지 않거나 읽지 못했습니다. 본인에게는 예약전송만 되므로 선생님이 [예약전송]을 켜고 "
                   "'reserve 6' 을 한 뒤 다시. (칸 없이 예약이 켜지는 화면이면, 선생님이 예약 시각이 5분 넘게 뒤인 것을 눈으로 "
                   "확인한 뒤 --reserve-seen)")
    if left is not None and left < 5.5:
        raise Stop(f"예약 시각까지 {left:.1f}분 남았습니다 (5분 넘게 남아야 함). 'reserve 6' 으로 다시 맞춘 뒤 하세요.")
    say(f"점검 통과: 본인 칩 {len(texts)}개 · 제목 [시험] · 예약까지 {'%.1f분' % left if left is not None else '선생님 눈 확인'}")
    return compose


def cmd_send(ui, args):
    if not args.teacher_ok:
        raise Stop("실제로 보내는 명령입니다. 선생님이 대화에서 OK 한 뒤 --teacher-ok 를 붙이세요.")
    if args.how == "click" and (args.inject or args.focus):
        raise Stop("--inject·--focus 는 --how key (Ctrl+Enter) 일 때만 씁니다.")
    inject, focus = args.inject or "sendinput", args.focus or "body"
    compose = send_guard(ui, args)
    prev = winui.foreground()
    prev_cool = bool(prev) and prev in tops()
    defid = default_id(compose)
    btn = winui.item(compose, ui.ids["send"])
    btn_ok = None if u32.IsIconic(compose) else all(shown_parts(compose, btn)[:2])
    if args.how == "click":
        method = f"[전송] {ui.ids['send']} 진짜 마우스 클릭"
    else:
        method = (f"Ctrl+Enter · {'SendInput(맨 앞 창에 진짜 키)' if inject == 'sendinput' else 'PostMessage(그 칸에 키 메시지만)'}"
                  f" · {'본문' if focus == 'body' else '제목'} 칸")
    say(f"보내기 방법: {method}")
    say(f"보내기 전: 쓰기 창 {window_state(compose)} · 기본 단추 {defid or '없음'} · [전송] 단추 창 안·화면 안 "
        f"{'- (최소화)' if btn_ok is None else yn(btn_ok)} · 맨 앞 창 "
        f"{'쿨메신저' if prev_cool else (winui.class_name(prev)[:40] if prev else '없음')}")
    before, rows0 = set(tops()), sent_rows()
    t0 = time.monotonic()
    if args.how == "click":
        closed = ui.press_send(compose)   # coolsend 와 같은 진짜 마우스 클릭 (그 자리·맨 앞 창 확인 뒤), 10초까지 닫히기 기다림
    else:
        target = body_ctrl(ui, compose) if focus == "body" else winui.item(compose, ui.ids["title"])
        if not target:
            raise Stop(f"{'본문' if focus == 'body' else '제목'} 칸을 찾지 못했습니다.")
        if inject == "sendinput":
            if u32.IsIconic(compose):
                raise Stop("SendInput 은 맨 앞 창에만 갑니다. 최소화 상태 시험은 --inject post 로 하세요.")
            ui.wake()
            if not winui.bring_front(compose):
                raise Stop("쓰기 창을 앞으로 가져오지 못했습니다.")
            focus_into(ui, compose, target, focus)
            check_key_target(ui)
            winui.hotkey(winui.VK_CONTROL, winui.VK_RETURN)
        else:
            if focus == "title" and defid in (ui.ids["close"], IDCANCEL):
                raise Stop("이 창의 기본 단추가 [닫기]라 제목 칸에 보낸 Enter 가 창을 닫기만 할 수 있어 하지 않았습니다.")
            say(f"그 칸에 키 메시지 보냄: {yn(post_ctrl_enter(target))} (창 상태는 바꾸지 않음)")
        closed = wait_closed(compose, coolsend.CLOSE_WAIT)
    took = time.monotonic() - t0
    new = [h for h in tops() if h not in before]
    say(f"→ 쓰기 창 닫힘 {yn(closed)} ({took:.1f}초) · 새로 뜬 쿨메신저 창 {len(new)}개")
    for h in new:
        say(f"  {short(ui, h)} · 칸 {len(winui.children(h))}개")
    if not closed:
        say("쓰기 창이 그대로입니다 — 이 방법으로는 보내지지 않았습니다(또는 안내 창). 안내 창이 떴으면 선생님이 읽고 직접 닫아 "
            "주세요. 이 도구는 더 누르지 않습니다.")
        return 1
    fg = winui.foreground()
    say("보낸 뒤 맨 앞 창: " + ("쿨메신저" if fg and fg in tops() else "보내기 전 창" if fg == prev
                             else (winui.class_name(fg)[:40] if fg else "없음")))
    if args.return_focus:
        if prev_cool or not prev:
            say("보내기 전 맨 앞 창이 쿨메신저(또는 없음)라 되돌리지 않음")
        else:
            say(f"보내기 전 창으로 되돌리기: {yn(return_focus(prev))}")
    rows1 = rows0
    for wait in (3, 5, 7):   # 쪽지 파일에 적히는 데 몇 초 걸릴 수 있음 (복사본 읽기라 자주 하지 않음)
        time.sleep(wait)
        rows1 = sent_rows()
        if rows0 is not None and rows1 is not None and rows1 > rows0:
            break
    say(f"보낸 쪽지 표 줄 수: {rows0 if rows0 is not None else '?'} → {rows1 if rows1 is not None else '?'}"
        + ("" if rows0 is None or rows1 is None else f" (+{rows1 - rows0})")
        + " — 늘지 않았으면 예약 시각 뒤 'udb' 로 다시 봄")
    return 0


def build_parser():
    p = argparse.ArgumentParser(description="쿨메신저 중계 기능 검증 (docs/COOLMSG-VERIFY-PLAN.md)")
    sub = p.add_subparsers(dest="cmd")
    s = sub.add_parser("tree", aliases=["트리"], help="창 안의 칸 (읽기만)")
    s.add_argument("part", nargs="?", default="compose", choices=["compose", "main", "manager", "dialog", "all"])
    s.add_argument("--json", action="store_true", help="data/verify 에 글자 없는 JSON 으로도 저장")
    s.set_defaults(func=cmd_tree)
    s = sub.add_parser("chips", aliases=["칩"], help="쓰기 창 받는 사람 칩 (읽기만)")
    s.set_defaults(func=cmd_chips)
    for name, alias, fn, default, text in (("watch", "지켜보기", cmd_watch, 20.0, "바뀐 창 지켜보기 (읽기만)"),
                                           ("menu", "메뉴", cmd_menu, 30.0, "오른쪽 클릭 메뉴 번호 (읽기만)"),
                                           ("lock", "잠금", cmd_lock, 60.0, "잠금·손 안 쓴 시간 (읽기만)")):
        s = sub.add_parser(name, aliases=[alias], help=text)
        s.add_argument("seconds", nargs="?", type=float, default=default)
        s.set_defaults(func=fn)
    s = sub.add_parser("udb", aliases=["쪽지파일"], help="쪽지 파일 줄 수 (읽기 전용 복사본)")
    s.set_defaults(func=cmd_udb)
    s = sub.add_parser("where", aliases=["위치"], help="쪽지·받은 파일 폴더 위치 (경로 없이)")
    s.set_defaults(func=cmd_where)
    s = sub.add_parser("type", aliases=["입력"], help="받는 사람 칸에 넣어 보기 (보내지 않음)")
    s.add_argument("source", help="names.txt 줄 번호(1=선생님 본인), 여러 개는 2,3 처럼, 또는 fake")
    s.add_argument("--sep", choices=list(SEPS), default="semi", help="여러 이름 사이 글자: semi='; ' semi-tight=';' space=' ' comma=', '")
    s.add_argument("--cut", type=int, help="앞 K 글자만 (부분 이름 시험)")
    s.add_argument("--how", choices=["type", "paste", "settext"], default="type")
    s.add_argument("--keys", default="", help="넣은 뒤 누를 키: enter,tab,comma,semicolon,down,up (쉼표로 여러 개)")
    s.add_argument("--nth", type=int, help="입력칸 후보 중 위에서 몇 번째")
    s.add_argument("--id", type=int, help="입력칸 번호로 고르기")
    s.add_argument("--wait", type=float, default=2.0, help="넣은 뒤·키마다 지켜볼 초")
    s.add_argument("--enter-ok", action="store_true", help="선생님이 Enter 가 보내지 않음을 손으로 확인했음")
    s.set_defaults(func=cmd_type)
    s = sub.add_parser("fill", aliases=["채우기"], help="시험 제목·가짜 본문 넣기 (보내지 않음)")
    s.add_argument("--title-only", action="store_true")
    s.set_defaults(func=cmd_fill)
    s = sub.add_parser("filebox", aliases=["파일칸"], help="'파일 열기' 창 파일 이름 칸에 경로 넣기 ([열기]는 선생님)")
    s.add_argument("paths", nargs="+")
    s.set_defaults(func=cmd_filebox)
    s = sub.add_parser("reserve", aliases=["예약시각"], help="예약 시각 칸(1711)을 지금 + 분으로 (보내지 않음)")
    s.add_argument("minutes", type=int)
    s.set_defaults(func=cmd_reserve)
    s = sub.add_parser("size", aliases=["크기"], help="쓰기 창 크기 보기·작게·최소화·되돌리기 (보내지 않음)")
    s.add_argument("action", nargs="?", default="show", choices=["show", "small", "min", "restore"])
    s.add_argument("--w", type=int, help="small: 가로 (기본 처음의 절반)")
    s.add_argument("--h", type=int, help="small: 세로 (기본 처음의 절반)")
    s.add_argument("--reset", action="store_true", help="처음 크기를 지금 크기로 다시 기억")
    s.set_defaults(func=cmd_size)
    s = sub.add_parser("send", aliases=["전송"], help="본인에게만, 선생님 OK 뒤 보내기 (클릭 또는 Ctrl+Enter)")
    s.add_argument("--teacher-ok", action="store_true")
    s.add_argument("--expect-chips", type=int, default=1)
    s.add_argument("--how", choices=["click", "key"], default="click", help="click = [전송] 마우스 클릭, key = Ctrl+Enter")
    s.add_argument("--inject", choices=["sendinput", "post"], help="key 일 때: sendinput(맨 앞 창) / post(그 칸에 메시지만)")
    s.add_argument("--focus", choices=["body", "title"], help="key 일 때: 키를 받을 칸 (기본 body)")
    s.add_argument("--return-focus", action="store_true", help="보낸 뒤 보내기 전 맨 앞 창으로 되돌려 봄")
    s.add_argument("--reserve-seen", action="store_true", help="예약 칸을 못 읽을 때: 선생님이 예약 시각을 눈으로 확인함")
    s.set_defaults(func=cmd_send)
    return p


def main(argv=None):
    p = build_parser()
    args = p.parse_args(argv)
    if not getattr(args, "func", None):
        p.print_help()
        return 0
    if not winui.IS_WINDOWS:
        say("윈도우(쿨메신저가 켜진 학교 PC)에서만 쓰는 도구입니다.")
        return 2
    ui = coolsend.WinUI()
    try:
        return args.func(ui, args) or 0
    except Stop as e:
        say(f"멈춤 (더 누르지 않음): {e}")
        return 1
    except (coolsend.SendError, winui.Unsupported) as e:
        say(f"멈춤: {e}")
        return 2


if __name__ == "__main__":
    sys.exit(main())
