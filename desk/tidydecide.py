"""정리 도우미: 들어갈 곳 정하기 (Decider) — 새 파일·받은 첨부·[📁 저장] 추천이 모두 이 하나를 씀.

F2 '정하는 법 하나' (선생님 2026-12-08 안 A, 정할 것 ① '선생님 폴더를 배워 그대로'):
예전에는 길마다 정하는 법이 달랐음 (새 파일 자동 정리·정리 도우미 = 이 파일, 쿨메신저·에듀파인 자동 분류 = 낱말·AI 만,
[📁 저장] 추천 = attachsuggest 따로). 이제 모두 rank()/decide()/place() 를 씀. 순서 (점수가 높은 것부터):
  ① 같은 문서의 다른 판이 있는 폴더 ② '양식' 낱말 ③ 같은 쪽지·같은 공문(작년 같은 공문 포함)의 첨부가 있는 폴더
  ④ 비슷한 이름 파일을 전에 둔 폴더 ⑤ 같은 선생님이 보낸 첨부를 늘 두는 폴더 ⑥ 쪽지 글에 폴더 이름이 나옴
  ⑦ 파일 이름에 폴더 이름이 나옴 ⑧ 분류 폴더 목록의 낱말 → 그래도 모르면 AI(파일 이름만, 학생 이름 가림) → 모르면 그대로.
  (①~⑤ 가 계획의 '선생님이 전에 둔 곳'. 같은 선생님이 여러 폴더에 나눠 둔 첨부·최근 저장한 곳은 [📁 저장] 추천 칩에만.)
폴더는 분류 이름이 아니라 업무 폴더의 실제 경로로 배우고 추천함(검토 7, 재료는 desk/tidyplace.py).

유사도 (선생님 12-08 "유사도를 측정해서", "파일 정리할때도 이 기준으로", desk/tidysim.py):
  모든 폴더에 '이 파일과 얼마나 닮았나'(0~1)를 매겨 위 근거와 합친 한 점수로 줄 세움.
  - 근거가 있는 폴더는 닮은 만큼 더함(SIM_BONUS) — 약한 근거 둘(가끔 보낸 곳 + 닮음)이 맞으면 자동으로 옮길 만해짐.
  - 근거 없이 닮기만 한 폴더는 '비슷한 파일' (20 + 60×닮음, AUTO_OK 아래로 묶음) → 추천 칩에는 바로, 자동 정리·첨부 분류에서는
    AI 처럼 '정리 기다림'(묻기). 가짜 업무 폴더에서 유사도 혼자 1등은 열에 둘쯤 틀려서 혼자서는 옮기지 않음.
  - 닮은 곳이 있으면 AI 를 부르지 않음 (AI 는 근거도 닮은 곳도 없을 때만).
"""

import json
import re
import time
from collections import Counter
from pathlib import Path

from . import fileorg, tidyplace, tidysim
from .tidybase import INBOX_DIR, TidyError, _dir, _free, _name, _split, base_name, index_key_for, listing

# 순위 점수 (높을수록 먼저). AUTO_OK 이상이면 자동으로 옮겨도 되는 근거 (그 아래는 [📁 저장] 추천 칩에만)
SCORE = {"같은 문서": 100, "양식": 95, "출처": 90, "보낸 사람": 80, "전에 둔 곳": 75, "쪽지 글": 70,
         "파일 이름": 65, "낱말": 60, "가끔 보낸 곳": 55, "최근": 30, "비슷한 파일": 20}
AUTO_OK = 60   # 이 점수 이상이면 저절로 옮겨도 되는 근거. 아래(같은 선생님이 여러 곳에 둔 것·최근 저장한 곳)는 추천 칩에만
SIM_SPAN = 60  # 닮기만 한 폴더: 20 + 60×닮음 (AUTO_OK 아래로 묶음)
SIM_BONUS = 30  # 근거가 있는 폴더가 닮기도 하면 30×닮음 더함
ASK_SIM = 0.2   # 근거 없이 이만큼 닮았으면 AI 대신 이 폴더로 '정리 기다림'(묻기)
# F-c (선생님 2026-12-09 06:55 KST 카드 '아니요, 있는 폴더로만'): 자동 정리·첨부 분류는 업무 폴더에 없는 폴더를 만들지 않음.
# 들어갈 곳이 아직 없는 폴더면 옮기지 않고 정리 목록에 '새 폴더 만들까요?' 로 남김 — [옮기기]를 누를 때만 그 폴더를 만듦.
NEW_DIR = "새 폴더"
ASK = ("AI", "비슷한 파일", NEW_DIR)   # 이렇게 정한 자리는 선생님이 승인해야 옮김 (정할 것 ④)


def needs_ask(how):
    return how in ASK


def ask_new_dir(root, tgt, how, inbox=""):
    """들어갈 폴더가 업무 폴더에 아직 없으면 '새 폴더'(묻기)로 바꿈. 이미 묻는 자리·받은 파일 자리(앱이 쓰는 받는 곳)는 그대로."""
    if not tgt or tgt == inbox or needs_ask(how):
        return how
    try:
        return how if (root / tgt).is_dir() else NEW_DIR
    except OSError:
        return NEW_DIR


def _title_key(title):
    """작년 같은 공문을 알아보려고: 숫자·연도·괄호·띄어쓰기를 뺀 제목."""
    t = re.sub(r"\[[^\]]*\]|\([^)]*\)|20\d\d\s*학년도|20\d\d|\d+", "", title or "")
    return re.sub(r"[\s·,.\-_'\"「」『』<>]+", "", t)[:40]


def _safe_rules(text):
    """규칙 목록 → [(폴더, 낱말들)]. 잘못 적은 줄이 있으면 그 줄만 빼고 (추천·자동 정리가 통째로 멈추지 않게)."""
    try:
        return fileorg.parse_rules(text)
    except fileorg.OrgError:
        out = []
        for line in (text or "").splitlines():
            try:
                out += fileorg.parse_rules(line)
            except fileorg.OrgError:
                continue
        return out


def _sender_of(it):
    from .extract import P_MEMO_FROM
    m = P_MEMO_FROM.search(((it or {}).get("body") or "").rstrip())
    return m.group(1).strip() if m else ""


class Decider:
    """한 번 정할 때 쓰는 재료(실제 폴더·옮긴 기록·첨부 기록·색인 요약)를 모아 두고 파일마다 들어갈 곳을 정함."""

    def __init__(self, db, config, org, root, files=None, download_dir=None):
        from . import attachfile, folderdoc
        self.db, self.config, self.org, self.root = db, config, org, Path(root)
        attachfile.ensure_schema(db)
        settings = org.ai_settings()
        text = org.rule_text() if hasattr(org, "rule_text") else settings["folders"]
        self.folders = _safe_rules(text)
        self.by_year = settings["by_year"]
        self.cats = {fileorg._norm(n): n for n, _ in self.folders}
        self.cats.setdefault(fileorg._norm(INBOX_DIR), INBOX_DIR)
        self.files = files if files is not None else listing(root)
        self.incoming = tidyplace.incoming_dirs(root, download_dir or getattr(org, "download_dir", None))
        present = {rel for rel, _, _ in self.files}
        # 실제 폴더 (배우고 추천할 만한 곳만, 파일 수) · 같은 문서(판 표시를 뗀 이름)가 있는 곳
        self.dirs = Counter()
        self.base_dirs = {}
        for rel, _, mtime in self.files:
            d = _dir(rel)
            if not tidyplace.place_ok(d, self.incoming):
                continue
            self.dirs[d] += 1
            stem, ext = _split(rel)
            self.base_dirs.setdefault((base_name(stem), ext), []).append((mtime, d, rel))
        self.hints = dict(folderdoc.hint_rows(db, index_key_for(db, root))) if config["folderdoc_folder"] else {}
        # 첨부 기록: 지금 경로 → 쪽지 (출처 알기)
        self.attach_by_path = {}
        for r in db.query("SELECT item_id, path FROM attach_files WHERE item_id IS NOT NULL"):
            try:
                rel = Path(r["path"]).resolve().relative_to(self.root.resolve()).as_posix()
            except (ValueError, OSError):
                continue
            self.attach_by_path[rel] = r["item_id"]
        self.places = tidyplace.Places(db, self.root, present, self.incoming)
        self._present = present
        self._items = {}
        self._sim = False   # 처음 쓸 때 불러옴 (색인 판이 같으면 다시 쓰기)

    def category_of(self, rel_dir):
        """폴더 경로 안에서 분류 폴더 이름 (학년도 폴더는 건너뜀). 없으면 ''."""
        for part in reversed([p for p in rel_dir.split("/") if p]):
            name = self.cats.get(fileorg._norm(part))
            if name:
                return name
        return ""

    def is_place(self, rel_dir):
        """배우고 추천할 만한 폴더인지 (맨 위·받은 파일·쿨메신저/에듀파인 받은 폴더·이전 판·오래된 문서가 아님)."""
        return tidyplace.place_ok(rel_dir, self.incoming)

    def item(self, iid):
        if iid not in self._items:
            r = self.db.one("SELECT id, source, title, body, doc_numbers, received_at, ai_summary FROM items WHERE id = ?", (iid,))
            self._items[iid] = dict(r) if r else None
        return self._items[iid]

    def source_of(self, rel):
        """(쪽지 id, 공문 번호 목록, 제목) 또는 None."""
        iid = self.attach_by_path.get(rel)
        return self._source(self.item(iid) if iid else None)

    def _source(self, it):
        if not it:
            return None
        try:
            docs = [d for d in json.loads(it.get("doc_numbers") or "[]") if isinstance(d, str)]
        except ValueError:
            docs = []
        return {"item_id": it["id"], "docs": docs[:3], "title": it["title"], "source": it["source"],
                "at": (it.get("received_at") or "")[:10]}

    def _source_dirs(self, iid):
        """(폴더 Counter, 까닭) — 같은 쪽지의 다른 첨부가 지금 있는 폴더, 없으면 같은 공문 번호·작년 같은 공문."""
        src = self._source(self.item(iid) if iid else None)
        if not src:
            return Counter(), ""
        own = self.places.by_item.get(iid)
        if own:
            return own, "같은 쪽지 첨부를 둔 곳" if src["source"] == "cool" else "같은 공문 파일을 둔 곳"
        counts = Counter()
        key = _title_key(src["title"])
        for other_id, dirs in self.places.by_item.items():
            other = self.item(other_id)
            if not other or other_id == iid:
                continue
            try:   # 공문 번호는 목록으로 풀어 정확히 같은 것만 ('…-123' 이 '…-1234' 와 같다고 보지 않게)
                other_docs = set(json.loads(other.get("doc_numbers") or "[]"))
            except (ValueError, TypeError):
                other_docs = set()
            same_doc = bool(set(src["docs"]) & other_docs)
            same_title = len(key) >= 4 and _title_key(other["title"]) == key   # 작년 같은 공문
            if same_doc or same_title:
                counts.update(dirs)
        return counts, "같은 공문(작년 포함)을 둔 곳"

    def by_source(self, rel):
        """같은 쪽지·공문의 첨부가 있는 폴더 (이 파일의 학년도로 바꿈). 없으면 ''."""
        counts, _ = self._source_dirs(self.attach_by_path.get(rel))
        return self._year(counts.most_common(1)[0][0], time.time()) if counts else ""

    def target(self, cat, ts):
        return f"{fileorg.school_year(ts)}학년도/{cat}" if self.by_year else cat

    def _year(self, d, ts):
        return tidyplace.for_year(d, fileorg.school_year(ts))

    def _hint(self, rel, it):
        """AI·낱말에 줄 짧은 글: 색인 요약 + 쪽지·공문 제목 + AI 요약 한 줄."""
        from .ai import summary_line
        parts = [self.hints.get(rel, "") if rel else ""]
        if it:
            parts += [it.get("title") or "", summary_line(it["ai_summary"]) if it.get("ai_summary") else ""]
        return " / ".join(x for x in parts if x)

    def sim_model(self):
        if self._sim is False:
            try:
                self._sim = tidysim.load(self.db, self.root) if self.config["folderdoc_folder"] else None
            except Exception as e:  # 색인이 깨졌거나 아직 없음: 유사도 없이
                self.db.log(f"유사도 재료 건너뜀: {type(e).__name__}", "warn")
                self._sim = None
        return self._sim

    def similar(self, name, rel=None, it=None, file_text="", k=3):
        """닮은 폴더 [(폴더, 닮음 0~1, 가장 닮은 파일 이름)] — 지금 있는 폴더·오래된 문서·들어오는 자리는 뺌.
        견주는 글 = 파일 이름(무겁게) + 파일 앞부분 + 쪽지·공문 제목. 쪽지 본문은 넣지 않음 (첨부가 여럿이면 모두 같은 쪽으로 끌려서;
        본문에 폴더 이름이 나오는 건 '쪽지 글' 근거가 따로 봄)."""
        model = self.sim_model()
        if not model:
            return []
        here = _dir(rel) if rel else None
        body = " ".join(x for x in (file_text or (tidysim.head_text(self.db, self.root, rel) if rel else ""),
                                    (it or {}).get("title")) if x)
        got = model.query(tidysim.features(name, body), k=k, skip={rel} if rel else (),
                          dir_ok=lambda d: d != here and d in self.dirs)
        return [(d, s, _name(best) if best else "") for d, s, best in got]

    def rank(self, name, rel=None, item_id=None, sender="", text="", ts=None, limit=3, recent=(), file_text=""):
        """들어갈 만한 폴더 [{dir, how, why, score}] 점수 순 (AI 없이, 바로 답함).
        rel = 업무 폴더 안 파일이면 그 경로(지금 폴더는 빼고), item_id·sender·text = 쪽지·공문에서 온 파일이면 그 정보,
        recent = [📁 저장] 추천 칩을 채울 '최근 저장한 곳', file_text = 읽어 둔 파일 앞부분 (업무 폴더 안 파일은 색인에서 읽음).
        닮음은 근거에 더하거나(SIM_BONUS) 근거 없는 폴더면 '비슷한 파일'로 (모듈 설명)."""
        ts = ts or time.time()
        here = _dir(rel) if rel else None
        stem, ext = _split(name)
        iid = item_id or (self.attach_by_path.get(rel) if rel else None)
        it = self.item(iid) if iid else None
        sender = sender or _sender_of(it)
        memo = " ".join(x for x in (text, (it or {}).get("title"), (it or {}).get("body")) if x)
        cands = {}

        def add(d, kind, why, how=None, bonus=0):
            d = (d or "").strip("/")
            if not d or d == here:
                return
            score = SCORE[kind] + bonus
            old = cands.get(d)
            if not old or score > old[0]:
                cands[d] = (score, how or kind, why)

        same = [x for x in self.base_dirs.get((base_name(stem), ext), []) if x[2] != rel and x[1] != here]
        if same:   # ① 같은 문서 (가장 최근에 고친 판이 있는 곳)
            add(self._year(max(same)[1], ts), "같은 문서", "같은 문서의 다른 판이 있는 곳")
        form = fileorg.match_folder(stem, [f for f in self.folders if f[0] == fileorg.FORM_FOLDER])
        if form:   # ② '양식' 은 출처보다 먼저 (빈 서식은 따로 모으기로 함, 0.6.36)
            add(self.target(form, ts), "양식", "'양식' 낱말", how="낱말")
        counts, why = self._source_dirs(iid)
        for i, (d, _) in enumerate(counts.most_common(2)):   # ③ 같은 쪽지·공문
            add(self._year(d, ts), "출처", why, bonus=-i)
        if memo:   # ⑥ 쪽지 글·제목에 폴더 이름 ("학년부로 제출해 주세요" → …/학년부)
            for d, w in tidyplace.text_dirs(self.dirs, memo)[:3]:
                add(self._year(d, ts), "쪽지 글", f"쪽지에 '{w}'", how="폴더 이름", bonus=min(len(w), 10) / 10)
        by_sender = self.places.sender_dirs(sender, self._present, self.incoming)
        steady = len(by_sender) == 1 and sum(by_sender.values()) >= 2   # 늘 한 폴더에 둠 → 저절로 옮겨도 됨
        for i, (d, _) in enumerate(by_sender.most_common(2)):   # ⑤ 같은 선생님이 보낸 첨부를 둔 곳
            add(self._year(d, ts), "보낸 사람" if steady else "가끔 보낸 곳", f"{sender} 선생님 첨부를 둔 곳",
                how="보낸 사람", bonus=-i)
        learned = self.places.by_key.get(tidyplace.name_key(stem), Counter())
        for i, (d, _) in enumerate(learned.most_common(2)):   # ④ 비슷한 이름을 전에 둔 곳
            add(self._year(d, ts), "전에 둔 곳", "비슷한 이름 파일을 전에 둔 곳", bonus=-i)
        for d, w in tidyplace.text_dirs(self.dirs, stem)[:2]:   # ⑦ 파일 이름에 폴더 이름
            add(self._year(d, ts), "파일 이름", f"이름에 '{w}'", how="폴더 이름", bonus=min(len(w), 10) / 10)
        hint = self._hint(rel, it)
        cat = fileorg.match_folder(stem, self.folders) or (fileorg.match_folder(hint, self.folders) if hint else None)
        if cat:   # ⑧ 분류 폴더 목록 낱말
            add(self.target(cat, ts), "낱말", f"'{cat}' 낱말")
        if self._is_official(it):   # ⑨ 공문으로 온 첨부 → 지금 있는 '공문' 폴더 (선생님 12-11 "추천 내용도 공문으로 분류되지 않음")
            for i, d in enumerate(self._official_dirs()[:2]):
                add(self._year(d, ts), "낱말", "공문으로 온 첨부", how="낱말", bonus=0.5 - i)
        for i, d in enumerate(recent):
            if self.is_place(d) and (self.root / d).is_dir():
                add(d, "최근", "최근 저장한 곳", bonus=-i)
        for d, sim, best in self.similar(name, rel, it, file_text=file_text, k=max(limit, 3) + 2):
            d = self._year(d, ts)
            like = f"비슷한 파일: {best}" if best else "비슷한 파일이 있는 곳"
            if d in cands:   # 근거도 있고 닮기도 함 → 더함
                score, how, why = cands[d][:3]   # 12-10 점검 고-3: 같은 폴더에 비슷한 파일이 둘이면 4칸(sim 붙음) → 500
                cands[d] = (round(score + SIM_BONUS * sim, 1), how, f"{why} · {like}", *cands[d][3:])
            elif d and d != here:
                cands[d] = (round(min(SCORE["비슷한 파일"] + SIM_SPAN * sim, AUTO_OK - 1), 1), "비슷한 파일", like, sim)
        out = sorted(({"dir": d, "how": v[1], "why": v[2], "score": v[0], **({"sim": v[3]} if len(v) > 3 else {})}
                      for d, v in cands.items()), key=lambda c: (-c["score"], c["dir"]))
        return out[:limit] if limit else out

    @staticmethod
    def _is_official(it):
        """쪽지·공문이 공문인지: 에듀파인에서 왔거나, 공문 번호가 있거나, 제목에 '공문'이 있음."""
        if not it:
            return False
        try:
            docs = json.loads(it.get("doc_numbers") or "[]")
        except (ValueError, TypeError):
            docs = []
        return it.get("source") == "edufine" or bool(docs) or "공문" in (it.get("title") or "")

    def _official_dirs(self):
        """업무 폴더에 실제로 있는 이름에 '공문'이 든 폴더 (파일이 많은 곳 먼저)."""
        found = [(n, d) for d, n in self.dirs.items() if d and "공문" in d.split("/")[-1] and self.is_place(d)]
        return [d for _, d in sorted(found, key=lambda x: (-x[0], x[1]))]

    def _best(self, name, rel, item_id, ts, file_text=""):
        """(폴더, 어떻게) — AUTO_OK 넘는 근거면 바로, 근거 없이 닮기만 하면 ('비슷한 파일' = 묻기), 아니면 None (AI 로)."""
        got = self.rank(name, rel=rel, item_id=item_id, ts=ts, limit=1, file_text=file_text)
        if not got:
            return None
        top = got[0]
        if top["score"] >= AUTO_OK:
            return top["dir"], top["how"]
        if top["how"] == "비슷한 파일" and top.get("sim", 0) >= ASK_SIM:
            return top["dir"], "비슷한 파일"
        return None

    def _ask_ai(self, left, ask, max_calls):
        """left = [(열쇠, 파일 이름, 짧은 글, ts)] → {열쇠: (폴더, 'AI')}. AI 에는 파일 이름과 짧은 글만 (학생 이름 가림)."""
        names = [s["name"] for s in self.db.students()]
        cands = [{"i": i, "name": name, "hint": hint} for i, (_, name, hint, _) in enumerate(left)]
        try:
            got, _ = fileorg.classify_with_ai(cands, self.folders, ask, names, max_calls=max_calls)
        except Exception as e:   # AI 가 꺼져 있거나 늦음: 낱말로 정한 것만
            self.db.log(f"정리 도우미 AI 분류 건너뜀: {type(e).__name__}", "warn")
            got = {}
        return {left[i][0]: (self.target(cat, left[i][3]), "AI") for i, cat in got.items()}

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
            if _name(base_dir) == folder_name:   # 이미 그 공문 폴더 (같은 공문의 다른 첨부가 들어간 곳)
                base_dir = _dir(base_dir)
            bundle_dir = f"{base_dir}/{folder_name}" if base_dir else folder_name
            for rel in members:
                how = out[rel][1] if rel in out else "공문 묶음"
                if needs_ask(how):   # AI·유사도로 정한 공문은 묶음 폴더로 가되 여전히 묻기
                    out[rel] = (bundle_dir, how)
                else:
                    out[rel] = (bundle_dir, "공문 묶음" if how in ("낱말", "출처", "폴더 이름", "보낸 사람", "전에 둔 곳") else how)

    def decide(self, rels, ask=None, max_calls=1, now=None):
        """업무 폴더 안 파일 {상대 경로: (들어갈 폴더 상대 경로, 어떻게)} — 못 정한 파일은 빠짐. ts 는 학년도 계산용 (새 파일은 지금)."""
        stat = {rel: m for rel, _, m in self.files}
        out, left = {}, []
        for rel in rels:
            ts = now or stat.get(rel) or time.time()
            got = self._best(_name(rel), rel, None, ts)
            if got:
                out[rel] = got
            else:
                left.append((rel, _name(rel), self._hint(rel, self.item(self.attach_by_path.get(rel))), ts))
        if left and ask:
            out.update(self._ask_ai(left, ask, max_calls))
        self._bundle_official_docs(rels, out, stat, now)
        return out

    def place(self, names, item=None, ask=None, max_calls=1, now=None, texts=None):
        """업무 폴더 밖에서 들어오는 파일 이름들 (쿨메신저·에듀파인·텔레그램 첨부) → {번호: (들어갈 폴더, 어떻게)}.
        texts = 이름과 같은 순서로 읽어 둔 파일 앞부분 (없어도 됨). 모르면 빠짐 (부르는 쪽이 '받은 파일'에 둠). AI 는 남은 것만 한 번."""
        now = now or time.time()
        iid = (item or {}).get("id")
        it = self.item(iid) if iid else item
        out, left = {}, []
        for i, name in enumerate(names):
            got = self._best(name, None, iid, now, file_text=(texts[i] if texts and i < len(texts) else ""))
            if got:
                out[i] = got
            else:
                hint = self._hint(None, it)
                left.append((i, name, f"쪽지: {hint[:80]}" if hint else "", now))
        if left and ask:
            out.update(self._ask_ai(left, ask, max_calls))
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


def _safe_dir(d):
    return bool(d) and ".." not in d.split("/") and not d.startswith("/") and "\\" not in d and ":" not in d


def _allowed_dst(dec, rel, dst_dir):
    """선생님이 고른 곳이 폴더 목록 안인지 (공문 묶음 1단계 하위 폴더까지 허용, 바깥 경로는 차단).
    F2: 업무 폴더에 이미 있는 폴더(선생님이 만든 '2026 수행평가' 등, 들어오는 자리·오래된 문서 빼고)도 됨."""
    if not _safe_dir(dst_dir):
        return False
    parts = dst_dir.split("/")
    if dec.is_place(dst_dir) and (dec.root / dst_dir).is_dir() and not (dec.root / dst_dir).is_symlink():
        return True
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
            if tgt and tgt != e["target"] and not _allowed_dst(dec, e["path"], tgt):   # 추천한 곳은 그대로 됨
                raise TidyError("고를 수 있는 폴더가 아닙니다. 폴더 목록에 있는 곳만 고르세요")
        if not tgt or tgt == _dir(e["path"]):
            continue
        dst = _free(dec.root, f"{tgt}/{e['name']}", taken)
        moves.append({"src": e["path"], "dst": dst, "size": e["size"], "mtime": e["mtime"],
                      "renamed": _name(dst) != e["name"], "why": e["how"]})
    return moves
