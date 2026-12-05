"""업데이트 서명 열쇠 한 쌍을 만듭니다 (0.6.158, 처음 한 번만).

  python tools/make_update_key.py

- 개인 키(비밀)는 화면에 찍지 않고 클립보드에만 복사합니다. GitHub 저장소 Settings → Secrets and variables → Actions →
  New repository secret, 이름 DESK_UPDATE_SIGN_KEY 에 붙여 넣고 저장하세요. 그 뒤 클립보드는 다른 것을 복사해 덮어쓰세요.
  클립보드를 쓸 수 없으면 --out 파일 경로에 저장합니다(붙여 넣은 뒤 파일을 지우세요).
- 공개 키(공개해도 됨)는 화면에 찍힙니다. desk/updsig.py 의 TRUSTED_KEYS 에 넣습니다.
"""

import argparse
import base64
import subprocess
import sys
from pathlib import Path


def to_clipboard(text):
    for cmd in (["clip"], ["pbcopy"], ["xclip", "-selection", "clipboard"], ["wl-copy"]):
        try:
            subprocess.run(cmd, input=text.encode("ascii"), check=True, timeout=10)
            return True
        except (OSError, subprocess.SubprocessError):
            continue
    return False


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", help="클립보드를 못 쓸 때 개인 키를 저장할 파일 경로")
    args = ap.parse_args(argv[1:])
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    key = Ed25519PrivateKey.generate()
    priv = base64.b64encode(key.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw,
                                              serialization.NoEncryption())).decode()
    pub = base64.b64encode(key.public_key().public_bytes(serialization.Encoding.Raw,
                                                         serialization.PublicFormat.Raw)).decode()
    if to_clipboard(priv):
        print("개인 키를 클립보드에 복사했습니다(화면에는 안 찍습니다).")
    elif args.out:
        Path(args.out).write_text(priv + "\n", encoding="ascii")
        print(f"개인 키를 {args.out} 에 저장했습니다. GitHub 비밀값에 붙여 넣은 뒤 이 파일을 지우세요.")
    else:
        print("클립보드를 쓸 수 없습니다. --out 파일경로 로 다시 실행하세요.")
        return 1
    print("공개 키:", pub)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
