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
"""

import json
import os
import re
import threading
import time
import uuid
from datetime import datetime
from pathlib import Path

MAX_MOVES = 2000
PLAN_TTL = 30 * 60           # 미리보기는 30분 안에 옮겨야 함 (그 사이 폴더가 바뀌었을 수 있음)
KEEP_LOGS = 20
PAUSE_EVERY, PAUSE_SECONDS = 50, 0.5   # 50개마다 잠깐 쉼 (동기화 프로그램이 따라올 틈)
MODES = {"type": "종류별", "month": "연월별", "keyword": "주제(낱말)별"}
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
RULES_META = "fileorg_rules"
EXAMPLE_RULES = "협의회: 협의회, 회의록\n출결: 출결, 결석, 조퇴\n평가: 평가, 수행, 채점, 고사\n가정통신문: 가정통신문, 안내문"


class OrgError(Exception):
    """화면·텔레그램에 그대로 보여 줄 한국어 메시지."""


def check_folder(folder, app_dir=None):
    if not folder:
        raise OrgError("정리할 폴더를 먼저 고르세요 (문서 작성의 업무 폴더를 씁니다)")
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


def _files(root, recursive):
    if not recursive:
        for p in sorted(root.iterdir()):
            yield p
        return
    for dirpath, dirs, names in os.walk(root):
        dirs[:] = sorted(d for d in dirs if not d.startswith("."))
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


def make_plan(folder, mode, rules_text="", recursive=False, app_dir=None):
    """옮길 목록만 만듦 (파일은 건드리지 않음)."""
    root = check_folder(folder, app_dir)
    if mode not in MODES:
        raise OrgError("정리 방식을 고르세요 (종류별·연월별·주제별)")
    rules = parse_rules(rules_text) if mode == "keyword" else []
    if mode == "keyword" and not rules:
        raise OrgError("주제별 정리는 '폴더이름: 낱말, 낱말' 규칙을 한 줄 이상 적어야 합니다")
    moves, kept, taken = [], 0, set()
    limit = False
    for p in _files(root, recursive):
        if p.name.lower().startswith(SKIP_PREFIX):
            continue
        try:
            if not p.is_file() or p.is_symlink():
                continue
            st = p.stat()
        except OSError:
            continue
        sub = target_dir(p, st, mode, rules)
        if not sub:
            kept += 1
            continue
        dst_dir = root / sub
        if p.parent == dst_dir:
            kept += 1          # 이미 제자리
            continue
        dst = _free_name(dst_dir / p.name, taken)
        taken.add(str(dst).lower())
        moves.append({"src": p.relative_to(root).as_posix(), "dst": dst.relative_to(root).as_posix(),
                      "size": st.st_size, "mtime": st.st_mtime, "renamed": dst.name != p.name})
        if len(moves) >= MAX_MOVES:
            limit = True
            break
    groups = {}
    for m in moves:
        g = m["dst"].split("/", 1)[0]
        groups[g] = groups.get(g, 0) + 1
    return {"id": uuid.uuid4().hex[:10], "folder": str(root), "mode": mode, "mode_name": MODES[mode],
            "recursive": bool(recursive), "moves": moves, "kept": kept, "limit": limit,
            "groups": sorted(groups.items(), key=lambda x: -x[1]), "created": time.time()}


def summary_text(plan, lines=15):
    """텔레그램·기록용 짧은 설명."""
    if not plan["moves"]:
        return f"📂 {plan['mode_name']} 정리: 옮길 파일이 없습니다 (그대로 둘 파일 {plan['kept']}개)."
    out = [f"📂 {plan['mode_name']} 정리 미리보기: 파일 {len(plan['moves'])}개를 옮깁니다 (그대로 {plan['kept']}개)"]
    out += [f"  📁 {g} ← {n}개" for g, n in plan["groups"][:10]]
    out.append("")
    out += [f"  {m['src']} → {m['dst']}" for m in plan["moves"][:lines]]
    if len(plan["moves"]) > lines:
        out.append(f"  … 외 {len(plan['moves']) - lines}개")
    if plan["limit"]:
        out.append(f"파일이 많아 한 번에 {MAX_MOVES}개까지만 옮깁니다. 끝나면 다시 하세요.")
    return "\n".join(out)


class Organizer:
    """미리보기 하나를 기억했다가 확인하면 옮김. 한 번에 하나만."""

    def __init__(self, db, config, log_dir, app_dir=None, on_moved=None, busy=None):
        self.db, self.config, self.log_dir, self.app_dir = db, config, Path(log_dir), app_dir
        self.busy = busy                # 문서 작성 색인이 도는 중이면 옮기지 않음
        self.on_moved = on_moved        # on_moved(root, [(옛 상대 경로, 새 상대 경로)]) — 수집·색인 경로 바꾸기
        self.lock = threading.Lock()
        self.plan = None
        self.running = False

    def folder(self, folder=None):
        return folder or self.config["folderdoc_folder"]

    def rules(self):
        return self.db.get_meta(RULES_META) or ""

    def set_rules(self, text):
        parse_rules(text)            # 잘못된 이름이면 여기서 막음
        self.db.set_meta(RULES_META, (text or "")[:3000])

    def preview(self, mode, folder=None, recursive=False, rules_text=None):
        if rules_text is not None:
            self.set_rules(rules_text)
        plan = make_plan(self.folder(folder), mode, self.rules(), recursive, self.app_dir)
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
                raise OrgError("미리보기가 바뀌었거나 없습니다. [미리보기]를 다시 누르세요")
            if time.time() - plan["created"] > PLAN_TTL:
                self.plan = None
                raise OrgError("미리보기를 만든 지 30분이 지났습니다. [미리보기]를 다시 누르세요")
            self.plan, self.running = None, True
        try:
            return self._apply(plan)
        finally:
            with self.lock:
                self.running = False

    def _apply(self, plan):
        root = check_folder(plan["folder"], self.app_dir)
        done, skipped, made = [], [], []
        for n, m in enumerate(plan["moves"], 1):
            src, dst = root / m["src"], root / m["dst"]
            try:
                st = src.stat()
                if st.st_size != m["size"] or st.st_mtime != m["mtime"]:
                    skipped.append((m["src"], "미리보기 뒤에 바뀜"))
                    continue
                if dst.exists():
                    skipped.append((m["src"], "옮길 자리에 같은 이름 파일이 생김"))
                    continue
                if not dst.parent.exists():
                    dst.parent.mkdir(parents=True)
                    made.append(dst.parent.relative_to(root).as_posix())
                os.rename(src, dst)       # 같은 폴더 안 이름 바꾸기 (복사·덮어쓰기 없음)
                done.append({"src": m["src"], "dst": m["dst"]})
            except FileNotFoundError:
                skipped.append((m["src"], "파일이 없어짐"))
            except PermissionError:
                skipped.append((m["src"], "열려 있거나 막힌 파일"))
            except OSError as e:
                skipped.append((m["src"], f"옮기지 못함 ({e.strerror or type(e).__name__})"))
            if n % PAUSE_EVERY == 0:
                time.sleep(PAUSE_SECONDS)
        record = {"id": plan["id"], "at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"), "folder": str(root),
                  "mode": plan["mode"], "moves": done, "made_dirs": made, "undone": False}
        if done:
            self._save(record)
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
        for old in sorted(self.log_dir.glob("*.json"))[:-KEEP_LOGS]:
            old.unlink(missing_ok=True)

    def history(self, limit=10):
        out = []
        for p in sorted(self.log_dir.glob("*.json"), reverse=True)[:limit]:
            try:
                r = json.loads(p.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            out.append({"id": r["id"], "at": r["at"], "folder": r["folder"], "mode": MODES.get(r["mode"], r["mode"]),
                        "moved": len(r["moves"]), "undone": r.get("undone", False)})
        return out

    def _find(self, record_id=None):
        for p in sorted(self.log_dir.glob("*.json"), reverse=True):
            try:
                r = json.loads(p.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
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
