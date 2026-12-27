"""새 파일 자동 정리의 파일 다루기 (격리·이름 바꾸기·옮기기·되돌리기) (F2 준비로 tidy.py 에서 나눔)."""

import os
import re
from datetime import datetime
from pathlib import Path

from . import fileorg, indexone, tidycool
from .tidybase import (
    QUARANTINE_DIR, QUAR_LIST_MAX, TRASH_DIR, TidyError, _DAY, _clean_name, _dir, _free, _name, _root,
    _summary_cache,
)
from .tidyquar import _is_link, _original, _prune, _sha, quarantine_items, quarantine_path
from .tidydecide import Decider, _allowed_dst


class TidyFileOps:
    """AutoTidy 의 파일 다루기 몫: 격리(삭제)·이름 바꾸기·옮기기·되돌리기 (tidyauto.AutoTidy 가 물려받음).
    self.db·self.config·self.org·self.lock·self._record·self._hold/_release 는 AutoTidy 쪽에 있음."""

    def trash(self, rels):
        """삭제: 업무 폴더 안 격리 폴더 `_중복격리/날짜/원래 경로` 로 옮김 (영구 삭제 아님, [되돌리기] 됨).
        rels = 업무 폴더 기준 상대 경로. 진짜로 지우는 것은 격리 폴더 화면의 [영구 삭제] 뿐 (purge)."""
        with self.lock:
            self._manual()
            try:
                return self._trash(rels)
            finally:
                self._release()

    def _trash(self, rels):
        root = _root(self.org)
        at = datetime.now().strftime("%Y-%m-%d %H:%M")
        day = datetime.now().strftime("%Y-%m-%d")
        moved, skipped, taken = [], 0, set()
        for rel in list(rels)[:100]:
            rel = str(rel).replace("\\", "/").strip("/")
            parts = rel.split("/")
            if not rel or parts[0] in fileorg.EXCLUDED_DIRS or ".." in parts or "." in parts or ":" in rel:
                skipped += 1
                continue
            try:
                st = (root / rel).stat()
                if not (root / rel).is_file():
                    raise OSError
            except OSError:
                skipped += 1
                continue
            # 원래 폴더 구조를 그대로 살려 두면 기록이 지워져도(30일) 어디서 왔는지 알 수 있음
            new = _free(root, f"{QUARANTINE_DIR}/{day}/{rel}", taken)
            try:
                self._rename(root, rel, new)
            except TidyError:
                skipped += 1
                continue
            moved.append(self._record(root, rel, new, st.st_size, st.st_mtime, "삭제", "moved", at))
        if moved:
            self.db.execute("DELETE FROM folder_files WHERE path LIKE ?", (QUARANTINE_DIR + "/%",))   # 색인에서도 뺌
        _summary_cache.clear()
        return {"ok": True, "done": len(moved), "skipped": skipped, "undo": [f"auto:{i}" for i in moved]}

    # ---- 0.6.94 오른쪽 클릭: 이름 바꾸기 · 다른 폴더로 옮기기 (둘 다 정리 기록에 남아 [되돌리기] 됨)
    def rename_file(self, rel, new_name):
        """파일 이름만 바꿈 (같은 폴더 안). 같은 이름이 이미 있으면 거절(덮어쓰지 않음)."""
        with self.lock:
            self._manual()
            try:
                root = _root(self.org)
                rel = self._rel_ok(root, rel)
                name = _clean_name(new_name)
                ext = Path(rel).suffix   # 종류를 나타내는 끝 글자(.hwp 등)는 늘 지킴: 지워지면 못 열고 목록에서도 사라짐
                if re.fullmatch(r"\.[A-Za-z0-9]{1,8}", ext):   # '1. 계획' 의 점은 끝 글자가 아님
                    if name.lower() == ext.lower():
                        raise TidyError("파일 이름을 적어 주세요")
                    if not name.lower().endswith(ext.lower()):
                        name = _clean_name(name + ext)
                if name == _name(rel):
                    raise TidyError("이름이 그대로입니다")
                dst = f"{rel.rsplit('/', 1)[0]}/{name}" if "/" in rel else name
                st = (root / rel).stat()
                self._rename(root, rel, dst)
                at = datetime.now().strftime("%Y-%m-%d %H:%M")
                rid = self._record(root, rel, dst, st.st_size, st.st_mtime, "이름변경", "moved", at)
                self._keep(root, dst, at, "이름변경")
                return {"ok": True, "path": dst, "name": name, "undo": f"auto:{rid}", "suggest": self._suggest(root, dst)}
            finally:
                self._release()

    def move_file(self, rel, dst_dir):
        """파일을 업무 폴더 안의 다른 (이미 있는) 폴더로 옮김. 같은 이름이 있으면 거절. 선생님이 직접 옮긴 것으로 기록(다음 제안에 반영)."""
        with self.lock:
            self._manual()
            try:
                return self._move_file(_root(self.org), rel, dst_dir)
            finally:
                self._release()

    def _move_file(self, root, rel, dst_dir):
        rel = self._rel_ok(root, rel)
        d = str(dst_dir or "").replace("\\", "/").strip("/")
        parts = d.split("/") if d else []
        if ".." in parts or (parts and parts[0] in fileorg.EXCLUDED_DIRS):
            raise TidyError("옮길 수 없는 폴더입니다")
        if not (root / d).is_dir():
            raise TidyError("그 폴더가 없습니다")
        dst = f"{d}/{_name(rel)}" if d else _name(rel)
        if dst == rel:
            raise TidyError("이미 그 폴더에 있습니다")
        st = (root / rel).stat()
        self._rename(root, rel, dst)
        at = datetime.now().strftime("%Y-%m-%d %H:%M")
        # 옮길지 묻던 파일이면 그 물음은 끝남
        self.db.execute("DELETE FROM auto_tidy WHERE root = ? AND src = ? AND state = 'pending'", (str(root), rel))
        tidycool.settle(self.db, root, dst, "직접")
        self._record(root, rel, dst, st.st_size, st.st_mtime, "직접", "moved", at)
        row = self.db.one("SELECT id FROM auto_tidy WHERE root = ? AND dst = ? AND state = 'moved' ORDER BY id DESC LIMIT 1", (str(root), dst))
        self._keep(root, dst, at)
        return {"ok": True, "path": dst, "undo": f"auto:{row['id']}" if row else ""}

    def _suggest(self, root, rel):
        """이름을 바꾼 파일이 정리 규칙(낱말·같은 문서)대로면 들어갈 폴더 (AI 는 안 부름). 지금 자리와 같거나 모르면 ''."""
        try:
            dec = Decider(self.db, self.config, self.org, root, files=[])
            tgt, _how = dec.decide([rel], ask=None).get(rel, ("", ""))
        except Exception:
            return ""
        return tgt if tgt and tgt != _dir(rel) else ""

    def _keep(self, root, rel, at, how="직접"):
        """선생님이 직접 이름을 바꾸거나 옮긴 파일은 자동 정리가 다시 옮기지 않게 '그대로 둠' 으로 적음."""
        try:
            st = (root / rel).stat()
        except OSError:
            return
        self._record(root, rel, rel, st.st_size, st.st_mtime, how, "kept", at)

    @staticmethod
    def _rel_ok(root, rel):
        rel = str(rel or "").replace("\\", "/").strip("/")
        parts = rel.split("/")
        if not rel or ".." in parts or parts[0] in fileorg.EXCLUDED_DIRS:
            raise TidyError("옮길 수 없는 파일입니다")
        if not (root / rel).is_file():
            raise TidyError("파일이 지금 그 자리에 없습니다 (다른 곳으로 옮기셨나요?)")
        return rel

    def quarantine(self, picks):
        """중복 파일 격리. picks = [{keep: 남길 파일, drop: [격리할 파일들]}] (업무 폴더 기준 상대 경로).
        남길 파일은 그대로, 나머지는 `_중복격리/날짜/원래 폴더/` 로 옮김(색인·정리·검색에서 빠짐, 영구 삭제 아님, [되돌리기] 됨).
        남길 파일과 내용이 정말 같은지 옮기기 직전에 다시 확인하고, 다르면 건너뜀."""
        with self.lock:
            self._manual()
            try:
                return self._quarantine(picks)
            finally:
                self._release()

    def _quarantine(self, picks):
        root = _root(self.org)
        at = datetime.now().strftime("%Y-%m-%d %H:%M")
        day = datetime.now().strftime("%Y-%m-%d")
        moved, skipped, taken = [], 0, set()
        for pick in list(picks)[:100]:
            keep, drops = str(pick.get("keep", "")).strip("/"), [str(d).strip("/") for d in pick.get("drop", [])][:50]
            try:
                if not keep or not (root / keep).is_file():
                    skipped += len(drops)
                    continue
                kh = _sha(root / keep)
            except OSError:
                skipped += len(drops)
                continue
            for rel in drops:
                if not rel or rel == keep or ".." in rel.split("/") or rel.split("/")[0] in fileorg.EXCLUDED_DIRS:
                    skipped += 1
                    continue
                try:
                    st = (root / rel).stat()
                    if _sha(root / rel) != kh:      # 내용이 달라졌으면 격리하지 않음
                        skipped += 1
                        continue
                except OSError:
                    skipped += 1
                    continue
                new = _free(root, f"{QUARANTINE_DIR}/{day}/{rel}", taken)
                try:
                    self._rename(root, rel, new)
                except TidyError:
                    skipped += 1
                    continue
                self._record(root, rel, new, st.st_size, st.st_mtime, "중복격리", "moved", at)
                moved.append(rel)
        if moved:   # 색인에서도 바로 뺌 (옮기면서 경로가 바뀐 줄)
            self.db.execute("DELETE FROM folder_files WHERE path LIKE ?", (QUARANTINE_DIR + "/%",))
        _summary_cache.clear()
        return {"ok": True, "done": len(moved), "skipped": skipped}

    # ---- 0.6.107 격리 폴더 (선생님 2026-12-03 "파일 정리는 웹앱에서는 격리하는 방향(격리된 폴더 내부에서만 삭제 기능 활성화)")
    # 정리 도우미의 '삭제'·'중복 격리'는 모두 격리 폴더로 옮기기만 함. 진짜로 지우는 [영구 삭제] 는 격리 폴더 안 파일만.
    def quarantine_list(self, limit=QUAR_LIST_MAX):
        """격리 폴더 안 파일 {items: [{path, name, orig, how, day, size, mtime}], count, bytes, folder}.
        옛 휴지통(`_정리휴지통`)에 남은 파일은 먼저 격리 폴더로 옮겨 합침 (다른 정리·색인 중이면 합치기는 다음에, 목록은 그대로)."""
        root = _root(self.org)
        with self.lock:
            if self._hold():
                try:
                    self._migrate_trash(root)
                finally:
                    self._release()
        return quarantine_items(self.db, root, limit)

    def quarantine_restore(self, rels):
        """격리 폴더 안 파일을 원래 자리로 되돌림. 그 자리에 같은 이름이 있으면 '이름 (2)' 로 (덮어쓰지 않음)."""
        with self.lock:
            self._manual()
            try:
                return self._quarantine_restore(rels)
            finally:
                self._release()

    def _quarantine_restore(self, rels):
        root = _root(self.org)
        at = datetime.now().strftime("%Y-%m-%d %H:%M")
        done, skipped, why, taken = [], 0, "", set()
        for rel in list(rels)[:500]:
            try:
                p = quarantine_path(root, rel)
                rel = p.relative_to(root).as_posix()
                orig = _original(self.db, root, rel)
                parts = orig.split("/")
                if not orig or ".." in parts or parts[0] in fileorg.EXCLUDED_DIRS:
                    raise TidyError("원래 자리를 알 수 없습니다")
                st = p.stat()
                new = _free(root, orig, taken)
                self._rename(root, rel, new)
            except (TidyError, fileorg.OrgError, OSError) as e:
                skipped += 1
                why = why or (str(e) if isinstance(e, fileorg.OrgError) else "옮기지 못했습니다")
                continue
            self.db.execute("UPDATE auto_tidy SET state = 'undone', dst = ? WHERE root = ? AND dst = ? AND state = 'moved'",
                            (new, str(root), rel))
            self._record(root, new, new, st.st_size, st.st_mtime, "되돌림", "kept", at)   # 자동 정리가 다시 옮기지 않게
            _prune(root, p.parent)
            done.append(new)
        _summary_cache.clear()
        return {"ok": True, "done": len(done), "skipped": skipped, "why": why, "paths": done}

    def purge(self, rels):
        """영구 삭제: 격리 폴더 안 파일만 진짜로 지움 (되돌릴 수 없음). 격리 폴더 밖·바로가기·폴더는 거절."""
        with self.lock:
            self._manual()
            try:
                return self._purge(_root(self.org), rels)
            finally:
                self._release()

    def purge_all(self):
        """[격리 폴더 비우기]: 격리 폴더 안 파일을 모두 영구 삭제 (한 파일씩 같은 검사)."""
        with self.lock:
            self._manual()
            try:
                root = _root(self.org)
                self._migrate_trash(root)
                return self._purge(root, [it["path"] for it in quarantine_items(self.db, root, None)["items"]])
            finally:
                self._release()

    def _purge(self, root, rels):
        done, skipped, why = 0, 0, ""
        for rel in list(rels):
            try:
                p = quarantine_path(root, rel)
                rel = p.relative_to(root).as_posix()
                os.remove(p)
            except (TidyError, OSError) as e:
                skipped += 1
                if not why:
                    why = str(e) if isinstance(e, TidyError) else ("파일이 열려 있습니다. 닫은 뒤 다시 누르세요"
                                                                   if isinstance(e, PermissionError) else "지우지 못했습니다")
                continue
            self.db.execute("UPDATE auto_tidy SET state = 'purged' WHERE root = ? AND dst = ? AND state = 'moved'", (str(root), rel))
            _prune(root, p.parent)
            done += 1
        if done:
            self.db.log(f"격리 폴더에서 영구 삭제: {done}개")
        _summary_cache.clear()
        return {"ok": True, "done": done, "skipped": skipped, "why": why}

    def _migrate_trash(self, root):
        """0.6.93~0.6.106 의 옛 휴지통 `_정리휴지통/날짜/이름` 을 격리 폴더 `_중복격리/날짜/원래 경로` 로 옮겨 합침.
        기록이 있으면 원래 경로로, 없으면 이름만. 다 옮겨 빈 옛 폴더만 없앰 (파일은 지우지 않음)."""
        old = root / TRASH_DIR
        if _is_link(old) or not old.is_dir():
            return 0
        n, taken = 0, set()
        for dirpath, dirs, names in os.walk(old):
            dirs[:] = sorted(d for d in dirs if not _is_link(Path(dirpath) / d))
            for name in sorted(names):
                p = Path(dirpath) / name
                if _is_link(p) or not p.is_file():
                    continue
                rel = p.relative_to(root).as_posix()
                seg = rel.split("/")[1:]
                dated = len(seg) > 1 and bool(_DAY.match(seg[0]))
                r = self.db.one("SELECT id, src FROM auto_tidy WHERE root = ? AND dst = ? AND state = 'moved' ORDER BY id DESC LIMIT 1",
                                (str(root), rel))
                orig = r["src"] if r else "/".join(seg[1:] if dated else seg)
                day = seg[0] if dated else datetime.now().strftime("%Y-%m-%d")
                try:
                    new = _free(root, f"{QUARANTINE_DIR}/{day}/{orig}", taken)
                    self._rename(root, rel, new)
                except (TidyError, fileorg.OrgError):
                    continue
                if r:
                    self.db.execute("UPDATE auto_tidy SET dst = ? WHERE id = ?", (new, r["id"]))
                n += 1
        for dirpath, _dirs, _names in os.walk(old, topdown=False):   # 빈 폴더만 (안에 무엇이 남았으면 그대로)
            try:
                if not _is_link(Path(dirpath)):
                    os.rmdir(dirpath)
            except OSError:
                pass
        if n:
            self.db.execute("DELETE FROM folder_files WHERE path LIKE ?", (QUARANTINE_DIR + "/%",))
            self.db.log(f"옛 휴지통 폴더 파일 {n}개를 격리 폴더로 합침")
        return n

    def _rename(self, root, a, b):
        src, dst = root / a, root / b
        if not src.exists():
            raise TidyError("파일이 지금 그 자리에 없습니다 (다른 곳으로 옮기셨나요?)")
        if dst.exists():
            raise TidyError("옮길 자리에 같은 이름 파일이 있습니다")
        real = root.resolve()
        if src.is_symlink() or not fileorg._inside(real, src) or not fileorg._inside(real, dst):
            raise TidyError("업무 폴더 밖으로 이어진 바로가기라 옮기지 않습니다")
        dst.parent.mkdir(parents=True, exist_ok=True)
        try:
            os.rename(src, dst)
        except PermissionError:
            raise TidyError("파일이 열려 있습니다. 닫은 뒤 다시 누르세요")
        except OSError as e:
            raise TidyError(f"옮기지 못했습니다 ({e.strerror or type(e).__name__})")
        self.org._moved(root, [(a, b)])
        if a.split("/")[0] == QUARANTINE_DIR and b.split("/")[0] != QUARANTINE_DIR:
            indexone.saved(self.db, self.config, b)   # 격리할 때 색인에서 뺐으므로 꺼내면 다시 넣음 (12-28: 되돌려도 업무 폴더 창에 안 보였음)
        _summary_cache.clear()

    def _manual(self):
        if not self._hold():
            raise TidyError("파일 정리·색인·문서 만들기가 진행 중입니다. 끝난 뒤 다시 누르세요")

    def undo(self, rid):
        with self.lock:
            self._manual()
            try:
                return self._undo(rid)
            finally:
                self._release()

    def _undo(self, rid):
        r, root = self._row(rid)
        self._rename(root, r["dst"], r["src"])
        self.db.execute("UPDATE auto_tidy SET state = 'undone', dst = ? WHERE id = ?", (r["src"], r["id"]))
        if r["dst"].split("/")[0] == QUARANTINE_DIR:      # 격리 폴더에서 꺼냈으면 남은 빈 날짜 폴더 정리
            _prune(root, (root / r["dst"]).parent)
        try:   # 되돌린 파일은 다시 자동으로 옮기지 않게 '그대로' 기록 (지금 크기·시각으로)
            st = (root / r["src"]).stat()
            size, mtime = st.st_size, st.st_mtime
        except OSError:
            size, mtime = r["size"], r["mtime"]
        self._record(root, r["src"], r["src"], size, mtime, "되돌림", "kept", datetime.now().strftime("%Y-%m-%d %H:%M"))
        return {"ok": True, "path": r["src"]}

    def move(self, rid, dst_dir):
        with self.lock:
            self._manual()
            try:
                return self._move_one(rid, dst_dir)
            finally:
                self._release()

    def _move_one(self, rid, dst_dir):
        # 옮기기 전에 묻는 파일의 [다른 곳…]·폴더로 끌기: 고른 폴더로 직접 옮긴 것과 같음 (12-25 기능 검증 59)
        ask = self.db.one("SELECT src, root FROM auto_tidy WHERE id = ? AND state = 'pending'", (int(rid),))
        if ask and ask["root"] == str(_root(self.org)):
            return self._move_file(Path(ask["root"]), ask["src"], dst_dir)
        r, root = self._row(rid)
        dec = Decider(self.db, self.config, self.org, root, files=[])
        if not _allowed_dst(dec, r["dst"], dst_dir):
            raise TidyError("고를 수 있는 폴더가 아닙니다. 폴더 목록에 있는 곳만 고르세요")
        new = _free(root, f"{dst_dir}/{_name(r['dst'])}", set())
        self._rename(root, r["dst"], new)
        self.db.execute("UPDATE auto_tidy SET dst = ?, how = '직접' WHERE id = ?", (new, r["id"]))
        return {"ok": True, "path": new}
