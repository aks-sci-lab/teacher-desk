"""F2 유사도로 들어갈 폴더 찾기 (선생님 2026-12-08 "단순히 추천하지 말고 유사도를 측정해서", "여러 기법 중 제일 적당한거 골라봐",
"파일 정리할때도 이 기준으로").

새로 들어온 파일(이름 + 읽을 수 있으면 앞부분 글 + 쪽지 제목)과 업무 폴더 색인에 이미 있는 파일들을 견줘 닮은 폴더를 점수 순으로 줌.
고른 기법 (tools/place_eval.py, 어려운 가짜 업무 폴더 5벌로 자카드·BM25·낱말 TF-IDF·파일끼리 견주기와 견줘 1등·3등 안 맞힌 비율이 가장 높음):
- 글자 두 개씩 조각(띄어쓰기 뺀 '수행', '행평', '평가' …)을 TF-IDF 로 무게를 줘 코사인 유사도. 형태소 분석기 없이 조사·띄어쓰기가
  달라도 맞고('수행평가를' ≈ '수행 평가'), '2026'·'학년'·'안내' 처럼 어디에나 나오는 조각은 IDF 가 깎음 (자카드는 모든 낱말 무게가 같아 끌려감).
- 폴더 대표(그 폴더 파일들 조각 무게의 합 = 중심)와 견줌. 파일 하나하나와 견주는 것보다 뜻 없는 이름('붙임1')·섞인 폴더에 강함.
  까닭은 그 폴더에서 가장 닮은 파일 하나 ('비슷한 파일: ○○.hwp'). 파일 이름은 글보다 무겁게(NAME_WEIGHT).
- 재료는 이미 만든 색인(folder_files)의 이름·요약·본문 앞부분만 — 파일을 새로 열지 않음. 오래된 문서·들어오는 자리·이전 판·격리 폴더는
  추천에서 뺌. AI 를 부르지 않아 바로 답함. 색인 판 번호(folder_index_version)가 바뀔 때만 다시 만듦.
- 유사도만으로는 저절로 옮기지 않음 (가짜 자료에서 점수가 높아도 열에 하나는 틀림) → tidydecide 가 다른 근거와 맞을 때만 자동, 아니면 묻기.
"""

import math
import re
import sys
import threading
from array import array
from collections import Counter

TEXT_HEAD = 1500        # 본문은 앞부분만 (공문 제목·목적이 앞에 있음, 메모리·속도)
NAME_WEIGHT = 3         # 파일 이름 조각은 본문보다 이만큼 무겁게
WORD_WEIGHT = 2         # 글자 두 개 조각에 더해 낱말(띄어쓰기 단위)도 이만큼 (가짜 폴더에서 1등 맞힘 +2~4%)
FEATS_PER_FILE = 120    # 파일마다 무게 큰 조각만 남김 (메모리: 3,000개에 몇 MB)
FEATS_PER_DIR = 400     # 폴더 대표도 무게 큰 조각만
MIN_SIM = 0.12          # 이보다 닮지 않았으면 추천하지 않음
_NORM = re.compile(r"[^0-9a-z가-힣]")
_WORD = re.compile(r"[^0-9a-z가-힣]+")
_NAME_NOISE = re.compile(r"\[[^\]]*\]|\([^)]*\)|_?(최+종|수정본?|사본|복사본|v\d+)|\.[A-Za-z0-9]{1,5}$", re.I)

_cache = {}
_lock = threading.Lock()


def norm(text):
    return _NORM.sub("", (text or "").lower())


def grams(text):
    s = norm(text)
    return [s[i:i + 2] for i in range(len(s) - 1)] if len(s) > 1 else ([s] if s else [])


def words(text):
    return [w for w in _WORD.split((text or "").lower()) if len(w) >= 2]


def features(name="", text="", summary=""):
    """{조각: 세기} — 글자 두 개 조각 + 낱말('w:' 붙임, WORD_WEIGHT 배). 이름(판 표시·괄호·확장자 뗌)은 NAME_WEIGHT 배."""
    c = Counter()
    name = _NAME_NOISE.sub(" ", name or "")
    body = " ".join(x for x in (summary, (text or "")[:TEXT_HEAD]) if x)
    for g in grams(name):
        c[g] += NAME_WEIGHT
    for w in words(name):
        c["w:" + w] += NAME_WEIGHT * WORD_WEIGHT
    for g in grams(body):
        c[g] += 1
    for w in words(body):
        c["w:" + w] += WORD_WEIGHT
    return c


def _weigh(counts, idf, keep=FEATS_PER_FILE):
    """세기 → (1+log 세기)·IDF, 무게 큰 조각 keep 개, 길이 1로."""
    v = {g: (1 + math.log(n)) * idf.get(g, 0.0) for g, n in counts.items()}
    v = {g: w for g, w in v.items() if w > 0}
    if keep and len(v) > keep:
        v = dict(sorted(v.items(), key=lambda x: -x[1])[:keep])
    s = math.sqrt(sum(w * w for w in v.values())) or 1.0
    return {g: w / s for g, w in v.items()}


def _unit(v, keep=0):
    if keep and len(v) > keep:
        v = dict(sorted(v.items(), key=lambda x: -x[1])[:keep])
    s = math.sqrt(sum(w * w for w in v.values() if w > 0)) or 1.0
    return {g: w / s for g, w in v.items() if w > 0}


class Model:
    """색인 파일들의 조각 무게와 폴더 대표(중심). docs = [(상대 경로, 폴더, 조각 세기)]."""

    def __init__(self, docs):
        n = len(docs)
        df = Counter()
        for _, _, c in docs:
            df.update(c.keys())
        self.idf = {sys.intern(g): math.log((n + 1) / (k + 1)) + 1 for g, k in df.items()}
        self.paths, self.dirs, self._keys, self._vals = [], [], [], []
        self.members = {}
        sums = {}
        for rel, d, c in docs:
            v = _weigh(c, self.idf)
            i = len(self.paths)
            self.paths.append(rel)
            self.dirs.append(d)
            self._keys.append(tuple(sys.intern(g) for g in v))
            self._vals.append(array("f", v.values()))
            self.members.setdefault(d, []).append(i)
            acc = sums.setdefault(d, Counter())
            for g, w in v.items():
                acc[g] += w
        self.index = {rel: i for i, rel in enumerate(self.paths)}
        self.sums = {d: dict(sorted(acc.items(), key=lambda x: -x[1])[:FEATS_PER_DIR]) for d, acc in sums.items()}
        self.cent = {d: _unit(v) for d, v in self.sums.items()}

    def vec(self, i):
        return dict(zip(self._keys[i], self._vals[i]))

    def _dot(self, q, i):
        return sum(q.get(g, 0.0) * w for g, w in zip(self._keys[i], self._vals[i]))

    def query(self, counts, k=3, skip=(), min_sim=MIN_SIM, dir_ok=None):
        """[(폴더, 점수 0~1, 가장 닮은 파일 경로)] 점수 순. skip = 빼고 볼 파일 경로 (자기 자신: 그 폴더 대표에서도 뺌),
        dir_ok(폴더) 가 False 인 폴더(오래된 문서·들어오는 자리)는 뺌."""
        q = _weigh(counts, self.idf, keep=0)
        if not q:
            return []
        minus = {}
        for p in skip or ():
            i = self.index.get(p)
            if i is not None:
                minus.setdefault(self.dirs[i], []).append(i)
        out = []
        for d, c in self.cent.items():
            if dir_ok is not None and not dir_ok(d):
                continue
            if d in minus:   # 자기 자신을 뺀 폴더 대표
                left = [i for i in self.members[d] if i not in minus[d]]
                if not left:
                    continue
                acc = Counter(self.sums[d])
                for i in minus[d]:
                    acc.subtract(self.vec(i))
                c = _unit(dict(acc))
            score = sum(w * c.get(g, 0.0) for g, w in q.items())
            if score >= min_sim and score > 0:
                out.append([d, round(score, 4), ""])
        out.sort(key=lambda x: (-x[1], x[0]))
        out = out[:k] if k else out
        drop = set(skip or ())
        for row in out[:max(k, 3)]:   # 까닭: 그 폴더에서 가장 닮은 파일
            best = max((i for i in self.members[row[0]] if self.paths[i] not in drop),
                       key=lambda i: self._dot(q, i), default=None)
            row[2] = self.paths[best] if best is not None else ""
        return [tuple(r) for r in out]


def load(db, root, place_ok=None):
    """지금 업무 폴더 색인으로 만든 Model (색인 판 번호가 같으면 다시 쓰기). 색인이 비었으면 None."""
    from . import folderdoc
    from .tidybase import index_key_for
    folderdoc.ensure_schema(db)
    key = index_key_for(db, root)
    row = db.one("SELECT n FROM folder_index_version WHERE id = 1")
    ver = (key, row["n"] if row else 0)
    with _lock:
        hit = _cache.get("model")
        if hit and hit[0] == ver:
            return hit[1]
        docs = []
        for r in db.query("SELECT path, summary, substr(text, 1, ?) AS head FROM folder_files "
                          "WHERE folder = ? AND error IS NULL", (TEXT_HEAD, key)):
            rel = r["path"] or ""
            if "/" not in rel:
                continue
            d = rel.rsplit("/", 1)[0]
            docs.append((rel, d, features(rel.rsplit("/", 1)[1], r["head"] or "", r["summary"] or "")))
        model = Model(docs) if docs else None
        _cache["model"] = (ver, model)
        return model


def head_text(db, root, rel):
    """색인에 있는 파일의 요약·본문 앞부분 (없으면 '')."""
    from .tidybase import index_key_for
    try:
        r = db.one("SELECT summary, substr(text, 1, ?) AS head FROM folder_files WHERE folder = ? AND path = ?",
                   (TEXT_HEAD, index_key_for(db, root), rel))
    except Exception:  # 색인 표가 아직 없음
        return ""
    return " ".join(x for x in (r["summary"], r["head"]) if x) if r else ""


def file_head(path, max_bytes=30 * 1024 * 1024):
    """업무 폴더 밖에서 들어온 파일(쿨메신저·텔레그램 첨부)의 앞부분 글. 못 읽는 모양·큰 파일·오류면 ''."""
    from pathlib import Path

    from . import folderdoc
    p = Path(path)
    try:
        if p.stat().st_size > max_bytes:
            return ""
        return (folderdoc.read_text(p) or "")[:TEXT_HEAD]
    except Exception:  # 모양이 다양함 (hwp·pdf·zip 오류 등): 이름만으로
        return ""
