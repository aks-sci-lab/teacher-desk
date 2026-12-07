"""쿨메신저를 크롬 접근성 옵션으로 다시 켜기 (0.6.125, 0.6.172 에 coolpower.py 에서 나눔).

쪽지 본문 넣기는 쿨메신저 안 크롬(CEF)의 접근성이 켜져 있어야 됨 → 옵션(A11Y_SWITCH)을 붙여 다시 켬.
부르는 곳: 보내다가 A11yOff 가 나면(메신저·AI 창·텔레그램, 묻지 않고), 옵션 없이 켜진 것을 본 자동 살피기(coolpower.a11y_check).
"""

import os
import time

from . import coolsend
from .coolpower import LAUNCH_SWITCHES, RESTART_OFF_WAIT, RESTART_ON_WAIT, WinPower, candidates, pick_exe


def _wait(check, seconds, sleep, step=1.0):
    end = time.monotonic() + seconds
    while True:
        if check():
            return True
        if time.monotonic() >= end:
            return False
        sleep(step)


def _main_ready(ui):
    try:
        ui.main_window()
        return True
    except coolsend.SendError:
        return False


def restart_with_a11y(power=None, ui=None, sleep=time.sleep, wait_off=RESTART_OFF_WAIT, wait_on=RESTART_ON_WAIT):
    """[🔄 쿨메신저 다시 켜기] (0.6.125, 선생님 결정 2026-12-04 '쿨메신저 다시 켜서 시험' → 점검 5/5): 쿨메신저를 크롬 접근성
    옵션(A11Y_SWITCH)을 붙여 다시 켬. 쪽지 쓰기 창이 열려 있으면 손대지 않음, 끄기는 자동 끄기와 같은 [종료] 신호,
    꺼진 뒤에만 켬(강제로 끝내지 않음). 쪽지 보내기·첨부 받기와 겹치지 않게 같은 자물쇠.
    돌려줌: (됐으면 True, 선생님께 보일 쉬운 말 한 줄)."""
    power = power or WinPower()
    ui = ui or coolsend.WinUI()
    if not coolsend._lock.acquire(blocking=False):
        return False, "쿨메신저로 쪽지를 보내거나 첨부를 받는 중이라 다시 켜지 않았습니다. 끝난 뒤 다시 눌러 주세요."
    try:
        paths = power.running()
        if paths:
            if power.compose_open():
                return False, ("쿨메신저 쪽지 쓰기 창이 열려 있어(쓰던 글이 있을 수 있음) 다시 켜지 않았습니다. "
                               "그 창을 닫은 뒤 다시 눌러 주세요.")
            exe = paths[0]
            problem = power.close()
            if problem:
                return False, f"쿨메신저를 끄지 못해 다시 켜지 않았습니다 ({problem})."
            if not _wait(lambda: not power.running(), wait_off, sleep):
                return False, "쿨메신저가 꺼지지 않아(확인 창이 떠 있을 수 있음) 켜진 그대로 두었습니다. PC 의 쿨메신저를 확인해 주세요."
            sleep(2.0)   # 한 번만 켜지는 프로그램이라 앞 프로세스가 다 끝난 뒤에
        else:   # 꺼져 있으면 옵션을 붙여 켜기만 (평소처럼 켜면 옵션이 빠지므로)
            try:
                texts = power.registry_texts()
            except Exception:
                texts = []
            exe = pick_exe(candidates(None, texts, os.environ), power.is_file)
            if not exe:
                return False, "쿨메신저가 꺼져 있고 실행 파일도 찾지 못했습니다. PC 에서 쿨메신저를 직접 켜 주세요."
        try:
            power.launch(exe, *LAUNCH_SWITCHES)
        except OSError as e:
            return False, f"쿨메신저를 다시 켜지 못했습니다 ({type(e).__name__}). PC 에서 쿨메신저를 직접 켜 주세요."
        if not _wait(lambda: _main_ready(ui), wait_on, sleep):
            return False, "쿨메신저를 다시 켰지만 메인 창이 뜨지 않았습니다(로그인 창에서 멈췄을 수 있음). PC 의 쿨메신저를 확인해 주세요."
        return True, "🔄 쿨메신저를 접근성 옵션으로 다시 켰습니다."
    finally:
        coolsend._lock.release()
