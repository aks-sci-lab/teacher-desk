"""📌 '_최근 정리된 파일' 바로 가기 폴더 (선생님 2026-12-16 "파일 정리가 저절로 되는데 윈도우에서 정리된 파일을 찾기가 어려워서").

자료 정리가 저절로 옮긴 파일(업무 폴더 새 파일 자동 정리·쪽지 첨부·에듀파인 공문 파일)을 윈도우 탐색기에서 바로 찾게,
업무 폴더 맨 위 '_최근 정리된 파일' 폴더에 최근 7일치 바로 가기(.lnk)를 둠.
- 원본 파일은 그대로 (옮기거나 지우지 않음). 이 폴더 안에서 앱이 만든 '.lnk' 만 만들고 지움 — 다른 파일은 손대지 않음.
- 바로 가기 이름 '12-16 계획서.hwp' (옮긴 날 + 원래 이름): 탐색기에서 날짜순으로 모이고,
  두 번 누르면 원본이 열리고, 오른쪽 클릭 › '파일 위치 열기' 를 누르면 옮겨 간 폴더에서 그 파일이 골라져 보임.
- 되돌렸거나 그 뒤 다시 옮겨진 파일, 7일 지난 것은 다음 확인(1분마다, 자동 정리와 같은 때) 때 바로 가기를 지움.
- 윈도우에서만 (PowerShell 의 WScript.Shell 로 한 번에 만듦, 관리자 권한 필요 없음). 다른 곳에선 아무것도 안 함.
- 색인·정리·감시·파일 추천은 이 폴더를 건너뜀 (fileorg.EXCLUDED_DIRS, .lnk 는 원래 색인 안 함).
- 끄기: config tidy_recent_links (기본 켬, 자료 정리가 켜져 있을 때만). 끄면 바로 가기를 지우고 빈 폴더도 지움.
"""

import base64
import os
import subprocess
import time
from datetime import datetime
from pathlib import Path

from .fileorg import RECENT_DIR as DIR_NAME

DAYS = 7
MAX_LINKS = 200       # 한꺼번에 많이 옮겨도 폴더가 너무 길어지지 않게 (새것부터)
BATCH = 40            # PowerShell 한 번에 만드는 수 (명령 길이 제한)
README = "이 폴더는 업무 데스크가 만든 바로 가기입니다.txt"
README_TEXT = ("업무 데스크가 최근 7일 동안 저절로 정리(옮김)한 파일의 바로 가기를 여기에 모아 둡니다.\r\n"
               "- 두 번 누르면 원본 파일이 열립니다.\r\n"
               "- 오른쪽 클릭 › '파일 위치 열기' 를 누르면 옮겨 간 폴더가 열리고 그 파일이 골라져 보입니다.\r\n"
               "- 바로 가기만 지워도 원본은 그대로입니다. 7일이 지나면 저절로 지워집니다.\r\n"
               "- 끄기: 업무 데스크 ⚙ 설정 › 자료 정리 › '_최근 정리된 파일'.\r\n")
SKIP_HOW = {"삭제", "중복격리", "이름변경"}     # 격리 폴더로 간 것·이름만 바꾼 것은 '찾을 파일'이 아님

_last = {"sig": None}   # 지난번 만든 목록 (같으면 PowerShell 을 다시 부르지 않음)


def _norm(p):
    return os.path.normcase(os.path.normpath(str(p)))


def enabled(config):
    from .config import tidy_on
    return tidy_on(config) and config.get("tidy_recent_links", True) is not False


def folder(root):
    return Path(root) / DIR_NAME


def wanted(db, root, days=DAYS, now=None):
    """[(바로 가기 이름, 원본 절대 경로)] — 최근 며칠 저절로 옮겨 지금도 그 자리에 있는 파일 (새것부터, 같은 원본은 한 번)."""
    root = Path(root)
    cut = datetime.fromtimestamp((now or time.time()) - days * 86400).strftime("%Y-%m-%d")
    from .attachfile import FAILED, PENDING
    attach_skip = {FAILED, PENDING, "그대로", "되돌림"}
    rows = []
    try:
        for r in db.query("SELECT dst, how, at FROM auto_tidy WHERE root = ? AND state = 'moved' AND at >= ? "
                          "ORDER BY id DESC LIMIT 1000", (str(root), cut)):
            if r["how"] not in SKIP_HOW and r["dst"]:
                rows.append((r["at"] or "", root / r["dst"]))
    except Exception:  # noqa: BLE001 — 표가 아직 없음
        pass
    try:
        for r in db.query("SELECT path, src, how, at FROM attach_files WHERE at >= ? AND src IS NOT NULL "
                          "ORDER BY id DESC LIMIT 1000", (cut,)):
            if r["how"] not in attach_skip and r["path"] and _norm(r["src"]) != _norm(r["path"]):
                rows.append((r["at"] or "", Path(r["path"])))
    except Exception:  # noqa: BLE001
        pass
    rows.sort(key=lambda x: x[0], reverse=True)
    real_root, here = _norm(root), _norm(folder(root))
    out, seen, names = [], set(), set()
    for at, p in rows:
        k = _norm(p)
        if k in seen or not k.startswith(real_root + os.sep) or k.startswith(here + os.sep):
            continue
        seen.add(k)
        if not p.is_file():
            continue
        name = _link_name(at, p.name, names)
        names.add(name.lower())
        out.append((name, p))
        if len(out) >= MAX_LINKS:
            break
    return out


def _link_name(at, name, taken):
    day = at[5:10] if len(at) >= 10 else ""
    base = f"{day} {name}" if day else name
    cand, i = base, 2
    while (cand + ".lnk").lower() in taken:
        stem, dot, ext = base.rpartition(".")
        cand = f"{stem} ({i}).{ext}" if dot else f"{base} ({i})"
        i += 1
    return cand + ".lnk"


def _ps_quote(s):
    return "'" + str(s).replace("'", "''") + "'"


def _script(pairs):
    lines = ["$ErrorActionPreference = 'Continue'", "$w = New-Object -ComObject WScript.Shell"]
    for lnk, target in pairs:
        lines.append(f"try {{ $s = $w.CreateShortcut({_ps_quote(lnk)}); $s.TargetPath = {_ps_quote(target)}; "
                     f"$s.WorkingDirectory = {_ps_quote(Path(target).parent)}; $s.Save() }} catch {{ }}")
    return "\n".join(lines)


def _powershell(script):
    exe = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
    return [str(exe), "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand",
            base64.b64encode(script.encode("utf-16-le")).decode("ascii")]


def _make_links(pairs):
    """[(바로 가기 경로, 원본 경로)] 을 만듦 (윈도우만). 시험에서는 이 함수를 바꿔 끼움."""
    for i in range(0, len(pairs), BATCH):
        subprocess.run(_powershell(_script(pairs[i:i + BATCH])), capture_output=True, timeout=120,  # noqa: S603
                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


MAKE = _make_links


def refresh(db, config, root, make=None, now=None, force=False):
    """바로 가기 폴더를 지금 목록에 맞춤 → {made, removed}. 윈도우가 아니면(make 없이) 아무것도 안 함."""
    make = make or (MAKE if os.name == "nt" else None)
    if make is None or not root:
        return {"made": 0, "removed": 0}
    root = Path(root)
    if not root.is_dir():
        return {"made": 0, "removed": 0}
    want = wanted(db, root, now=now) if enabled(config) else []
    sig = (str(root), tuple((n, str(p)) for n, p in want))
    d = folder(root)
    if not force and sig == _last["sig"] and (d.is_dir() or not want):
        return {"made": 0, "removed": 0}
    have = {p.name: p for p in d.glob("*.lnk")} if d.is_dir() else {}
    keep = {n for n, _ in want}
    removed = 0
    for name, p in have.items():   # 이 폴더 안 바로 가기만 (원본은 건드리지 않음)
        if name not in keep:
            try:
                p.unlink()
                removed += 1
            except OSError:
                pass
    todo = [(d / n, t) for n, t in want if n not in have]
    if want:
        d.mkdir(exist_ok=True)
        readme = d / README
        if not readme.exists():
            try:
                readme.write_text(README_TEXT, encoding="utf-8-sig")
            except OSError:
                pass
    if todo:
        make([(str(a), str(b)) for a, b in todo])
        good = sum(a.is_file() and Path(b).is_file() for a, b in todo)   # 시킨 것이 아니라 생긴 것을 셈 (앱 점검)
        if good:
            db.log(f"최근 정리된 파일 바로 가기 {good}개 만듦")
        if good < len(todo):
            db.log(f"최근 정리된 파일 바로 가기 {len(todo) - good}개 못 만듦", "warn")
    if not want and d.is_dir():   # 끄거나 다 지난 것: 앱이 둔 안내 파일만 남았으면 폴더째 지움
        try:
            left = [x for x in d.iterdir() if x.name != README]
            if not left:
                (d / README).unlink(missing_ok=True)
                d.rmdir()
        except OSError:
            pass
    _last["sig"] = sig
    return {"made": len(todo), "removed": removed}
