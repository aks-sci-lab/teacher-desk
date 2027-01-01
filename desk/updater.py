"""켤 때 새 버전 확인과 자동 업데이트 (윈도우용 ZIP 으로 설치한 경우만).

1) Releases 의 latest.json 에서 최신 버전 번호를 읽어 지금 버전과 비교 (몇 초 안에 답이 없으면 그냥 켬)
2) 새 버전이 있으면 PowerShell 업데이트 창을 띄우고 업무 데스크는 끝냄 (돌고 있는 python.exe 는 바꿀 수 없어서)
3) 업데이트 창이 ZIP 을 받아 프로그램 파일만 바꾸고 (data 폴더·config.json 은 그대로) 업무 데스크를 다시 켬
"""

import base64
import json
import os
import re
import subprocess
import tempfile
import threading
import time
import urllib.request
from datetime import datetime
from pathlib import Path

from . import VERSION, updsig
from .config import APP_DIR

LATEST_JSON = "https://github.com/aks-sci-lab/teacher-desk/releases/download/desk-latest/latest.json"
# 0.6.29 보안: 예전 예비 주소(실험실 저장소)는 옛 버전이 남아 있어 뺌. 받은 ZIP 은 latest.json 의 sha256 과 맞을 때만 설치.
ZIP_URLS = [
    "https://github.com/aks-sci-lab/teacher-desk/releases/download/desk-latest/teacher-desk-windows.zip",
]
# 12-22: 판마다 이름이 다른 ZIP(배포 정보의 "zip"). 한 번 올라가면 바뀌지 않아, 새 판이 올라가는 순간에도 배포 정보와 늘 짝이 맞음.
# 위의 고정 주소는 새 판이 나올 때마다 덮어써서 잠깐 없거나(404) 다른 판이 받아짐 → 예비로만 씀.
ZIP_NAME = re.compile(r"teacher-desk-windows-\d+(?:\.\d+){1,3}\.zip")
EXIT_UPDATING = 20  # start-desk.bat 은 이 값이면 '오류' 안내 없이 창을 닫음


def parse_version(v):
    """'0.3.10' → (0, 3, 10). 숫자가 아니면 (0,)."""
    nums = re.findall(r"\d+", str(v or ""))
    return tuple(int(n) for n in nums[:4]) or (0,)


def is_portable(app_dir):
    """윈도우용 ZIP 설치본인지 (python 폴더가 함께 있음). 개발용 저장소 폴더는 업데이트하지 않음."""
    return (Path(app_dir) / "python" / "python.exe").is_file()


def zip_name(info):
    """배포 정보가 알려 주는 판별 ZIP 이름. 없거나(옛 배포) 정해진 모양이 아니면 None."""
    name = info.get("zip") if isinstance(info, dict) else None
    return name if isinstance(name, str) and ZIP_NAME.fullmatch(name) else None


def _beside(url, name):
    """url 과 같은 자리(같은 배포)의 다른 파일 주소."""
    return url.rsplit("/", 1)[0] + "/" + name


def _signed(raw, url, timeout):
    """배포 정보 raw 의 서명을 확인(안 맞으면 SignatureError). 판별 서명을 먼저 보고, 없으면 latest.json.sig.
    (서명 확인 전에 읽는 "zip" 이름은 어느 서명 파일을 받을지에만 씀)"""
    try:
        name = zip_name(json.loads(raw.decode("utf-8")))
    except ValueError:
        name = None
    got = False
    for u in ([_beside(url, name[:-4] + ".json.sig")] if name else []) + [url + ".sig"]:
        try:
            with urllib.request.urlopen(u, timeout=timeout) as r:
                sig = r.read(4096).decode("ascii", "ignore")
        except Exception:
            continue
        got = True
        if updsig.verify(raw, sig):
            return
    raise updsig.SignatureError("배포 정보의 서명이 맞지 않습니다" if got else "배포 정보의 서명을 받지 못했습니다")


def fetch_latest(url=None, timeout=4):
    """배포된 최신 정보 {'version', ...}. 인터넷이 안 되거나 형식이 다르면 예외.
    믿는 공개 키가 있으면(0.6.158) latest.json.sig 서명이 맞을 때만 돌려줌(아니면 SignatureError)."""
    url = url or os.environ.get("DESK_UPDATE_JSON") or LATEST_JSON
    with urllib.request.urlopen(url, timeout=timeout) as r:
        raw = r.read()
    if updsig.enforced():
        _signed(raw, url, timeout)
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


MARK = "updating.txt"   # data 안: 업데이트 창이 파일을 바꾸는 중이라는 표시 (다시 켜기 바로 전에 창이 지움)
MARK_FOR = 180          # 창이 지우지 못하고 끝났어도 이만큼 지나면 없는 것으로 봄


def under_way(app_dir=APP_DIR):
    """지금 업데이트 창이 파일을 바꾸는 중인지 (학교 PC 1-2: 기다리는 동안 한 번 더 켜져 옛 판이 바꾸는 중인 파일로 켜짐)."""
    try:
        return 0 <= time.time() - (Path(app_dir) / "data" / MARK).stat().st_mtime < MARK_FOR
    except OSError:
        return False


PENDING = "update_pending"   # 시작한 업데이트 (DB meta): 다시 켜졌을 때 그 판이 아니면 실패
LOG_FILE = APP_DIR / "data" / "update.log"   # 업데이트 창이 쓰는 기록 (build_script 의 $log 와 같은 곳)
LOG_FAIL = "업데이트 실패: "   # 업데이트 창이 update.log 에 적는 실패 줄의 머리


def remember(db, version, told=False):
    """업데이트를 시작했다고 적어 둠. told: 텔레그램에서 시작해 결과를 그쪽이 따로 알림."""
    db.set_meta(PENDING, {"version": str(version), "at": f"{datetime.now():%Y-%m-%d %H:%M:%S}", "told": bool(told)})


def fail_reason(log_path, since):
    """update.log 에서 since 뒤에 남은 마지막 실패 까닭 (없으면 '')."""
    try:
        rows = Path(log_path).read_text(encoding="utf-8-sig", errors="replace").splitlines()
    except OSError:
        return ""
    for row in reversed(rows):
        if row[:19] >= since and row[20:].startswith(LOG_FAIL):
            return row[20 + len(LOG_FAIL):].split(" — ")[0].strip()[:200]
    return ""


def settle(db, log_path=LOG_FILE, current=None):
    """켤 때 한 번: 시작한 업데이트가 안 됐으면 {'version', 'at', 'why', 'told'}, 됐거나 시작한 적 없으면 None."""
    p = db.get_meta(PENDING)
    if not isinstance(p, dict):
        return None
    db.set_meta(PENDING, None)
    if parse_version(current or VERSION) >= parse_version(p.get("version")):
        return None
    why = fail_reason(log_path, str(p.get("at") or "")) or "까닭이 기록에 남지 않았습니다"
    db.log(f"업데이트 실패: {p.get('version')} — {why}", "error")
    return {**p, "why": why}


CHECK_EVERY = 6 * 3600   # 켜 둔 채로 새 배포를 알아보는 간격
FIRST_CHECK = 30         # 켠 뒤 처음 확인까지 (켜는 것을 늦추지 않게)


class Checker:
    """켜 둔 채로 새 배포가 있는지 가끔 확인 (알림만, 바꾸는 것은 사용자가 [지금 업데이트] 를 눌러야)."""

    def __init__(self, version, app_dir, interval=CHECK_EVERY, on_new=None):
        self.version, self.app_dir, self.interval = version, app_dir, interval
        self.on_new = on_new      # 새 버전을 알았을 때 부르는 함수(info) — 텔레그램 알림용, 실패해도 확인은 계속
        self.failed = None        # 바로 전 업데이트가 안 됐으면 settle() 의 답 → 화면 아래 막대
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
                "checked_at": self.checked_at, "error": self.error, "failed": self.failed}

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


# 12-16 선생님 "업데이트시 커맨드 창 안나오게": 업데이트 창(파워셸)은 숨기고, 화면 오른쪽 아래에 작은 진행 창만 띄움.
# 진행 창은 따로 도는 파워셸(숨김)이 그림 — 본 업데이트가 내려받는 동안에도 멈춘 것처럼('응답 없음') 보이지 않게.
# 본 업데이트가 상태 파일($stat)에 지금 하는 일을 쓰면 0.5초마다 읽어 보여 주고, 그 파일이 없어지거나 본 업데이트가 끝나면 닫힘.
PROGRESS_PS = """$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$stat = $env:DESK_UPD_STATUS
$owner = [int]$env:DESK_UPD_OWNER
$f = New-Object Windows.Forms.Form
$f.Text = '업무 데스크 업데이트'
$f.FormBorderStyle = 'FixedToolWindow'
$f.ControlBox = $false
$f.TopMost = $true
$f.ShowInTaskbar = $true
$f.Font = New-Object Drawing.Font('Malgun Gothic', 10)
$f.ClientSize = New-Object Drawing.Size(380, 92)
$f.StartPosition = 'Manual'
$wa = [Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$f.Location = New-Object Drawing.Point(($wa.Right - 410), ($wa.Bottom - 140))
$l = New-Object Windows.Forms.Label
$l.SetBounds(14, 12, 352, 44)
$l.Text = '업무 데스크를 새 버전으로 바꾸는 중입니다.'
$b = New-Object Windows.Forms.ProgressBar
$b.SetBounds(14, 62, 352, 14)
$b.Style = 'Marquee'
$b.MarqueeAnimationSpeed = 30
$f.Controls.Add($l)
$f.Controls.Add($b)
$t = New-Object Windows.Forms.Timer
$t.Interval = 500
$t.Add_Tick({
  if (-not (Test-Path -LiteralPath $stat) -or -not (Get-Process -Id $owner -ErrorAction SilentlyContinue)) { $t.Stop(); $f.Close(); return }
  try { $s = [IO.File]::ReadAllText($stat).Trim(); if ($s) { $l.Text = $s } } catch {}
})
$t.Start()
[Windows.Forms.Application]::Run($f)
"""


def _encoded(ps):
    return base64.b64encode(ps.encode("utf-16-le")).decode("ascii")


def build_script(app_dir, pid, zip_urls, relaunch=True, open_browser=True, sha_url=None, want_sha=None, ui=True):
    """업데이트 창이 실행할 PowerShell (업무 데스크가 끝나길 기다렸다가 파일을 바꾸고 다시 켬).
    sha_url(latest.json)이 있으면 그 안의 sha256 과 받은 ZIP 이 같을 때만 바꿈 (0.6.29).
    want_sha(서명이 확인된 sha256)가 있으면 그 값과 같을 때만 바꿈 — 업데이트 창이 latest.json 을 다시 받지 않음 (0.6.158).
    업무 데스크가 3분 안에 꺼지지 않으면 바꾸지 않음(켜진 프로그램 밑의 파일을 바꾸지 않게).
    파일 바꾸기는 받은 새 버전의 python 이 desk/updapply.py 로 함(바뀐 파일만·쓰는 중이면 안 바꿈·실패하면 되돌림).
    그 도구가 돌지 못할 때만 예전처럼 robocopy(다시 해 보기는 3번까지).
    ui: 작은 진행 창을 띄우고, 실패하면 (다시 켠 뒤) 막힌 파일을 알리는 팝업 — 자동 시험에서는 끔(팝업이 기다림)."""
    app = str(Path(app_dir))
    # 확인값 계산·JSON 읽기는 Get-FileHash·ConvertFrom-Json 대신 .NET 을 바로 씀:
    # PowerShell 7 에서 불리면 모듈이 섞여 그 명령을 못 찾음 (Expand-Archive 와 같은 문제, CI 0.6.29)
    if want_sha and not re.fullmatch(r"[0-9a-fA-F]{64}", str(want_sha)):
        raise ValueError("확인값(sha256) 형식이 다릅니다")
    if want_sha:
        get_want = f"\n    $want = {_q(want_sha)}"
    else:
        get_want = f"""
    Invoke-WebRequest -UseBasicParsing -Uri {_q(sha_url)} -OutFile (Join-Path $tmp 'latest.json')
    $want = ''
    if ([IO.File]::ReadAllText((Join-Path $tmp 'latest.json')) -match '"sha256"\\s*:\\s*"([0-9a-fA-F]{{64}})"') {{ $want = $Matches[1] }}"""
    if not (sha_url or want_sha):
        get_want = verify = ""
    else:
        get_want += """
    if (-not $want) { throw '배포 정보에 확인값(sha256)이 없어 설치하지 않았습니다' }"""
        verify = """
      $fs = [IO.File]::OpenRead((Join-Path $tmp 'desk.zip'))
      try { $have = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($fs)).Replace('-', '') } finally { $fs.Close() }
      if ($have -ne $want) { $bad = $true; Log '받은 파일의 확인값이 배포 정보와 다릅니다.'; continue }
      Log '받은 파일 확인값이 맞습니다.'"""
    urls = ", ".join(_q(u) for u in zip_urls)
    args = "--no-update-check" + ("" if open_browser else " --no-browser")   # 화면에서 업데이트하면 열려 있던 화면이 스스로 새로 고침
    # 다시 켜는 명령 창은 작업 표시줄에 작게(숨기면 켜지지 않았을 때 안내가 안 보임)
    restart = (f"Start-Process -FilePath (Join-Path $dir 'start-desk.bat') -ArgumentList '{args}' "
               "-WorkingDirectory $dir -WindowStyle Minimized" if relaunch else "Write-Host ' (다시 켜기 생략)'")
    progress = ("" if not ui else f"""
try {{
  [IO.File]::WriteAllText($stat, '업무 데스크가 꺼지기를 기다리는 중입니다.')
  $env:DESK_UPD_STATUS = $stat; $env:DESK_UPD_OWNER = $PID
  Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', '{_encoded(PROGRESS_PS)}'
}} catch {{}}""")
    popup = ("" if not ui else """
if ($fail) {
  try {
    Add-Type -AssemblyName System.Windows.Forms
    $o = New-Object Windows.Forms.Form; $o.TopMost = $true
    [void][Windows.Forms.MessageBox]::Show($o, ($fail + "`n`n지금 버전으로 다시 켰습니다. " + $hint), '업데이트하지 못했습니다', 'OK', 'Warning')
  } catch {}
}""")
    return f"""$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Host.UI.RawUI.WindowTitle = '업무 데스크 업데이트'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$dir = {_q(app)}
$root = Split-Path $dir -Parent
$log = Join-Path $dir 'data\\update.log'
$stat = Join-Path $env:TEMP ('desk-update-' + [guid]::NewGuid() + '.txt')
$fail = ''
$hint = '잠시 뒤 다시 업데이트해 주세요. 또 안 되면 PC 를 다시 시작한 뒤 해 보세요.'
function Tail {{ try {{ $a = [IO.File]::ReadAllLines($log); if ($a.Count) {{ return ($a[-1] -replace '^\\S+ \\S+ ', '') }} }} catch {{}}; return '' }}
function Log($m) {{ Write-Host (' ' + $m); try {{ if (Test-Path -LiteralPath $stat) {{ [IO.File]::WriteAllText($stat, $m) }} }} catch {{}}; try {{ Add-Content -LiteralPath $log -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $m) -Encoding UTF8 }} catch {{}} }}
Write-Host ''
{progress}
Log '업무 데스크를 새 버전으로 바꾸는 중입니다. 이 창은 저절로 닫힙니다.'
try {{ Wait-Process -Id {int(pid)} -Timeout 30 -ErrorAction SilentlyContinue }} catch {{}}
if (Get-Process -Id {int(pid)} -ErrorAction SilentlyContinue) {{
  Log '업무 데스크가 아직 꺼지는 중이라 조금 더 기다립니다.'
  try {{ Wait-Process -Id {int(pid)} -Timeout 150 -ErrorAction SilentlyContinue }} catch {{}}
}}
Start-Sleep -Seconds 1
$tmp = Join-Path $env:TEMP ('desk-update-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
try {{
  if (Get-Process -Id {int(pid)} -ErrorAction SilentlyContinue) {{ throw '업무 데스크가 꺼지지 않아 이번에는 바꾸지 않았습니다 (다음에 켤 때 다시 바꿉니다)' }}
  Log '새 버전을 내려받는 중입니다.'
  $hint = '새 버전이 올라가는 중이거나 인터넷이 잠깐 끊겼을 수 있습니다. 5분쯤 뒤에 다시 업데이트해 주세요. 자료와 설정은 그대로입니다.'
  $got = $false; $bad = $false
  foreach ($try in 1..3) {{{get_want}
    foreach ($url in @({urls})) {{
      try {{ Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile (Join-Path $tmp 'desk.zip') }} catch {{ Log ('받지 못함: ' + $url); continue }}{verify}
      $got = $true; break
    }}
    if ($got) {{ break }}
    if ($try -lt 3) {{ Log ('잠시 뒤 다시 받아 봅니다. (' + $try + '/3)'); Start-Sleep -Seconds 10 }}
  }}
  if (-not $got -and $bad) {{ throw '받은 파일의 확인값이 배포 정보와 달라 설치하지 않았습니다' }}
  if (-not $got) {{ throw '새 버전을 내려받지 못했습니다' }}
  Add-Type -AssemblyName System.IO.Compression.FileSystem   # Expand-Archive 는 PowerShell 7 모듈이 섞이면 실패 (0.6.14)
  [IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $tmp 'desk.zip'), $tmp)
  $new = Join-Path $tmp 'TeacherDesk'
  $src = Join-Path $new 'teacher-desk'
  if (-not (Test-Path (Join-Path $src 'desk.py'))) {{ throw '받은 파일이 업무 데스크가 아닙니다' }}
  $hint = '위 파일을 쓰는 프로그램을 닫고 다시 업데이트하거나, PC 를 다시 시작한 뒤 업무 데스크를 켜지 말고 update-desk.bat 을 실행해 주세요.'
  Log '프로그램 파일을 바꾸는 중입니다. 자료와 설정은 그대로 둡니다.'
  $rc = -1
  $py = Join-Path $src 'python\\python.exe'
  $tool = Join-Path $src 'desk\\updapply.py'
  if ((Test-Path $py) -and (Test-Path $tool)) {{
    try {{ & $py -X utf8 $tool apply $src $dir --log $log | Out-Null; $rc = $LASTEXITCODE }} catch {{ $rc = -1 }}
  }}
  if ($rc -eq 40) {{ throw ('프로그램 파일을 바꾸지 않았습니다 (쓰는 중인 파일이 있거나 디스크에 빈 곳이 모자람)' + "`n" + (Tail)) }}
  if ($rc -eq 41) {{ throw ('프로그램 파일을 바꾸다 멈췄습니다. 업무 데스크가 켜지지 않으면 update-desk.bat 을 실행해 주세요' + "`n" + (Tail)) }}
  if ($rc -ne 0) {{
    Log '바꾸기 도구를 쓰지 못해 예전 방식으로 바꿉니다.'
    $out = robocopy $src $dir /E /XD data /XF config.json /R:3 /W:2 /NFL /NDL /NJH /NJS /NP
    if ($LASTEXITCODE -ge 8) {{
      $code = $LASTEXITCODE
      $out | Where-Object {{ "$_".Trim() }} | Select-Object -Last 6 | ForEach-Object {{ Log ('robocopy: ' + "$_".Trim()) }}
      $seen = @{{}}; foreach ($l in $out) {{ if ("$l" -match '\\(0x[0-9A-Fa-f]{{8}}\\).*?([A-Za-z]:\\\\.+)$') {{ $seen[$Matches[1].Trim()] = 1 }} }}
      throw ('프로그램 파일을 바꾸지 못했습니다 (robocopy ' + $code + ')' + "`n" + (@($seen.Keys | ForEach-Object {{ '- ' + $_ }}) -join "`n"))
    }}
  }}
  robocopy (Join-Path $new 'pass') (Join-Path $root 'pass') /E /R:3 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) {{ Log ('학생 페이지 파일은 바꾸지 못했습니다 (robocopy ' + $LASTEXITCODE + '). 프로그램은 새 버전입니다.') }}
  $start = Join-Path $new 'START-HERE.txt'; if (Test-Path $start) {{ try {{ Copy-Item $start $root -Force }} catch {{}} }}
  Log '업데이트를 마쳤습니다.'
}} catch {{
  $fail = $_.Exception.Message.Trim()
  Log ('업데이트 실패: ' + $fail + ' — 지금 버전으로 켭니다.')
}} finally {{
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  Remove-Item -Force $stat -ErrorAction SilentlyContinue
  Remove-Item -Force (Join-Path $dir 'data\\{MARK}') -ErrorAction SilentlyContinue
}}
{restart}{popup}
"""


def start_update(app_dir, pid=None, zip_urls=None, open_browser=True, current=None):
    """업데이트 창을 따로 띄움 (이 프로그램은 곧바로 끝나야 함). current 는 지금 버전(시험용, 기본은 이 앱의 버전)."""
    sha_url = os.environ.get("DESK_UPDATE_JSON") or LATEST_JSON
    if os.environ.get("DESK_UPDATE_URL"):   # 개발용 시험: 다른 ZIP (확인값은 DESK_UPDATE_JSON 이 있을 때만)
        zip_urls = [os.environ["DESK_UPDATE_URL"]]
        sha_url = os.environ.get("DESK_UPDATE_JSON")
    want_sha = None
    if updsig.enforced() and sha_url:   # 0.6.158: 서명이 확인된 배포 정보의 sha256 만 믿음(실패하면 설치하지 않고 예외)
        info = fetch_latest(sha_url, timeout=10)
        want_sha = str(info.get("sha256") or "")
        if not re.fullmatch(r"[0-9a-fA-F]{64}", want_sha):   # 확인값이 없으면 ZIP 확인이 통째로 빠지므로 멈춤
            raise updsig.SignatureError("배포 정보에 확인값(sha256)이 없습니다")
        if parse_version(info.get("version")) <= parse_version(current or VERSION):   # 확인한 뒤 배포 정보가 옛것으로 바뀐 경우
            raise updsig.SignatureError("배포 정보의 버전이 지금 버전보다 높지 않습니다")
        if zip_urls is None and zip_name(info):   # 이 판의 ZIP 을 먼저, 고정 주소는 예비
            zip_urls = [_beside(sha_url, zip_name(info))] + ZIP_URLS
        sha_url = None
    script = build_script(app_dir, pid or os.getpid(), zip_urls or ZIP_URLS,
                          relaunch=not os.environ.get("DESK_NO_RELAUNCH"), open_browser=open_browser,
                          sha_url=sha_url, want_sha=want_sha, ui=not os.environ.get("DESK_NO_RELAUNCH"))
    fd, path = tempfile.mkstemp(prefix="desk-update-", suffix=".ps1")
    with os.fdopen(fd, "w", encoding="utf-8-sig") as f:  # BOM: 윈도우 PowerShell 5 가 한글을 바로 읽게
        f.write(script)
    flags = getattr(subprocess, "CREATE_NEW_CONSOLE", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    # 명령 창은 처음부터 숨긴 채 만듦(-WindowStyle Hidden 만 쓰면 잠깐 번쩍임). 그 안에서 도는 python·robocopy 도 숨은 창을 같이 씀
    hide = None
    if hasattr(subprocess, "STARTUPINFO"):
        hide = subprocess.STARTUPINFO()
        hide.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        hide.wShowWindow = 0   # SW_HIDE
    subprocess.Popen(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", path],
                     creationflags=flags, close_fds=True, startupinfo=hide)
    try:
        (Path(app_dir) / "data" / MARK).write_text("업데이트 중", encoding="utf-8")
    except OSError:
        pass   # 표시를 못 남겨도 업데이트는 그대로
    return path
