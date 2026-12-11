
# 진짜 업데이트 서명 공개 키가 켜져도 시험은 서명 없는 가짜 배포를 쓰므로 기본은 서명 확인 끔(서명 시험은 스스로 환경변수를 정함)
import os as _os
_os.environ.setdefault("DESK_UPDATE_PUBKEY", "")
# 12-11 시험 중에는 진짜 쿨메신저 창을 건드리지 않음 (쪽지를 열면 쿨메신저 읽음 표시 — desk/coolread.py, 가짜 창을 끼운 시험만)
_os.environ.setdefault("DESK_NO_COOL_UI", "1")
