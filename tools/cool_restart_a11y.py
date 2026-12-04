"""쿨메신저를 크롬 접근성 옵션을 붙여 다시 켜는 도구 (0.6.122 시험 도구, 0.6.125 부터 앱 안 [🔄 쿨메신저 다시 켜기]와 같은 코드).

    py -3 -X utf8 tools\\cool_restart_a11y.py

쿨메신저 안 크롬(CEF 91)은 접근성 정보가 꺼져 있어, 옵션 없이 켜진 쿨메신저에는 업무 데스크가 쪽지 본문에 글을 넣지 못함
(학교 PC 원격 점검 10번, 2026-12-04: 옵션을 붙여 다시 켜니 5/5).
쿨메신저 파일·설정·레지스트리는 바꾸지 않고, 켤 때 크롬 옵션(--force-renderer-accessibility) 하나만 붙임.
실제 순서는 desk/coolpower.py restart_with_a11y (쓰기 창이 열려 있으면 멈춤, [종료] 신호, 꺼진 뒤에만 켬).
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from desk import coolpower  # noqa: E402


def run(power=None, ui=None, say=print, **kw):
    """0 = 옵션을 붙여 켜고 메인 창까지 뜸, 1 = 멈춤 (까닭은 화면에)."""
    ok, message = coolpower.restart_with_a11y(power=power, ui=ui, **kw)
    say(("✅ " if ok else "") + message)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(run())
