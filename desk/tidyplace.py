"""F2 '정하는 법 하나' (12-08): 선생님이 전에 둔 실제 폴더로 배우고 추천하기.

선생님 2026-12-08 결정 ① '선생님 폴더를 배워 그대로 씀'(큰 옮기기 없음) — 앱이 아는 '분류 폴더 목록' 이름만이 아니라
업무 폴더에 실제로 있는 폴더 경로(선생님이 만든 '2026 수행평가' 포함)로 배우고 추천합니다(검토 7).
- 배우는 곳은 옮긴 기록 둘뿐(검토 8): 첨부 기록(attach_files, 지금 자리) · 정리 기록의 '직접' 옮김(auto_tidy).
  추천이 맞았는지 기록(file_feedback)은 관련 자료 순서에만 씀.
- 들어오는 자리(맨 위·받은 파일·쿨메신저 받은 파일 폴더·에듀파인 받은 공문)와 이전 판·격리·오래된 문서·정리 도구 폴더는
  배우지도 추천하지도 않음. 11월 30일 도구가 쿨메신저 폴더 안에 만든 번호 폴더도 여기에 걸려 배우지 않음.
- 작년 폴더('2025 수행평가', '2025학년도/평가')로 배운 자리는 그 파일의 학년도 폴더로 바꿔 씀('2026 수행평가').
Decider(tidydecide.py)가 이 재료로 순위를 매김. 파일을 열지 않고 이름·경로·기록만 씀.
"""

import re
from collections import Counter
from pathlib import Path

from . import attachfile, fileorg
from .tidybase import INBOX_DIR, PREV_DIR, _skip_dir, base_name

LEARN_ROWS = 3000          # 배울 때 읽는 기록 수 (새 것부터)
SENDER_ROWS = 80
MIN_LEAF = 2               # 쪽지 글 속 폴더 이름: 이 글자 수 이상
PLAIN_LEAVES = {"기타", "자료", "문서", "파일", "새폴더", "임시", "백업", "보관", "사본", "복사본", "다운로드"}
_YEAR_HEAD = re.compile(r"^(\s*)(20\d\d)(?!\d)")
# 쿨메신저 받은 파일 폴더 이름 ('쿨메신저 받은파일'·'쿨메신저 받은 파일'): 레지스트리로 자리를 못 읽어도 들어오는 자리로 봄
# (가상 교사 점검 378-2: 첫 추천 칩이 그 파일이 이미 있는 '쿨메신저 받은 파일' 이었음)
COOL_IN = re.compile(r"^\s*쿨\s*메신저.*받은")


def incoming_dirs(root, download_dir=None):
    """들어오는 자리 (업무 폴더 기준 상대 경로): 에듀파인 받은 공문, 업무 폴더 안의 쿨메신저 받은 파일 폴더."""
    out = {attachfile.EDU_DIR}
    if download_dir:
        try:
            d = download_dir()
            rel = Path(d).resolve().relative_to(Path(root).resolve()) if d else None
            if rel is not None and rel.parts:
                out.add(rel.as_posix())
        except Exception:   # 윈도우가 아니거나 레지스트리를 못 읽음·업무 폴더 밖
            pass
    return out


def is_incoming(rel_dir, incoming=()):
    """아직 분류 전인 들어오는 자리인지 ('받은 파일'·쿨메신저 받은 파일 폴더·에듀파인 받은 공문)."""
    parts = (rel_dir or "").split("/")
    if any(p == INBOX_DIR or COOL_IN.match(p) for p in parts):
        return True
    return any(rel_dir == d or rel_dir.startswith(d + "/") for d in incoming)


def place_ok(rel_dir, incoming=()):
    """배우고 추천할 만한 폴더인지 (맨 위·받은 파일·이전 판·격리·들어오는 자리·오래된 문서가 아님)."""
    if not rel_dir:
        return False
    parts = rel_dir.split("/")
    if any(p == INBOX_DIR or p == PREV_DIR or _skip_dir(p) or COOL_IN.match(p) for p in parts):
        return False
    if fileorg.old_place(parts):
        return False
    return not any(rel_dir == d or rel_dir.startswith(d + "/") for d in incoming)


def for_year(rel_dir, year):
    """해 이름이 붙은 폴더를 그 학년도로: '2025 수행평가' → '2026 수행평가', '2025학년도/평가' → '2026학년도/평가'.
    해가 붙은 가장 바깥 폴더 하나만 바꿈 (오래된 문서 읽기와 같은 기준)."""
    parts = (rel_dir or "").split("/")
    for i, p in enumerate(parts):
        y = fileorg.folder_year(p)
        if y is not None:
            if y != year:
                parts[i] = _YEAR_HEAD.sub(lambda m: f"{m.group(1)}{year}", p, count=1)
            break
    return "/".join(parts)


def leaf_word(rel_dir):
    """폴더 이름에서 앞의 해·번호를 뗀 낱말 ('2026 수행평가' → '수행평가', '01 시험·평가' → '시험·평가')."""
    leaf = (rel_dir or "").rsplit("/", 1)[-1]
    w = re.sub(r"^\s*(20\d\d\s*학년도|20\d\d)[\s._\-]*", "", leaf)
    w = re.sub(r"^\s*\d{1,3}[\s._\-]+", "", w)
    return w.strip()


def name_key(stem):
    """비슷한 이름 알아보기: 판 표시·숫자·연도·괄호를 뗀 이름 ('2026 수행평가 채점기준(수정)' → '수행평가채점기준')."""
    t = base_name(stem)
    t = re.sub(r"\[[^\]]*\]|\([^)]*\)|20\d\d\s*학년도|20\d\d|\d+", "", t)
    return re.sub(r"[\s·,.\-_'\"「」『』<>]+", "", t)[:40]


def _rel(root_real, path):
    try:
        return Path(path).resolve().relative_to(root_real).as_posix()
    except (ValueError, OSError):
        return None


class Places:
    """옮긴 기록 둘에서 배운 '선생님이 전에 둔 곳' (지금 그 자리에 있는 파일만)."""

    def __init__(self, db, root, present, incoming):
        self.db, self.root = db, Path(root)
        real = self.root.resolve()
        self.by_key = {}        # 이름 낱말 → Counter(폴더)
        self.by_item = {}       # 쪽지 id → Counter(폴더)
        self._senders = {}
        rows = []
        attachfile.ensure_schema(db)
        for r in db.query("SELECT item_id, path FROM attach_files WHERE path IS NOT NULL ORDER BY id DESC LIMIT ?",
                          (LEARN_ROWS,)):
            rows.append((_rel(real, r["path"]), r["item_id"]))
        try:
            for r in db.query("SELECT dst FROM auto_tidy WHERE root IN (?, ?) AND how = '직접' AND state = 'moved' "
                              "ORDER BY id DESC LIMIT ?", (str(self.root), str(real), LEARN_ROWS)):
                rows.append((r["dst"], None))
        except Exception:   # 정리 기록 표가 아직 없음
            pass
        for rel, iid in rows:
            if not rel or rel not in present or "/" not in rel:
                continue
            d = rel.rsplit("/", 1)[0]
            if not place_ok(d, incoming):
                continue
            key = name_key(Path(rel).stem)
            if len(key) >= 4:
                self.by_key.setdefault(key, Counter())[d] += 1
            if iid:
                self.by_item.setdefault(iid, Counter())[d] += 1

    def sender_dirs(self, sender, present, incoming):
        """같은 선생님이 보낸 쪽지의 첨부가 지금 있는 폴더 (많이 둔 곳부터)."""
        if not sender:
            return Counter()
        if sender in self._senders:
            return self._senders[sender]
        real = self.root.resolve()
        out = Counter()
        rows = self.db.query(
            "SELECT a.path AS path FROM attach_files a JOIN items i ON i.id = a.item_id "
            "WHERE i.body LIKE ? ORDER BY a.id DESC LIMIT ?", (f"%(보낸 사람: {sender})%", SENDER_ROWS))
        for r in rows:
            rel = _rel(real, r["path"])
            if rel and rel in present and "/" in rel:
                d = rel.rsplit("/", 1)[0]
                if place_ok(d, incoming):
                    out[d] += 1
        self._senders[sender] = out
        return out


def text_dirs(dirs, text):
    """쪽지 글·제목·파일 이름에 폴더 이름(해·번호 뗀 낱말)이 그대로 나오는 폴더 [(폴더, 낱말)] — 긴 낱말부터."""
    key = fileorg._norm(text)
    if not key:
        return []
    out = []
    for d in dirs:
        w = leaf_word(d)
        n = fileorg._norm(w)
        if len(n) >= MIN_LEAF and n not in PLAIN_LEAVES and not fileorg.YEAR_DIR.match(w) and n in key:
            out.append((d, w))
    out.sort(key=lambda x: -len(fileorg._norm(x[1])))
    return out
