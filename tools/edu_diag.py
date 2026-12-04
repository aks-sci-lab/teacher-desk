"""에듀파인 공문 창(WXSClient) 구조 점검 — 단추 이름·종류만 읽고 아무것도 누르지 않음.

학교 PC 에서 (앱 폴더 안 teacher-desk 에서):
  1) 에듀파인에서 공문 하나를 엽니다 (문서 창이 뜸).
     py -X utf8 tools\\edu_diag.py 문서
  2) 그 창에서 [PC 저장]을 눌러 [파일저장] 창을 띄워 둡니다 (저장은 누르지 않음).
     py -X utf8 tools\\edu_diag.py 파일저장
  3) [폴더 찾아보기]를 눌러 폴더 고르는 창을 띄워 둡니다 (확인은 누르지 않음).
     py -X utf8 tools\\edu_diag.py 폴더
또는 한 번에:  py -X utf8 tools\\edu_diag.py 감시   (5분 동안 창이 바뀔 때마다 저장)
결과는 data\\edu_ui_diag_<단계>.json 에 저장되고 화면에 요약이 나옵니다. 이 파일을 보내 주세요.

보여 주는 것: 창 종류(클래스)·번호·크기, 접근성 정보의 역할(단추·체크·라디오·입력 칸 …)과
단추·체크·라디오·탭·메뉴의 이름(화면에 쓰인 단추 글자, 20자까지), 체크 여부.
보여 주지 않는 것: 공문 제목·본문·붙임 파일 이름·입력 칸 내용(글자 수와 모양만), 주소의 ? 뒤.
"""

import json
import os
import re
import sys
import time
from pathlib import Path

ROOT = Path(os.environ.get("DESK_ROOT") or Path(__file__).resolve().parent.parent)
if not (ROOT / "desk").is_dir() and (ROOT / "teacher-desk" / "desk").is_dir():
    ROOT = ROOT / "teacher-desk"
sys.path.insert(0, str(ROOT))

from desk import winui  # noqa: E402

ROLES = {9: "창", 10: "본문", 11: "메뉴줄", 12: "메뉴 항목", 15: "문서", 16: "창틀", 18: "대화 상자", 20: "묶음",
         21: "구분선", 22: "도구줄", 23: "상태줄", 24: "표", 25: "열 머리", 26: "행 머리", 28: "행", 29: "칸", 30: "링크",
         33: "목록", 34: "목록 항목", 35: "나무", 36: "나무 항목", 37: "탭", 40: "그림", 41: "글", 42: "입력 칸",
         43: "단추", 44: "체크", 45: "라디오", 46: "고르기 칸", 48: "진행 막대", 57: "단추 메뉴", 60: "탭 목록",
         62: "고르기 단추", 64: "펼침 단추"}
LABEL_ROLES = {12, 37, 43, 44, 45, 57, 60, 62, 64}   # 이름이 화면 단추 글자인 것만 보여 줌
# 링크·그림·글은 화면 단추로 흔히 쓰는 낱말이 든 짧은 이름만 그대로 (공문 제목·사람 이름은 모양만)
UI_WORDS = re.compile(r"저장|취소|확인|닫기|찾아보기|폴더|본문|첨부|붙임|시행문|문서정보|배포|ODT|PDF|출력|인쇄|다운로드|파일|형식|구분")
STATE_CHECKED, STATE_UNAVAILABLE, STATE_INVISIBLE = 0x10, 0x1, 0x8000
MAX_NODES, MAX_DEPTH = 1500, 30


def shape(s, limit=40):
    """글의 모양만: 한글 → 가, 영문 → a, 숫자 → 0 (그 밖의 기호는 그대로)."""
    s = s or ""
    out = "".join("가" if "가" <= c <= "힣" else "a" if c.isascii() and c.isalpha()
                  else "0" if c.isdigit() else c for c in s[:limit])
    return out + (f"…({len(s)}자)" if len(s) > limit else "")


def url_path(s):
    """주소는 ? 와 # 앞까지만."""
    return re.split(r"[?#]", s or "", maxsplit=1)[0]


def label(role, name):
    """보여 줄 이름: 단추 종류는 글자 그대로(20자까지), 나머지는 모양만."""
    name = (name or "").strip()
    if not name:
        return ""
    if role in LABEL_ROLES and len(name) <= 20:
        return name
    if role in (30, 40, 41, 29) and len(name) <= 14 and "." not in name and UI_WORDS.search(name):
        return name
    return shape(name, 12)


def node_info(role, name, value, state, default_action):
    info = {"역할": ROLES.get(role, f"#{role}")}
    lab = label(role, name)
    if lab:
        info["이름"] = lab
    if role == 15 and value:
        info["주소"] = url_path(value)
    elif role == 42 and value:
        info["값 모양"] = shape(value, 20)
    if state & STATE_CHECKED:
        info["체크됨"] = True
    if state & STATE_UNAVAILABLE:
        info["못 누름"] = True
    if state & STATE_INVISIBLE:
        info["숨김"] = True
    if default_action and role in LABEL_ROLES:
        info["기본 동작"] = default_action[:10]
    return info


# ---- 윈도우에서만 ----
def _acc_state(acc):
    v = winui.VARIANT()
    if winui._com(acc.ptr, 14, winui.VARIANT, winui.ctypes.POINTER(winui.VARIANT))(winui._self(), winui.ctypes.byref(v)) != 0:
        return 0
    st = v.u.l if v.vt == winui.VT_I4 else 0
    winui.ctypes.windll.oleaut32.VariantClear(winui.ctypes.byref(v))
    return st


def _walk(acc, depth, count):
    if count[0] >= MAX_NODES:
        return None
    count[0] += 1
    role = acc.role()
    info = node_info(role, acc.name(), acc.value() if role in (15, 42) else "", _acc_state(acc), acc._bstr(20))
    if depth < MAX_DEPTH:
        kids = []
        for c in acc.children():
            with c:
                k = _walk(c, depth + 1, count)
            if k:
                kids.append(k)
        if kids:
            info["아래"] = kids
    return info


def _window(hwnd):
    l, t, r, b = winui.rect(hwnd)
    return {"창 번호": hwnd, "종류": winui.class_name(hwnd), "컨트롤 번호": winui.ctrl_id(hwnd),
            "보임": winui.is_visible(hwnd), "크기": [r - l, b - t]}


DIALOG_CLASSES = ("#32770", "Internet Explorer_TridentDlgFrame")


def _all_top(visible_only=True):
    found = []

    def visit(hwnd, _):
        if not visible_only or winui.user32.IsWindowVisible(hwnd):
            found.append(hwnd)
        return True
    winui.user32.EnumWindows(winui.WNDENUMPROC(visit), 0)
    return found


def _targets():
    """WXSClient 의 최상위 창 + 다른 프로그램이 띄운 대화 상자(저장·폴더 창이 다른 프로그램일 수 있음).
    탐색기·이 점검 창 같은 것은 빼고, 크롬·에듀파인 쪽에서 새로 뜬 대화 상자는 넣음."""
    out = []
    for h in _all_top():
        exe = winui.exe_of(winui.pid_of(h)).lower()
        if exe == "wxsclient.exe" or (winui.class_name(h) in DIALOG_CLASSES and exe not in ("explorer.exe",)):
            out.append(h)
    return out


def dump():
    winui.need_windows()
    out = {"때": time.strftime("%Y-%m-%d %H:%M:%S"), "창": []}
    with winui._ComThread():
        for top in _targets():
            w = _window(top)
            w["owner"] = winui.owner(top) or 0
            w["프로그램"] = winui.exe_of(winui.pid_of(top))
            w["자식 창"] = [_window(h) for h in winui.children(top)]
            trees = []
            for h in [top] + winui.children(top):
                cls = winui.class_name(h)
                if h != top and cls not in ("Internet Explorer_Server", "SysTreeView32", "#32770", "ToolbarWindow32"):
                    continue
                root = winui._acc_window(h)
                if not root:
                    continue
                with root:
                    t = _walk(root, 0, [0])
                trees.append({"창 번호": h, "종류": cls, "접근성": t})
            w["접근성"] = trees
            out["창"].append(w)
    return out


def summary(data):
    lines = [f"창 {len(data['창'])}개"]
    for w in data["창"]:
        lines.append(f"- {w.get('프로그램', '')} {w['종류']} {w['크기']} 보임={w['보임']} 자식 {len(w['자식 창'])}개")
        names = []

        def collect(n):
            if n.get("이름") and not n.get("숨김") and (n["역할"] in ("단추", "체크", "라디오", "탭", "메뉴 항목", "단추 메뉴", "고르기 칸")
                                                  or not re.fullmatch(r"[가a0\s\W]*(…\(\d+자\))?", n["이름"])):
                names.append(f"{n['역할']}:{n['이름']}" + ("✓" if n.get("체크됨") else ""))
            for k in n.get("아래", []):
                collect(k)
        for t in w["접근성"]:
            if t["접근성"]:
                collect(t["접근성"])
        lines.append("  " + ", ".join(names[:80]) if names else "  (접근성 단추 못 찾음)")
    return "\n".join(lines)


def _save(step, data):
    path = ROOT / "data" / f"edu_ui_diag_{step}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    return path


def watch(minutes=5.0):
    """minutes 분 동안 2초마다 WXSClient 창 모양(보이는 창의 종류·크기)이 바뀌면 그때마다 저장."""
    winui.need_windows()
    end, last, n = time.monotonic() + minutes * 60, None, 0
    print(f"{minutes:g}분 동안 지켜봅니다. 공문 열기 → [PC 저장] → [폴더 찾아보기] 순서로 띄워 주세요 (저장·확인은 누르지 마세요).")
    while time.monotonic() < end:
        wins = _targets()
        sig = sorted((winui.class_name(h), tuple(_window(h)["크기"])) for h in wins)
        if wins and sig != last:
            time.sleep(1.5)   # 창 안이 다 그려질 때까지
            n += 1
            data = dump()
            print(f"\n[{n}] {_save(f'감시{n}', data)}\n{summary(data)}")
            last = sig
        time.sleep(2)
    return 0 if n else 1


def main(argv):
    step = re.sub(r"[^0-9A-Za-z가-힣_-]", "", argv[1]) if len(argv) > 1 else "문서"
    if step == "감시":
        return watch(float(argv[2]) if len(argv) > 2 else 5.0)
    data = dump()
    if not data["창"]:
        print("WXSClient 창을 찾지 못했습니다. 에듀파인에서 공문을 연 뒤 다시 실행해 주세요.")
        return 1
    path = _save(step, data)
    print(summary(data))
    print(f"\n저장: {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
