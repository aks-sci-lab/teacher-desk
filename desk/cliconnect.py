"""CLI AI 를 [연결] 단추 하나로: 설치 → 로그인 창 → 시험 질문 (0.6.26).

선생님 요청 "CLI 연결 시 복잡한 과정 없이 한 번에 클릭만 하면 되도록":
- 설치: Claude Code 는 공식 설치 프로그램(Node 필요 없음, 관리자 권한 필요 없음).
  Gemini CLI·Codex CLI 는 npm 으로. 이 PC 에 Node.js 가 없으면 nodejs.org 에서 압축 파일을 받아
  (SHASUMS256 로 확인) 사용자 폴더(%LOCALAPPDATA%\\TeacherDesk\\cli)에 풀어 씁니다. 관리자 권한 필요 없음.
  앱 폴더 밖에 두므로 업무 데스크를 업데이트해도 그대로 남습니다.
- 로그인: 검은 창(명령 창)을 띄워 그 CLI 의 로그인을 시작합니다. 브라우저 로그인은 선생님이 직접 합니다.
- 확인: 로그인 기록 파일이 생기면 화면이 짧은 시험 질문('확인' 이라고만 답하기)을 한 번 보냅니다.
  학교 자료는 보내지 않습니다.
- 받는 주소·설치 명령은 코드에 정해 둔 것만 씁니다 (화면에서 받은 글을 명령에 넣지 않음).
"""

import hashlib
import io
import os
import platform
import re
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.request
import zipfile
from pathlib import Path

from . import ai, applog, cliai

CLAUDE_INSTALL = "irm https://claude.ai/install.ps1 | iex"   # Claude Code 공식 윈도우 설치 명령
NPM_PACKAGES = {"gemini_cli": "@google/gemini-cli", "codex_cli": "@openai/codex"}
NODE_DIST = "https://nodejs.org/dist/latest-v24.x/"           # Node.js LTS (Gemini·Codex 가 요구하는 20 이상)
INSTALL_TIMEOUT = 15 * 60
VERIFY_TIMEOUT = 120
VERIFY_SYSTEM = "연결 확인용 질문입니다. 다른 말 없이 '확인' 한 단어로만 답하세요."
LOG_LINES = 12

# 로그인하면 생기는 파일 (있으면 '로그인 기록 있음' — 정말 되는지는 시험 질문으로 확인)
LOGIN_FILES = {
    "claude_cli": [(".claude", ".credentials.json")],
    "gemini_cli": [(".gemini", "oauth_creds.json")],
    "codex_cli": [(".codex", "auth.json")],
}
LOGIN_GUIDE = {
    "claude_cli": "검은 창에서 화면 색을 고른 뒤 'Claude account with subscription(구독 계정)' 을 고르면 브라우저가 열립니다. "
                  "로그인하고 [Authorize(허용)]를 누르세요. 끝나면 검은 창은 닫아도 됩니다.",
    "gemini_cli": "검은 창에서 'Login with Google(구글로 로그인)' 을 고르면 브라우저가 열립니다. "
                  "구글 계정으로 로그인하세요. 끝나면 검은 창은 닫아도 됩니다.",
    "codex_cli": "브라우저가 열리면 ChatGPT 계정으로 로그인하세요. 끝나면 검은 창이 저절로 닫힙니다.",
}
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")


def home_dir():
    """CLI·Node 를 둘 사용자 폴더 (앱 폴더 밖: 업데이트해도 남음)."""
    base = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Local")
    return Path(base) / "TeacherDesk" / "cli"


def node_dir():
    return home_dir() / "node"


def npm_prefix():
    return home_dir() / "npm"


def extra_path():
    """업무 데스크가 받아 둔 Node·npm 폴더 (CLI 를 부를 때 PATH 앞에 붙임)."""
    return [str(p) for p in (node_dir(), npm_prefix()) if p.is_dir()]


def env():
    e = {**os.environ, "NO_COLOR": "1"}
    more = extra_path()
    if more:
        e["PATH"] = os.pathsep.join(more + [e.get("PATH", "")])
    return e


def logged_in(provider):
    home = Path(os.path.expanduser("~"))
    return any((home / a / b).is_file() for a, b in LOGIN_FILES[provider])


def find_npm():
    """npm 명령 (이 PC 에 있는 것 → 업무 데스크가 받아 둔 것)."""
    path = shutil.which("npm")
    if path:
        return path
    mine = node_dir() / ("npm.cmd" if os.name == "nt" else "npm")
    return str(mine) if mine.is_file() else None


def status():
    out = []
    for provider, (name, label, url) in cliai.TOOLS.items():
        path = cliai.find(provider)
        out.append({"provider": provider, "name": name, "label": label, "url": url,
                    "installed": bool(path), "logged_in": bool(path) and logged_in(provider),
                    "guide": LOGIN_GUIDE[provider]})
    return out


# ---------- 설치 (뒤에서, 몇 분 걸림) ----------

class Job:
    """설치는 한 번에 하나만. 화면은 /api/cli/status 로 진행 상황을 봅니다."""

    def __init__(self):
        self.lock = threading.Lock()
        self.state = {"provider": "", "running": False, "step": "", "error": "", "done": False, "log": []}

    def snapshot(self):
        with self.lock:
            return {**self.state, "log": list(self.state["log"])}

    def _set(self, **kw):
        with self.lock:
            self.state.update(kw)

    def _log(self, line):
        line = ANSI.sub("", line).strip()
        if line:
            with self.lock:
                self.state["log"] = (self.state["log"] + [line[:200]])[-LOG_LINES:]

    def start(self, provider, run=True):
        if provider not in cliai.TOOLS:
            raise ai.AIError("모르는 CLI 입니다.")
        if os.name != "nt" and run:
            raise ai.AIError("자동 설치는 Windows 에서만 됩니다.")
        with self.lock:
            if self.state["running"]:
                raise ai.AIError("다른 CLI 를 설치하는 중입니다. 끝난 뒤 다시 누르세요.")
            self.state = {"provider": provider, "running": True, "step": "설치 준비 중", "error": "", "done": False, "log": []}
        if run:
            threading.Thread(target=self.run, args=(provider,), daemon=True, name="cli-install").start()
        return self.snapshot()

    def run(self, provider):
        label = cliai.TOOLS[provider][1]
        try:
            with applog.timed("ai", "CLI 설치", cli=cliai.TOOLS[provider][0]):
                if provider == "claude_cli":
                    self._set(step=f"{label} 설치 중 (공식 설치 프로그램, 1~3분)")
                    self._exec(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", CLAUDE_INSTALL])
                else:
                    npm = find_npm()
                    if not npm:
                        self._set(step="Node.js 받는 중 (처음 한 번, 30MB 안팎)")
                        install_node(self._log)
                        npm = find_npm()
                        if not npm:
                            raise ai.AIError("Node.js 를 풀었지만 npm 을 찾지 못했습니다.")
                    self._set(step=f"{label} 설치 중 (npm, 1~3분)")
                    cmd = [npm, "install", "-g", NPM_PACKAGES[provider]]
                    if not shutil.which("npm"):   # 업무 데스크가 받아 둔 Node 면 설치 자리도 그 옆으로
                        npm_prefix().mkdir(parents=True, exist_ok=True)
                        cmd[3:3] = ["--prefix", str(npm_prefix())]
                    self._exec(cmd)
            if not cliai.find(provider):
                raise ai.AIError(f"설치는 끝났는데 {label} 를 찾지 못했습니다. 업무 데스크를 껐다 켜 보세요.")
            self._set(running=False, done=True, step="설치 완료")
        except ai.AIError as e:
            self._set(running=False, error=str(e), step="설치 실패")
        except Exception as e:   # 내려받기 실패·압축 오류 등
            self._set(running=False, error=f"설치하지 못했습니다 ({type(e).__name__}). 학교 보안 프로그램이 내려받기를 막았을 수 있습니다.",
                      step="설치 실패")

    def _exec(self, cmd):
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        with tempfile.TemporaryDirectory(prefix="desk-cli-") as cwd:
            p = subprocess.Popen(cmd, cwd=cwd, env=env(), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                 stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace", creationflags=flags)
            deadline = time.monotonic() + INSTALL_TIMEOUT
            killer = threading.Timer(INSTALL_TIMEOUT, p.kill)
            killer.start()
            try:
                for line in p.stdout:
                    self._log(line)
                code = p.wait()
            finally:
                killer.cancel()
            if time.monotonic() > deadline:
                raise ai.AIError("설치가 15분 안에 끝나지 않아 멈췄습니다.")
            if code != 0:
                last = self.snapshot()["log"][-1:] or [""]
                raise ai.AIError(f"설치 명령이 실패했습니다 (종료 코드 {code}). {last[0]}")


def node_zip_name(shasums):
    """SHASUMS256.txt 에서 이 PC 에 맞는 윈도우 압축 파일 (이름, sha256)."""
    arch = "arm64" if platform.machine().lower() in ("arm64", "aarch64") else "x64"
    for line in shasums.splitlines():
        m = re.fullmatch(r"([0-9a-f]{64})\s+(node-v\d+\.\d+\.\d+-win-" + arch + r"\.zip)", line.strip())
        if m:
            return m.group(2), m.group(1)
    raise ai.AIError("nodejs.org 에서 알맞은 Node.js 파일을 찾지 못했습니다.")


def _get(url, limit):
    req = urllib.request.Request(url, headers={"User-Agent": "TeacherDesk"})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise ai.AIError("받은 파일이 너무 큽니다.")
    return data


def install_node(log=lambda s: None, get=_get):
    """nodejs.org 의 윈도우 압축 파일을 받아 node_dir() 에 풉니다 (관리자 권한 필요 없음)."""
    name, digest = node_zip_name(get(NODE_DIST + "SHASUMS256.txt", 1_000_000).decode("utf-8", "replace"))
    log(f"{name} 받는 중")
    data = get(NODE_DIST + name, 200_000_000)
    if hashlib.sha256(data).hexdigest() != digest:
        raise ai.AIError("받은 Node.js 파일이 nodejs.org 의 확인값과 다릅니다. 다시 해 보세요.")
    target = node_dir()
    tmp = target.with_name("node-new")
    shutil.rmtree(tmp, ignore_errors=True)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        root = name[:-4] + "/"
        for info in z.infolist():
            if not info.filename.startswith(root) or ".." in info.filename.split("/"):
                continue
            rel = info.filename[len(root):]
            if not rel:
                continue
            dest = tmp / rel
            if info.is_dir():
                dest.mkdir(parents=True, exist_ok=True)
                continue
            dest.parent.mkdir(parents=True, exist_ok=True)
            with z.open(info) as src, open(dest, "wb") as out:
                shutil.copyfileobj(src, out)
    shutil.rmtree(target, ignore_errors=True)
    tmp.rename(target)
    log("Node.js 준비 완료")


# ---------- 로그인 창·시험 질문 ----------

def login_command(provider, path):
    if provider == "codex_cli":
        return [path, "login"]
    return [path]   # Claude Code·Gemini CLI 는 처음 켜면 로그인부터 묻습니다


def open_login(provider):
    """보이는 검은 창으로 그 CLI 의 로그인을 시작 (브라우저 로그인은 선생님이)."""
    path = cliai.need(provider)
    if os.name != "nt":
        raise ai.AIError("로그인 창은 Windows 에서만 열 수 있습니다.")
    cwd = home_dir() / "login"   # 업무 데스크 폴더가 아닌 빈 폴더에서 (CLI 가 학교 자료를 보지 않게)
    cwd.mkdir(parents=True, exist_ok=True)
    try:
        subprocess.Popen(login_command(provider, path), cwd=str(cwd), env=env(),
                         creationflags=getattr(subprocess, "CREATE_NEW_CONSOLE", 0))
    except OSError:
        raise ai.AIError(f"{cliai.TOOLS[provider][1]} 로그인 창을 열지 못했습니다.") from None
    applog.event("ai", "CLI 로그인 창", cli=cliai.TOOLS[provider][0])
    return {"guide": LOGIN_GUIDE[provider]}


def verify(provider, model=""):
    """짧은 시험 질문 하나 (학교 자료는 보내지 않음)."""
    out = cliai.ask(provider, model, "연결 확인", VERIFY_SYSTEM, timeout=VERIFY_TIMEOUT)
    return {"ok": True, "answer": out[:80]}
