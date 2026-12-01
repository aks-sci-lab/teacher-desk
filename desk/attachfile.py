"""쿨메신저 첨부 자동 분류 (0.6.36).

선생님 2026-12-01 "쿨메신저에서 파일 받을 때 자동으로 분류되도록 할 수 있어? 그리고 분류된 파일이 어디있는지도 표시되게".

- 쿨메신저가 받은 파일 저장 폴더(쿨메신저 설정 → 파일 받기)에 새 파일이 생기면, 파일 정리 'AI 분류'와 같은
  폴더 목록(db meta fileorg_ai)으로 들어갈 곳을 정해 **업무 폴더/학년도/분류/** 로 옮김.
  - 업무 데스크가 받은 것(텔레그램 '첨부 n'·그림 자동 받기)은 받자마자, 선생님이 쿨메신저에서 직접 저장한 것은 1분 안에.
  - 먼저 낱말(파일 이름·쪽지 제목·요약), 맞는 것이 없으면 쪽지 하나에 AI 한 번 (파일 이름과 쪽지 제목·요약 한 줄만, 이름 가림).
  - AI 도 모르면 '학년도/받은 파일' 에 둠 (그래도 위치는 보임).
- 이름은 바꾸지 않음 (같은 이름이 있으면 '(2)'). 덮어쓰지 않음. 받은 지 2분 안에 바뀐(아직 받는 중인) 파일은 기다림.
- 옮긴 곳은 attach_files 표에 남겨 수신함 쪽지 화면·텔레그램에 보임. 설정 cool_attach_sort 로 끔.
- 기능을 켠 뒤 생긴 파일만 (예전에 받아 둔 파일은 건드리지 않음).
"""

import os
import re
import shutil
import threading
import time
from datetime import datetime
from pathlib import Path

from . import cloudsync, fileorg

SCHEMA = """
CREATE TABLE IF NOT EXISTS attach_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER,                 -- 그 첨부가 붙어 온 쪽지 (못 찾으면 NULL)
    name TEXT NOT NULL,              -- 파일 이름
    src TEXT,                        -- 받은 곳 (쿨메신저 저장 폴더)
    src_size INTEGER, src_mtime REAL, -- 받은 파일의 크기·시각 (같은 이름으로 새로 받은 파일과 구별)
    path TEXT NOT NULL,              -- 지금 있는 곳
    category TEXT,                   -- 분류 폴더 이름 ('' = 받은 파일)
    how TEXT,                        -- 낱말 · AI · 받은 파일
    at TEXT
);
CREATE INDEX IF NOT EXISTS attach_files_item ON attach_files(item_id);
"""
START_META = "cool_attach_sort_since"   # 이 시각 뒤에 생긴 파일만 (켠 시각)
FAILED = "옮기지 못함"
INBOX_DIR = "받은 파일"                  # 분류를 못 정한 파일
SETTLE_SECONDS = 120                     # 아직 받는 중일 수 있는 파일은 기다림
SCAN_SECONDS = 60
SKIP = ("~$", ".", "desktop.ini", "thumbs.db")
DATE_SUFFIX = re.compile(r"_\d{4}-\d{2}-\d{2}(?:_\d+)?$")   # 0.6.27 같은 이름이면 붙인 날짜


def ensure_schema(db):
    with db.lock, db.conn:
        db.conn.executescript(SCHEMA)


def original_name(name):
    """'안내_2026-11-29.hwp' → '안내.hwp' (쪽지 글의 첨부 이름과 맞춰 보기)."""
    p = Path(name)
    return DATE_SUFFIX.sub("", p.stem) + p.suffix


def for_item(db, item_id):
    ensure_schema(db)
    return [dict(r) for r in db.query("SELECT id, name, path, category, how, at FROM attach_files WHERE item_id = ? "
                                      "ORDER BY id", (item_id,))]


def where_text(rec, root=None):
    """'📁 2026학년도/평가/안내.hwp' 처럼 업무 폴더 기준으로 짧게 (밖이면 전체 경로)."""
    p = Path(rec["path"])
    if root:
        try:
            return p.relative_to(Path(root)).as_posix()
        except ValueError:
            pass
    return str(p)


def _copied(src, dst, size):
    """shutil.move 가 복사는 끝냈는지 (대상이 원본과 같은 크기)."""
    try:
        return dst.is_file() and dst.stat().st_size == size
    except OSError:
        return False


class Filer:
    def __init__(self, db, config, org, ask_factory=None, download_dir=None):
        self.db, self.config, self.org = db, config, org
        self.ask_factory = ask_factory          # () → ask(prompt, system, max_tokens) (업무자료 AI)
        self.download_dir = download_dir        # () → 쿨메신저 받은 파일 저장 폴더 (Path 또는 None)
        self.lock = threading.Lock()
        self.stop_event = threading.Event()
        self.thread = None
        ensure_schema(db)

    def enabled(self):
        # 다른 PC 가 쓰는 중(드라이브 읽기 전용)이면 기록이 버려지므로 옮기지 않음 (수집·금요일 정리와 같음)
        return bool(self.config["cool_attach_sort"] and self.config["folderdoc_folder"]) and not cloudsync.paused()

    # ---- 들어갈 곳 정하기
    def _target(self, files, it):
        """files [Path] → {Path: (분류 이름, 어떻게)}. 낱말 먼저, 남은 것은 쪽지 하나에 AI 한 번."""
        settings = self.org.ai_settings()
        folders = fileorg.parse_rules(settings["folders"])
        title = (it or {}).get("title") or ""
        summary = ""
        if it and it.get("ai_summary"):
            from .ai import summary_line
            summary = summary_line(it["ai_summary"])
        out, left = {}, []
        for p in files:
            name = fileorg.match_folder(p.stem, folders) or fileorg.match_folder(f"{title} {summary}", folders)
            if name:
                out[p] = (name, "낱말")
            else:
                left.append(p)
        if left and self.ask_factory and self.config["ai_enabled"]:
            try:
                ask = self.ask_factory()
                names = [s["name"] for s in self.db.students()]
                hint = " / ".join(x for x in (title, summary) if x)[:80]
                cands = [{"i": i, "name": p.name, "hint": f"쪽지: {hint}" if hint else ""} for i, p in enumerate(left)]
                got, _ = fileorg.classify_with_ai(cands, folders, ask, names, max_calls=1)
                for i, name in got.items():
                    out[left[i]] = (name, "AI")
            except Exception as e:   # AI 가 꺼져 있거나 늦음: 받은 파일 폴더로
                self.db.log(f"쿨메신저 첨부 AI 분류 건너뜀: {type(e).__name__}", "warn")
        return out, settings["by_year"]

    def file(self, files, item=None):
        """받은 파일들을 업무 폴더로 옮기고 [{name, path, category, how, where}] (옮기지 못한 파일은 path 그대로)."""
        if not self.enabled() or not files:
            return []
        root = Path(self.config["folderdoc_folder"])
        if not root.is_dir():
            return []
        with self.lock:
            # 이미 다룬 파일 (같은 자리·크기·시각): 옮기지 못한 파일을 1분마다 다시 기록하지 않게.
            # 옮긴 뒤 같은 이름으로 새로 받은 파일은 크기·시각이 달라 다시 다룸
            # 옮기지 못한 파일은 다음에 다시 해 봄 (기록은 한 줄만, 실패 알림도 처음 한 번만)
            rows = self.db.query("SELECT src, src_size, src_mtime, how FROM attach_files WHERE src IS NOT NULL")
            done = {(r["src"], r["src_size"], r["src_mtime"]) for r in rows if r["how"] != FAILED}
            failed = {(r["src"], r["src_size"], r["src_mtime"]) for r in rows if r["how"] == FAILED}
            stats, todo = {}, []
            for p in map(Path, files):
                try:
                    if not p.is_file():
                        continue
                    s = p.stat()
                except OSError:
                    continue
                if (str(p), s.st_size, s.st_mtime) not in done:
                    stats[p] = s
                    todo.append(p)
            files = todo
            if not files:
                return []
            target, by_year = self._target(files, item)
            year = fileorg.school_year(time.time())
            out = []
            for p in files:
                if cloudsync.paused():   # AI 에 묻는 사이 다른 PC 가 쓰기 시작함: 남은 파일은 다음에
                    break
                cat, how = target.get(p, ("", "받은 파일"))
                sub = cat or INBOX_DIR
                dst_dir = root / (f"{year}학년도/{sub}" if by_year else sub)
                dst = None
                try:
                    dst_dir.mkdir(parents=True, exist_ok=True)
                    dst = fileorg._free_name(dst_dir / p.name, set())
                    shutil.move(str(p), str(dst))       # 다른 드라이브(구글 드라이브 등)면 복사 뒤 원본 지움
                except (OSError, fileorg.OrgError) as e:
                    if dst is not None and _copied(p, dst, stats[p].st_size):
                        # 복사는 됐는데 원본을 못 지움 (쿨메신저가 잡고 있는 등): 복사본을 쓰고 다시 옮기지 않음
                        self.db.log("쿨메신저 첨부를 업무 폴더에 복사함 (받은 파일 폴더의 원본은 남음)", "warn")
                    else:
                        if dst is not None and dst.exists() and p.exists():
                            try:   # 이번에 만들다 만 복사본은 지움 (다시 해 볼 때 '(2)' 가 쌓이지 않게)
                                dst.unlink()
                            except OSError:
                                pass
                        dst = None
                if dst is None:
                    key = (str(p), stats[p].st_size, stats[p].st_mtime)
                    if key in failed:
                        continue
                    self.db.log("쿨메신저 첨부를 업무 폴더로 옮기지 못함", "warn")
                    dst, cat, how = p, "", FAILED
                if how != FAILED:   # 다시 해 봐서 옮김: 예전 실패 기록은 지움
                    self.db.execute("DELETE FROM attach_files WHERE src = ? AND src_size = ? AND src_mtime = ? AND how = ?",
                                    (str(p), stats[p].st_size, stats[p].st_mtime, FAILED))
                rec = {"item_id": (item or {}).get("id"), "name": dst.name, "src": str(p), "path": str(dst),
                       "src_size": stats[p].st_size, "src_mtime": stats[p].st_mtime,
                       "category": cat, "how": how, "at": datetime.now().strftime("%Y-%m-%d %H:%M")}
                self.db.execute("INSERT INTO attach_files(item_id, name, src, src_size, src_mtime, path, category, how, at) "
                                "VALUES(:item_id, :name, :src, :src_size, :src_mtime, :path, :category, :how, :at)", rec)
                out.append({**rec, "where": where_text(rec, root)})
            if out:
                self.db.log(f"쿨메신저 첨부 {len(out)}개를 업무 폴더로 분류함")
            return out

    # ---- 선생님이 쿨메신저에서 직접 저장한 파일 (1분마다)
    def find_item(self, name):
        """파일 이름이 글에 적힌 가장 최근 쿨메신저 쪽지."""
        base = original_name(name)
        # 파일 이름의 _ · % 가 아무 글자로 읽히지 않게 (예: '안내_1.hwp' 가 '안내A1.hwp' 쪽지에 붙지 않게)
        for it in self.db.query("SELECT id, title, body, ai_summary FROM items WHERE source = 'cool' "
                                "AND (instr(body, ?) > 0 OR instr(body, ?) > 0) ORDER BY id DESC LIMIT 1",
                                (name, base)):
            return dict(it)
        return None

    def scan(self, now=None):
        if not self.config["cool_attach_sort"]:
            if self.db.get_meta(START_META) is not None:   # 끄면 기준 시각을 지워, 다시 켤 때 그 뒤 파일만
                self.db.execute("DELETE FROM meta WHERE key = ?", (START_META,))
            return 0
        if not self.enabled() or not self.download_dir:
            return 0
        folder = self.download_dir()
        if not folder or not Path(folder).is_dir():
            return 0
        now = now or time.time()
        since = self.db.get_meta(START_META)
        if since is None:   # 처음 켰을 때: 그 전에 받아 둔 파일은 건드리지 않음
            self.db.set_meta(START_META, now)
            return 0
        root = Path(self.config["folderdoc_folder"])
        groups = {}
        for p in Path(folder).iterdir():
            try:
                if p.name.lower().startswith(SKIP) or not p.is_file():
                    continue
                if root in p.resolve().parents:
                    continue
                st = p.stat()
            except OSError:
                continue
            if st.st_mtime < since or now - st.st_mtime < SETTLE_SECONDS:
                continue
            it = self.find_item(p.name)
            groups.setdefault(it["id"] if it else None, (it, []))[1].append(p)
        n = 0
        for it, files in groups.values():
            n += len(self.file(files, it))
        return n

    def loop(self):
        while not self.stop_event.wait(SCAN_SECONDS):
            try:
                self.scan()
            except Exception as e:
                self.db.log(f"쿨메신저 첨부 분류 오류: {type(e).__name__}", "warn")

    def start(self):
        self.thread = threading.Thread(target=self.loop, name="cool-attach-sort", daemon=True)
        self.thread.start()

    def stop(self):
        self.stop_event.set()
