"""파일 정리 (0.6.32): 업무 폴더의 흩어진 파일을 종류별·연월별·주제(낱말)별 하위 폴더로 옮깁니다.

선생님 요청 2026-11-30 "파일 정리 작업 기능도 추가" (같은 날 다른 채팅으로 업무 폴더 파일을 옮기다 PC 가 과부하로 재부팅됨).
그래서 안전·가벼움을 먼저 생각했습니다.

- **미리보기 → 확인 → 옮기기**: [미리보기]는 옮길 목록만 만들고 파일은 건드리지 않습니다. [옮기기]를 눌러야 옮깁니다.
- **옮기기만** 합니다. 지우기·덮어쓰기·복사는 하지 않습니다. 같은 이름이 있으면 '이름 (2).hwp' 처럼 새 이름을 붙입니다.
- **되돌리기**: 옮긴 목록을 data/fileorg/ 에 남겨, [되돌리기]로 제자리에 돌려놓습니다 (새로 만든 빈 폴더도 지움).
- 고른 폴더 **안에서만** 옮깁니다 (같은 드라이브 안 이름 바꾸기라 파일 내용을 읽거나 복사하지 않아 가볍습니다).
  미리보기 뒤에 바뀐 파일(크기·시각이 다름)은 건너뜁니다.
- AI 를 쓰지 않습니다 (규칙만). 파일 내용도 읽지 않고 이름·종류·바뀐 날짜만 봅니다.
- 옮긴 뒤 업무 데스크의 수집 기록·문서 작성 색인의 경로도 함께 바꿔, 옮긴 파일을 다시 읽지 않게 합니다.

0.6.35 AI 분류 (선생님 2026-12-01 추천 묶음 승인: 1A 2A 3A 4B + 안전장치):
- AI 는 **파일 이름과 이미 만든 색인 요약만** 봅니다. 파일을 새로 열지 않아 Synology 내려받기가 생기지 않습니다.
  폴더 목록의 낱말에 맞는 파일은 AI 없이 먼저 나누고, 남은 파일만 50개씩 묶어 한 번에 묻습니다.
- **선생님이 정한 폴더 목록 안에서만** 고릅니다 (AI 가 지어낸 이름·'모름'이면 그대로 둠). 학년도(3월 시작) 폴더 아래로.
- 이름은 바꾸지 않습니다 (같은 이름이면 '(2)' 만).
- 매주 금요일 방과 후 '🧹 정리 기다리는 파일 N개' 알림만 텔레그램으로 (WeeklyTidy, F3 — 옮기기는 업무 폴더 창 정리 팝업에서).
- 안전장치: 동기화 중(최근 2분 안에 바뀐 파일)이면 미룸, AI 최대 20번·한 번에 300개, 최근 7일 안에 고친 파일은
  그대로, 학생 이름은 가려서 보냄, AI 는 앱 전체에서 한 번에 하나(cliai).
"""

import json
import os
import re
import threading
import time
import uuid
from datetime import datetime, timedelta
from pathlib import Path

from . import examlock
from .config import tidy_on

MAX_MOVES = 2000
PLAN_TTL = 30 * 60           # 미리보기는 30분 안에 옮겨야 함 (그 사이 폴더가 바뀌었을 수 있음)
KEEP_LOGS = 20               # F5: 50개 넘게 옮긴 큰 기록은 이 밖이어도 1년 둠 (tidyhist.trim_logs)
PAUSE_EVERY, PAUSE_SECONDS = 50, 0.5   # 50개마다 잠깐 쉼 (동기화 프로그램이 따라올 틈)
MODES = {"type": "종류별", "month": "연월별", "keyword": "주제(낱말)별", "ai": "AI 분류",
         # 0.6.43 정리 도우미 (desk/tidy.py)
         "versions": "같은 문서 여러 판", "source": "받은 파일 출처로", "folder": "이 폴더 정리"}
TYPE_FOLDERS = [
    ("한글 문서", {".hwp", ".hwpx", ".hwt", ".hml"}),
    ("엑셀", {".xls", ".xlsx", ".xlsm", ".csv", ".cell"}),
    ("PDF", {".pdf"}),
    ("워드", {".doc", ".docx", ".rtf", ".odt", ".txt"}),
    ("발표", {".ppt", ".pptx", ".show"}),
    ("그림", {".jpg", ".jpeg", ".png", ".gif", ".bmp", ".heic", ".webp", ".tif", ".tiff"}),
    ("영상·소리", {".mp4", ".avi", ".mov", ".wmv", ".mkv", ".mp3", ".wav", ".m4a"}),
    ("압축", {".zip", ".7z", ".alz", ".egg", ".rar"}),
]
SKIP_PREFIX = ("~$", ".", "desktop.ini", "thumbs.db")
BAD_NAME = re.compile(r'[\\/:*?"<>|\x00-\x1f]')
# 0.6.93 정리가 만든 보관 폴더: 정리·색인·검색 대상에서 뺌 (격리한 중복 파일·휴지통 파일이 다시 읽히거나 옮겨지지 않게)
# 0.6.107 (선생님 2026-12-03 "파일 정리는 웹앱에서는 격리하는 방향, 격리된 폴더 내부에서만 삭제 기능 활성화"):
#   정리 도우미의 '삭제'·'중복 격리'는 모두 QUARANTINE_DIR(격리 폴더) 하나로 옮김. 영구 삭제는 이 폴더 안 파일만.
#   TRASH_DIR 는 0.6.93~0.6.106 에 쓰던 옛 휴지통 폴더: 격리 폴더를 열 때 안의 파일을 격리 폴더로 옮겨 합침.
QUARANTINE_DIR = "_중복격리"
TRASH_DIR = "_정리휴지통"
RECENT_DIR = "_최근 정리된 파일"   # 12-16 저절로 정리한 파일의 바로 가기(.lnk)만 두는 곳 (desk/recentlinks.py)
EXCLUDED_DIRS = (QUARANTINE_DIR, TRASH_DIR, RECENT_DIR)
RULES_META = "fileorg_rules"
EXAMPLE_RULES = "협의회: 협의회, 회의록\n출결: 출결, 결석, 조퇴\n평가: 평가, 수행, 채점, 고사\n가정통신문: 가정통신문, 안내문"

# ---- 0.6.35 AI 분류
AI_META = "fileorg_ai"          # {"folders": "폴더이름: 낱말, 낱말" 줄들, "by_year": True}
FORM_FOLDER = "양식"             # 0.6.36 빈 서식 모음 (선생님 2026-12-01 "양식도 따로 분류") — 문서 작성 서식 추천에 씀
FORM_LINE = "양식: 양식, 서식, 별지, 신청서, 동의서, 확인서"
OLD_EXAMPLE_AI_FOLDERS = ("담임·학급: 학급, 담임, 상담, 학부모, 생활기록\n"
                          "과학과·협의회: 협의회, 협의록, 회의록, 과학과, 교과\n"
                          "평가: 평가, 수행, 채점, 고사, 성적\n"
                          "출결: 출결, 결석, 조퇴, 지각, 외출\n"
                          "행사·체험학습: 체험학습, 행사, 축제, 수학여행\n"
                          "공문·안내: 공문, 안내, 가정통신문, 협조, 알림")
EXAMPLE_AI_FOLDERS = (FORM_LINE + "\n"   # 맨 위: '회의록 양식.hwp' 는 협의회가 아니라 양식으로 (위 줄부터 맞춰 봄)
                      "담임·학급: 학급, 담임, 상담, 학부모, 생활기록\n"
                      "과학과·협의회: 협의회, 협의록, 회의록, 과학과, 교과\n"
                      "평가: 평가, 수행, 채점, 고사, 성적\n"
                      "출결: 출결, 결석, 조퇴, 지각, 외출\n"
                      "행사·체험학습: 체험학습, 행사, 축제, 수학여행\n"
                      "공문·안내: 공문, 안내, 가정통신문, 협조, 알림")
AI_BATCH = 50                   # 한 번에 묻는 파일 수
AI_MAX_CALLS = 20               # 한 번 정리에 AI 를 부르는 최대 횟수
AI_MAX_MOVES = 300              # 한 번에 옮기는 최대 파일 수 (나머지는 다음 번에)
RECENT_DAYS = 7                 # 최근 이만큼 안에 고친 파일은 작업 중으로 보고 그대로
SYNC_QUIET = 120                # 최근 2분 안에 바뀐 파일이 있으면 동기화 중으로 보고 미룸
AI_PLAN_TTL = 24 * 3600         # AI 미리보기는 하루 (파일마다 크기·시각을 다시 보고 옮기므로 안전)
WEEKLY_PLAN_TTL = 4 * 24 * 3600  # 금요일 미리보기는 월요일까지
YEAR_DIR = re.compile(r"^(20\d\d)학년도$")
# 0.6.182 '오래된 문서' (선생님 2026-12-07 "2년 이상 된 문서는 오래된 문서로 분류하고 따로 참고 안하도록").
# F1(2026-12-08 파일 정리 한 곳): 폴더 이름으로 학년도를 읽는 규칙을 여기 하나로 (색인·검색·정리가 같이 씀)
OLD_AFTER = 2                                        # 올해보다 이만큼 이상 앞 학년도 = 오래된 문서
OLD_DIR = re.compile(r"^오래된\s*(문서|자료)")          # 폴더 정리가 만든 '오래된 문서' 폴더
_FOLDER_YEAR = re.compile(r"^\s*(20\d\d)(?!\d)")      # '2026학년도' · '2026 수행평가' · '2026-11' (폴더 나무와 같은 읽기)


def folder_year(name):
    """폴더 이름 앞의 연도 (없으면 None)."""
    m = _FOLDER_YEAR.match(name or "")
    return int(m.group(1)) if m else None


def old_place(dir_parts, this_year=None):
    """폴더 경로(폴더 이름 목록)만 보고 오래된 문서 자리인지 (파일을 열지 않음).
    '오래된 문서' 폴더 안이거나, 연도가 붙은 가장 바깥 폴더가 올해-2 이하이면 오래된 문서."""
    parts = list(dir_parts)
    if any(OLD_DIR.match(x) for x in parts):
        return True
    for x in parts:
        y = folder_year(x)
        if y is not None:
            this_year = this_year or school_year(time.time())
            return y <= this_year - OLD_AFTER
    return False


CLASSIFY_SYSTEM = ("너는 한국 중·고등학교 교사의 업무 파일 정리 비서다. 파일 이름과 짧은 요약만 보고 "
                   "정해진 폴더 중 하나를 고른다. 확실하지 않으면 '모름'이라고 답한다.")
CLASSIFY_INSTRUCTION = """아래 파일마다 들어갈 폴더를 [폴더 목록]에서 하나만 골라 '번호: 폴더이름' 한 줄씩 답해 줘 (앞뒤 인사말 없이).
목록에 없는 이름을 지어내지 말고, 확실하지 않으면 '번호: 모름'.

[폴더 목록]
{folders}

[파일] (번호. 파일 이름 | 내용 요약)
{files}
"""
P_ANSWER = re.compile(r"^\s*[-*]?\s*(\d+)\s*[:.)\]]\s*(.+?)\s*$")


class OrgError(Exception):
    """화면·텔레그램에 그대로 보여 줄 한국어 메시지."""


def check_folder(folder, app_dir=None):
    if not folder:
        raise OrgError("정리할 폴더를 먼저 고르세요 (문서 작성의 업무 폴더를 씁니다)")
    from .cloudfs import is_drive_top
    if is_drive_top(folder):
        raise OrgError("구글 드라이브 전체('내 드라이브')는 정리하지 않습니다. 그 안의 업무 폴더 하나를 고르세요")
    p = Path(folder)
    if not p.is_dir():
        raise OrgError("폴더를 찾을 수 없습니다. 경로를 확인하세요")
    p = p.resolve()
    home = Path.home().resolve()
    if len(p.parts) <= 2 or p == home or p in home.parents:   # C:\ · C:\Users · 사용자 폴더 전체
        raise OrgError("드라이브 전체나 사용자 폴더 전체는 정리하지 않습니다. 업무 폴더 하나를 고르세요")
    for sysdir in _system_dirs():
        if p == sysdir or sysdir in p.parents:
            raise OrgError("프로그램·시스템 폴더는 정리하지 않습니다")
    if app_dir:
        a = Path(app_dir).resolve()
        if p == a or a in p.parents or p in a.parents:
            raise OrgError("업무 데스크 프로그램 폴더는 정리하지 않습니다")
    return p


def _system_dirs():
    """윈도우·프로그램·프로그램 설정 폴더 (임시 폴더가 있는 LOCALAPPDATA 는 빼고 Roaming 만)."""
    out = []
    for key in ("SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "APPDATA"):
        v = os.environ.get(key)
        if v:
            out.append(Path(v).resolve())
    if os.name != "nt":
        out += [Path(x) for x in ("/usr", "/etc", "/bin", "/sbin", "/var", "/opt")]
    return out


def parse_rules(text):
    """'폴더이름: 낱말, 낱말' 줄들 → [(폴더이름, [낱말…])]."""
    rules = []
    for line in (text or "").splitlines():
        if ":" not in line:
            continue
        name, _, words = line.partition(":")
        name = name.strip()
        words = [w.strip().lower().replace(" ", "") for w in re.split(r"[,，、]", words) if w.strip()]
        if not name or not words:
            continue
        if BAD_NAME.search(name) or name in (".", "..") or len(name) > 60:
            raise OrgError(f"폴더 이름 '{name}' 에 쓸 수 없는 글자가 있습니다 (\\ / : * ? \" < > |)")
        rules.append((name, words))
    return rules


def target_dir(p, st, mode, rules):
    """이 파일이 들어갈 하위 폴더 이름 (없으면 None = 그대로 둠)."""
    if mode == "type":
        ext = p.suffix.lower()
        return next((name for name, exts in TYPE_FOLDERS if ext in exts), None)
    if mode == "month":
        d = datetime.fromtimestamp(st.st_mtime)
        return f"{d.year}-{d.month:02d}"
    if mode == "keyword":
        key = p.stem.lower().replace(" ", "")
        return next((name for name, words in rules if any(w in key for w in words)), None)
    raise OrgError("정리 방식이 잘못되었습니다")


def skip_file(name):
    """정리가 건드리지 않는 파일: 임시·숨김 파일, 정리가 남긴 되돌리기 기록(이동기록…bat·정리기록…)."""
    low = name.lower()
    return low.startswith(SKIP_PREFIX) or low.startswith(("이동기록", "정리기록"))


def _files(root, recursive):
    """정리할 파일 후보. 하위 폴더까지면 격리 폴더·오래된 문서(F1)는 들어가지 않음."""
    if not recursive:
        for p in sorted(root.iterdir()):
            yield p
        return
    year = school_year(time.time())
    for dirpath, dirs, names in os.walk(root):
        here = Path(dirpath).relative_to(root).parts
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d not in EXCLUDED_DIRS
                         and not old_place(here + (d,), year) and not examlock.is_locked_dir_name(d))
        for n in sorted(names):
            yield Path(dirpath) / n


def _free_name(dst, taken):
    """같은 이름이 있으면 '이름 (2).확장자' (덮어쓰지 않음)."""
    if not dst.exists() and str(dst).lower() not in taken:
        return dst
    for n in range(2, 1000):
        cand = dst.with_name(f"{dst.stem} ({n}){dst.suffix}")
        if not cand.exists() and str(cand).lower() not in taken:
            return cand
    raise OrgError(f"같은 이름 파일이 너무 많습니다: {dst.name}")


def school_year(ts):
    """학년도 (3월 시작): 2027년 2월에 고친 파일은 2026학년도."""
    d = datetime.fromtimestamp(ts)
    return d.year if d.month >= 3 else d.year - 1


def _norm(text):
    return re.sub(r"\s+", "", (text or "").lower())


def match_folder(text, folders):
    """폴더 목록의 낱말이 이름·요약에 있으면 그 폴더 (AI 없이)."""
    key = _norm(text)
    for name, words in folders:
        if any(w and w in key for w in words) or _norm(name) in key:
            return name
    return None


def parse_answer(text, names):
    """AI 답 '번호: 폴더이름' → {번호: 폴더이름}. 목록에 없는 이름·'모름'은 버림."""
    by_norm = {_norm(n): n for n in names}
    out = {}
    for line in (text or "").splitlines():
        m = P_ANSWER.match(line)
        if not m:
            continue
        val = m.group(2).strip().strip("'\"`[]「」*").strip()
        name = by_norm.get(_norm(val))
        if name:
            out[int(m.group(1))] = name
    return out


def classify_with_ai(cands, folders, ask, names=(), max_calls=AI_MAX_CALLS, stop=None, progress=None, enough=None):
    """cands = [{"i", "name", "hint"}] → ({i: 폴더이름}, 부른 횟수). 50개씩 묶어 한 번에 묻고, 최대 max_calls 번."""
    from .ai import mask_names
    folder_lines = "\n".join(f"- {n}" + (f" (예: {', '.join(w)})" if w else "") for n, w in folders)
    out, calls = {}, 0
    batches = [cands[i:i + AI_BATCH] for i in range(0, len(cands), AI_BATCH)][:max_calls]
    for b in batches:
        if (stop and stop()) or (enough and len(out) >= enough):
            break
        if progress:
            progress(calls, len(batches))
        lines = []
        for k, c in enumerate(b, 1):
            hint = f" | {c['hint'][:80]}" if c.get("hint") else ""
            lines.append(f"{k}. {c['name'][:80]}{hint}")
        prompt = CLASSIFY_INSTRUCTION.format(folders=folder_lines, files="\n".join(lines))
        answer = ask(mask_names(prompt, names), CLASSIFY_SYSTEM, 40 + 20 * len(b))
        calls += 1
        for k, name in parse_answer(answer, [n for n, _ in folders]).items():
            if 1 <= k <= len(b):
                out[b[k - 1]["i"]] = name
    return out, calls


def make_plan(folder, mode, rules_text="", recursive=False, app_dir=None, ai_opts=None):
    """옮길 목록만 만듦 (파일은 건드리지 않음).
    ai_opts (mode 'ai'): {"folders": 규칙 글, "by_year": bool, "ask": ask(prompt, system, max_tokens),
                          "hints": {상대 경로: 요약 한 줄}, "names": 학생 이름, "stop", "progress", "now"}."""
    root = check_folder(folder, app_dir)
    if mode not in ("type", "month", "keyword", "ai"):   # 정리 도우미 방식은 desk/tidy.py 가 따로 만듦
        raise OrgError("정리 방식을 고르세요 (종류별·연월별·주제별·AI 분류)")
    rules = parse_rules(rules_text) if mode == "keyword" else []
    if mode == "keyword" and not rules:
        raise OrgError("주제별 정리는 '폴더이름: 낱말, 낱말' 규칙을 한 줄 이상 적어야 합니다")
    ai_opts = ai_opts or {}
    folders = parse_rules(ai_opts.get("folders", "")) if mode == "ai" else []
    if mode == "ai" and not folders:
        raise OrgError("AI 분류는 들어갈 폴더 목록('폴더이름: 낱말, 낱말')을 한 줄 이상 적어야 합니다")
    now = ai_opts.get("now") or time.time()
    by_year = ai_opts.get("by_year", True)
    max_moves = AI_MAX_MOVES if mode == "ai" else MAX_MOVES
    folder_names = {_norm(n) for n, _ in folders}
    found, kept, recent = [], 0, 0
    for p in _files(root, recursive):
        if skip_file(p.name):
            continue
        try:
            if not p.is_file() or p.is_symlink():
                continue
            st = p.stat()
        except OSError:
            continue
        if mode == "ai":
            if now - st.st_mtime < SYNC_QUIET:
                raise OrgError("방금 바뀐 파일이 있어 동기화 중으로 보입니다. 몇 분 뒤 다시 하세요")
            if now - st.st_mtime < RECENT_DAYS * 86400:
                recent += 1          # 작업 중인 파일
                continue
            rel_parts = p.relative_to(root).parts[:-1]
            if any(_norm(x) in folder_names for x in rel_parts):
                kept += 1            # 이미 분류 폴더 안
                continue
        found.append((p, st))
    # 들어갈 폴더 정하기
    target, ai_calls, unsure = {}, 0, 0
    if mode == "ai":
        hints = ai_opts.get("hints") or {}
        cands = []
        for i, (p, st) in enumerate(found):
            rel = p.relative_to(root).as_posix()
            hint = hints.get(rel, "")
            name = match_folder(p.stem, folders) or (match_folder(hint, folders) if hint else None)
            if name:
                target[i] = name
            else:
                cands.append({"i": i, "name": p.name, "hint": hint})
        ask = ai_opts.get("ask")
        need = max(0, max_moves - len(target))
        if cands and ask and need:
            # 후보는 AI 한도(20묶음)까지 보되, 옮길 만큼 나뉘면 그만 묻기 ('모름'이 많아도 뒤쪽 파일이 기회를 잃지 않게)
            got, ai_calls = classify_with_ai(cands, folders, ask, ai_opts.get("names", ()), enough=need,
                                             stop=ai_opts.get("stop"), progress=ai_opts.get("progress"))
            target.update(got)
            unsure = sum(1 for c in cands[:ai_calls * AI_BATCH] if c["i"] not in got)
    moves, taken = [], set()
    limit = False
    for i, (p, st) in enumerate(found):
        if mode == "ai":
            sub = target.get(i)
            if sub and by_year:
                sub = f"{school_year(st.st_mtime)}학년도/{sub}"
        else:
            sub = target_dir(p, st, mode, rules)
        if not sub:
            kept += 1
            continue
        dst_dir = root / sub
        if p.parent == dst_dir:
            kept += 1          # 이미 제자리
            continue
        if len(moves) >= max_moves:
            limit = True
            break
        dst = _free_name(dst_dir / p.name, taken)
        taken.add(str(dst).lower())
        moves.append({"src": p.relative_to(root).as_posix(), "dst": dst.relative_to(root).as_posix(),
                      "size": st.st_size, "mtime": st.st_mtime, "renamed": dst.name != p.name})
    groups = {}
    for m in moves:
        g = m["dst"].rsplit("/", 1)[0]
        groups[g] = groups.get(g, 0) + 1
    return {"id": uuid.uuid4().hex[:10], "folder": str(root), "mode": mode, "mode_name": MODES[mode],
            "recursive": bool(recursive), "moves": moves, "kept": kept, "limit": limit, "max": max_moves,
            "groups": sorted(groups.items(), key=lambda x: -x[1]), "created": time.time(),
            "recent": recent, "unsure": unsure, "ai_calls": ai_calls,
            "ttl": AI_PLAN_TTL if mode == "ai" else PLAN_TTL}


def summary_text(plan, lines=15):
    """텔레그램·기록용 짧은 설명."""
    if not plan["moves"]:
        return "\n".join([f"📂 {plan['mode_name']} 정리: 옮길 파일이 없습니다 (그대로 둘 파일 {plan['kept']}개)."]
                         + _ai_notes(plan))
    out = [f"📂 {plan['mode_name']} 정리 미리보기: 파일 {len(plan['moves'])}개를 옮깁니다 (그대로 {plan['kept']}개)"]
    out += [f"  📁 {g} ← {n}개" for g, n in plan["groups"][:10]]
    out.append("")
    out += [f"  {m['src']} → {m['dst']}" for m in plan["moves"][:lines]]
    if len(plan["moves"]) > lines:
        out.append(f"  … 외 {len(plan['moves']) - lines}개")
    if plan["limit"]:
        out.append(f"파일이 많아 한 번에 {plan.get('max', MAX_MOVES)}개까지만 옮깁니다. 끝나면 다시 하세요.")
    out += _ai_notes(plan)
    return "\n".join(out)


def _ai_notes(plan):
    notes = []
    if plan.get("unsure"):
        notes.append(f"AI 가 자신 없어 그대로 둔 파일 {plan['unsure']}개")
    if plan.get("recent"):
        notes.append(f"최근 {RECENT_DAYS}일 안에 고친 파일 {plan['recent']}개는 그대로")
    return ["(" + " · ".join(notes) + ")"] if notes else []


def _inside(real_root, p):
    """p(없으면 있는 데까지 위 폴더)를 실제 경로로 풀어도 업무 폴더 안인지 (바로가기·링크로 밖에 닿지 않게)."""
    q = p
    while not q.exists() and q != q.parent:
        q = q.parent
    try:
        q.resolve().relative_to(real_root)
        return True
    except (ValueError, OSError):
        return False


class Organizer:
    """미리보기 하나를 기억했다가 확인하면 옮김. 한 번에 하나만."""

    def __init__(self, db, config, log_dir, app_dir=None, on_moved=None, busy=None, ask_factory=None):
        self.db, self.config, self.log_dir, self.app_dir = db, config, Path(log_dir), app_dir
        self.busy = busy                # 문서 작성 색인이 도는 중이면 옮기지 않음
        self.on_moved = on_moved        # on_moved(root, [(옛 상대 경로, 새 상대 경로)]) — 수집·색인 경로 바꾸기
        self.ask_factory = ask_factory  # 0.6.35 AI 분류: () → ask(prompt, system, max_tokens) (업무자료 AI)
        self.lock = threading.Lock()
        self.plan = None
        self.running = False
        self.ai_job = {"running": False, "progress": None, "error": None, "auto": False}
        self.stop_event = threading.Event()
        self.download_dir = None        # F2: () → 쿨메신저 받은 파일 폴더 (server.py 가 넣음, 정하는 법이 '들어오는 자리'로 앎)
        self.live = None                # 지금 옮기는 중인 도중 기록 (tidyhist.Journal)

    # ---- 0.6.35 AI 분류 설정 (폴더 목록·학년도 폴더)
    def ai_settings(self):
        v = self.db.get_meta(AI_META) or {}
        if (v.get("folders") or "").strip() == OLD_EXAMPLE_AI_FOLDERS:   # 0.6.35 기본 목록 그대로면 '양식' 줄을 맨 위에
            v["folders"] = EXAMPLE_AI_FOLDERS
            self.db.set_meta(AI_META, v)
        return {"folders": v.get("folders") or EXAMPLE_AI_FOLDERS, "by_year": v.get("by_year", True),
                "saved": bool(v.get("folders"))}

    def rule_text(self):
        """F2 '규칙 목록 하나' (12-08): 분류 폴더 목록 + 예전 '주제 낱말' 목록에만 있던 폴더 줄.
        주제별 나누기를 화면에서 숨겨도 선생님이 적어 둔 낱말이 계속 쓰이게 합침. 옛 값(fileorg_rules)은 지우지 않음(검토 9)."""
        text = self.ai_settings()["folders"]
        try:
            have = {_norm(n) for n, _ in parse_rules(text)}
            extra = [f"{n}: {', '.join(w)}" for n, w in parse_rules(self.rules()) if _norm(n) not in have]
        except OrgError:
            extra = []
        return text.rstrip("\n") + "\n" + "\n".join(extra) if extra else text

    def set_ai_settings(self, folders=None, by_year=None):
        v = self.db.get_meta(AI_META) or {}
        if folders is not None:
            if not parse_rules(folders):        # 잘못된 이름이면 여기서 막음
                raise OrgError("들어갈 폴더를 한 줄에 하나씩 '폴더이름: 낱말, 낱말' 으로 적어 주세요")
            v["folders"] = folders[:3000]
        if by_year is not None:
            v["by_year"] = bool(by_year)
        self.db.set_meta(AI_META, v)

    def hints(self, root):
        """색인(문서 작성)에 이미 있는 요약 한 줄 {정리 폴더 기준 상대 경로: 글}. 파일을 새로 읽지 않음."""
        from . import folderdoc
        base = self.config["folderdoc_folder"]
        if not base:
            return {}
        try:
            prefix = Path(root).resolve().relative_to(Path(base).resolve()).as_posix()
        except (ValueError, OSError):
            return {}
        prefix = "" if prefix == "." else prefix + "/"
        out = {}
        for path, hint in folderdoc.hint_rows(self.db, base):
            if path.startswith(prefix) and hint:
                out[path[len(prefix):]] = hint
        return out

    def ai_status(self):
        with self.lock:
            return dict(self.ai_job)

    def start_ai_preview(self, folder=None, recursive=False, on_done=None, auto=False):
        """AI 분류 미리보기를 뒤에서 만듦 (AI 를 여러 번 부르므로). 끝나면 self.plan, on_done(plan, 오류 글)."""
        if not self.ask_factory:
            raise OrgError("AI 를 쓸 수 없습니다")
        if self.busy and self.busy():
            raise OrgError("문서 작성 색인·문서 만들기가 도는 중입니다. 끝난 뒤 다시 하세요")
        root = self._not_old(check_folder(self.folder(folder), self.app_dir))
        ask = self.ask_factory()        # AI 가 꺼져 있으면 여기서 오류 (뒤로 넘기지 않음)
        settings = self.ai_settings()
        names = [s["name"] for s in self.db.students()]
        with self.lock:                 # 검사와 '진행 중' 표시를 한 잠금 안에서 (두 번 시작하지 않게)
            if self.running or self.ai_job["running"]:
                raise OrgError("파일 정리가 진행 중입니다. 끝난 뒤 다시 하세요")
            self.ai_job = {"running": True, "progress": None, "error": None, "auto": auto}
        self.stop_event.clear()

        def progress(done, total):
            with self.lock:
                self.ai_job["progress"] = {"done": done, "total": total}

        def run():
            plan = err = None
            try:
                plan = make_plan(root, "ai", recursive=recursive, app_dir=self.app_dir, ai_opts={
                    "folders": self.rule_text(), "by_year": settings["by_year"], "ask": ask,
                    "hints": self.hints(root), "names": names, "stop": self.stop_event.is_set, "progress": progress})
                try:   # 0.6.43 새 파일 자동 정리에서 선생님이 되돌린 파일은 다시 옮기자고 하지 않음
                    from .tidy import kept_paths
                    keep = kept_paths(self.db, root)
                    if keep:
                        plan["moves"] = [m for m in plan["moves"] if m["src"] not in keep]
                except Exception:
                    pass
                if auto:
                    plan["ttl"] = WEEKLY_PLAN_TTL
                    plan["auto"] = True
                with self.lock:
                    self.plan = plan
                self._save_pending(plan)
                self.db.log(f"파일 정리 AI 분류 미리보기: 옮길 파일 {len(plan['moves'])}개, AI {plan['ai_calls']}번"
                            + (" (금요일 자동)" if auto else ""))
            except OrgError as e:
                err = str(e)
            except Exception as e:      # AI 오류 등: 화면·텔레그램에 짧게
                err = f"AI 분류 중 오류: {str(e)[:120] or type(e).__name__}"
                self.db.log(f"파일 정리 AI 분류 오류: {type(e).__name__}", "warn")
            with self.lock:
                self.ai_job = {"running": False, "progress": None, "error": err, "auto": auto}
            if on_done:
                try:
                    on_done(plan, err)
                except Exception as e:
                    self.db.log(f"파일 정리 AI 분류 알림 오류: {type(e).__name__}", "warn")

        threading.Thread(target=run, name="fileorg-ai", daemon=True).start()

    def stop(self):
        self.stop_event.set()

    # ---- 미리보기 보관 (앱을 다시 켜도 금요일 미리보기의 [옮기기]가 되게)
    def _pending_path(self):
        return self.log_dir / "pending.plan"   # .json 이 아니어야 정리 기록 목록에 섞이지 않음

    def _save_pending(self, plan):
        try:
            self.log_dir.mkdir(parents=True, exist_ok=True)
            self._pending_path().write_text(json.dumps(plan, ensure_ascii=False), encoding="utf-8")
        except OSError:
            pass

    def _load_pending(self, plan_id):
        try:
            plan = json.loads(self._pending_path().read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        return plan if plan.get("id") == plan_id else None

    def _drop_pending(self):
        try:
            self._pending_path().unlink(missing_ok=True)
        except OSError:
            pass

    def folder(self, folder=None):
        return folder or self.config["folderdoc_folder"]

    def _not_old(self, root):
        """F1: 업무 폴더 안의 오래된 문서 폴더는 정리하지 않음 (선생님 12-07 '오래된 문서는 따로')."""
        base = self.config["folderdoc_folder"]
        try:
            rel = Path(root).resolve().relative_to(Path(base).resolve()).parts if base else ()
        except (ValueError, OSError):
            rel = ()
        if rel and old_place(rel):
            raise OrgError("오래된 문서 폴더는 정리하지 않습니다")
        if rel and examlock.is_locked_rel("/".join(rel) + "/x", examlock.lock_dir(self.db)):
            raise OrgError("🔒 시험 잠금 폴더는 정리하지 않습니다")
        return root

    def rules(self):
        return self.db.get_meta(RULES_META) or ""

    def set_rules(self, text):
        parse_rules(text)            # 잘못된 이름이면 여기서 막음
        self.db.set_meta(RULES_META, (text or "")[:3000])

    def preview(self, mode, folder=None, recursive=False, rules_text=None):
        if mode == "ai":
            raise OrgError("AI 분류는 뒤에서 만듭니다 (start_ai_preview)")
        if rules_text is not None:
            self.set_rules(rules_text)
        plan = make_plan(self._not_old(self.folder(folder)), mode, self.rules(), recursive, self.app_dir)
        with self.lock:
            self.plan = plan
        return plan

    def apply(self, plan_id):
        with self.lock:
            plan = self.plan
            if self.running:
                raise OrgError("파일을 옮기는 중입니다. 끝난 뒤 다시 하세요")
            if self.busy and self.busy():
                raise OrgError("문서 작성 색인·문서 만들기가 도는 중입니다. 끝난 뒤 옮기세요")
            if not plan or plan["id"] != plan_id:
                plan = self._load_pending(plan_id)
            if not plan or plan["id"] != plan_id:
                raise OrgError("미리보기가 바뀌었거나 없습니다. [미리보기]를 다시 누르세요")
            ttl = plan.get("ttl", PLAN_TTL)
            if time.time() - plan["created"] > ttl:
                self.plan = None
                self._drop_pending()
                when = "30분" if ttl <= PLAN_TTL else "하루" if ttl <= AI_PLAN_TTL else "며칠"
                raise OrgError(f"미리보기를 만든 지 {when}이 지났습니다. [미리보기]를 다시 누르세요")
            self.plan, self.running = None, True
            self._drop_pending()
        try:
            return self._apply(plan)
        finally:
            with self.lock:
                self.running = False

    def _apply(self, plan):
        root = check_folder(plan["folder"], self.app_dir)
        real_root = root.resolve()
        done, skipped, made = [], [], []
        from .tidyhist import Journal   # 옮기기 전에 한 줄씩 적어 둠 — 도중에 꺼져도 거기까지 되돌릴 수 있게
        jr = self.live = Journal(self.log_dir, {"id": plan["id"], "at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                                                "folder": str(root), "mode": plan["mode"]})
        try:
            for n, m in enumerate(plan["moves"], 1):
                src, dst = root / m["src"], root / m["dst"]
                try:
                    if src.is_symlink() or not _inside(real_root, src) or not _inside(real_root, dst):
                        skipped.append((m["src"], "업무 폴더 밖으로 이어진 바로가기"))   # 바로가기(링크) 폴더로 밖에 옮기지 않게
                        continue
                    st = src.stat()
                    if st.st_size != m["size"] or st.st_mtime != m["mtime"]:
                        skipped.append((m["src"], "미리보기 뒤에 바뀜"))
                        continue
                    if dst.exists():
                        skipped.append((m["src"], "옮길 자리에 같은 이름 파일이 생김"))
                        continue
                    if not dst.parent.exists():
                        new_dirs = [d for d in [dst.parent, *dst.parent.parents] if root in d.parents and not d.exists()]
                        new_dirs = [d.relative_to(root).as_posix() for d in new_dirs]
                        for d in new_dirs:
                            jr.add(dir=d)
                        dst.parent.mkdir(parents=True)
                        made += new_dirs          # 학년도 폴더까지 (되돌릴 때 지움)
                    jr.add(src=m["src"], dst=m["dst"])   # 적지 못하면(OSError) 옮기지도 않음
                    os.rename(src, dst)       # 같은 폴더 안 이름 바꾸기 (복사·덮어쓰기 없음)
                    done.append({"src": m["src"], "dst": m["dst"]})
                except FileNotFoundError:
                    skipped.append((m["src"], "파일이 없어짐"))
                except PermissionError:
                    skipped.append((m["src"], "열려 있거나 막힌 파일"))
                except OSError as e:
                    skipped.append((m["src"], f"옮기지 못함 ({e.strerror or type(e).__name__})"))
                if n % PAUSE_EVERY == 0:
                    jr.sync()
                    time.sleep(PAUSE_SECONDS)
            record = {"id": plan["id"], "at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"), "folder": str(root),
                      "mode": plan["mode"], "moves": done, "made_dirs": made, "undone": False}
            if done:
                self._save(record)
            jr.close(done=True)
        finally:
            jr.close()
            self.live = None
        if done:
            self._moved(root, [(d["src"], d["dst"]) for d in done])
        self.db.log(f"파일 정리({MODES[plan['mode']]}): {len(done)}개 옮김, 건너뜀 {len(skipped)}개")
        return {"moved": len(done), "skipped": [{"file": f, "why": w} for f, w in skipped[:50]],
                "skipped_count": len(skipped), "record": record["id"] if done else None}

    def _moved(self, root, pairs):
        if self.on_moved:
            try:
                self.on_moved(root, pairs)
            except Exception as e:   # 경로 바꾸기에 실패해도 옮긴 것은 그대로 (다음 수집이 옮긴 파일로 알아봄)
                self.db.log(f"파일 정리 뒤 경로 바꾸기 오류: {type(e).__name__}", "warn")

    # ---- 기록과 되돌리기
    def _save(self, record):
        self.log_dir.mkdir(parents=True, exist_ok=True)
        name = f"{record['at'].replace(':', '').replace(' ', '-')}_{record['id']}.json"
        (self.log_dir / name).write_text(json.dumps(record, ensure_ascii=False, indent=1), encoding="utf-8")
        from .tidyhist import trim_logs   # 되돌리기 한 목록 (F5)
        trim_logs(self.log_dir, KEEP_LOGS)

    def records(self):
        """정리 기록 (새것부터) [(파일, 기록)] — 되돌리기 한 목록(tidyhist)도 씀."""
        from .tidyhist import recover   # 옮기다 꺼져 남은 도중 기록을 먼저 보통 기록으로 살림
        try:
            for r in recover(self.log_dir, lambda: self.live and self.live.path):
                self.db.log(f"파일 정리가 도중에 멈췄던 기록을 살림: 파일 {len(r['moves'])}개까지 되돌릴 수 있음", "warn")
        except OSError:
            pass
        for p in sorted(self.log_dir.glob("*.json"), reverse=True):
            try:
                yield p, json.loads(p.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue

    def history(self, limit=10):
        out = []
        for _p, r in self.records():
            if len(out) >= limit:
                break
            out.append({"id": r["id"], "at": r["at"], "folder": r["folder"], "mode": MODES.get(r["mode"], r["mode"]),
                        "moved": len(r["moves"]), "undone": r.get("undone", False)})
        return out

    def _find(self, record_id=None):
        for p, r in self.records():
            if record_id is None and not r.get("undone"):
                return p, r
            if record_id is not None and r["id"] == record_id:
                return p, r
        raise OrgError("되돌릴 정리 기록이 없습니다")

    def undo(self, record_id=None):
        with self.lock:
            if self.running:
                raise OrgError("파일을 옮기는 중입니다. 끝난 뒤 다시 하세요")
            self.running = True
        try:
            path, r = self._find(record_id)
            if r.get("undone"):
                raise OrgError("이미 되돌린 정리입니다")
            root = Path(r["folder"])
            if not root.is_dir():
                raise OrgError("정리했던 폴더를 찾을 수 없습니다")
            back, skipped = [], []
            for n, m in enumerate(reversed(r["moves"]), 1):
                src, dst = root / m["src"], root / m["dst"]
                try:
                    if not dst.exists():
                        skipped.append((m["dst"], "옮긴 파일이 없어짐"))
                        continue
                    if src.exists():
                        skipped.append((m["src"], "원래 자리에 같은 이름 파일이 있음"))
                        continue
                    src.parent.mkdir(parents=True, exist_ok=True)
                    os.rename(dst, src)
                    back.append((m["dst"], m["src"]))
                except OSError as e:
                    skipped.append((m["dst"], f"되돌리지 못함 ({e.strerror or type(e).__name__})"))
                if n % PAUSE_EVERY == 0:
                    time.sleep(PAUSE_SECONDS)
            for d in sorted(r.get("made_dirs", []), key=len, reverse=True):   # 새로 만든 폴더가 비었으면 지움
                try:
                    (root / d).rmdir()
                except OSError:
                    pass
            r["undone"] = True
            path.write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf-8")
            if back:
                self._moved(root, back)
            self.db.log(f"파일 정리 되돌리기: {len(back)}개 제자리로, 건너뜀 {len(skipped)}개")
            return {"restored": len(back), "skipped": [{"file": f, "why": w} for f, w in skipped[:50]],
                    "skipped_count": len(skipped)}
        finally:
            with self.lock:
                self.running = False


# ---------------- 0.6.35 매주 금요일 방과 후 미리보기 → 텔레그램 ----------------
WEEKLY_DAY = 4                    # 금요일
WEEKLY_FROM, WEEKLY_UNTIL = (16, 40), (21, 0)
WEEKLY_META = "fileorg_weekly_last"
WEEKLY_RETRY = 30 * 60            # 동기화 중·다른 작업 중이면 30분 뒤 다시


class WeeklyTidy:
    """금요일 방과 후 한 번: '🧹 정리 기다리는 파일 N개' 알림을 텔레그램으로 (F3, 정할 것 ③ — 예전 AI 분류 미리보기 대신).
    숫자는 정리 팝업의 [🧹 정리 N] 과 같은 셈(desk/tidywait.py count, AI·업무 폴더 전체 훑기 없음). 기다리는 파일이 없으면 안 보냄.
    설정 fileorg_weekly·자료 정리(F4 tidy_use)를 끄거나, 업무 폴더·텔레그램 연결이 없으면 조용히 건너뜀."""

    def __init__(self, db, config, org, bot, interval=60, auto=None):
        self.db, self.config, self.org, self.bot, self.interval = db, config, org, bot, interval
        self.auto = auto                      # 새 파일 자동 정리 (업무 폴더 안 쿨메신저 받은 파일 폴더 자리를 앎)
        self.stop_event = threading.Event()
        self.next_try = 0
        self.thread = None

    def due(self, now):
        if not (self.config["fileorg_weekly"] and tidy_on(self.config)) or now.weekday() != WEEKLY_DAY:
            return False
        if not (WEEKLY_FROM <= (now.hour, now.minute) < WEEKLY_UNTIL):
            return False
        return self.db.get_meta(WEEKLY_META) != now.date().isoformat()

    def tick(self, now=None):
        """보냈으면 'sent', 기다리는 파일이 없으면 'none', 할 때가 아니면 None."""
        now = now or datetime.now()
        if not self.due(now) or time.time() < self.next_try:
            return None
        if not (self.bot and self.bot.token and self.bot.chat_id):
            return None                       # 텔레그램을 연결하면 그때 (방과 후 시간 안에서)
        self.db.set_meta(WEEKLY_META, now.date().isoformat())
        if not self.config["folderdoc_folder"]:
            return "설정 없음"
        from . import tidywait
        text = tidywait.weekly_text(tidywait.count(self.db, self.org, self.auto))
        if not text:
            return "none"
        ride = getattr(self.bot, "digest_ride", None)   # 텔레그램 봇이면 퇴근 한 통과 같이, 소리 없이 (개편 T3a)
        ride("금요일 정리", text, "leave") if ride else self.bot.send(text)
        return "sent"

    def loop(self):
        from .cloudsync import paused
        while not self.stop_event.is_set():
            try:
                if not paused():
                    self.tick()
            except Exception as e:
                self.db.log(f"금요일 파일 정리 오류: {type(e).__name__}", "warn")
            self.stop_event.wait(self.interval)

    def start(self):
        self.thread = threading.Thread(target=self.loop, name="fileorg-weekly", daemon=True)
        self.thread.start()

    def stop(self):
        self.stop_event.set()
