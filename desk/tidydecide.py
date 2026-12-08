"""정리 도우미: 들어갈 곳 정하기 — 출처·낱말·AI (Decider) (F2 준비로 tidy.py 에서 나눔)."""

import json
import re
import time
from collections import Counter
from pathlib import Path

from . import fileorg
from .tidybase import INBOX_DIR, TidyError, _dir, _free, _name, _split, base_name, index_key_for, listing


# ---------------- 들어갈 곳 정하기 (출처·낱말·AI) ----------------
def _title_key(title):
    """작년 같은 공문을 알아보려고: 숫자·연도·괄호·띄어쓰기를 뺀 제목."""
    t = re.sub(r"\[[^\]]*\]|\([^)]*\)|20\d\d\s*학년도|20\d\d|\d+", "", title or "")
    return re.sub(r"[\s·,.\-_'\"「」『』<>]+", "", t)[:40]


class Decider:
    """한 번 정리할 때 쓰는 재료(폴더 목록·첨부 기록·색인 요약)를 모아 두고 파일마다 들어갈 곳을 정함."""

    def __init__(self, db, config, org, root, files=None):
        from . import attachfile, folderdoc
        self.db, self.config, self.org, self.root = db, config, org, Path(root)
        attachfile.ensure_schema(db)
        settings = org.ai_settings()
        self.folders = fileorg.parse_rules(settings["folders"])
        self.by_year = settings["by_year"]
        self.cats = {fileorg._norm(n): n for n, _ in self.folders}
        self.cats.setdefault(fileorg._norm(INBOX_DIR), INBOX_DIR)
        self.files = files if files is not None else listing(root)
        # 같은 문서(판 표시를 뗀 이름)가 이미 들어간 분류 폴더
        self.base_dirs = {}
        for rel, _, mtime in self.files:
            cat = self.category_of(_dir(rel))
            if cat and cat != INBOX_DIR:
                self.base_dirs.setdefault((base_name(_split(rel)[0]), _split(rel)[1]), (_dir(rel), mtime))
        self.hints = dict(folderdoc.hint_rows(db, index_key_for(db, root))) if config["folderdoc_folder"] else {}
        # 첨부 기록: 지금 경로 → 쪽지, 쪽지 → 들어간 분류
        self.attach_by_path, self.item_cats = {}, {}
        for r in db.query("SELECT item_id, path, category FROM attach_files WHERE item_id IS NOT NULL"):
            try:
                rel = Path(r["path"]).resolve().relative_to(self.root.resolve()).as_posix()
            except (ValueError, OSError):
                continue
            self.attach_by_path[rel] = r["item_id"]
        for rel, iid in self.attach_by_path.items():
            cat = self.category_of(_dir(rel))
            if cat and cat != INBOX_DIR and Path(self.root / rel).exists():
                self.item_cats.setdefault(iid, {}).setdefault(cat, 0)
                self.item_cats[iid][cat] += 1
        self._items = {}

    def category_of(self, rel_dir):
        """폴더 경로 안에서 분류 폴더 이름 (학년도 폴더는 건너뜀). 없으면 ''."""
        for part in reversed([p for p in rel_dir.split("/") if p]):
            name = self.cats.get(fileorg._norm(part))
            if name:
                return name
        return ""

    def item(self, iid):
        if iid not in self._items:
            r = self.db.one("SELECT id, source, title, doc_numbers, received_at, ai_summary FROM items WHERE id = ?", (iid,))
            self._items[iid] = dict(r) if r else None
        return self._items[iid]

    def source_of(self, rel):
        """(쪽지 id, 공문 번호 목록, 제목) 또는 None."""
        iid = self.attach_by_path.get(rel)
        it = self.item(iid) if iid else None
        if not it:
            return None
        try:
            docs = [d for d in json.loads(it.get("doc_numbers") or "[]") if isinstance(d, str)]
        except ValueError:
            docs = []
        return {"item_id": iid, "docs": docs[:3], "title": it["title"], "source": it["source"],
                "at": (it.get("received_at") or "")[:10]}

    def _best(self, counts):
        return max(counts.items(), key=lambda x: x[1])[0] if counts else ""

    def by_source(self, rel):
        src = self.source_of(rel)
        if not src:
            return ""
        own = self.item_cats.get(src["item_id"])
        if own:
            return self._best(own)
        counts = {}
        key = _title_key(src["title"])
        for iid, cats in self.item_cats.items():
            other = self.item(iid)
            if not other or iid == src["item_id"]:
                continue
            try:   # 공문 번호는 목록으로 풀어 정확히 같은 것만 ('…-123' 이 '…-1234' 와 같다고 보지 않게)
                other_docs = set(json.loads(other.get("doc_numbers") or "[]"))
            except (ValueError, TypeError):
                other_docs = set()
            same_doc = bool(set(src["docs"]) & other_docs)
            same_title = len(key) >= 4 and _title_key(other["title"]) == key   # 작년 같은 공문
            if same_doc or same_title:
                for c, n in cats.items():
                    counts[c] = counts.get(c, 0) + n
        return self._best(counts)

    def target(self, cat, ts):
        return f"{fileorg.school_year(ts)}학년도/{cat}" if self.by_year else cat

    def _bundle_official_docs(self, rels, out, stat, now):
        """0.6.87 공문(에듀파인 또는 공문 번호가 같은 묶음)의 본문·붙임 파일들을 한 공문 폴더로 묶어 관리."""
        groups = {}
        for rel in rels:
            src = self.source_of(rel)
            if not src:
                continue
            is_official = src.get("source") == "edufine" or bool(src.get("docs"))
            if not is_official:
                continue
            key = f"item:{src['item_id']}" if src.get("item_id") else f"doc:{src['docs'][0]}"
            groups.setdefault(key, {"src": src, "rels": []})["rels"].append(rel)
        if not groups:
            return
        doc_cat = next((n for n, _ in self.folders if "공문" in n), None)
        for g in groups.values():
            src = g["src"]
            members = g["rels"]
            # 에듀파인 공문이거나 같은 공문 번호 파일이 2개 이상이면 공문 폴더로 묶음
            if src.get("source") != "edufine" and len(members) < 2:
                continue
            folder_name = doc_bundle_name(src.get("title") or _split(members[0])[0])
            if not folder_name:
                continue
            # 묶음의 상위 분류 폴더: '양식' 이 아닌 다수 결정 폴더 우선, 없으면 '공문·안내' 폴더
            counts = Counter()
            for rel in members:
                if rel in out:
                    d = out[rel][0]
                    if self.category_of(d) != fileorg.FORM_FOLDER:
                        counts[d] += 1
            base_dir = counts.most_common(1)[0][0] if counts else None
            if not base_dir:
                ts = now or stat.get(members[0]) or time.time()
                cat = doc_cat or (self.folders[0][0] if self.folders else INBOX_DIR)
                base_dir = self.target(cat, ts)
            bundle_dir = f"{base_dir}/{folder_name}"
            for rel in members:
                how = out[rel][1] if rel in out else "공문 묶음"
                out[rel] = (bundle_dir, "공문 묶음" if how in ("낱말", "출처", "AI") else how)

    def decide(self, rels, ask=None, max_calls=1, now=None):
        """{상대 경로: (들어갈 폴더 상대 경로, 어떻게)} — 못 정한 파일은 빠짐. ts 는 학년도 계산용 (새 파일은 지금)."""
        stat = {rel: m for rel, _, m in self.files}
        out, left = {}, []
        for rel in rels:
            ts = now or stat.get(rel) or time.time()
            stem, ext = _split(rel)
            hit = self.base_dirs.get((base_name(stem), ext))
            if hit and hit[0] != _dir(rel):
                d = hit[0]
                if self.by_year:   # 다른 학년도의 같은 문서면 이 파일 학년도의 같은 분류로
                    d = self.target(self.category_of(d), ts)
                out[rel] = (d, "같은 문서")
                continue
            form = fileorg.match_folder(stem, [f for f in self.folders if f[0] == fileorg.FORM_FOLDER])
            if form:   # '양식' 은 출처보다 먼저 (빈 서식은 따로 모으기로 함, 0.6.36)
                out[rel] = (self.target(form, ts), "낱말")
                continue
            cat = self.by_source(rel)
            if cat:
                out[rel] = (self.target(cat, ts), "출처")
                continue
            src = self.source_of(rel)
            hint = " ".join(x for x in (self.hints.get(rel, ""), (src or {}).get("title", "")) if x)
            cat = fileorg.match_folder(stem, self.folders) or (fileorg.match_folder(hint, self.folders) if hint else None)
            if cat:
                out[rel] = (self.target(cat, ts), "낱말")
            else:
                left.append((rel, hint, ts))
        if left and ask:
            names = [s["name"] for s in self.db.students()]
            cands = [{"i": i, "name": _name(rel), "hint": hint} for i, (rel, hint, _) in enumerate(left)]
            try:
                got, _ = fileorg.classify_with_ai(cands, self.folders, ask, names, max_calls=max_calls)
            except Exception as e:   # AI 가 꺼져 있거나 늦음: 낱말로 정한 것만
                self.db.log(f"정리 도우미 AI 분류 건너뜀: {type(e).__name__}", "warn")
                got = {}
            for i, cat in got.items():
                rel, _, ts = left[i]
                out[rel] = (self.target(cat, ts), "AI")
        self._bundle_official_docs(rels, out, stat, now)
        return out

    def options(self, ts=None):
        """[다른 폴더로] 고를 수 있는 곳 (폴더 목록 + 받은 파일)."""
        ts = ts or time.time()
        return [self.target(n, ts) for n, _ in self.folders] + [self.target(INBOX_DIR, ts)]


_BUNDLE_PREFIX = re.compile(r"^(?:[\[\(【]\s*(?:붙임|별첨|첨부|공문|안내)\s*\d*\s*[\]\)】]\s*)+")


def doc_bundle_name(title):
    """공문 제목에서 윈도우 폴더 이름으로 쓸 깔끔한 이름 만들기 (최대 44자)."""
    s = _BUNDLE_PREFIX.sub("", (title or "").strip())
    s = fileorg.BAD_NAME.sub(" ", s)
    s = re.sub(r"\s+", " ", s).strip(" ._-")
    return s[:44].strip(" ._-")


def _allowed_dst(dec, rel, dst_dir):
    """선생님이 고른 곳이 폴더 목록 안인지 (공문 묶음 1단계 하위 폴더까지 허용, 바깥 경로는 차단)."""
    if not dst_dir or ".." in dst_dir.split("/") or dst_dir.startswith("/") or "\\" in dst_dir or ":" in dst_dir:
        return False
    parts = dst_dir.split("/")
    names = {fileorg._norm(n) for n, _ in dec.folders} | {fileorg._norm(INBOX_DIR)}
    if len(parts) == 3:
        return (bool(fileorg.YEAR_DIR.match(parts[0])) and fileorg._norm(parts[1]) in names
                and bool(parts[2].strip(" .")) and not fileorg.BAD_NAME.search(parts[2]))
    if len(parts) == 2:
        if fileorg.YEAR_DIR.match(parts[0]) and fileorg._norm(parts[1]) in names:
            return True
        return fileorg._norm(parts[0]) in names and bool(parts[1].strip(" .")) and not fileorg.BAD_NAME.search(parts[1])
    return len(parts) == 1 and fileorg._norm(parts[0]) in names


# ---------------- 받은 파일 출처로 분류 ----------------
def inbox_files(root, files):
    """'받은 파일' 폴더 안과 업무 폴더 맨 위에 있는 파일."""
    return [(rel, s, m) for rel, s, m in files
            if "/" not in rel or INBOX_DIR in rel.split("/")[:-1]]


def source_entries(dec, ask=None, max_calls=2):
    """[{path, name, mtime, group, label, docs, target, how}] — 같은 쪽지·공문 번호끼리 묶어서."""
    todo = inbox_files(dec.root, dec.files)
    got = dec.decide([rel for rel, _, _ in todo], ask=ask, max_calls=max_calls)
    out = []
    for rel, size, mtime in todo:
        src = dec.source_of(rel)
        tgt, how = got.get(rel, (None, "모름"))
        if tgt == _dir(rel):
            continue
        if src:
            kind = "📨 쪽지" if src["source"] == "cool" else "🗂 공문"
            label = f"{kind} {src['at'][5:].replace('-', '/')} 「{src['title'][:40]}」"
            group = f"i{src['item_id']}"
        else:
            label, group = "출처를 모르는 파일", "none"
        out.append({"path": rel, "name": _name(rel), "size": size, "mtime": mtime, "group": group, "label": label,
                    "docs": (src or {}).get("docs", []), "target": tgt, "how": how})
    out.sort(key=lambda e: (e["group"] == "none", e["group"], e["name"]))
    return out


def source_moves(dec, entries, picks=None):
    """picks = {경로: 들어갈 폴더 또는 ''(그대로)}. 없으면 제안대로."""
    moves, taken = [], set()
    for e in entries:
        tgt = e["target"]
        if picks is not None:
            if e["path"] not in picks:
                continue
            tgt = picks[e["path"]]
            if tgt and not _allowed_dst(dec, e["path"], tgt):
                raise TidyError("고를 수 있는 폴더가 아닙니다. 폴더 목록에 있는 곳만 고르세요")
        if not tgt or tgt == _dir(e["path"]):
            continue
        dst = _free(dec.root, f"{tgt}/{e['name']}", taken)
        moves.append({"src": e["path"], "dst": dst, "size": e["size"], "mtime": e["mtime"],
                      "renamed": _name(dst) != e["name"], "why": e["how"]})
    return moves
