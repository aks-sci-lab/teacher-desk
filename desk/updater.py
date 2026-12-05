"""켤 때 새 버전 확인과 자동 업데이트 (윈도우용 ZIP 으로 설치한 경우만).

1) Releases 의 latest.json 에서 최신 버전 번호를 읽어 지금 버전과 비교 (몇 초 안에 답이 없으면 그냥 켬)
2) 새 버전이 있으면 PowerShell 업데이트 창을 띄우고 업무 데스크는 끝냄 (돌고 있는 python.exe 는 바꿀 수 없어서)
3) 업데이트 창이 ZIP 을 받아 프로그램 파일만 바꾸고 (data 폴더·config.json 은 그대로) 업무 데스크를 다시 켬
"""

import json
import os
import re
import subprocess
import tempfile
import threading
import urllib.request
from datetime import datetime
from pathlib import Path

from . import updsig

LATEST_JSON = "https://github.com/aks-sci-lab/teacher-desk/releases/download/desk-latest/latest.json"
# 0.6.29 보안: 예전 예비 주소(실험실 저장소)는 옛 버전이 남아 있어 뺌. 받은 ZIP 은 latest.json 의 sha256 과 맞을 때만 설치.
ZIP_URLS = [
    "https://github.com/aks-sci-lab/teacher-desk/releases/download/desk-latest/teacher-desk-windows.zip",
]
EXIT_UPDATING = 20  # start-desk.bat 은 이 값이면 '오류' 안내 없이 창을 닫음


def parse_version(v):
    """'0.3.10' → (0, 3, 10). 숫자가 아니면 (0,)."""
    nums = re.findall(r"\d+", str(v or ""))
    return tuple(int(n) for n in nums[:4]) or (0,)


def is_portable(app_dir):
    """윈도우용 ZIP 설치본인지 (python 폴더가 함께 있음). 개발용 저장소 폴더는 업데이트하지 않음."""
    return (Path(app_dir) / "python" / "python.exe").is_file()


def fetch_latest(url=None, timeout=4):
    """배포된 최신 정보 {'version', ...}. 인터넷이 안 되거나 형식이 다르면 예외.
    믿는 공개 키가 있으면(0.6.158) latest.json.sig 서명이 맞을 때만 돌려줌(아니면 SignatureError)."""
    url = url or os.environ.get("DESK_UPDATE_JSON") or LATEST_JSON
    with urllib.request.urlopen(url, timeout=timeout) as r:
        raw = r.read()
    if updsig.enforced():
        try:
            with urllib.request.urlopen(url + ".sig", timeout=timeout) as r:
                sig = r.read(4096).decode("ascii", "ignore")
        except Exception:
            raise updsig.SignatureError("배포 정보의 서명을 받지 못했습니다") from None
        if not updsig.verify(raw, sig):
            raise updsig.SignatureError("배포 정보의 서명이 맞지 않습니다")
    info = json.loads(raw.decode("utf-8"))
    if not isinstance(info, dict) or "version" not in info:
        raise ValueError("latest.json 형식이 다릅니다")
    return info


def check(current, url=None, timeout=4):
    """새 버전이 있으면 {'version', ...}, 없거나 확인할 수 없으면 None."""
    try:
        info = fetch_latest(url, timeout)
    except Exception:  # 인터넷이 안 되거나 주소가 없으면 조용히 넘어감 (켜는 것을 막지 않음)
        return None
    return info if parse_version(info["version"]) > parse_version(current) else None


CHECK_EVERY = 6 * 3600   # 켜 둔 채로 새 배포를 알아보는 간격
FIRST_CHECK = 30         # 켠 뒤 처음 확인까지 (켜는 것을 늦추지 않게)


class Checker:
    """켜 둔 채로 새 배포가 있는지 가끔 확인 (알림만, 바꾸는 것은 사용자가 [지금 업데이트] 를 눌러야)."""

    def __init__(self, version, app_dir, interval=CHECK_EVERY, on_new=None):
        self.version, self.app_dir, self.interval = version, app_dir, interval
        self.on_new = on_new      # 새 버전을 알았을 때 부르는 함수(info) — 텔레그램 알림용, 실패해도 확인은 계속
        self.latest = None        # 새 버전이 있을 때 {'version', ...}
        self.latest_seen = None   # 마지막으로 읽은 배포 버전
        self.checked_at = None
        self.error = None
        self.stop_event = threading.Event()
        self.thread = None

    def check(self, timeout=6):
        """지금 확인하고 상태를 돌려줌 (실패하면 error 에 이유)."""
        try:
            info = fetch_latest(timeout=timeout)
            self.error = None
            self.latest_seen = str(info["version"])
            self.latest = info if parse_version(info["version"]) > parse_version(self.version) else None
        except updsig.SignatureError as e:   # 위·변조 의심: 인터넷 탓이 아니므로 다르게 안내
            self.error = f"{e}. 안전을 위해 업데이트하지 않았습니다."
        except Exception as e:
            self.error = f"새 버전을 확인하지 못했습니다 ({type(e).__name__}). 인터넷 연결을 확인하세요."
        if self.latest and self.on_new:
            try:
                self.on_new(self.latest)
            except Exception:
                pass
        self.checked_at = datetime.now().strftime("%Y-%m-%d %H:%M")
        return self.state()

    def state(self):
        return {"current": self.version, "latest": self.latest_seen, "available": bool(self.latest),
                "portable": is_portable(self.app_dir) or bool(os.environ.get("DESK_UPDATE_JSON")),
                "checked_at": self.checked_at, "error": self.error}

    def loop(self):
        if self.stop_event.wait(FIRST_CHECK):
            return
        while True:
            self.check()
            if self.stop_event.wait(self.interval):
                return

    def start(self):
        if not self.state()["portable"]:   # 개발용 폴더는 알아볼 필요 없음
            return
        self.thread = threading.Thread(target=self.loop, name="update-check", daemon=True)
        self.thread.start()

    def stop(self):
        self.stop_event.set()


def _q(s):
    return "'" + str(s).replace("'", "''") + "'"


def build_script(app_dir, pid, zip_urls, relaunch=True, open_browser=True, sha_url=None, want_sha=None):
    """업데이트 창이 실행할 PowerShell (업무 데스크가 끝나길 기다렸다가 파일을 바꾸고 다시 켬).
    sha_url(latest.json)이 있으면 그 안의 sha256 과 받은 ZIP 이 같을 때만 바꿈 (0.6.29).
    want_sha(서명이 확인된 sha256)가 있으면 그 값과 같을 때만 바꿈 — 업데이트 창이 latest.json 을 다시 받지 않음 (0.6.158)."""
    app = str(Path(app_dir))
    # 확인값 계산·JSON 읽기는 Get-FileHash·ConvertFrom-Json 대신 .NET 을 바로 씀:
    # PowerShell 7 에서 불리면 모듈이 섞여 그 명령을 못 찾음 (Expand-Archive 와 같은 문제, CI 0.6.29)
    if want_sha and not re.fullmatch(r"[0-9a-fA-F]{64}", str(want_sha)):
        raise ValueError("확인값(sha256) 형식이 다릅니다")
    if want_sha:
        get_want = f"\n  $want = {_q(want_sha)}"
    else:
        get_want = f"""
  Invoke-WebRequest -UseBasicParsing -Uri {_q(sha_url)} -OutFile (Join-Path $tmp 'latest.json')
  $want = ''
  if ([IO.File]::ReadAllText((Join-Path $tmp 'latest.json')) -match '"sha256"\\s*:\\s*"([0-9a-fA-F]{{64}})"') {{ $want = $Matches[1] }}"""
    verify = ("" if not (sha_url or want_sha) else f"""{get_want}
  if (-not $want) {{ throw '배포 정보에 확인값(sha256)이 없어 설치하지 않았습니다' }}
  $fs = [IO.File]::OpenRead((Join-Path $tmp 'desk.zip'))
  try {{ $have = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($fs)).Replace('-', '') }} finally {{ $fs.Close() }}
  if ($have -ne $want) {{ throw '받은 파일의 확인값이 배포 정보와 달라 설치하지 않았습니다 (잠시 뒤 다시 해 보세요)' }}
  Log '받은 파일 확인값이 맞습니다.'""")
    urls = ", ".join(_q(u) for u in zip_urls)
    args = "--no-update-check" + ("" if open_browser else " --no-browser")   # 화면에서 업데이트하면 열려 있던 화면이 스스로 새로 고침
    restart = (f"Start-Process -FilePath (Join-Path $dir 'start-desk.bat') -ArgumentList '{args}' "
               "-WorkingDirectory $dir" if relaunch else "Write-Host ' (다시 켜기 생략)'")
    return f"""$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = '업무 데스크 업데이트'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$dir = {_q(app)}
$root = Split-Path $dir -Parent
$log = Join-Path $dir 'data\\update.log'
function Log($m) {{ Write-Host (' ' + $m); try {{ Add-Content -LiteralPath $log -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $m) -Encoding UTF8 }} catch {{}} }}
Write-Host ''
Log '업무 데스크를 새 버전으로 바꾸는 중입니다. 이 창은 저절로 닫힙니다.'
try {{ Wait-Process -Id {int(pid)} -Timeout 30 -ErrorAction SilentlyContinue }} catch {{}}
Start-Sleep -Seconds 1
$tmp = Join-Path $env:TEMP ('desk-update-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
try {{
  $got = $false
  foreach ($url in @({urls})) {{ try {{ Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile (Join-Path $tmp 'desk.zip'); $got = $true; break }} catch {{ Log ('받지 못함: ' + $url) }} }}
  if (-not $got) {{ throw '새 버전을 내려받지 못했습니다' }}{verify}
  Add-Type -AssemblyName System.IO.Compression.FileSystem   # Expand-Archive 는 PowerShell 7 모듈이 섞이면 실패 (0.6.14)
  [IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $tmp 'desk.zip'), $tmp)
  $new = Join-Path $tmp 'TeacherDesk'
  if (-not (Test-Path (Join-Path $new 'teacher-desk\\desk.py'))) {{ throw '받은 파일이 업무 데스크가 아닙니다' }}
  robocopy (Join-Path $new 'teacher-desk') $dir /E /XD data /XF config.json /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) {{ throw ('프로그램 파일을 바꾸지 못했습니다 (robocopy ' + $LASTEXITCODE + ')') }}
  robocopy (Join-Path $new 'pass') (Join-Path $root 'pass') /E /NFL /NDL /NJH /NJS /NP | Out-Null
  $start = Join-Path $new 'START-HERE.txt'; if (Test-Path $start) {{ Copy-Item $start $root -Force }}
  Log '업데이트를 마쳤습니다.'
}} catch {{
  Log ('업데이트 실패: ' + $_.Exception.Message + ' — 지금 버전으로 켭니다.')
  Start-Sleep -Seconds 3
}} finally {{
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}}
{restart}
"""


def start_update(app_dir, pid=None, zip_urls=None, open_browser=True):
    """업데이트 창을 따로 띄움 (이 프로그램은 곧바로 끝나야 함)."""
    sha_url = os.environ.get("DESK_UPDATE_JSON") or LATEST_JSON
    if os.environ.get("DESK_UPDATE_URL"):   # 개발용 시험: 다른 ZIP (확인값은 DESK_UPDATE_JSON 이 있을 때만)
        zip_urls = [os.environ["DESK_UPDATE_URL"]]
        sha_url = os.environ.get("DESK_UPDATE_JSON")
    want_sha = None
    if updsig.enforced() and sha_url:   # 0.6.158: 서명이 확인된 배포 정보의 sha256 만 믿음(실패하면 설치하지 않고 예외)
        want_sha = str(fetch_latest(sha_url, timeout=10).get("sha256") or "")
        sha_url = None
    script = build_script(app_dir, pid or os.getpid(), zip_urls or ZIP_URLS,
                          relaunch=not os.environ.get("DESK_NO_RELAUNCH"), open_browser=open_browser,
                          sha_url=sha_url, want_sha=want_sha)
    fd, path = tempfile.mkstemp(prefix="desk-update-", suffix=".ps1")
    with os.fdopen(fd, "w", encoding="utf-8-sig") as f:  # BOM: 윈도우 PowerShell 5 가 한글을 바로 읽게
        f.write(script)
    flags = getattr(subprocess, "CREATE_NEW_CONSOLE", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    subprocess.Popen(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path],
                     creationflags=flags, close_fds=True)
    return path
