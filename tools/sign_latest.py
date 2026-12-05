"""배포 정보(latest.json)에 서명을 붙입니다 (0.6.158). GitHub Actions 의 배포 단계에서 부름.

사용법:
  python tools/sign_latest.py dist/latest.json          # → dist/latest.json.sig
  python tools/sign_latest.py --print-pub                # 환경변수의 서명 열쇠가 가리키는 공개 키 출력

서명 열쇠(개인 키)는 환경변수 DESK_UPDATE_SIGN_KEY (base64 32바이트)에서만 읽음 — 파일·화면에 안 씀.
- 믿는 공개 키가 있는데(= 앱이 서명을 확인함) 서명 열쇠가 없거나 짝이 안 맞으면 실패(서명 없는 배포가 나가 업데이트가 끊기는 것을 막음).
- 믿는 공개 키가 아직 없으면 서명 열쇠가 있을 때만 서명하고, 없으면 건너뜀.
"""

import base64
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from desk import updsig  # noqa: E402


def _key():
    raw = os.environ.get("DESK_UPDATE_SIGN_KEY", "").strip()
    if not raw:
        return None
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    try:
        seed = base64.b64decode(raw, validate=True)
        return Ed25519PrivateKey.from_private_bytes(seed)
    except Exception:
        raise SystemExit("서명 열쇠(DESK_UPDATE_SIGN_KEY) 형식이 다릅니다(base64 32바이트).")


def _pub_b64(key):
    from cryptography.hazmat.primitives import serialization
    return base64.b64encode(key.public_key().public_bytes(
        serialization.Encoding.Raw, serialization.PublicFormat.Raw)).decode()


def main(argv):
    key = _key()
    if argv[1:] == ["--print-pub"]:
        if not key:
            print("서명 열쇠가 없습니다.")
            return 1
        print(_pub_b64(key))
        return 0
    if len(argv) != 2:
        print(__doc__)
        return 2
    target = Path(argv[1])
    if key is None:
        if updsig.enforced():
            print("실패: 앱이 서명을 확인하는데 서명 열쇠(비밀값 DESK_UPDATE_SIGN_KEY)가 없습니다. 서명 없는 배포는 업데이트를 끊습니다.")
            return 1
        print("서명 열쇠가 없어 서명을 건너뜁니다(앱도 아직 서명을 확인하지 않음).")
        return 0
    if updsig.enforced() and _pub_b64(key) not in updsig.trusted_keys():
        print("실패: 서명 열쇠가 앱에 들어 있는 공개 키와 짝이 아닙니다. 비밀값을 확인하세요.")
        return 1
    data = target.read_bytes()
    sig = base64.b64encode(key.sign(data)).decode()
    if not updsig.verify(data, sig, keys=[_pub_b64(key)]):
        print("실패: 만든 서명이 확인되지 않습니다.")
        return 1
    Path(str(target) + ".sig").write_text(sig + "\n", encoding="ascii")
    print(f"서명했습니다: {target.name}.sig")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
