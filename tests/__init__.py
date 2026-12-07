
# 진짜 업데이트 서명 공개 키가 켜져도 시험은 서명 없는 가짜 배포를 쓰므로 기본은 서명 확인 끔(서명 시험은 스스로 환경변수를 정함)
import os as _os
_os.environ.setdefault("DESK_UPDATE_PUBKEY", "")
