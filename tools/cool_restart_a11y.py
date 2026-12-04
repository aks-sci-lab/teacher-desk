"""쿨메신저를 크롬 접근성 옵션을 붙여 다시 켜는 시험 도구 (0.6.122, 선생님 2026-12-04 "쿨메신저 다시 켜서 시험").

    py -3 -X utf8 tools\\cool_restart_a11y.py

쿨메신저 안 크롬(CEF 91)은 접근성 정보가 꺼져 있어 업무 데스크가 쪽지 본문에 글을 넣지 못함(학교 PC 원격 점검 9번).
쿨메신저 파일·설정·레지스트리는 바꾸지 않고, 켤 때 크롬 옵션(--force-renderer-accessibility) 하나만 붙임.
순서: 쪽지 쓰기 창이 열려 있으면 멈춤 → 전원 관리와 같은 [종료] 신호 → 꺼질 때까지 기다림(꺼지지 않으면 손대지 않고 멈춤)
→ 옵션을 붙여 켬 → 메인 창(조직도)이 뜰 때까지 기다림. 화면에는 이름·쪽지 내용을 찍지 않음.
"""

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from desk import coolpower, coolsend  # noqa: E402

SWITCH = "--force-renderer-accessibility"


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


def run(power=None, ui=None, say=print, sleep=time.sleep, wait_off=40, wait_on=120):
    """0 = 옵션을 붙여 다시 켜고 메인 창까지 뜸. 그 밖의 수는 멈춘 까닭 (쿨메신저는 손대지 않았거나 켜져 있음)."""
    power = power or coolpower.WinPower()
    ui = ui or coolsend.WinUI()
    paths = power.running()
    if not paths:
        say("쿨메신저가 꺼져 있습니다. 평소처럼 켠 뒤 다시 실행해 주세요.")
        return 2
    if power.compose_open():
        say("쿨메신저 쪽지 쓰기 창이 열려 있어 멈췄습니다 (쓰던 글이 있을 수 있음). 창을 닫은 뒤 다시 실행해 주세요.")
        return 3
    exe = paths[0]
    problem = power.close()
    if problem:
        say(f"쿨메신저를 끄지 못해 멈췄습니다: {problem}")
        return 4
    say("쿨메신저에 [종료] 신호를 보냈습니다. 꺼지기를 기다립니다…")
    if not _wait(lambda: not power.running(), wait_off, sleep):
        say("쿨메신저가 꺼지지 않아 멈췄습니다 (확인 창이 떠 있을 수 있음). 켜진 그대로 둡니다.")
        return 5
    sleep(2.0)   # 한 번만 켜지는 프로그램이라 앞 프로세스가 다 끝난 뒤에
    try:
        power.launch(exe, SWITCH)
    except OSError as e:
        say(f"쿨메신저를 다시 켜지 못했습니다 ({type(e).__name__}). 평소처럼 직접 켜 주세요.")
        return 6
    say(f"쿨메신저를 {SWITCH} 옵션으로 켰습니다. 로그인·메인 창을 기다립니다…")
    if not _wait(lambda: _main_ready(ui), wait_on, sleep):
        say("메인 창이 뜨지 않았습니다 (로그인 창에서 멈췄을 수 있음). 쿨메신저 화면을 확인해 주세요.")
        return 7
    say("✅ 쿨메신저가 접근성 옵션으로 다시 켜졌습니다.")
    return 0


if __name__ == "__main__":
    sys.exit(run())
