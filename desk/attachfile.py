"""쿨메신저 첨부 자동 분류 (0.6.36).

선생님 2026-12-01 "쿨메신저에서 파일 받을 때 자동으로 분류되도록 할 수 있어? 그리고 분류된 파일이 어디있는지도 표시되게".

- 쿨메신저가 받은 파일 저장 폴더(쿨메신저 설정 → 파일 받기)에 새 파일이 생기면, 파일 정리 'AI 분류'와 같은
  폴더 목록(db meta fileorg_ai)으로 들어갈 곳을 정해 **업무 폴더/학년도/분류/** 로 옮김.
  - 업무 데스크가 받은 것(텔레그램 '첨부 n'·그림 자동 받기)은 받자마자, 선생님이 쿨메신저에서 직접 저장한 것은 1분 안에.
  - 먼저 낱말(파일 이름·쪽지 제목·요약), 맞는 것이 없으면 쪽지 하나에 AI 한 번 (파일 이름과 쪽지 제목·요약 한 줄만, 이름 가림).
  - AI 도 모르면 '학년도/받은 파일' 에 둠 (그래도 위치는 보임).
- 이름은 바꾸지 않음 (같은 이름이 있으면 '(2)'). 덮어쓰지 않음. 받은 지 2분 안에 바뀐(아직 받는 중인) 파일은 기다림.
- 옮긴 곳은 attach_files 표에 남겨 수신함 쪽지 화면·텔레그램에 보임. ⚙ 설정 › 📂 업무 폴더의 '자료 정리'(tidy_use)로 끔 (F4).
- 기능을 켠 뒤 생긴 파일만 (예전에 받아 둔 파일은 건드리지 않음).
- F1(2026-12-08 '파일 정리 한 곳'): AI 가 정한 자리는 바로 옮기지 않고 '정리 기다림'(정리 도우미에서 승인, 선생님 정할 것 ④).
  옮기는 동안 정리 도우미와 같은 '옮기는 중' 표시를 켜고, 업무 폴더 안에서 옮기면 색인·태그·첨부 기록 경로가 따라감.
  쿨메신저 받은 파일 폴더가 업무 폴더 안이면 1분마다 살피기는 새 파일 자동 정리(tidy.AutoTidy, desk/tidycool.py)가 맡음.
"""

import os
import re
import shutil
import threading
import time
from datetime import datetime
from pathlib import Path

from . import cloudsync, fileorg
from .config import tidy_on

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
CREATE INDEX IF NOT EXISTS attach_files_src ON attach_files(src);
"""
START_META = "cool_attach_sort_since"   # 이 시각 뒤에 생긴 파일만 (켠 시각)
FAILED = "옮기지 못함"
INBOX_DIR = "받은 파일"                  # 분류를 못 정한 파일
SETTLE_SECONDS = 120                     # 아직 받는 중일 수 있는 파일은 기다림
SCAN_SECONDS = 60
SKIP = ("~$", ".", "desktop.ini", "thumbs.db")
EDU_DIR = "에듀파인 받은 공문"            # 업무 폴더 안, 에듀파인 [PC 저장] 때 고르는 폴더
EDU_KEY_END = re.compile(r"[\[(]([^\[\]()]*?-\d+)\s*\((?:본문|붙임\s*\d*|첨부\s*\d*)\)[\])]\s*$")
GONGMUN = "공문모음"   # 선생님 12-10 카드 '공문모음/제목 폴더로 자동 정리': PC 저장한 공문 → '<학년도> 공문모음/<제목>/'
EDU_IGNORE = (".ozd",)                   # OZ 서식 첨부: 선생님 "ozd는 필요 없어"(2026-12-04) → 옮기지 않고 그 자리에 둠
EDU_SETTLE_SECONDS = 30                  # 저장이 끝났다고 볼 때까지
EDU_KEY = re.compile(r"^\(([^()]*?)\s*\((?:본문|붙임\s*\d*|첨부\s*\d*)\)")   # '(한결고등학교-13551 (본문) 기관) 제목', PC 저장은 '(한결고등학교-15315 (첨부)) 이름'
DATE_SUFFIX = re.compile(r"_\d{4}-\d{2}-\d{2}(?:_\d+)?$")   # 0.6.27 같은 이름이면 붙인 날짜
PENDING = "정리 기다림"                   # F1: AI 가 정한 자리는 선생님이 [옮기기]를 눌러야 옮김
HOLD_WAIT = 10                           # 다른 정리가 옮기는 중이면 이만큼(초) 기다려 봄


def edufine_key(name):
    """에듀파인 파일 이름의 '학교-번호' (같은 공문의 본문·붙임을 묶음). 모양이 다르면 None.
    PC 저장 '저장형식' 세 가지 모두: '(번호 (본문)) 제목' · '제목 [번호 (본문)]' · '제목 (번호 (본문))'."""
    m = EDU_KEY.match(name) or EDU_KEY_END.search(Path(name).stem)
    return m.group(1).strip() if m else None


def gongmun_dir(title, when=None):
    """'[안내] 2026학년도 고교학점제 운영 결과 보고서 제출' → '2026 공문모음/고교학점제 운영 결과 보고서 제출'.
    학년도는 받은 날 기준(3월 전은 지난해). 머리 [안내]·(수정) 같은 묶음, 앞 'nnnn학년도', 윈도우에서 못 쓰는 글자는 뺌."""
    d = when or datetime.now()
    year = d.year if d.month >= 3 else d.year - 1
    t = re.sub(r"^\s*(?:[\[(〔【<][^\])〕】>]{0,12}[\])〕】>]\s*)+", "", title or "")
    t = re.sub(r"^\s*20\d\d\s*(?:학년도|년도|년)?\s*", "", t)
    t = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', " ", t)
    t = re.sub(r"\s+", " ", t).strip(" .")[:60].strip(" .") or "제목 없는 공문"
    return f"{year} {GONGMUN}/{t}"


def ensure_schema(db):
    with db.lock, db.conn:
        db.conn.executescript(SCHEMA)


def original_name(name):
    """'안내_2026-11-29.hwp' → '안내.hwp' (쪽지 글의 첨부 이름과 맞춰 보기)."""
    p = Path(name)
    return DATE_SUFFIX.sub("", p.stem) + p.suffix


def find_item(db, name):
    """파일 이름이 글에 적힌 가장 최근 쿨메신저 쪽지 (새 파일 자동 정리도 같이 씀)."""
    base = original_name(name)
    # 파일 이름의 _ · % 가 아무 글자로 읽히지 않게 (예: '안내_1.hwp' 가 '안내A1.hwp' 쪽지에 붙지 않게)
    for it in db.query("SELECT id, title, body, ai_summary FROM items WHERE source = 'cool' "
                       "AND (instr(body, ?) > 0 OR instr(body, ?) > 0) ORDER BY id DESC LIMIT 1",
                       (name, base)):
        return dict(it)
    return None


def _rel_in(real_root, p):
    """p 가 업무 폴더(실제 경로) 안이면 '/' 로 쓴 상대 경로, 밖이면 None."""
    try:
        return Path(p).resolve().relative_to(real_root).as_posix()
    except (ValueError, OSError):
        return None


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
        self.notify = None                      # (stats, reason) → 새 공문 알림 (수집 Collector 와 같은 길, server.py 가 이음)
        self.lock = threading.Lock()
        self.stop_event = threading.Event()
        self.thread = None
        ensure_schema(db)

    def enabled(self):
        # 다른 PC 가 쓰는 중(드라이브 읽기 전용)이면 기록이 버려지므로 옮기지 않음 (수집·금요일 정리와 같음)
        return tidy_on(self.config) and not cloudsync.paused()

    # ---- 들어갈 곳 정하기
    def _target(self, files, it):
        """files [Path] → ({Path: (들어갈 폴더 상대 경로, 어떻게)}, Decider). 모르는 파일은 빠짐 ('받은 파일').
        F2 '정하는 법 하나' (12-08): 새 파일 자동 정리·정리 도우미와 같은 Decider — 선생님이 전에 둔 실제 폴더 →
        같은 쪽지·공문 → 폴더 이름·낱말 → 남은 것은 쪽지 하나에 AI 한 번."""
        from .tidydecide import Decider
        dec = Decider(self.db, self.config, self.org, Path(self.config["folderdoc_folder"]), download_dir=self.download_dir)
        ask = None
        if self.ask_factory and self.config["ai_enabled"]:
            try:
                ask = self.ask_factory()
            except Exception as e:   # AI 가 꺼져 있음: 정한 것만, 나머지는 받은 파일 폴더로
                self.db.log(f"쿨메신저 첨부 AI 분류 건너뜀: {type(e).__name__}", "warn")
        from .tidysim import file_head   # F2 유사도: 읽을 수 있으면 첨부 앞부분 글도 견줌
        got = dec.place([p.name for p in files], item=it, ask=ask, texts=[file_head(p) for p in files])
        return {p: got[i] for i, p in enumerate(files) if i in got}, dec

    def file(self, files, item=None, label="쿨메신저 첨부", on=None, fixed=None):
        """받은 파일들을 업무 폴더로 옮기고 [{name, path, category, how, where}] (옮기지 못한 파일은 path 그대로).
        label 은 기록 문구, on 은 켜짐 여부(None 이면 쿨메신저 첨부 설정). fixed 는 정해진 자리(묻지 않고 폴더도 만듦)."""
        if not (self.enabled() if on is None else on) or not files:
            return []
        root = Path(self.config["folderdoc_folder"])
        if not root.is_dir():
            return []
        with self.lock:
            # 이미 다룬 파일 (같은 자리·크기·시각): 옮기지 못한 파일을 1분마다 다시 기록하지 않게.
            # 옮긴 뒤 같은 이름으로 새로 받은 파일은 크기·시각이 달라 다시 다룸
            # 옮기지 못한 파일은 다음에 다시 해 봄 (기록은 한 줄만, 실패 알림도 처음 한 번만)
            done, failed = self._seen(str(Path(f)) for f in files)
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
            if fixed:
                from .tidydecide import Decider
                dec = Decider(self.db, self.config, self.org, root, download_dir=self.download_dir)
                target = {p: (fixed, GONGMUN) for p in files}
            else:
                target, dec = self._target(files, item)   # AI 는 '옮기는 중' 표시 전에 (오래 붙잡지 않게)
            if not self._hold():
                self.db.log(f"{label}: 다른 정리가 파일을 옮기는 중이라 다음에 분류함")
                return []
            try:
                return self._file(root, files, stats, failed, target, dec, item, label)
            finally:
                with self.org.lock:
                    self.org.running = False

    def _seen(self, paths):
        """이 파일들(받은 곳 경로)의 기록만 읽음 (1분마다 표 전체를 읽지 않게)."""
        paths, rows = list(dict.fromkeys(paths)), []
        for i in range(0, len(paths), 500):
            part = paths[i:i + 500]
            rows += self.db.query("SELECT src, src_size, src_mtime, how FROM attach_files WHERE src IN "
                                  f"({','.join('?' * len(part))})", part)
        done = {(r["src"], r["src_size"], r["src_mtime"]) for r in rows if r["how"] != FAILED}
        failed = {(r["src"], r["src_size"], r["src_mtime"]) for r in rows if r["how"] == FAILED}
        return done, failed

    def _hold(self, wait=None):
        """F1: 정리 도우미 [옮기기]·되돌리기·새 파일 자동 정리와 같은 '옮기는 중' 표시 (같은 때 옮기지 않게).
        잠깐 기다려도 다른 정리가 끝나지 않으면 False (받은 파일은 그 자리에 남고 다음에 다시)."""
        end = time.time() + (HOLD_WAIT if wait is None else wait)
        while True:
            with self.org.lock:
                if not self.org.running:
                    self.org.running = True
                    return True
            if time.time() >= end or self.stop_event.is_set():
                return False
            time.sleep(0.5)

    def _file(self, root, files, stats, failed, target, dec, item, label):
        from .tidydecide import ask_new_dir, needs_ask
        real = root.resolve()
        inbox = dec.target(INBOX_DIR, time.time())
        out, follow = [], []
        for p in files:
            if cloudsync.paused():   # AI 에 묻는 사이 다른 PC 가 쓰기 시작함: 남은 파일은 다음에
                break
            sub, how = target.get(p, (inbox, "받은 파일"))
            how = how if how == GONGMUN else ask_new_dir(root, sub, how, inbox)   # F-c 선생님 12-09 '있는 폴더로만': 없는 폴더면 만들지 않고 물음
            inside = _rel_in(real, p)
            wait_for = None
            if needs_ask(how):   # F1 정할 것 ④: AI·유사도만으로 정한 자리는 선생님이 승인해야
                wait_for, sub = sub, inbox
                if inside is not None:   # 이미 업무 폴더 안(쿨메신저 받은 파일 폴더·에듀파인 받은 공문): 제자리에서 기다림
                    out.append(self._wait_here(root, real, p, stats[p], wait_for, item, how))
                    continue
            cat = "" if sub == inbox else (dec.category_of(sub) or sub)   # 기록·알림에 보일 분류 (선생님 폴더면 그 경로)
            dst_dir = root / sub
            dst = None
            try:
                dst_dir.mkdir(parents=True, exist_ok=True)
                dst = fileorg._free_name(dst_dir / p.name, set())
                shutil.move(str(p), str(dst))       # 다른 드라이브(구글 드라이브 등)면 복사 뒤 원본 지움
            except (OSError, fileorg.OrgError) as e:
                if dst is not None and _copied(p, dst, stats[p].st_size):
                    # 복사는 됐는데 원본을 못 지움 (쿨메신저가 잡고 있는 등): 복사본을 쓰고 다시 옮기지 않음
                    self.db.log(f"{label}를 업무 폴더에 복사함 (받은 곳의 원본은 남음)", "warn")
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
                self.db.log(f"{label}를 업무 폴더로 옮기지 못함", "warn")
                dst, cat, how, wait_for = p, "", FAILED, None
            if how != FAILED:   # 다시 해 봐서 옮김: 예전 실패 기록은 지움
                self.db.execute("DELETE FROM attach_files WHERE src = ? AND src_size = ? AND src_mtime = ? AND how = ?",
                                (str(p), stats[p].st_size, stats[p].st_mtime, FAILED))
                if inside is not None and not p.exists():   # 업무 폴더 안에서 옮김: 색인·태그·기록이 따라가게 (다시 읽지 않음)
                    new = _rel_in(real, dst)
                    if new:
                        follow.append((inside, new))
            if wait_for:   # 밖에서 받은 파일: '받은 파일' 에 두고 AI·유사도로 고른 자리는 승인 대기
                self._add_pending(real, dst, wait_for, how)
                how = PENDING
            rec = {"item_id": (item or {}).get("id"), "name": dst.name, "src": str(p), "path": str(dst),
                   "src_size": stats[p].st_size, "src_mtime": stats[p].st_mtime,
                   "category": cat, "how": how, "at": datetime.now().strftime("%Y-%m-%d %H:%M")}
            self._insert(rec)
            out.append({**rec, "where": where_text(rec, root), "wait_for": wait_for})
        if follow:
            self.org._moved(root, follow)
        if out:
            self.db.log(f"{label} {len(out)}개를 업무 폴더로 분류함")
        return out

    def _insert(self, rec):
        self.db.execute("INSERT INTO attach_files(item_id, name, src, src_size, src_mtime, path, category, how, at) "
                        "VALUES(:item_id, :name, :src, :src_size, :src_mtime, :path, :category, :how, :at)", rec)

    def _add_pending(self, real, path, tgt, how="AI"):
        """정리 도우미의 'AI 가 고른 자리' 승인 목록(auto_tidy pending)에 넣음. [옮기기]를 누르면 그때 옮김."""
        from . import tidy
        src = _rel_in(real, path)
        if not src:
            return None
        tidy.ensure_schema(self.db)
        if self.db.one("SELECT 1 FROM auto_tidy WHERE root = ? AND src = ? AND state = 'pending'", (str(real), src)):
            return None
        st = Path(path).stat()
        dst = tidy._free(real, f"{tgt}/{Path(path).name}", set())
        self.db.execute("INSERT INTO auto_tidy(root, src, dst, size, mtime, how, state, at) VALUES(?,?,?,?,?,?,?,?)",
                        (str(real), src, dst, st.st_size, st.st_mtime, how, "pending",
                         datetime.now().strftime("%Y-%m-%d %H:%M")))
        return dst

    def _wait_here(self, root, real, p, st, tgt, item, how="AI"):
        self._add_pending(real, p, tgt, how)
        rec = {"item_id": (item or {}).get("id"), "name": p.name, "src": str(p), "path": str(p),
               "src_size": st.st_size, "src_mtime": st.st_mtime, "category": "", "how": PENDING,
               "at": datetime.now().strftime("%Y-%m-%d %H:%M")}
        self._insert(rec)
        return {**rec, "where": where_text(rec, root), "wait_for": tgt}

    # ---- 선생님이 쿨메신저에서 직접 저장한 파일 (1분마다)
    def find_item(self, name):
        """파일 이름이 글에 적힌 가장 최근 쿨메신저 쪽지."""
        return find_item(self.db, name)

    def scan(self, now=None):
        if not tidy_on(self.config):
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
        try:   # 실제 경로끼리 견줌 (윈도우 짧은 이름 'RUNNER~1'·드라이브 글자 모양이 달라도 같은 폴더로)
            root = Path(self.config["folderdoc_folder"]).resolve()
        except OSError:
            return 0
        groups, cand = {}, []
        for p in Path(folder).iterdir():
            try:
                if p.name.lower().startswith(SKIP) or not p.is_file():
                    continue
                if root in p.resolve().parents:   # 업무 폴더 안이면 새 파일 자동 정리가 맡음 (F1, desk/tidycool.py)
                    continue
                st = p.stat()
            except OSError:
                continue
            if st.st_mtime < since or now - st.st_mtime < SETTLE_SECONDS:
                continue
            cand.append((p, st))
        done, _ = self._seen(str(p) for p, _ in cand)
        for p, st in cand:
            if (str(p), st.st_size, st.st_mtime) in done:   # 이미 다룬 파일은 쪽지를 찾지 않음 (쪽지 찾기가 무거움)
                continue
            it = self.find_item(p.name)
            groups.setdefault(it["id"] if it else None, (it, []))[1].append(p)
        n = 0
        for it, files in groups.values():
            n += len(self.file(files, it))
        return n

    # ---- 에듀파인 [PC 저장] 으로 받은 공문 (0.6.114, 선생님 2026-12-04 "저장 경로는 업무데스크에서 사용하는 폴더에서 자동 분류되도록")
    def edufine_dir(self):
        root = self.config["folderdoc_folder"]
        return Path(root) / EDU_DIR if root else None

    def edufine_on(self):
        return tidy_on(self.config) and not cloudsync.paused()

    def scan_edufine(self, now=None):
        """업무 폴더/에듀파인 받은 공문/ 에 PC 저장한 파일 → 본문은 수신함 공문으로, 본문·붙임은 학년도/분류 폴더로.
        같은 공문의 파일은 이름 앞 '(학교-번호 (본문|붙임n|첨부) 기관)' 의 '학교-번호' 로 묶음."""
        if not self.edufine_on():
            return 0
        folder = self.edufine_dir()
        try:
            folder.mkdir(parents=True, exist_ok=True)   # 선생님이 PC 저장에서 고를 수 있게 미리 만들어 둠
        except OSError:
            return 0
        now = now or time.time()
        groups, young, found = {}, set(), []
        for dirpath, dirs, names in os.walk(folder):
            dirs[:] = [d for d in dirs if not d.startswith(".")]
            for name in names:
                p = Path(dirpath) / name
                if name.lower().startswith(SKIP) or p.suffix.lower() in EDU_IGNORE:
                    continue
                try:
                    found.append((p, p.stat()))
                except OSError:
                    continue
        done, _ = self._seen(str(p) for p, _ in found)   # F1: 정리 기다림으로 제자리에 남은 파일은 다시 읽지 않음
        for p, st in found:
            if (str(p), st.st_size, st.st_mtime) not in done:
                key = edufine_key(p.name) or f"파일:{p}"
                if now - st.st_mtime < EDU_SETTLE_SECONDS:
                    young.add(key)   # 아직 받는 중: 같은 공문의 다른 파일도 기다림
                groups.setdefault(key, []).append(p)
        n, fresh = 0, []
        for key, files in groups.items():
            if key in young:
                continue
            item = self._edufine_item(files)
            if item and item.get("new"):
                fresh.append(item["new"])
            fixed = gongmun_dir(item["title"], item.get("when")) if item and item.get("title") else None
            n += len(self.file(files, item, label="에듀파인 공문 파일", on=True, fixed=fixed))
            if item and item.get("body_file"):
                moved = self.db.one("SELECT path FROM attach_files WHERE src = ? ORDER BY id DESC LIMIT 1",
                                    (str(item["body_file"]),))
                if moved:
                    self.db.execute("UPDATE items SET file_path = ? WHERE id = ? AND (file_path IS NULL OR file_path = ?)",
                                    (moved["path"], item["id"], str(item["body_file"])))
        if fresh and self.notify:
            stats = {"items": len(fresh), "new_ids": [r["id"] for r in fresh], "deadlines": sum(r["deadlines"] for r in fresh)}
            try:
                self.notify(stats, "watch")
            except Exception as e:   # 알림 실패가 정리를 막지 않게
                self.db.log(f"알림 실패: {e}", "warn")
        # 비어 버린 하위 폴더는 지움 (PC 저장이 공문마다 폴더를 만들 때)
        for dirpath, dirs, names in os.walk(folder, topdown=False):
            if Path(dirpath) != folder and not dirs and not names:
                try:
                    os.rmdir(dirpath)
                except OSError:
                    pass
        return n

    def _edufine_item(self, files):
        """묶음의 본문 파일을 읽어 수신함 공문으로 (이미 있으면 그 항목). 본문이 없으면 None."""
        from . import docs
        from .collect import add_text_item, edufine_title, content_hash
        body = [p for p in files if "(본문)" in p.name and p.suffix.lower() in docs.SUPPORTED]
        if not body:
            body = [p for p in files if not edufine_key(p.name) and p.suffix.lower() in docs.SUPPORTED][:1]
        if not body:
            return None
        p = body[0]
        try:
            text = docs.read_document(str(p))
        except Exception as e:   # 읽지 못한 본문: 파일은 그래도 옮김
            self.db.log(f"에듀파인 공문 본문을 읽지 못함: {type(e).__name__}", "warn")
            return None
        if not (text or "").strip():
            return None
        received = datetime.fromtimestamp(p.stat().st_mtime).strftime("%Y-%m-%d %H:%M:%S")
        res = add_text_item(self.db, "edufine", text, title=edufine_title(text, p.stem), received_at=received,
                            file_path=str(p))
        row = self.db.one("SELECT id, title, ai_summary FROM items WHERE id = ?", (res["id"],)) if res else \
            self.db.one("SELECT id, title, ai_summary FROM items WHERE content_hash = ?", (content_hash(text.strip()),))
        return {**dict(row), "new": res, "body_file": p, "when": datetime.fromtimestamp(p.stat().st_mtime)} if row else None

    def rescue_hidden(self):
        """쿨메신저 첨부를 받다 임시 이름으로 남아 숨은 예전 파일을 다시 보이게 (앱을 켤 때 한 번, 자료 정리를 꺼 두어도)."""
        try:
            from . import coolfetch
            folder = self.download_dir() if self.download_dir else None
            n = coolfetch.rescue_idle(folder) if folder and Path(folder).is_dir() else 0
            if n:
                self.db.log(f"쿨메신저 받은 파일 폴더에 임시 이름으로 숨어 있던 예전 파일 {n}개를 다시 보이게 했습니다")
        except Exception as e:
            self.db.log(f"쿨메신저 받은 파일 폴더 살피기 오류: {type(e).__name__}", "warn")

    def loop(self):
        self.rescue_hidden()
        while not self.stop_event.wait(SCAN_SECONDS):
            try:
                self.scan()
            except Exception as e:
                self.db.log(f"쿨메신저 첨부 분류 오류: {type(e).__name__}", "warn")
            try:
                self.scan_edufine()
            except Exception as e:
                self.db.log(f"에듀파인 공문 분류 오류: {type(e).__name__}", "warn")

    def start(self):
        self.thread = threading.Thread(target=self.loop, name="cool-attach-sort", daemon=True)
        self.thread.start()

    def stop(self):
        self.stop_event.set()
