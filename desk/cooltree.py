"""조직도에서 받는 사람 자리를 확인하지 못해 멈췄을 때: 왜인지 숫자·상태만 적어 두고, 선생님이 할 일을 알려 줌.

2026-12-23 학교 PC: 같은 받는 사람인데 두 번 "자리를 확인하지 못해" 멈추고 26초 뒤 세 번째에는 보내짐. 기록에 까닭이
없어 원인을 알 수 없었음 → 멈출 때 조직도 칸·쿨메신저 창 상태를 남김. 이름·부서·글은 쓰지 않음(기록에 안 남음).
누르기 전 확인(그 자리가 그 사람인지, coolwin.open_compose)은 그대로이고, 여기는 멈춘 뒤의 설명만 만든다.
0.3초 뒤 다시 본 결과도 적는다 — 다음에 '잠깐 기다렸다 다시 보기'를 넣을지 그 기록으로 정함(지금은 다시 누르지 않음).
"""

import time

from . import winui

BASE = "조직도에서 받는 사람 자리를 확인하지 못해 멈췄습니다. 보낸 것은 없습니다."
LATER = " 잠시 뒤 다시 보내 주세요."
UNFOLD = " 쿨메신저 조직도에서 받는 분의 부서를 펼쳐 둔 뒤 다시 보내 주세요."
SHOW = " 쿨메신저 창을 열어 조직도가 보이게 한 뒤 다시 보내 주세요."
TVHT_OUTSIDE = 0x0F00   # 점이 조직도 칸 밖: 위 0x100 · 아래 0x200 · 오른쪽 0x400 · 왼쪽 0x800
AGAIN_WAIT = 0.3        # 이만큼(초) 뒤 한 번 더 봄 (기록용)


def _try(fn, default=None):
    """상태 읽기가 실패해도 멈춘 까닭 알림은 나가야 함."""
    try:
        return fn()
    except Exception:
        return default


def _seen(hwnd):
    return "보임" if _try(lambda: winui.is_visible(hwnd), False) else "숨음"


def why_lost(main, tree, handle, pt):
    """(선생님께 보일 글, 기록에만 남길 까닭). pt 는 winui.tree_item_point 가 준 자리 — 자리를 못 읽었으면 None."""
    box = _try(lambda: winui.rect(tree))
    w, h = (box[2] - box[0], box[3] - box[1]) if box else (0, 0)
    folded = "·작게 접힘" if _try(lambda: winui.user32.IsIconic(main), 0) else ""
    state = f"조직도 칸 {w}×{h} {_seen(tree)}, 쿨메신저 창 {_seen(main)}{folded}"
    gone = False
    if not pt:
        handles = [it[0] for it in _try(lambda: winui.tree_items(tree), [])]
        if handle not in handles:
            gone, text, cause = True, LATER, f"그 줄이 없어짐(지금 줄 {len(handles)}개)"
        elif _try(lambda: winui.tree_item_point(tree, handles[0], show=False)):
            text, cause = UNFOLD, "그 줄만 자리를 못 읽음(위 부서가 안 펼쳐짐)"
        else:
            text, cause = LATER, "조직도 전체가 자리를 안 알려 줌(다시 그리는 중)"
    else:
        got, flags = _try(lambda: winui.tree_hit(tree, pt), (0, 0))
        where = f"자리 ({pt[0]},{pt[1]}) 맞은 곳 {flags:#x}"
        if flags & TVHT_OUTSIDE or (box and not (0 <= pt[0] < w and 0 <= pt[1] < h)):
            text, cause = SHOW, f"줄이 조직도 칸 밖 · {where}"
        else:
            hit = "다른 줄" if got and got != handle else ("그 줄의 글자 밖" if got else "빈 곳")
            if got == handle and flags & winui.TVHT_ONITEM:   # 멈춘 직후 다시 재니 맞음 → 아주 잠깐 어긋났던 것
                hit = "다시 재니 그 줄"
            text, cause = LATER, f"{hit}이 맞음 · {where}"
    if gone:   # 없어진 줄 번호로는 쿨메신저에 다시 묻지 않음
        return BASE + text, f" [까닭: {cause} · {state}]"
    time.sleep(AGAIN_WAIT)
    pt2 = _try(lambda: winui.tree_item_point(tree, handle))
    again = "됨" if pt2 and _try(lambda: winui.tree_hit_point(tree, pt2, handle), False) else "같음"
    return BASE + text, f" [까닭: {cause} · {state} · {AGAIN_WAIT}초 뒤 다시 보니 {again}]"
