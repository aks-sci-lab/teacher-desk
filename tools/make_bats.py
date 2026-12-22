"""실행·바로 가기·업데이트 .bat 파일 만들기.

한글(바로 가기 이름 등)이 윈도우 언어와 상관없이 깨지지 않도록 PowerShell 명령을 UTF-16 base64
(-EncodedCommand)로 넣고, 화면 안내 문구는 한국어 윈도우용 CP949 로 저장합니다.
명령을 고치면 이 스크립트를 다시 실행하세요:  python tools/make_bats.py
"""

import base64
import re
from pathlib import Path

DESK = Path(__file__).resolve().parents[1]
# 0.6.29 보안: 예전 저장소(arduino_experiments) 예비 주소는 옛 버전이 남아 있어 뺌. 받은 ZIP 은 latest.json 의 sha256 과 맞을 때만 설치
RELEASE_ZIPS = [
    "https://github.com/aks-sci-lab/teacher-desk/releases/download/desk-latest/teacher-desk-windows.zip",
]
LATEST_JSON = "https://github.com/aks-sci-lab/teacher-desk/releases/download/desk-latest/latest.json"

# WScript.Shell 은 윈도우 기본 문자표에 없는 글자(영어판 윈도우의 한글 등)로는 저장하지 못하므로
# 영문 이름으로 만든 뒤 한글 이름으로 바꿉니다.
SHORTCUT_PS = (
    "$ErrorActionPreference = 'Stop'; "
    "$d = [Environment]::GetFolderPath('Desktop'); "
    "$dir = $env:DESK_DIR; "
    "$tmp = Join-Path $d 'teacher-desk-shortcut.lnk'; "
    "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($tmp); "
    "$s.TargetPath = (Join-Path $dir 'start-desk.bat'); "
    "$s.WorkingDirectory = $dir; "
    "$s.WindowStyle = 7; "
    "$ico = Join-Path $dir 'web\\icons\\desk.ico'; "
    "if (Test-Path $ico) { $s.IconLocation = $ico } else { $s.IconLocation = (Join-Path $env:SystemRoot 'System32\\imageres.dll') + ',109' }; "
    "$s.Save(); "
    "Move-Item -LiteralPath $tmp -Destination (Join-Path $d '업무 데스크.lnk') -Force"
)

# 최신 ZIP 을 받아 프로그램 파일만 덮어씀. data 폴더·config.json(자료·설정)과 이 파일 자신은 건드리지 않음.
# 파일 하나가 잠겨 있어도 끝없이 기다리지 않게 robocopy 는 3번(2초 간격)까지만 다시 해 봄. 진행 막대는 끔(내려받기가 느려짐).
# 한 줄 한도(8,000자, tests/test_bats.py) 때문에 UTF-8 base64 로 담고(iex), 되돌리기까지는 못 넣음 — 그건 앱의 업데이트 창(desk/updater.py·updapply.py)이 함.
UPDATE_PS = (
    "$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; "
    "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; "
    "$dir = $env:DESK_DIR.TrimEnd('\\'); "
    "$root = Split-Path $dir -Parent; "
    "$urls = if ($env:DESK_UPDATE_URL) { @($env:DESK_UPDATE_URL) } else { @(" + ", ".join(f"'{u}'" for u in RELEASE_ZIPS) + ") }; "
    "$tmp = Join-Path $env:TEMP ('desk-update-' + [guid]::NewGuid()); "
    "New-Item -ItemType Directory -Path $tmp | Out-Null; "
    "try { "
    "  Write-Host ' 최신 버전을 내려받는 중...'; "
    # 12-22: 배포 정보를 먼저 읽고, 거기 적힌 판별 ZIP(한 번 올라가면 안 바뀜)을 먼저 받음. 고정 주소는 예비(새 판이 올라가는 순간엔 짝이 안 맞을 수 있음)
    "  $sigs = @('" + LATEST_JSON + ".sig'); "
    "  if (-not $env:DESK_UPDATE_URL) { "
    "    Invoke-WebRequest -UseBasicParsing -Uri '" + LATEST_JSON + "' -OutFile (Join-Path $tmp 'latest.json'); "
    "    if ([IO.File]::ReadAllText((Join-Path $tmp 'latest.json')) -match '\"zip\"\\s*:\\s*\"(teacher-desk-windows-[0-9.]+)\\.zip\"') { "
    "      $b = '" + LATEST_JSON.rsplit("/", 1)[0] + "/' + $Matches[1]; $urls = @($b + '.zip') + $urls; $sigs = @($b + '.json.sig') + $sigs } "
    "  }; "
    "  $got = $false; "
    "  foreach ($url in $urls) { try { Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile (Join-Path $tmp 'desk.zip'); $got = $true; break } catch { Write-Host (' 받지 못함: ' + $url) } }; "
    "  if (-not $got) { throw '최신 버전을 내려받지 못했습니다. 5분쯤 뒤에 다시 해 보세요' }; "
    "  if (-not $env:DESK_UPDATE_URL) { "
    # Get-FileHash·ConvertFrom-Json 대신 .NET (PowerShell 7 에서 불리면 모듈이 섞여 못 찾음, CI 0.6.29)
    "    $want = ''; if ([IO.File]::ReadAllText((Join-Path $tmp 'latest.json')) -match '\"sha256\"\\s*:\\s*\"([0-9a-fA-F]{64})\"') { $want = $Matches[1] }; "
    "    $fs = [IO.File]::OpenRead((Join-Path $tmp 'desk.zip')); try { $have = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($fs)).Replace('-', '') } finally { $fs.Close() }; "
    "    if (-not $want -or $have -ne $want) { throw '받은 파일의 확인값이 배포 정보와 달라 설치하지 않았습니다. 5분쯤 뒤에 다시 해 보세요' } "
    # 0.6.158: 서명을 확인하는 버전이면(updsig.py 가 있음) latest.json.sig 가 맞아야 함. 확인은 들어 있는 python 이 함(PowerShell 5 는 Ed25519 를 못 함)
    "    $py = Join-Path $dir 'python\\python.exe'; "
    "    if ((Test-Path $py) -and (Test-Path (Join-Path $dir 'desk\\updsig.py'))) { "
    "      $sigrc = 1; foreach ($u in $sigs) { "
    "        try { Invoke-WebRequest -UseBasicParsing -Uri $u -OutFile (Join-Path $tmp 'latest.json.sig') } catch { continue }; "
    "        Push-Location $dir; & $py -X utf8 -m desk.updsig (Join-Path $tmp 'latest.json') (Join-Path $tmp 'latest.json.sig') | Out-Null; $sigrc = $LASTEXITCODE; Pop-Location; "
    "        if ($sigrc -eq 0) { break } }; "
    "      if ($sigrc -ne 0) { throw '배포 정보의 서명이 맞지 않아 설치하지 않았습니다' } "
    "    } "
    "  }; "
    # Expand-Archive 대신 .NET 을 바로 씀: 다른 PowerShell(7)에서 불리면 Archive 모듈이 섞여 'ExtractToDirectory' 오류가 남 (0.6.14, CI)
    "  Add-Type -AssemblyName System.IO.Compression.FileSystem; "
    "  [IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $tmp 'desk.zip'), $tmp); "
    "  $new = Join-Path $tmp 'TeacherDesk'; "
    "  if (-not (Test-Path (Join-Path $new 'teacher-desk\\desk.py'))) { throw '받은 파일이 업무 데스크가 아닙니다' }; "
    "  Write-Host ' 프로그램 파일을 바꾸는 중... (자료와 설정은 그대로 둡니다)'; "
    # 12-16: 프로그램 종료를 안 눌렀거나 파이썬이 뒤에 남아 있으면 파일이 잠겨 robocopy 10 으로 멈췄음(학교 PC 12-16).
    # 이 폴더의 python.exe·pythonw.exe(또는 이 폴더 desk.py 를 돌리는 파이썬)를 끄고, 잠긴 파일이 있으면 세 번까지 다시 해 봄.
    # 프로세스 찾기는 [wmisearcher](PowerShell 5 기본) — Get-CimInstance 는 PowerShell 7 에서 불리면 모듈이 섞일 수 있음
    "  $low = $dir.ToLower(); $stop = { foreach ($p in ([wmisearcher]'SELECT ProcessId,Name,ExecutablePath,CommandLine FROM Win32_Process').Get()) { "
    "    $e = ([string]$p.ExecutablePath).ToLower(); $c = ([string]$p.CommandLine).ToLower(); "
    "    if ($p.ProcessId -ne $PID -and ($e.StartsWith($low + '\\') -or ($c.Contains($low) -and $c.Contains('desk.py')))) { "
    "      Write-Host (' 켜져 있는 업무 데스크를 끕니다: ' + $p.Name + ' ' + $p.ProcessId); "
    "      try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop } catch {} } } }; "
    "  for ($i = 1; $i -le 3; $i++) { "
    "    & $stop; Start-Sleep -Seconds (2 * $i); "
    "    $out = robocopy (Join-Path $new 'teacher-desk') $dir /E /XD data /XF config.json update-desk.bat /R:2 /W:2 /NFL /NDL /NJH /NJS /NP; $rc = $LASTEXITCODE; "
    "    if ($rc -lt 8) { break }; "
    "    if ($i -lt 3) { Write-Host (' 잠긴 파일이 있어 다시 해 봅니다... (' + $i + '/3)') } }; "
    "  if ($rc -ge 8) { "
    "    $seen = @{}; Write-Host ' 바꾸지 못한 파일:' -ForegroundColor Yellow; "
    "    foreach ($l in $out) { if (\"$l\" -match '\\(0x[0-9A-Fa-f]{8}\\).*?([A-Za-z]:\\\\.+)$') { $f = $Matches[1].Trim(); if (-not $seen[$f]) { $seen[$f] = 1; Write-Host (' - ' + $f) -ForegroundColor Yellow } } }; "
    "    throw ('프로그램 파일을 바꾸지 못했습니다 (robocopy ' + $rc + '). 위 파일을 쓰는 프로그램을 닫거나 PC 를 다시 시작한 뒤 업무 데스크를 켜지 말고 이 파일을 다시 실행하세요') }; "
    "  robocopy (Join-Path $new 'pass') (Join-Path $root 'pass') /E /R:3 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null; "
    "  if ($LASTEXITCODE -ge 8) { throw ('공유 페이지 파일을 바꾸지 못했습니다 (robocopy ' + $LASTEXITCODE + ')') }; "
    "  $start = Join-Path $new 'START-HERE.txt'; if (Test-Path $start) { Copy-Item $start $root -Force }; "
    "  $global:LASTEXITCODE = 0 "
    "} finally { Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue }"
)
UPDATE_PS = re.sub(r" {2,}", " ", UPDATE_PS)   # 읽기 좋게 넣은 들여쓰기는 빼고 담음(한 줄 한도). 안내 문구에 빈칸 두 개를 쓰지 말 것

# 주의: if ( ... ) 묶음 안의 echo 문구에 괄호를 쓰면 명령 창이 묶음의 끝으로 읽음 (tests/test_bats.py 가 검사)
HEADER = r'''@echo off
rem 이 파일은 tools/make_bats.py 가 만듭니다 (직접 고치지 말고 스크립트를 고치세요).
rem 한국어 윈도우에서 한글 안내가 깨지지 않도록 ANSI(CP949)로 저장되어 있습니다.
'''

SHORTCUT_BAT = HEADER + r'''title 바탕화면 바로 가기 만들기
cd /d "%~dp0"
set "DESK_DIR=%~dp0"

powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand {encoded}
if errorlevel 1 (
    echo.
    echo  [오류] 바로 가기를 만들지 못했습니다. start-desk.bat 을 오른쪽 클릭해 "바로 가기 만들기" 를 쓰세요.
    pause
    exit /b 1
)
echo.
echo  바탕화면에 "업무 데스크" 바로 가기를 만들었습니다.
pause
'''

START_BAT = HEADER + r'''title 교사 업무 데스크
cd /d "%~dp0"
set "PY="
if exist "%~dp0python\python.exe" set "PY=%~dp0python\python.exe"
if not defined PY (
    python --version > nul 2> nul && set "PY=python"
)
if not defined PY (
    py -3 --version > nul 2> nul && set "PY=py"
)
if not defined PY (
    echo  [오류] Python 을 찾지 못했습니다. Python 이 포함된 윈도우용 ZIP 을 다시 받아 주세요.
    pause
    exit /b 1
)
"%PY%" desk.py --background %*
if errorlevel 1 (
    echo  [오류] 업무 데스크가 켜지지 않았습니다. 위 안내를 확인하세요.
    pause
    exit /b 1
)
exit /b 0
'''

UPDATE_BAT = HEADER + r'''rem  update-desk.bat /y  : 묻지 않고 바로 업데이트 (자동 시험용)
title 업무 데스크 업데이트
cd /d "%~dp0"
set "DESK_DIR=%~dp0"

if /i not "%~1"=="/y" (
    echo.
    echo  업무 데스크를 최신 버전으로 바꿉니다.
    echo  - 학생 명단·발급 기록·수신함 자료와 설정은 그대로 남습니다.
    echo  - 먼저 업무 데스크 설정에서 프로그램 종료를 눌러 주세요.
    echo.
    pause
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "iex ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('{utf8}')))"
if errorlevel 1 (
    echo.
    echo  [오류] 업데이트하지 못했습니다. 인터넷 연결과 업무 데스크 프로그램 종료 여부를 확인하세요.
    echo  그래도 안 되면 이 창을 사진으로 찍어 보내 주세요.
    if /i not "%~1"=="/y" pause
    exit /b 1
)
echo.
echo  업데이트를 마쳤습니다. start-desk.bat 으로 다시 켜세요.
if /i not "%~1"=="/y" pause
'''


def bat_bytes(template, ps):
    """.bat 파일에 들어갈 바이트 (CP949·CRLF). 저장소의 .bat 이 이것과 같은지 시험이 견줌."""
    encoded = base64.b64encode(ps.encode("utf-16-le")).decode("ascii")
    utf8 = base64.b64encode(ps.encode("utf-8")).decode("ascii")   # UTF-16 보다 짧음(한 줄 8,000자 한도, update-desk.bat)
    return template.replace("{encoded}", encoded).replace("{utf8}", utf8).replace("\n", "\r\n").encode("cp949")


BATS = (("start-desk.bat", START_BAT, ""),
        ("make-desktop-shortcut.bat", SHORTCUT_BAT, SHORTCUT_PS),
        ("update-desk.bat", UPDATE_BAT, UPDATE_PS))


def main():
    for name, template, ps in BATS:
        out = DESK / name
        out.write_bytes(bat_bytes(template, ps))
        print(f"만듦: {out}")


if __name__ == "__main__":
    main()
