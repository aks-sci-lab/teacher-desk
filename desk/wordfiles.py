"""찾기(Ctrl+K)의 파일 결과에서 친 낱말이 하나도 없는 파일 빼기 (12-28 받은 자료·메신저 점검 S5).
폴더 색인 찾기(folderdoc.search)는 두 글자 조각으로 점수를 매겨 '12/22'·'100%' 에 숫자만 스친 파일이 섞였음.
AI 가 참고 파일을 고를 때는 비슷한 것도 필요하므로 이 거르기는 찾기 창에서만 씀."""
import re

from .folderdoc import norm, query_terms


def _flat(text):
    return re.sub(r"\s+", "", (text or "").lower())


def having_word(db, task, files):
    """낱말이 이름·폴더·본문·요약 어디에든 하나라도 든 파일만. 기호가 든 낱말은 기호까지 같은 것('12/22'·'100%'),
    글자가 두 자 이상 이어지면 기호를 떼고 나눈 말('학부모·상담' → 학부모, 상담)이 든 것도 (12-28 3차 점검: 파일이 0개였음)."""
    marked, plain = [], []
    for w in (task or "").split():
        if re.search(r"[^\w\s]", w):
            marked.append(_flat(w))
            pieces = [p for p in re.split(r"[\W_]+", w) if re.search(r"[^\W\d_]{2}", p)]
        else:
            pieces = [w]
        plain += [norm(t) for p in pieces for t in query_terms(p)]
    if not files or not (marked or plain):
        return files
    paths = [f["path"] for f in files]
    rows = db.query(f"SELECT path, text, summary FROM folder_files WHERE path IN ({','.join('?' * len(paths))})", paths)
    texts = {r["path"]: f"{r['path']}\n{r['text'] or ''}\n{r['summary'] or ''}" for r in rows}

    def has(path):
        text = texts.get(path) or path
        flat, only = _flat(text), norm(text)
        return any(w in flat for w in marked) or any(w in only for w in plain)
    return [f for f in files if has(f["path"])]
