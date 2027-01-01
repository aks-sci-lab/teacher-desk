"""새 파일 자동 정리 AutoTidy (감시·옮기기·승인 기다림) (F2 준비로 tidy.py 에서 나눔)."""

import os
import threading
import time
from datetime import datetime
from pathlib import Path

from . import cloudsync, fileopened, fileorg, recentlinks, tidycool
from .config import tidy_on
from .tidybase import (
    AUTO_BATCH, AUTO_KEEP_DAYS, AUTO_META_DIRS, AUTO_META_SINCE, AUTO_SCAN, AUTO_SETTLE, INBOX_DIR, OPEN_KEEP, TidyError,
    _dir, _free, _name, _root, _summary_cache, ensure_schema, listing,
)
from .tidydecide import NEW_DIR, Decider, ask_new_dir, needs_ask
from .tidyops import TidyFileOps

RETRY_WAITS = (120, 300, 600, 1800)   # 못 옮긴 파일을 다시 해 보기까지 2·5·10분, 그 뒤로는 30분마다


class AutoTidy(TidyFileOps):
    """업무 폴더 맨 위(+ 고른 하위 폴더)에 새로 생긴 파일을 1분 안에 학년도/분류 폴더로 (설정 '자료 정리' tidy_use).
    '새 파일' = 켤 때(·하위 폴더를 고를 때) 적어 둔 목록에 없던 파일 (고친 시각으로 판단하지 않음: 예전 파일을 고쳐도 옮기지 않고,
    예전 시각 그대로 복사해 온 파일도 새 파일로 봄). 고친 지 2분 안 된 파일은 다 받을 때까지 기다림.
    한 번에 20개·AI 는 한 번만. 기록은 auto_tidy 표 (업무 폴더별, 한 파일씩 되돌리기)."""

    def __init__(self, db, config, org, ask_factory=None, download_dir=None):
        self.db, self.config, self.org, self.ask_factory = db, config, org, ask_factory
        self.download_dir = download_dir   # F1: () → 쿨메신저 받은 파일 폴더 (업무 폴더 안이면 그 폴더도 감시)
        self.lock = threading.Lock()
        self.stop_event = threading.Event()
        self.thread = None
        self.opened = set()   # 열려 있어 못 옮긴 (업무 폴더, 파일) — 닫으신 뒤 옮겼는지 기록용, 앱을 끄면 잊음
        self.retry = {}   # {(업무 폴더, 파일, 크기, 고친 시각): (못 옮긴 횟수, 다시 해 볼 시각)} — 앱을 끄면 잊음
        ensure_schema(db)
        try:   # 0.6.43 처음 시험판에는 root 칸이 없었음
            cols = {r["name"] for r in db.query("PRAGMA table_info(auto_tidy)")}
            if "root" not in cols:
                db.execute("ALTER TABLE auto_tidy ADD COLUMN root TEXT NOT NULL DEFAULT ''")
        except Exception:
            pass

    # ---- 감시할 폴더
    def dirs(self):
        v = self.db.get_meta(AUTO_META_DIRS) or []
        return [d for d in v if isinstance(d, str)][:20]

    def _safe_sub(self, root, d):
        """업무 폴더 안의 실제 하위 폴더면 '/' 로 쓴 상대 경로, 아니면 None (..·연결 폴더로 밖을 가리키면 거절)."""
        d = str(d).replace("\\", "/").strip().strip("/")
        if not d or any(x in ("..", ".") for x in d.split("/")) or ":" in d:
            return None
        base = Path(root).resolve()
        try:
            real = (base / d).resolve()
            real.relative_to(base)
        except (ValueError, OSError):
            return None
        if real == base or not real.is_dir() or (base / d).is_symlink():
            return None
        if fileorg.old_place(real.relative_to(base).parts):   # F1: 오래된 문서 폴더는 감시하지 않음
            return None
        return real.relative_to(base).as_posix()

    def set_dirs(self, dirs):
        root = _root(self.org)
        clean = sorted({x for x in (self._safe_sub(root, d) for d in (dirs or [])) if x})[:20]
        with self.lock:   # 검사와 같은 잠금: 목록에 넣는 것과 '이미 있던 파일' 적기를 한 번에
            added = [d for d in clean if d not in self.dirs()]
            if self._top_on() and self.db.get_meta(AUTO_META_SINCE) is not None:
                self._baseline(root, added)   # 새로 고른 폴더에 이미 있던 파일은 건드리지 않음
            self.db.set_meta(AUTO_META_DIRS, clean)

    def _top_on(self):
        return tidy_on(self.config)   # F4: ⚙ 설정 › 📂 업무 폴더의 '자료 정리' 하나로 (예전 fileorg_auto)

    def cool_sub(self, root):
        """F1: 업무 폴더 안의 쿨메신저 받은 파일 폴더 (첨부 자동 분류가 켜져 있을 때만)."""
        return tidycool.cool_sub(self.config, self.download_dir, root)

    def _watch(self, root):
        out = []
        if self._top_on():
            out.append("")
            for d in self.dirs():
                safe = self._safe_sub(root, d)
                if safe:
                    out.append(safe)
        cool = self.cool_sub(root)
        if cool and cool not in out:
            out.append(cool)
        return out

    # ---- 켜기·끄기 (앱 시작·정리 도우미·설정 화면에서 바로 부름)
    def _baseline(self, root, subs):
        at = datetime.now().strftime("%Y-%m-%d %H:%M")
        known = self._known(root)
        for sub in subs:
            for rel, size, mtime in listing(root, sub, recursive=False):
                if rel not in known:
                    self._record(root, rel, rel, size, mtime, "", "base", at)

    def _clear(self):
        """끄면 기준을 지워, 다시 켤 때 그때 있던 파일을 새로 적음."""
        if self.db.get_meta(AUTO_META_SINCE) is not None or self.db.get_meta(tidycool.COOL_META) is not None:
            self.db.execute("DELETE FROM meta WHERE key IN (?, ?)", (AUTO_META_SINCE, tidycool.COOL_META))
            self.db.execute("DELETE FROM auto_tidy WHERE state = 'base'")

    def sync(self):
        """설정에 맞춰 기준 목록을 만들거나 지움. 켜져 있고 목록이 없으면 지금 있는 파일을 적어 둠.
        F1: 맨 위(+고른 하위 폴더)와 업무 폴더 안의 쿨메신저 받은 파일 폴더. 둘의 기준 목록은 따로 시작함
        (F4 부터 켜고 끄는 것은 '자료 정리' 하나지만, 쿨메신저 폴더 위치가 바뀌면 그 폴더만 새로 적음)."""
        with self.lock:
            cool_on = tidycool.wanted(self.config, self.download_dir)
            if not self.config["folderdoc_folder"] or not (self._top_on() or cool_on):
                self._clear()
                return False
            try:
                root = _root(self.org)
            except fileorg.OrgError:
                return False
            top, cool = self._top_on(), self.cool_sub(root)
            if not top and not cool:
                self._clear()
                return False
            mark = self.db.get_meta(AUTO_META_SINCE)
            if not isinstance(mark, dict) or mark.get("root") != str(root):
                self.db.execute("DELETE FROM auto_tidy WHERE state = 'base'")
                self._baseline(root, self._watch(root))
                self.db.set_meta(AUTO_META_SINCE, {"root": str(root), "at": time.time(), "top": top})
                self._cool_mark(root, cool)
                return True
            if top != mark.get("top", True):   # 맨 위 감시를 (다시) 켬: 그때 있던 파일은 건드리지 않음
                if top:
                    self._baseline(root, [""] + [d for d in (self._safe_sub(root, x) for x in self.dirs()) if d])
                self.db.set_meta(AUTO_META_SINCE, {**mark, "top": top})
            got = self.db.get_meta(tidycool.COOL_META)
            if cool and (not isinstance(got, dict) or got.get("root") != str(root) or got.get("sub") != cool):
                self._baseline(root, [cool])   # 쿨메신저 폴더를 처음 감시: 이미 받아 둔 파일은 그대로
                self._cool_mark(root, cool)
            elif not cool and got is not None:
                self._cool_mark(root, None)
            return True

    def _cool_mark(self, root, cool):
        if cool:
            self.db.set_meta(tidycool.COOL_META, {"root": str(root), "sub": cool, "at": time.time()})
        else:
            self.db.execute("DELETE FROM meta WHERE key = ?", (tidycool.COOL_META,))

    ASK_META = "auto_tidy_ask"

    def ask_first(self):
        """0.6.94 켜 두면 낱말·출처로 정한 이동도 바로 옮기지 않고 선생님이 그대로 둘지 옮길지 고르게 함."""
        return bool(self.db.get_meta(self.ASK_META, False))

    def set_ask_first(self, on):
        self.db.set_meta(self.ASK_META, bool(on))

    def enabled(self):
        on = self._top_on() or tidycool.wanted(self.config, self.download_dir)
        return bool(on and self.config["folderdoc_folder"]) and not cloudsync.paused()

    def _known(self, root):
        """이미 다룬 파일 (켤 때 있던 것·그대로 둔 것·되돌린 것). 옮긴 파일의 원래 자리는 비었으니 새 파일이 오면 다시 봄."""
        rows = self.db.query("SELECT dst FROM auto_tidy WHERE root = ? AND state IN ('base', 'kept')", (str(root),))
        out = {r["dst"] for r in rows}
        # 0.6.93 승인을 기다리는 파일은 아직 제자리라 다시 묻지 않게 원래 자리를 적음
        out |= {r["src"] for r in self.db.query("SELECT src FROM auto_tidy WHERE root = ? AND state = 'pending'", (str(root),))}
        return out

    def candidates(self, root, now):
        known = self._known(root)
        cool = self.cool_sub(root)
        done = tidycool.handled(self.db) if cool else set()
        using = fileopened.opened_since(self.db, now - OPEN_KEEP)
        out, still = [], {}
        for sub in self._watch(root):
            for rel, size, mtime in listing(root, sub, recursive=False):
                if rel in known or rel in using or now - mtime < AUTO_SETTLE:
                    continue
                if sub == cool and (_name(rel), size, mtime) in done:   # 텔레그램 '첨부 n' 등으로 이미 다룬 첨부
                    continue
                wait = self.retry.get((str(root), rel, size, mtime))
                if wait:
                    still[(str(root), rel, size, mtime)] = wait
                    if now < wait[1]:   # 못 옮겼던 파일: 기다리는 동안은 한 묶음(20개) 자리도 AI 도 쓰지 않음
                        continue
                out.append((rel, size, mtime))
        # 없어졌거나 고친(크기·시각이 달라진) 파일의 기다림은 잊음 — 고치면 처음부터 다시 봄
        self.retry = {**{k: v for k, v in self.retry.items() if k[0] != str(root)}, **still}
        return out[:AUTO_BATCH]

    def _later(self, root, rel, size, mtime, now):
        """못 옮긴 파일은 1분마다 되풀이하지 않고 2·5·10·30분으로 늘려 가며 다시 해 봄 (열려 있는 파일·쓸 수 없는 자리)."""
        key = (str(root), rel, size, mtime)
        n = self.retry.get(key, (0, 0))[0] + 1
        self.retry[key] = (n, now + RETRY_WAITS[min(n, len(RETRY_WAITS)) - 1])

    def scan(self, now=None):
        """옮긴 파일 수. 꺼져 있거나 다른 정리·색인 중이면 0."""
        if not self.sync() or not self.enabled():
            return 0
        now = now or time.time()
        if self.org.running or self.org.ai_job["running"] or (self.org.busy and self.org.busy()):
            return 0
        try:
            root = _root(self.org)
        except fileorg.OrgError:
            return 0
        with self.lock:
            todo = self.candidates(root, now)
            if not todo:
                return 0
            dec = Decider(self.db, self.config, self.org, root, download_dir=self.download_dir)
            cool = self.cool_sub(root)
            links = tidycool.link_items(self.db, dec, [rel for rel, _, _ in todo if tidycool.under(rel, cool)])
            ask = None
            if self.ask_factory and self.config["ai_enabled"]:
                try:
                    ask = self.ask_factory()
                except Exception:
                    ask = None
            got = dec.decide([rel for rel, _, _ in todo], ask=ask, max_calls=1, now=now)
            # 옮기는 동안은 파일 정리와 같은 '옮기는 중' 표시: 정리 도우미·금요일 정리의 [옮기기]·되돌리기와 동시에 돌지 않게
            try:   # AI 를 기다리는 사이 업무 폴더를 바꿨으면 이번 것은 버림
                if _root(self.org) != root:
                    return 0
            except fileorg.OrgError:
                return 0
            if not self._hold():
                return 0
            try:
                return self._move_all(root, dec, todo, got, now, cool, links)
            finally:
                self._release()

    def _hold(self):
        """파일 정리와 같은 '옮기는 중' 표시를 켬 (다른 정리·색인·문서 만들기 중이면 False)."""
        with self.org.lock:
            if self.org.running or self.org.ai_job["running"] or (self.org.busy and self.org.busy()):
                return False
            self.org.running = True
            return True

    def _release(self):
        with self.org.lock:
            self.org.running = False

    def _move_all(self, root, dec, todo, got, now, cool=None, links=None):
        moved, taken, closed = [], set(), 0
        links = links or {}
        ask = self.ask_first()
        at = datetime.now().strftime("%Y-%m-%d %H:%M")
        using = fileopened.opened_since(self.db, now - OPEN_KEEP)
        inbox = dec.target(INBOX_DIR, now)   # 앱이 받는 자리 '학년도/받은 파일' 은 없으면 만들어도 됨 (분류 폴더가 아님)
        for rel, size, mtime in todo:
            if not self.enabled():                  # AI 를 기다리는 사이 다른 PC 가 쓰기 시작했거나 껐음: 남은 것은 다음에
                break
            try:                                    # AI 를 기다리는 사이 다시 저장·바뀐 파일은 다음 1분에
                st = (root / rel).stat()
            except OSError:
                continue
            if rel in using or st.st_size != size or st.st_mtime != mtime or time.time() - st.st_mtime < AUTO_SETTLE:
                continue
            tgt, how = got.get(rel, (None, "모름"))
            if not tgt and "/" not in rel:          # 맨 위 파일은 모르면 '받은 파일' 로
                tgt = inbox
            if not tgt or tgt == _dir(rel):         # 고른 하위 폴더에서 모르는 파일·이미 제자리는 그대로
                self._record(root, rel, rel, size, mtime, how, "kept", at)
                continue
            how = ask_new_dir(root, tgt, how, inbox)   # F-c: 없는 폴더면 만들지 않고 '새 폴더 만들까요?' 로 물음
            dst = _free(root, f"{tgt}/{_name(rel)}", taken)
            real = root.resolve()
            if not fileorg._inside(real, root / rel) or not fileorg._inside(real, root / dst):
                self._later(root, rel, size, mtime, now)
                continue                            # 바로가기(링크) 폴더로 업무 폴더 밖에 닿는 곳은 건드리지 않음
            from_cool = tidycool.under(rel, cool)
            if needs_ask(how) or ask:               # 0.6.93 AI·F2 유사도만으로 정한 위치는 선생님이 승인해야 옮김 (0.6.94 '먼저 물어보기' 를 켜면 모두)
                self._record(root, rel, dst, size, mtime, how, "pending", at)
                if from_cool:
                    tidycool.record(self.db, root, rel, dst, size, mtime, links.get(rel), how, "pending")
                continue
            try:
                (root / dst).parent.mkdir(parents=True, exist_ok=True)
                os.rename(root / rel, root / dst)
            except FileNotFoundError:
                continue
            except PermissionError:                 # 열려 있는 파일: 조금 뒤에 다시 (_later)
                self._later(root, rel, size, mtime, now)
                self.opened.add((str(root), rel))
                continue
            except OSError:
                # 기록만 남기고 조금 뒤에 다시 해 봄 (같은 파일 같은 상태면 한 번만 기록)
                self._later(root, rel, size, mtime, now)
                if not self.db.one("SELECT 1 FROM auto_tidy WHERE root = ? AND src = ? AND size = ? AND mtime = ? "
                                   "AND state = 'failed'", (str(root), rel, size, mtime)):
                    self._record(root, rel, rel, size, mtime, how, "failed", at)
                continue
            self._record(root, rel, dst, size, mtime, how, "moved", at)
            if from_cool:   # 쪽지 화면·텔레그램에 '어디로 갔는지' (옮긴 뒤 자리로 적음)
                tidycool.record(self.db, root, rel, dst, size, mtime, links.get(rel), how, "moved",
                                category=dec.category_of(_dir(dst)) or _dir(dst))
            moved.append((rel, dst))
            if (str(root), rel) in self.opened:
                self.opened.discard((str(root), rel))
                closed += 1
        if closed:
            self.db.log(f"열려 있던 새 파일 {closed}개를 닫으신 뒤 옮김")
        if moved:
            self.org._moved(root, moved)
            self.db.log(f"새 파일 자동 정리: {len(moved)}개 옮김")
            _summary_cache.clear()
        self._trim()
        return len(moved)

    def _record(self, root, src, dst, size, mtime, how, state, at):
        return self.db.execute("INSERT INTO auto_tidy(root, src, dst, size, mtime, how, state, at) VALUES(?,?,?,?,?,?,?,?)",
                               (str(root), src, dst, size, mtime, how, state, at))

    # ---- 0.6.93 AI 가 정한 위치 승인 · 삭제(휴지통)
    def pending(self):
        """승인을 기다리는 AI 분류 [{id, src, dst, at}] (지금 업무 폴더 기준)."""
        try:
            root = str(_root(self.org))
        except fileorg.OrgError:
            return []
        rows = self.db.query("SELECT id, src, dst, how, at FROM auto_tidy WHERE root = ? AND state = 'pending' ORDER BY id DESC LIMIT 200",
                             (root,))
        return [dict(r) for r in rows]

    def approve(self, ids):
        """고른 승인 대기 파일을 옮김. 그 사이 파일이 바뀌었거나 없으면 건너뜀. {moved, skipped}."""
        with self.lock:
            self._manual()
            try:
                return self._decide(ids, True)
            finally:
                self._release()

    def reject(self, ids):
        """승인하지 않음: 제자리로 두고 다시 묻지 않음 (다음 제안의 '틀렸다는 신호' 로 남음)."""
        with self.lock:
            self._manual()
            try:
                return self._decide(ids, False)
            finally:
                self._release()

    def _decide(self, ids, yes):
        root = _root(self.org)
        at = datetime.now().strftime("%Y-%m-%d %H:%M")
        moved = skipped = 0
        taken, undo = set(), []
        for rid in ids[:200]:
            r = self.db.one("SELECT * FROM auto_tidy WHERE id = ? AND state = 'pending'", (int(rid),))
            if not r or r["root"] != str(root):
                skipped += 1
                continue
            try:
                st = (root / r["src"]).stat()
            except OSError:
                self.db.execute("UPDATE auto_tidy SET state = 'failed' WHERE id = ?", (r["id"],))
                skipped += 1
                continue
            if not yes:
                self.db.execute("UPDATE auto_tidy SET state = 'kept', dst = src, how = '거절' WHERE id = ?", (r["id"],))
                tidycool.settle(self.db, root, r["src"])
                moved += 1
                continue
            if st.st_size != r["size"] or st.st_mtime != r["mtime"]:   # 그 사이 고친 파일: 다음 1분에 다시 정함
                self.db.execute("DELETE FROM auto_tidy WHERE id = ?", (r["id"],))
                skipped += 1
                continue
            new = _free(root, r["dst"], taken)
            taken.add(new.lower())
            try:
                self._rename(root, r["src"], new)
            except TidyError:
                skipped += 1
                continue
            done = f'{r["how"] or "AI"}(승인)'   # 규칙(낱말·보낸 사람 …)으로 고른 것은 그 이름대로 (12-28). 새 폴더는 여기서 만듦
            self.db.execute("UPDATE auto_tidy SET state = 'moved', dst = ?, how = ?, at = ? WHERE id = ?", (new, done, at, r["id"]))
            moved += 1
            undo.append(f"auto:{r['id']}")
        _summary_cache.clear()
        return {"ok": True, "done": moved, "skipped": skipped, "undo": undo}

    def _trim(self):
        cut = datetime.fromtimestamp(time.time() - AUTO_KEEP_DAYS * 86400).strftime("%Y-%m-%d")
        self.db.execute("DELETE FROM auto_tidy WHERE at < ? AND state IN ('moved', 'undone', 'purged')", (cut,))

    def recent(self, days=7, limit=300):
        try:
            root = str(_root(self.org))
        except fileorg.OrgError:
            return []
        cut = datetime.fromtimestamp(time.time() - days * 86400).strftime("%Y-%m-%d")
        rows = self.db.query("SELECT * FROM auto_tidy WHERE root = ? AND at >= ? AND state IN ('moved', 'undone') "
                             "ORDER BY id DESC LIMIT ?", (root, cut, limit))
        return [dict(r) for r in rows]

    def _row(self, rid):
        r = self.db.one("SELECT * FROM auto_tidy WHERE id = ?", (int(rid),))
        if not r or r["state"] != "moved":
            raise TidyError("이 파일은 이미 되돌렸거나 기록이 없습니다")
        r = dict(r)
        # 정리했던 업무 폴더 기준으로 (업무 폴더를 바꾼 뒤 새 폴더의 같은 경로 파일을 건드리지 않게)
        if r["root"] != str(_root(self.org)):
            raise TidyError("업무 폴더가 바뀌어 이 기록은 되돌릴 수 없습니다")
        return r, Path(r["root"])

    def loop(self):
        while not self.stop_event.wait(AUTO_SCAN):
            try:
                self.scan()
            except Exception as e:
                self.db.log(f"새 파일 자동 정리 오류: {type(e).__name__}", "warn")
            try:   # 12-16 저절로 옮긴 파일 바로 가기 폴더 (바뀐 것이 있을 때만 만듦)
                recentlinks.refresh(self.db, self.config, _root(self.org))
            except Exception as e:  # noqa: BLE001 — 업무 폴더 없음 등
                if not isinstance(e, fileorg.OrgError):
                    self.db.log(f"최근 정리된 파일 바로 가기 오류: {type(e).__name__}", "warn")

    def start(self):
        try:
            self.sync()          # 켤 때 바로 기준 목록 (첫 1분 사이 저장한 파일도 새 파일로)
            tidycool.log_place(self.db, self.config, self.download_dir)
        except Exception as e:
            self.db.log(f"새 파일 자동 정리 준비 오류: {type(e).__name__}", "warn")
        self.thread = threading.Thread(target=self.loop, name="auto-tidy", daemon=True)
        self.thread.start()

    def stop(self):
        self.stop_event.set()
