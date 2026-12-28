"""구글 로그인 한 번으로 여러 PC 이어 쓰기 켜기 (선생님 2026-12-28 "이과정 너무 복잡해 최대한 간단하게").

로그인이 끝나면 선생님이 더 할 일이 없게 복구 키(드라이브 자료를 잠그는 암호)를 저절로 맞추고 이어 쓰기를 켭니다.
- 첫 PC: 새 복구 키를 만들어 이 PC 와 **선생님 본인 드라이브의 숨은 앱 폴더**(KEY 파일)에 함께 둠
- 다른 PC: 로그인하면 그 키를 받아 바로 이어 씀
- 예전처럼 키를 종이에만 적어 둔 드라이브면 키 파일이 없음 → 한 번만 물음(need_key). 묻지 않고 드라이브에 올리지는 않음
키를 같은 드라이브에 두므로 자료의 안전은 선생님 구글 계정(비밀번호·2단계 인증)에 달려 있습니다.
"""

import threading

from . import cloudcrypt, cloudsync, gdrive

KEY = "desk-key.json"


def _opens(sync, passphrase):
    """드라이브에 있는 자료가 이 키로 풀리는지."""
    try:
        cloudcrypt.decrypt(sync.drive.read(sync.files[cloudsync.DATA]["id"]), passphrase)
        return True
    except cloudcrypt.CryptError:
        return False


def prepare(sync):
    """로그인 직후 복구 키를 맞추고 켬. 켰으면 True, 예전 복구 키를 물어야 하면 False. 인터넷 문제는 DriveError."""
    if not cloudcrypt.available():
        raise cloudcrypt.CryptError("암호화 도구(cryptography)가 없습니다 — 윈도우용 ZIP 설치본에서 쓰세요")
    with sync.lock:
        sync.need_key = False
        sync._refresh()
        saved = (sync._json(KEY) or {}).get("key")
        saved = saved if isinstance(saved, str) and saved else None
        mine = sync.config["gdrive_passphrase"] or None
        if cloudsync.DATA in sync.files:
            key = next((k for k in (mine, saved) if k and _opens(sync, k)), None)
            if not key:
                sync.need_key = True
                return False
        else:
            key = mine or saved or cloudcrypt.normalize(cloudcrypt.new_recovery_key())
            if key != saved:
                sync._write_json(KEY, {"format": 1, "key": key})   # 드라이브에 먼저 적고 이 PC 에 저장 (잃을 틈이 없게)
        if key != mine:
            sync.config.set_value("gdrive_passphrase", key)
        sync.config.set_value("gdrive_enabled", True)
        sync.last_try = 0
        return True


def connect_later(sync):
    """첫 올리기·받기는 오래 걸릴 수 있어 뒤에서 (로그인 창이 기다리지 않게)."""
    threading.Thread(target=sync.connect, name="cloud-first", daemon=True).start()


def finish(sync):
    """로그인 창에 보일 한 줄. 로그인은 이미 됐으므로 오류여도 설정 화면에서 이어 할 수 있음."""
    try:
        if not prepare(sync):
            return "구글 로그인이 됐습니다. 예전에 적어 둔 복구 키만 한 번 넣으면 됩니다. 이 창을 닫고 업무 데스크로 돌아가세요."
    except (gdrive.DriveError, cloudcrypt.CryptError) as e:
        return f"구글 로그인이 끝났습니다. 그런데 이어 쓰기를 켜지 못했습니다: {e}"
    connect_later(sync)
    return "구글 로그인이 끝났습니다. 이제 저절로 이어 씁니다. 이 창을 닫으세요."
