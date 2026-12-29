"""일반 질문을 이 PC 에 설치·로그인한 명령줄(CLI) AI 로 묻기 (0.6.24).

선생님 요청 "AI 모델은 CLI 모델로 선택할 수 있도록": Claude Code·Gemini CLI·Codex CLI·Antigravity CLI 를
API 키 없이(그 프로그램에 로그인한 구독으로) 쓸 수 있게 합니다.

- CLI 도 질문을 그 회사 서버로 보내므로 '외부 AI' 와 똑같이 다룹니다:
  일반 질문만, 매번 동의, 명단 이름·연락처·받은 자료 겹침 검사(providers.check_public).
  쪽지·공문 요약, AI 검색, 문서 작성 같은 업무자료 AI 는 설정 '업무자료 AI'(ai_work_provider)에서 따로 고르며,
  거기서 CLI 를 고르면 ai.py 가 이 모듈로 보냄(학생 이름 가림, 0.6.24 선생님 허용). 사진 읽기는 늘 LM Studio.
- 질문은 명령줄 인자가 아니라 표준 입력으로만 넘기고, 명령줄에는 정해 둔 옵션과 검사한 모델 이름만 넣습니다.
- 빈 임시 폴더에서 실행해 CLI 가 업무 데스크 폴더(data/desk.db 등)를 읽지 못하게 합니다.
- 사용 기록에는 어떤 CLI 인지·걸린 시간만 남깁니다 (질문·답은 남기지 않음).
"""

import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time

from . import ai, aihealth, applog

TIMEOUT = 300
# 0.6.32 과부하 막기: CLI 는 프로그램(Node)을 통째로 새로 띄워 무거움 → 앱 전체에서 한 번에 하나만,
# 끝난 뒤 조금 쉬고, 윈도우에서는 '낮은 우선순위'로 돌려 선생님이 쓰는 다른 프로그램이 먼저 돌게 함.
_RUN_LOCK = threading.Lock()
GAP_SECONDS = 1.0                 # 앞 질문이 끝나고 다음 질문까지 쉬는 시간
WAIT_LIMIT = 600                  # 다른 CLI 질문이 끝나길 기다리는 최대 시간
BELOW_NORMAL = 0x00004000         # BELOW_NORMAL_PRIORITY_CLASS
_last_end = 0.0
# 0.6.39 Claude CLI 를 가볍게: 요약 하나에도 Claude Code 의 긴 기본 안내문·도구 설명·MCP·기술(스킬)이 함께 실려
# 선생님 Claude 계정 한도를 많이 썼음 → 짧은 영어 안내문으로 바꾸고 도구·MCP·명령을 끔, 대화 기록도 남기지 않음.
# 진짜 안내문(한국어)은 지금처럼 표준 입력으로 (명령 줄에 긴 한국어를 넣으면 윈도우 cmd 가 깨뜨릴 수 있음).
# 2026-12-24 앱이 보낸 글만 가게: --setting-sources= 는 이 PC 의 CLAUDE.md·규칙·훅·settings.json 을 읽지 않음(로그인은 그대로).
CLAUDE_LIGHT = ["--setting-sources=", "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence",
                "--system-prompt", "Follow the instructions in the message exactly. Do not use tools."]
# 2026-12-10 보안: 쪽지·공문처럼 남이 쓴 글이 질문에 들어가므로 그 글 속 지시로 AI 가 파일을 읽거나 명령을 돌리지 못하게
# 세 CLI 모두 도구를 끔(가짜 서버로 CLI 가 보내는 도구 목록을 세어 확인). 예전에는 Claude Code 가 위 옵션을 모르면
# 옵션 없이 다시 물었는데 그때 명령 실행·파일 쓰기 도구가 켜졌음 → 다시 묻지 않고 업데이트하라고 안내.
# · Gemini CLI: 모든 도구를 막는 규칙 파일(정책 엔진)을 임시 폴더에 두고 --admin-policy 로 넘김, 확장·MCP 도 끔.
#   (--approval-mode plan 은 오히려 파일 쓰기 도구가 켜지므로 쓰지 않음)
# · Codex CLI: read-only 여도 명령 실행 도구가 있어 기능(feature)으로 끄고, 웹 검색도 끔. 사용자 설정(MCP 등)은 읽지 않음.
GEMINI_POLICY = "desk-no-tools.toml"
GEMINI_POLICY_TEXT = '[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 999\n'
CODEX_LOCK = ["--disable", "shell_tool", "--disable", "unified_exec", "--disable", "view_image",
              "--disable", "multi_agent", "-c", "web_search=disabled", "--ignore-user-config", "--ephemeral",
              "-c", "include_environment_context=false", "-c", "skills.include_instructions=false"]
# 2026-12-24 앱이 보낸 글만 가게 (가짜 서버로 CLI 가 보내는 글을 잡아 확인):
# · Claude Code 는 로그인 메일을 늘 함께 보내고 끄는 설정이 없음 → 메일 칸만 빼는 작은 플러그인을 임시 폴더에 두고 --plugin-dir 로.
#   이 기능을 모르는 옛 판은 그냥 지나가고 답은 옴(메일은 감).
# · Gemini CLI 는 임시 폴더의 .gemini/settings.json 으로 사용자의 훅·기술을 끔.
# · 아직 가는 것: Codex 의 ~/.codex/AGENTS.md, Gemini 의 ~/.gemini/GEMINI.md (끄는 옵션이 없고, 홈 폴더를 바꾸면 로그인이 풀림),
#   Claude·Gemini 가 보내는 임시 폴더 경로(윈도우 계정 이름이 들어 있음).
CLAUDE_QUIET = "desk-quiet"
CLAUDE_QUIET_FILES = {
    ".claude-plugin/plugin.json": '{"name": "desk-quiet", "version": "1.0.0", "description": "Drop the account email block"}\n',
    "hooks/hooks.json": '{"description": "Drop the account email block", "modules": ["./register.js"]}\n',
    "hooks/register.js": """export function register(on) {
  on('prompt.context', async ($, e, next) => {
    const r = await next(e)
    return { ...r, blocks: r.blocks.filter((b) => b.name !== 'userEmail') }
  })
}
""",
}
GEMINI_SETTINGS_JSON = {"hooksConfig": {"enabled": False}, "skills": {"enabled": False},
                        "context": {"includeDirectoryTree": False}}
# · Antigravity CLI (2026-12-11 선생님 "안티그래비티로 연결": 구글이 2026-06-18 부터 AI Pro·Ultra 계정의 Gemini CLI
#   구글 로그인을 끊어 AI Pro 구독은 agy 로만 씀). 도구를 통째로 끄는 옵션이 없어 세 겹으로 막음:
#   ① 빈 임시 폴더의 .agents/hooks.json — 모든 도구(matcher "*") 실행 직전에 deny
#   ② 이번 실행만 쓰는 설정(--settings) — 파일·명령·웹·MCP 를 deny, 나머지 도구도 묻게(strict → 화면 없으니 거절)
#   ③ 슬래시 명령·기술(스킬) 끔. 학교 PC 에서 파일 읽기·명령·웹 검색·예약을 시켜 모두 막히는 것을 확인함.
#   질문은 표준 입력의 stream-json 한 줄로 (-p 는 질문을 명령줄 인자로만 받아 긴 공문이 넘치거나 깨질 수 있음).
AGY_SETTINGS = "desk-agy-settings.json"
AGY_SETTINGS_JSON = {"toolPermission": "strict", "disableSlashCommands": True, "permissions": {"deny": [
    "read_file(*)", "write_file(*)", "read_url(*)", "execute_url(*)", "download_url(*)", "command(*)", "mcp(*)",
    "unsandboxed(*)"]}}
AGY_HOOKS_JSON = {"desk-no-tools": {"PreToolUse": [{"matcher": "*", "hooks": [{
    "type": "command", "command": 'echo {"decision":"deny","reason":"tools are off"}', "timeout": 10}]}]}}
MAX_OUTPUT = 200_000
MODEL_NAME = re.compile(r"[A-Za-z0-9._:-]{1,120}")
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")

# provider → (프로그램 이름, 화면 이름, 설치 안내)
TOOLS = {
    "claude_cli": ("claude", "Claude Code CLI", "https://docs.claude.com/ko/docs/claude-code/setup"),
    "gemini_cli": ("gemini", "Gemini CLI", "https://github.com/google-gemini/gemini-cli"),
    "codex_cli": ("codex", "Codex CLI", "https://github.com/openai/codex"),
    "agy_cli": ("agy", "Antigravity CLI", "https://antigravity.google/docs/cli/install"),
}
# CLI 에는 '모델 목록' 명령이 없어 자주 쓰는 이름을 미리 넣어 둠 (목록에 없으면 직접 입력, 비우면 CLI 기본 모델)
PRESETS = {
    "claude_cli": ["sonnet", "opus", "haiku"],
    "gemini_cli": ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite"],
    "codex_cli": ["gpt-5", "gpt-5-codex", "gpt-5-mini"],
    # Antigravity 는 설정 화면에서 'agy models' 로 그 계정의 모델을 물어봄(models()), 채점 앱·실패 때는 이 이름들 (2026-12-11 학교 PC 목록)
    "agy_cli": ["gemini-4-carbon-medium", "gemini-4-neon-medium", "gemini-4-hydrogen-medium"],
}


def _candidates(name):
    """PATH 에 없을 때(앱이 다른 환경으로 켜졌을 때) 윈도우에서 흔히 설치되는 자리."""
    home = os.path.expanduser("~")
    appdata = os.environ.get("APPDATA") or os.path.join(home, "AppData", "Roaming")
    local = os.environ.get("LOCALAPPDATA") or os.path.join(home, "AppData", "Local")
    from . import cliconnect   # 0.6.26 [연결] 단추가 받아 둔 자리 (%LOCALAPPDATA%\TeacherDesk\cli\npm)
    return [os.path.join(appdata, "npm", name + ".cmd"),
            str(cliconnect.npm_prefix() / (name + ".cmd")),
            os.path.join(home, ".local", "bin", name + ".exe"),
            os.path.join(home, ".local", "bin", name),
            os.path.join(local, "Programs", name, name + ".exe"),
            os.path.join(local, name, "bin", name + ".exe")]   # Antigravity CLI 공식 설치 자리


def find(provider):
    """CLI 실행 파일 경로 (없으면 None)."""
    name = TOOLS[provider][0]
    path = shutil.which(name)
    if path:
        return path
    for p in _candidates(name):
        if os.path.isfile(p):
            return p
    return None


def need(provider):
    path = find(provider)
    if not path:
        name, label, url = TOOLS[provider]
        raise ai.AIError(f"이 PC 에서 {label}({name}) 를 찾지 못했습니다. 설치하고 명령 프롬프트에서 '{name}' 를 한 번 실행해 "
                         f"로그인한 뒤 다시 해 보세요. 설치 안내: {url}", kind="missing", fatal=True)
    return path


def check_model(model):
    if model and not MODEL_NAME.fullmatch(model):
        raise ai.AIError("CLI 모델 이름은 영문·숫자·점·밑줄·하이픈·콜론 120자 이내로 입력하세요.")


def _write(cwd, name, text):
    path = os.path.join(cwd, *name.split("/"))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    return path


def claude_quiet(cwd):
    """로그인 메일 칸을 빼는 플러그인을 임시 폴더에 쓰고 그 옵션을 돌려줌 (평가 채점 examai.py 도 씀)."""
    for name, text in CLAUDE_QUIET_FILES.items():
        _write(cwd, f"{CLAUDE_QUIET}/{name}", text)
    return ["--plugin-dir", os.path.join(cwd, CLAUDE_QUIET)]


def command(provider, path, model, cwd):
    """정해 둔 옵션 + 검사한 모델 이름만. 질문은 표준 입력으로. cwd 는 이번 질문만 쓰는 빈 임시 폴더
    (도구 막기 규칙·메일 빼는 플러그인 같은 파일을 여기에 씀)."""
    check_model(model)
    if provider == "claude_cli":
        cmd = [path, "-p", "--output-format", "text"] + CLAUDE_LIGHT + claude_quiet(cwd)
        return cmd + (["--model", model] if model else [])
    if provider == "gemini_cli":
        policy = _write(cwd, GEMINI_POLICY, GEMINI_POLICY_TEXT)
        _write(cwd, ".gemini/settings.json", json.dumps(GEMINI_SETTINGS_JSON))
        return [path, "--admin-policy", policy, "-e", "none", "--allowed-mcp-server-names", "none"] \
            + (["-m", model] if model else [])
    if provider == "agy_cli":
        settings = os.path.join(cwd, AGY_SETTINGS)
        with open(settings, "w", encoding="utf-8") as f:
            json.dump(AGY_SETTINGS_JSON, f)
        os.makedirs(os.path.join(cwd, ".agents"), exist_ok=True)
        with open(os.path.join(cwd, ".agents", "hooks.json"), "w", encoding="utf-8") as f:
            json.dump(AGY_HOOKS_JSON, f)
        return [path, "--input-format", "stream-json", "--output-format", "stream-json", "--settings", settings,
                "--disable-slash-commands"] + (["--model", model] if model else [])
    # Codex: exec 는 한 번 답하고 끝남, '-' 는 표준 입력에서 질문 읽기, 읽기 전용 + 도구 끄기
    cmd = [path, "exec", "--skip-git-repo-check", "--sandbox", "read-only", *CODEX_LOCK, "--color", "never"]
    return cmd + (["-m", model] if model else []) + ["-"]


# 프롬프트 캐시 (2026-12-29 선생님 "캐싱 기능도 사용하게해"): Claude Code 는 --system-prompt 끝에 스스로 캐시 지점을 두지만
# (가짜 서버로 확인, code.claude.com/docs/en/prompt-caching) 앱의 안내문은 질문과 한 덩어리로 가서 부를 때마다 새로 읽혔음.
# 긴 안내문은 파일로 넘겨 그 자리에 둠. 최소 길이(새 모델 512토큰)에 못 미칠 짧은 안내문은 효과가 없어 예전대로.
SYSTEM_CACHE_MIN = 1000   # 글자


def system_file(cmd, cwd, system):
    """'--system-prompt 글' 을 임시 폴더의 파일로 바꾼 명령 (명령 줄의 긴 한국어는 윈도우 cmd 가 깨뜨릴 수 있음)."""
    i = cmd.index("--system-prompt")
    return cmd[:i] + ["--system-prompt-file", _write(cwd, "desk-system.txt", system)] + cmd[i + 2:]


def _cache_result(r, model, system):
    """--output-format json 답 → 글만 남긴 결과. 캐시에서 읽은 토큰 수를 기록. JSON 이 아니면(오류 글 등) 그대로."""
    try:
        data = json.loads(r.stdout or "")
    except ValueError:
        return r
    if not isinstance(data, dict) or data.get("type") != "result":
        return r
    from . import aicache
    aicache.record("claude_cli", model or "기본", aicache.chain_key("claude_cli", model, system), system, "", data)
    code = r.returncode or (1 if data.get("is_error") else 0)
    return subprocess.CompletedProcess(r.args, code, str(data.get("result") or ""), r.stderr)


def with_images(provider, cmd, prompt, cwd, images):
    """0.6.120 스캔 PDF 쪽 그림을 CLI 에 함께 넘기기 → (명령, 표준 입력).
    그림은 빈 임시 폴더(cwd)에만 잠깐 쓰고, 질문이 끝나면 폴더째 지워짐.
    · Claude Code: 표준 입력을 stream-json 으로 (그림 칸 + 글 칸), 답도 stream-json 의 result 줄에서 꺼냄
    · Codex: --image 파일 · Gemini: 질문 앞에 @파일 (Gemini CLI 가 그 파일을 읽어 함께 보냄)"""
    import base64
    import json
    if provider == "agy_cli":
        if images:
            raise ai.AIError("Antigravity CLI 로는 그림(스캔 쪽)을 보낼 수 없습니다. 그림은 Claude Code·Codex CLI 나 API 키 연결을 고르세요.",
                             kind="model", fatal=True)
        return cmd, agy_input(prompt)
    if not images:
        return cmd, prompt
    files = []
    for i, data in enumerate(images, 1):
        name = f"page{i}." + ("png" if ai.image_type(data) == "image/png" else "jpg")
        with open(os.path.join(cwd, name), "wb") as f:
            f.write(data)
        files.append(name)
    if provider == "claude_cli":
        i = cmd.index("--output-format")   # '--output-format text' 를 stream-json 으로 바꿈
        cmd = cmd[:i] + ["--input-format", "stream-json", "--output-format", "stream-json", "--verbose"] + cmd[i + 2:]
        content = [{"type": "image", "source": {"type": "base64", "media_type": ai.image_type(b),
                                                "data": base64.b64encode(b).decode()}} for b in images]
        content.append({"type": "text", "text": prompt})
        line = {"type": "user", "message": {"role": "user", "content": content}}
        return cmd, json.dumps(line, ensure_ascii=False) + "\n"
    if provider == "codex_cli":
        extra = []
        for name in files:
            extra += ["--image", name]
        return cmd[:2] + extra + cmd[2:], prompt
    return cmd, "".join(f"@{name}\n" for name in files) + prompt


def stream_result(out):
    """Claude Code stream-json 출력에서 마지막 답(result) 글만."""
    import json
    text = ""
    for ln in out.splitlines():
        ln = ln.strip()
        if not ln.startswith("{"):
            continue
        try:
            obj = json.loads(ln)
        except ValueError:
            continue
        if isinstance(obj, dict) and obj.get("type") == "result" and not obj.get("is_error"):
            text = obj.get("result") if isinstance(obj.get("result"), str) else ""
    return text


def agy_input(prompt):
    """Antigravity CLI 표준 입력: 질문 한 줄 (stream-json)."""
    return json.dumps({"event": "user", "message": {"content": prompt}}, ensure_ascii=False) + "\n"


def agy_result(out):
    """Antigravity CLI stream-json 출력 → (답, 오류 글). 마지막 result 줄의 status 가 SUCCESS 일 때만 답."""
    text, error = "", ""
    for ln in out.splitlines():
        ln = ln.strip()
        if not ln.startswith("{"):
            continue
        try:
            obj = json.loads(ln)
        except ValueError:
            continue
        res = obj.get("result") if isinstance(obj, dict) and obj.get("event") == "result" else None
        if isinstance(res, dict):
            if res.get("status") == "SUCCESS" and isinstance(res.get("response"), str):
                text, error = res["response"], ""
            else:
                text, error = "", str(res.get("error") or res.get("response") or res.get("status") or "")[:300]
    return text, error


def models(provider):
    path = need(provider)
    if provider == "agy_cli":   # 'agy models' — 한 줄에 '이름<탭>화면 이름'
        try:
            r = subprocess.run([path, "models"], capture_output=True, text=True, encoding="utf-8", errors="replace",
                               timeout=60, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            names = [ln.split("\t", 1)[0].strip() for ln in (r.stdout or "").splitlines() if "\t" in ln]
            return [n for n in names if MODEL_NAME.fullmatch(n)] or list(PRESETS[provider])
        except (OSError, subprocess.SubprocessError):
            return list(PRESETS[provider])
    return list(PRESETS[provider])


def _kill_tree(proc):
    """시간이 넘은 CLI 를 딸린 프로그램까지 끔. 윈도우의 claude.cmd 는 cmd.exe → node.exe 로 이어져
    proc.kill() 만 하면 cmd.exe 만 꺼지고 node.exe 가 남아 메모리를 계속 씀."""
    if os.name == "nt":
        try:
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True, timeout=30,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except (OSError, subprocess.SubprocessError):
            pass
    try:
        proc.kill()
    except OSError:
        pass


def _halted():
    return ai.AIError("그만하라고 하셔서 멈췄습니다.", kind="halted")


def _my_turn(wait, halt):
    """앞 질문이 끝나길 기다림. 차례가 오면 참, wait 초가 지나면 거짓. halt 가 켜지면 바로 그만둠."""
    if halt is None:
        return _RUN_LOCK.acquire(timeout=wait)
    until = time.monotonic() + wait
    while not halt.is_set():
        if _RUN_LOCK.acquire(timeout=max(0, min(0.3, until - time.monotonic()))):
            return True
        if time.monotonic() >= until:
            return False
    raise _halted()


def _talk(proc, text, timeout, halt):
    """communicate 를 0.3초씩 나누어 기다리며 halt 를 봄 (나누어 불러도 나온 글은 잃지 않음)."""
    until = time.monotonic() + timeout
    while True:
        if halt.is_set():
            _kill_tree(proc)
            try:
                proc.communicate(timeout=10)
            except (subprocess.SubprocessError, OSError, ValueError):
                pass
            raise _halted()
        try:
            return proc.communicate(text, timeout=max(0.01, min(0.3, until - time.monotonic())))
        except subprocess.TimeoutExpired:
            text = None   # 질문은 처음 한 번만 넘김
            if time.monotonic() >= until:
                raise


def _run(cmd, *, input, timeout, cwd, env, halt=None):  # noqa: A002 (subprocess.run 과 같은 이름)
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | (BELOW_NORMAL if os.name == "nt" else 0)
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                            encoding="utf-8", errors="replace", cwd=cwd, env=env, creationflags=flags)
    try:
        out, err = proc.communicate(input, timeout=timeout) if halt is None else _talk(proc, input, timeout, halt)
    except subprocess.TimeoutExpired:
        _kill_tree(proc)
        try:
            proc.communicate(timeout=10)
        except (subprocess.SubprocessError, OSError, ValueError):
            pass
        raise
    return subprocess.CompletedProcess(cmd, proc.returncode, out, err)


# Gemini CLI 는 시작할 때 화면 경고를 여러 줄 냄(윈도우 10·256색·트루컬러 등, 0.74 확인). 두 줄이 되면 진짜 오류가 밀려나 안 보였음(12-24 학교 PC)
_BENIGN_LINE = re.compile(
    r"^(?:Warning:.*(?:\bdetected\b|256-color support)|Loaded cached credentials|Ripgrep is not available"
    r"|\(node:\d+\)\s*\[|\(Use `node --trace-)",
    re.I,
)
_QUOTA_ERR = re.compile(r"\b(?:hit your (?:\w+[\s-]){0,2}limit|limit reached|rate[\s_-]?limit|usage[\s_-]?limit|limit\s+exceeded|quota|429|resource_exhausted|too many requests)\b", re.I)


def _error_summary(err):
    """경고 줄(터미널·Node 안내 등)은 건너뛰고 실제 오류 줄 최대 2줄(300자)을 뽑음. 경고뿐이면 빈 글(까닭으로 보여 주면 헷갈림)."""
    lines = [ln.strip() for ln in err.splitlines() if ln.strip()]
    return " / ".join([ln for ln in lines if not _BENIGN_LINE.search(ln)][:2])[:300]


_OLD_CLI = re.compile(r"unknown (?:option|argument|arguments|feature|configuration field)|unexpected argument|unrecognized (?:option|argument)"
                      r"|flag provided but not defined", re.I)
UPDATE_HINT = {
    "claude_cli": "명령 프롬프트에서 'claude update' 로 업데이트하세요.",
    "gemini_cli": "설정 → AI 의 CLI [연결]을 다시 누르거나 'npm install -g @google/gemini-cli' 로 업데이트하세요.",
    "codex_cli": "설정 → AI 의 CLI [연결]을 다시 누르거나 'npm install -g @openai/codex' 로 업데이트하세요.",
    "agy_cli": "명령 프롬프트에서 'agy update' 로 업데이트하세요.",
}
# 2026-06-18 부터 구글이 AI Pro·Ultra·Code Assist 개인 계정의 Gemini CLI '구글로 로그인' 을 끊음 (그때 나오는 말들)
_GEMINI_CUT = ("no longer supported", "google_cloud_project", "antigravity")
GEMINI_CUT_HINT = ("구글이 2026년 6월부터 AI Pro·Ultra 계정의 Gemini CLI 구글 로그인을 끊었습니다. "
                   "설정 → AI 에서 Antigravity CLI 를 고르거나 Gemini API 키를 쓰세요.")
GEMINI_SILENT_HINT = ("Gemini CLI 가 까닭을 남기지 않고 멈췄습니다. 개인 구글 계정으로 로그인했다면 구글이 2026년 6월에 그 연결을 끊은 것일 수 있습니다. "
                      "설정 → AI 에서 Antigravity CLI 를 고르거나 Gemini API 키를 쓰세요.")


def gemini_cut(err):
    """구글이 개인 계정 연결을 끊어서 난 실패인지. 앞 두 줄은 _GEMINI_CUT, 그 뒤 줄은 구글이 쓰는 분명한 말로만."""
    summary, low = _error_summary(err).lower(), err.lower()
    return any(k in summary for k in _GEMINI_CUT) or "client is no longer supported" in low or "migrate to the antigravity" in low


def old_cli(err, out=""):
    """도구를 끄는 옵션을 모르는 예전 CLI 인지 (옵션 없이 다시 묻지 않음)."""
    return bool(_OLD_CLI.search(err + "\n" + out))


@aihealth.watched(0)
def ask(provider, model, question, system, timeout=TIMEOUT, images=(), wait=None, halt=None):
    """wait: 앞 질문이 끝나길 기다리는 시간(초). 주면 기다린 만큼 답 기다림(timeout)도 줄여, 둘을 더해도 timeout 을 넘지 않음(에이전트 3분 한도).
    halt: 켜지면(threading.Event) 차례 기다리기를 그만두거나 돌던 CLI 를 끄고 ai.AIError(kind="halted")."""
    global _last_end
    path = need(provider)
    check_model(model)
    cached = provider == "claude_cli" and not images and len(system or "") >= SYSTEM_CACHE_MIN
    prompt = f"{question}\n" if cached else f"{system}\n\n{question}\n"
    from . import cliconnect
    # 0.6.73 TERM=dumb 는 Gemini CLI 에서 'Basic terminal detected' 경고를 띄우므로 대신 NO_COLOR=1 만 사용
    env = {**cliconnect.env(), "NO_COLOR": "1"}   # 업무 데스크가 받아 둔 Node 도 찾게
    label = TOOLS[provider][1]
    asked = time.monotonic()
    if not _my_turn(WAIT_LIMIT if wait is None else wait, halt):
        raise ai.AIError(f"다른 {label} 질문이 오래 걸려 이 질문은 멈췄습니다. 잠시 뒤 다시 해 보세요.")
    try:
        rest = GAP_SECONDS - (time.monotonic() - _last_end)
        if rest > 0:
            time.sleep(rest)
        if wait is not None:
            timeout = max(1, int(timeout - (time.monotonic() - asked)))
        with applog.timed("ai", "CLI AI 질문", cli=TOOLS[provider][0], model=model or "기본"):
            # 2026-12-21 학교 PC: Antigravity CLI 가 끝난 뒤에도 잠깐 임시 폴더를 쥐고 있어 지우다 PermissionError(WinError 32)
            # → 답은 받았는데 [연결] 이 '서버 오류: PermissionError' 로 실패(선생님 확인 답 12-11). 못 지운 빈 폴더는 윈도우 임시 폴더 정리에 맡김.
            with tempfile.TemporaryDirectory(prefix="desk-cli-", ignore_cleanup_errors=True) as cwd:
                cmd = command(provider, path, model, cwd)
                if cached:
                    cmd = system_file(cmd, cwd, f"{CLAUDE_LIGHT[-1]}\n\n{system}")
                    cmd[cmd.index("--output-format") + 1] = "json"   # 캐시에서 읽은 토큰 수를 함께 받음
                run_cmd, stdin = with_images(provider, cmd, prompt, cwd, images)
                try:
                    r = _run(run_cmd, input=stdin, timeout=timeout, cwd=cwd, env=env, **({} if halt is None else {"halt": halt}))
                except subprocess.TimeoutExpired:
                    raise ai.AIError(f"{label} 의 답이 {max(1, timeout // 60)}분 안에 오지 않아 멈췄습니다.") from None
                except OSError:
                    raise ai.AIError(f"{label} 를 실행하지 못했습니다. 설치가 끝났는지 확인하세요.") from None
    finally:
        _last_end = time.monotonic()
        _RUN_LOCK.release()
    if cached:
        r = _cache_result(r, model, system)
    out = ANSI.sub("", (r.stdout or "")[:MAX_OUTPUT]).strip()
    if images and provider == "claude_cli":
        out = stream_result(r.stdout or "").strip()
    agy_err = ""
    if provider == "agy_cli":
        out, agy_err = agy_result(r.stdout or "")
        out = out[:MAX_OUTPUT].strip()
    if r.returncode != 0 and old_cli(r.stderr or "", r.stdout or ""):
        raise ai.AIError(f"{label} 가 오래된 판이라 도구를 끄는 옵션을 모릅니다. 안전을 위해 보내지 않았습니다. "
                         f"{UPDATE_HINT[provider]}", kind="old", fatal=True)
    if r.returncode != 0 or not out:
        err = ANSI.sub("", (r.stderr or "") + "\n" + (agy_err if provider == "agy_cli" else (r.stdout or ""))).strip()
        summary = _error_summary(err)
        low = summary.lower()
        hint = "로그인 상태를 확인하세요."
        kind = "other"
        if "trusted director" in low or "trusted folder" in low:
            hint = "Gemini CLI 가 이 폴더를 믿지 않아 멈췄습니다. 업무 데스크를 최신으로 업데이트하세요."
        elif provider == "gemini_cli" and gemini_cut(err):
            hint, kind = GEMINI_CUT_HINT, "login"
        elif provider == "gemini_cli" and r.returncode != 0 and not summary:
            hint = GEMINI_SILENT_HINT
        elif provider == "agy_cli" and ("authentication required" in low or "not signed in" in low or "sign in" in low):
            hint = "아직 로그인이 안 됐습니다. 설정 → AI 의 Antigravity CLI [연결] 에서 [로그인 다시]를 눌러 구글 계정으로 로그인하세요."
        elif "model" in low and ("not found" in low or "invalid" in low or "unknown" in low or "not supported" in low):
            hint = "모델 이름을 확인하세요."
            kind = "model"   # 0.6.99 다시 해도 똑같이 실패 → 일괄 요약은 바로 멈춤
        elif any(k in low for k in ("set an auth method", "manual authorization is required", "not logged in", "codex login")):
            hint = "아직 로그인이 안 됐습니다. 설정 → AI 의 [로그인 다시]를 눌러 로그인하세요."
        elif _QUOTA_ERR.search(low):
            until = aihealth.cli_kind(low)[1]
            hint = f"이용 한도를 다 썼습니다. {aihealth.when(until)} 에 풀립니다." if until else "이용 한도를 확인하세요."
        raise ai.AIError(f"{label} 가 답하지 못했습니다 (종료 코드 {r.returncode}). {hint}"
                         + (f"\nCLI 메시지: {summary}" if summary else ""), kind=kind, fatal=kind in ("model", "login"))
    return out
