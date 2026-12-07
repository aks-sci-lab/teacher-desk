"""업데이트 서명 확인 (0.6.158) — 배포 정보(latest.json)가 진짜 우리 배포인지 확인하는 서명 검사.

- 서명 방식은 Ed25519. 서명하는 열쇠(개인 키)는 GitHub 저장소의 비밀값(Actions secret)에만 있고,
  이 PC 의 앱에는 짝이 되는 공개 키만 들어 있음. 공개 키로는 서명을 만들 수 없고 확인만 할 수 있음.
- 표준 라이브러리만 씀(`cryptography` 가 없어도 확인됨). 업데이트 때 한 번 확인하는 용도라 느려도 괜찮음(RFC 8032 기본 구현).
- TRUSTED_KEYS 가 비어 있으면 서명 확인을 안 함(옛 방식: 확인값 sha256 대조만). 하나라도 있으면 서명이 맞아야만 업데이트.
- 열쇠를 바꿔야 할 때는 새 공개 키를 목록에 더해 서명된 배포로 먼저 퍼뜨린 뒤 옛 키를 뺌.
  (개발용 시험: 환경변수 DESK_UPDATE_PUBKEY 로 목록을 통째로 바꿈 — 이 PC 에 환경변수를 넣을 수 있으면 이미 이 PC 는 내 것이라 새 구멍이 아님)

명령줄:  python -m desk.updsig <latest.json> <latest.json.sig>   (맞으면 0, 틀리면 1, 확인 안 함이면 0)
"""

import base64
import hashlib
import os
import sys

# 공개 키(base64, 32바이트). 서명 열쇠를 만들면 여기에 한 줄 더함(tools/make_update_key.py 가 알려 줌).
TRUSTED_KEYS = ("kWnmHyWeHfEdRPy03rlR5PcZyPRh7GF/N/nKOf4JzzM=",)

_P = 2 ** 255 - 19
_Q = 2 ** 252 + 27742317777372353535851937790883648493
_D = -121665 * pow(121666, _P - 2, _P) % _P
_I = pow(2, (_P - 1) // 4, _P)


class SignatureError(ValueError):
    """배포 정보의 서명이 없거나 맞지 않음."""


def trusted_keys():
    env = os.environ.get("DESK_UPDATE_PUBKEY")
    if env is not None:
        return tuple(k.strip() for k in env.split(",") if k.strip())
    return tuple(TRUSTED_KEYS)


def enforced():
    """서명 확인을 하는 중인지(믿는 공개 키가 하나라도 있는지)."""
    return bool(trusted_keys())


def _inv(x):
    return pow(x, _P - 2, _P)


def _recover_x(y, sign):
    if y >= _P:
        return None
    x2 = (y * y - 1) * _inv(_D * y * y + 1) % _P
    if x2 == 0:
        return None if sign else 0
    x = pow(x2, (_P + 3) // 8, _P)
    if (x * x - x2) % _P:
        x = x * _I % _P
    if (x * x - x2) % _P:
        return None
    if (x & 1) != sign:
        x = _P - x
    return x


_GY = 4 * _inv(5) % _P
_GX = _recover_x(_GY, 0)
_G = (_GX, _GY, 1, _GX * _GY % _P)


def _add(a, b):
    a1, b1 = (a[1] - a[0]) * (b[1] - b[0]) % _P, (a[1] + a[0]) * (b[1] + b[0]) % _P
    c1, d1 = 2 * a[3] * b[3] * _D % _P, 2 * a[2] * b[2] % _P
    e, f, g, h = b1 - a1, d1 - c1, d1 + c1, b1 + a1
    return (e * f % _P, g * h % _P, f * g % _P, e * h % _P)


def _mul(s, pt):
    r = (0, 1, 1, 0)
    while s > 0:
        if s & 1:
            r = _add(r, pt)
        pt = _add(pt, pt)
        s >>= 1
    return r


def _eq(a, b):
    return (a[0] * b[2] - b[0] * a[2]) % _P == 0 and (a[1] * b[2] - b[1] * a[2]) % _P == 0


def _decode(s):
    if len(s) != 32:
        return None
    y = int.from_bytes(s, "little")
    sign = y >> 255
    y &= (1 << 255) - 1
    x = _recover_x(y, sign)
    return None if x is None else (x, y, 1, x * y % _P)


def verify_raw(public, message, signature):
    """공개 키(32바이트)·서명(64바이트)이 message 에 맞으면 True."""
    if len(public) != 32 or len(signature) != 64:
        return False
    a = _decode(public)
    r = _decode(signature[:32])
    if a is None or r is None:
        return False
    s = int.from_bytes(signature[32:], "little")
    if s >= _Q:
        return False
    k = int.from_bytes(hashlib.sha512(signature[:32] + public + message).digest(), "little") % _Q
    return _eq(_mul(s, _G), _add(r, _mul(k, a)))


def _b64(text):
    try:
        return base64.b64decode(str(text).strip(), validate=True)
    except Exception:
        return b""


def verify(message, sig_b64, keys=None):
    """믿는 공개 키 중 하나로 서명(base64)이 맞으면 True."""
    sig = _b64(sig_b64 if isinstance(sig_b64, str) else bytes(sig_b64).decode("ascii", "ignore"))
    for key in (trusted_keys() if keys is None else keys):
        if verify_raw(_b64(key), message, sig):
            return True
    return False


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    if not enforced():
        print("서명 확인을 하지 않는 버전입니다(믿는 공개 키 없음).")
        return 0
    try:
        with open(argv[1], "rb") as f:
            data = f.read()
        with open(argv[2], "rb") as f:
            sig = f.read().decode("ascii", "ignore")
    except OSError:
        print("배포 정보나 서명 파일을 읽지 못했습니다.")
        return 1
    if verify(data, sig):
        print("서명이 맞습니다.")
        return 0
    print("서명이 맞지 않습니다.")
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
