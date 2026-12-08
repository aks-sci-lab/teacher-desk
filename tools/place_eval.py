"""들어갈 폴더 추천 기법 견주기 (F2, 선생님 2026-12-08 "여러가지 유사도 측정 기법 중에 제일 적당한거 골라봐").

파일 하나를 숨기고 나머지로 그 파일의 원래 폴더를 1등(top-1)·3등 안(top-3)에 맞히는 비율을 기법마다 잼.
- 가짜 업무 폴더(기본): 선생님 업무 폴더 구조(앱 '2026학년도/분류' + 선생님 '2026 수행평가' 등)를 본뜬 가짜 파일 이름·글.
  실제 이름·글은 쓰지 않음 (가짜 이름 김가온·이하늘).
- 실제 색인(--db): 이 PC 의 data/desk.db 를 읽기 전용으로 열어 숫자(맞힌 비율·시간)만 출력. 파일 이름·글은 출력하지 않음.
- 임베딩(--embed-url): OpenAI 모양 /v1/embeddings 주소 (이 PC 의 LM Studio 등). 글은 그 주소로만 감 — 이 PC 안 주소만 쓰기.
실행: python tools/place_eval.py [--db data/desk.db] [--embed-url http://127.0.0.1:1234/v1/embeddings --embed-model 이름]
"""

import argparse
import json
import math
import random
import re
import sqlite3
import sys
import time
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from desk import tidysim  # noqa: E402

# ---------------- 가짜 업무 폴더 ----------------
COMMON = ["2026학년도", "학년", "선생님", "제출", "안내", "협조", "관련", "운영", "계획", "결과", "학생", "학교", "담당", "부탁드립니다",
          "확인", "바랍니다", "자료", "1학기", "2학기", "일정"]
FOLDERS = {
    "2026학년도/공문·안내": (["학교폭력 예방교육", "개인정보보호 교육", "청렴 연수", "복무 점검", "학교 안전점검", "감염병 예방", "정보공시"],
                       ["공문", "안내", "알림", "협조 요청", "시행 안내"], ["교육청", "시행", "공문", "붙임", "회신"]),
    "2026학년도/과학과·협의회": (["교과협의회", "과학과 협의회", "실험실 안전", "과학실 물품", "과학 동아리"],
                          ["회의록", "협의록", "결과 보고", "계획"], ["협의", "참석자", "실험", "과학실", "시약"]),
    "2026학년도/담임·학급": (["학급 운영", "학부모 상담", "학생 상담", "생활기록부 점검", "출결 확인", "학급 시간표"],
                        ["기록", "계획", "명단", "점검표"], ["담임", "학급", "상담", "출결", "학부모"]),
    "2026학년도/평가": (["성적 처리", "성적 일람표", "평가 결과 분석", "학업성적관리위원회"],
                    ["결과", "회의록", "분석", "자료"], ["성적", "평가", "학업성적", "위원회", "산출"]),
    "2026학년도/행사·체험학습": (["수학여행", "현장체험학습", "체육대회", "학교 축제", "졸업식"],
                          ["계획서", "안내문", "명단", "결과 보고"], ["행사", "체험", "버스", "안전교육", "인솔"]),
    "2026학년도/양식": (["참가 신청서", "개인정보 동의서", "확인서", "별지 서식", "출장 신청서"],
                    ["양식", "서식", "별지"], ["서명", "작성", "기재", "성명", "날짜"]),
    "2026 교육과정": (["교육과정 편제표", "과목 선택 안내", "교육과정 위원회", "고교학점제 운영", "학점 이수"],
                  ["편제표", "안내", "회의록", "계획"], ["교육과정", "편제", "학점", "과목", "이수"]),
    "2026 수행평가": (["수행평가 채점기준표", "수행평가 계획", "실험 보고서 평가", "수행평가 결과", "논술형 수행평가"],
                  ["채점기준표", "계획", "결과", "루브릭"], ["수행평가", "채점", "루브릭", "보고서", "배점"]),
    "2026 시험": (["중간고사 문항정보표", "기말고사 이원목적분류표", "시험 감독 배정", "고사 원안", "정기고사 운영"],
                ["문항정보표", "분류표", "배정표", "원안"], ["고사", "문항", "감독", "시험지", "출제"]),
    "2026 평가계획서": (["1학기 평가계획서", "2학기 평가계획서", "평가 계획 수정", "과목별 평가계획"],
                   ["평가계획서", "수정본", "계획"], ["평가계획", "반영 비율", "성취기준", "평가 요소", "지필"]),
    "공동교육과정": (["공동교육과정 운영", "온라인 공동교육과정", "공동교육과정 수강 신청", "거점학교 협의"],
               ["계획", "신청서", "안내", "결과"], ["공동교육과정", "거점", "수강", "온라인", "이동"]),
    "2026 공문모음": (["교원 연수", "출장 협조", "자료 제출 요청", "조사 협조", "교육청 공모"],
                  ["공문", "협조 요청", "알림"], ["교육청", "공문", "붙임", "기한", "제출"]),
}


GENERIC = ["붙임{n}", "붙임 {n}. 양식", "참고자료", "scan_{n:03d}", "회의록", "안내문", "자료{n}", "제출 양식", "최종", "새 문서 {n}"]
NEAR = {  # 이웃 폴더 (주제 낱말이 서로 섞임)
    "2026학년도/평가": ["2026 수행평가", "2026 시험", "2026 평가계획서"],
    "2026 수행평가": ["2026학년도/평가", "2026 평가계획서"],
    "2026 시험": ["2026학년도/평가", "2026 평가계획서"],
    "2026 평가계획서": ["2026 수행평가", "2026 시험", "2026 교육과정"],
    "2026학년도/공문·안내": ["2026 공문모음"],
    "2026 공문모음": ["2026학년도/공문·안내"],
    "2026 교육과정": ["공동교육과정", "2026 평가계획서"],
    "공동교육과정": ["2026 교육과정"],
    "2026학년도/양식": ["2026학년도/행사·체험학습", "2026학년도/공문·안내"],
    "2026학년도/행사·체험학습": ["2026학년도/양식"],
    "2026학년도/담임·학급": ["2026학년도/양식"],
    "2026학년도/과학과·협의회": ["2026학년도/평가"],
}


JOSA = ["을", "를", "의", "에", "은", "는", "이", "가", "로", "와", "에서", "에 대한", "관련"]


def josa(w, rnd):
    """실제 글처럼 조사·띄어쓰기를 흐트러뜨림 ('수행평가' → '수행 평가를')."""
    if len(w) >= 4 and rnd.random() < 0.2:
        w = w[:2] + " " + w[2:]
    return w + rnd.choice(JOSA) if rnd.random() < 0.5 else w


def fake_corpus(seed=7, per=14, hard=True):
    """[(상대 경로, 글, 쪽지 제목)] 가짜 업무 폴더.
    hard: 폴더 크기 들쭉날쭉(3~40), 4분의 1은 뜻 없는 이름(붙임1·scan_003), 글의 3분의 1은 이웃 폴더 낱말, 5%는 엉뚱한 폴더에 둔 파일."""
    rnd = random.Random(seed)
    out = []
    names = list(FOLDERS)
    for d, (topics, kinds, words) in FOLDERS.items():
        n_files = rnd.randint(3, 40) if hard else per
        for i in range(n_files):
            topic, kind = rnd.choice(topics), rnd.choice(kinds)
            near = NEAR.get(d, []) if hard else []
            if near and rnd.random() < 0.3:  # 이웃 폴더 주제로 지은 이름
                ntopics, nkinds, _ = FOLDERS[rnd.choice(near)]
                topic = rnd.choice(ntopics)
            mark = rnd.choice(["", "", "_최종", "(수정)", f"_{rnd.randint(1, 3)}반", " 김가온", ""])
            if hard and rnd.random() < 0.25:
                stem = rnd.choice(GENERIC).format(n=rnd.randint(1, 30))
            else:
                stem = f"{rnd.choice(['', '2026 ', '2026학년도 ', '(붙임) '])}{topic} {kind}{mark}"
                if hard and rnd.random() < 0.3:
                    stem = stem.replace(" ", rnd.choice(["_", "", "-"]))
            name = f"{stem}.{rnd.choice(['hwp', 'hwpx', 'pdf', 'xlsx'])}"
            pool = list(words)
            for nd in near:
                pool += rnd.sample(FOLDERS[nd][2], 2)
            body = []
            for _ in range(rnd.randint(2 if hard else 4, 9)):
                w = rnd.sample(pool, 2) + rnd.sample(COMMON, 3) + [topic]
                rnd.shuffle(w)
                if hard:
                    w = [josa(x, rnd) for x in w]
                body.append(" ".join(w) + ".")
            title = rnd.choice([f"[{rnd.choice(['교무부', '연구부', '학생부', '과학과'])}] {topic} 관련 안내",
                                f"{topic} 자료 보내드립니다", "자료 보내드립니다", "확인 부탁드립니다", f"{kind} 제출 요청"])
            home = rnd.choice(names) if hard and rnd.random() < 0.05 else d
            out.append((f"{home}/{name}", " ".join(body), title))
    return out


def queries(rel, text, title, mode):
    name = rel.rsplit("/", 1)[1]
    if mode == "이름만":
        return name
    if mode == "이름+쪽지 제목":
        return f"{name} {title}"
    return f"{name} {text[:400]}"


# ---------------- 기법 ----------------
def words(text):
    return {w for w in re.split(r"[^0-9a-z가-힣]+", (text or "").lower()) if len(w) >= 2}


class Jaccard:
    """낱말 모음 자카드 (선생님이 물으신 기법). 폴더 점수 = 가장 닮은 파일 2개 평균."""
    name = "자카드(낱말)"

    def __init__(self, docs):
        self.docs = [(rel, rel.rsplit("/", 1)[0], words(rel.rsplit("/", 1)[1] + " " + t)) for rel, t in docs]

    def query(self, q, skip):
        qs = words(q)
        per = defaultdict(list)
        for rel, d, s in self.docs:
            if rel != skip and s:
                per[d].append(len(qs & s) / len(qs | s))
        return rank(per)


class Jaccard2(Jaccard):
    name = "자카드(글자 두 개)"

    def __init__(self, docs):
        self.docs = [(rel, rel.rsplit("/", 1)[0], set(tidysim.grams(rel.rsplit("/", 1)[1] + t))) for rel, t in docs]

    def query(self, q, skip):
        qs = set(tidysim.grams(q))
        per = defaultdict(list)
        for rel, d, s in self.docs:
            if rel != skip and s:
                per[d].append(len(qs & s) / len(qs | s))
        return rank(per)


class TfidfChar:
    """글자 두 개 조각 TF-IDF 코사인, 폴더 대표(중심)와 견줌 — desk/tidysim.py 그대로."""
    name = "TF-IDF 글자+낱말·폴더 대표"

    def __init__(self, docs):
        self.m = tidysim.Model([(rel, rel.rsplit("/", 1)[0], tidysim.features(rel.rsplit("/", 1)[1], t)) for rel, t in docs])

    def query(self, q, skip):
        return [d for d, _, _ in self.m.query(tidysim.features("", q), k=0, skip={skip}, min_sim=0)]


class TfidfCharKnn(TfidfChar):
    """같은 조각 무게로 파일 하나하나와 견줘 가장 닮은 파일 2개 평균 (처음 만든 방식)."""
    name = "TF-IDF 글자+낱말·파일끼리"

    def query(self, q, skip):
        qv = tidysim._weigh(tidysim.features("", q), self.m.idf, keep=0)
        per = defaultdict(list)
        for i, rel in enumerate(self.m.paths):
            if rel != skip:
                per[self.m.dirs[i]].append(self.m._dot(qv, i))
        return rank(per)


class TfidfWord:
    name = "TF-IDF 낱말·폴더 대표"

    def __init__(self, docs):
        rows = [(rel, rel.rsplit("/", 1)[0], Counter(words(rel.rsplit("/", 1)[1] + " " + t))) for rel, t in docs]
        self.m = tidysim.Model(rows)

    def query(self, q, skip):
        return [d for d, _, _ in self.m.query(Counter(words(q)), k=0, skip={skip}, min_sim=0)]


class BM25:
    """글자 두 개 조각 BM25 (업무 폴더 찾기와 같은 셈). 폴더 점수 = 가장 높은 파일 2개 평균."""
    name = "BM25(글자 두 개)"

    def __init__(self, docs):
        self.docs = [(rel, rel.rsplit("/", 1)[0], Counter(tidysim.grams(rel.rsplit("/", 1)[1] + " " + t))) for rel, t in docs]
        self.n = len(self.docs)
        self.avg = sum(sum(c.values()) for _, _, c in self.docs) / max(self.n, 1)
        self.df = Counter()
        for _, _, c in self.docs:
            self.df.update(c.keys())

    def query(self, q, skip):
        qg = Counter(tidysim.grams(q))
        k1, b = 1.2, 0.75
        per = defaultdict(list)
        for rel, d, c in self.docs:
            if rel == skip:
                continue
            ln = sum(c.values()) / self.avg
            s = 0.0
            for g in qg:
                tf = c.get(g, 0)
                if tf:
                    idf = math.log(1 + (self.n - self.df[g] + 0.5) / (self.df[g] + 0.5))
                    s += idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * ln))
            per[d].append(s)
        return rank(per)


class Embed:
    """임베딩 코사인 (OpenAI 모양 주소, 이 PC 의 LM Studio 등). 파일마다 한 번 미리 만들어 두는 셈."""
    name = "임베딩"

    def __init__(self, docs, url, model):
        self.url, self.model = url, model
        t = time.time()
        self.docs = [(rel, rel.rsplit("/", 1)[0], v) for (rel, _), v in
                     zip(docs, self.embed([rel.rsplit("/", 1)[1] + " " + tx[:1500] for rel, tx in docs]))]
        self.build_seconds = time.time() - t

    def embed(self, texts, batch=32):
        out = []
        for i in range(0, len(texts), batch):
            body = json.dumps({"model": self.model, "input": texts[i:i + batch]}).encode()
            req = urllib.request.Request(self.url, data=body, headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=120) as r:
                out += [self.unit(d["embedding"]) for d in json.loads(r.read())["data"]]
        return out

    @staticmethod
    def unit(v):
        s = math.sqrt(sum(x * x for x in v)) or 1.0
        return [x / s for x in v]

    def query(self, q, skip, qv=None):
        qv = qv or self.embed([q])[0]
        per = defaultdict(list)
        for rel, d, v in self.docs:
            if rel != skip:
                per[d].append(sum(a * b for a, b in zip(qv, v)))
        return rank(per)


class LeafWords:
    """지금 방식에 가까운 기준: 폴더 이름 낱말이 파일 이름·글에 있으면 (유사도 없이)."""
    name = "폴더 이름 낱말(지금)"

    def __init__(self, docs):
        self.size = Counter(rel.rsplit("/", 1)[0] for rel, _ in docs)
        self.leaf = {d: [w for w in re.split(r"[^가-힣a-z0-9]+", d.rsplit("/", 1)[-1].lower())
                         if len(w) >= 2 and not re.fullmatch(r"20\d\d(학년도)?", w)] for d in self.size}

    def query(self, q, skip):
        q = q.lower()
        scored = [(sum(w in q for w in ws), self.size[d], d) for d, ws in self.leaf.items()]
        return [d for s, _, d in sorted(scored, key=lambda x: (-x[0], -x[1], x[2])) if s > 0]


def rank(per, knn=2):
    scored = [(sum(sorted(v, reverse=True)[:knn]) / knn, d) for d, v in per.items()]
    return [d for s, d in sorted(scored, key=lambda x: (-x[0], x[1])) if s > 0]


def evaluate(method, docs, mode):
    by = Counter(rel.rsplit("/", 1)[0] for rel, _, _ in docs)
    top1 = top3 = n = 0
    t = time.time()
    for rel, text, title in docs:
        d = rel.rsplit("/", 1)[0]
        if by[d] < 3:
            continue
        got = method.query(queries(rel, text, title, mode), rel)
        n += 1
        top1 += bool(got) and got[0] == d
        top3 += d in got[:3]
    ms = (time.time() - t) / max(n, 1) * 1000
    return n, top1, top3, ms


def real_docs(db_path, limit=4000):
    """실제 색인을 읽기 전용으로: [(상대 경로, 본문 앞부분)] — 오래된 문서·받은 파일·이전 판·격리는 뺌. 출력하지 않음."""
    from desk import fileorg
    con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    out = []
    for r in con.execute("SELECT path, summary, substr(text, 1, 1500) AS head FROM folder_files WHERE error IS NULL LIMIT ?", (limit,)):
        rel = r["path"] or ""
        parts = rel.split("/")[:-1]
        if not parts or fileorg.old_place(parts) or any(p in ("받은 파일", "이전 판", "_중복격리") for p in parts):
            continue
        out.append((rel, " ".join(x for x in (r["summary"], r["head"]) if x), ""))
    con.close()
    return out


METHODS = (LeafWords, Jaccard, Jaccard2, BM25, TfidfWord, TfidfCharKnn, TfidfChar)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db")
    ap.add_argument("--easy", action="store_true", help="쉬운 가짜 폴더(뜻 없는 이름·섞임 없음)")
    ap.add_argument("--seeds", type=int, default=5)
    ap.add_argument("--embed-url")
    ap.add_argument("--embed-model", default="")
    a = ap.parse_args()
    sets = [real_docs(a.db)] if a.db else [fake_corpus(seed=s, hard=not a.easy) for s in range(1, a.seeds + 1)]
    files = sum(len(d) for d in sets)
    print(f"재료: {'실제 색인' if a.db else ('쉬운' if a.easy else '어려운') + f' 가짜 업무 폴더 {len(sets)}벌'} 파일 {files}개")
    modes = ("이름만", "이름+글 앞부분") if a.db else ("이름만", "이름+쪽지 제목", "이름+글 앞부분")
    total = {}
    for docs in sets:
        pairs = [(r, t) for r, t, _ in docs]
        methods = []
        for cls in METHODS:
            t = time.time()
            methods.append((cls(pairs), time.time() - t))
        if a.embed_url:
            m = Embed(pairs, a.embed_url, a.embed_model)
            methods.append((m, m.build_seconds))
        for mode in modes:
            for m, build in methods:
                n, t1, t3, ms = evaluate(m, docs, mode)
                k = (mode, m.name)
                o = total.setdefault(k, [0, 0, 0, 0.0, 0.0])
                o[0] += n; o[1] += t1; o[2] += t3; o[3] += ms * n; o[4] += build
    for mode in modes:
        print(f"\n[{mode}]  기법 | 1등 맞힘 | 3등 안 | 한 번 묻는 시간 | 처음 만드는 시간")
        for (md, name), (n, t1, t3, ms, build) in total.items():
            if md == mode:
                print(f"  {name:<20} | {t1 / n:6.1%} | {t3 / n:6.1%} | {ms / n:7.2f}ms | {build / len(sets):6.2f}s  (시험 {n}개)")


if __name__ == "__main__":
    main()
