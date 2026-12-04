"""쿨메신저 사용자 자료 파일(.udb 등)의 '구조만' 보는 도구 — 내용(이름·제목·본문·전화·파일 이름)은 절대 출력하지 않는다.

표준 라이브러리만 써서 학교 PC 에서도 돈다(쿨메신저는 건드리지 않음: 임시 폴더에 복사한 뒤 읽기 전용으로 엶).

    py -X utf8 cool_schema.py <파일 또는 Memo 폴더> [--shape 열이름 ...] [--json 결과.json]

출력하는 것:
- 파일마다: 크기, 머리 종류(SQLite / 그룹맵 / 알 수 없음) — 바이트 내용은 출력 안 함
- 표마다: 열 이름·종류, 색인 이름, 줄 수
- 깃발·종류 열(이름이 Is…·…Type·…Category 등 아래 FLAG_RE)만: 숫자 값별 개수 (값이 20가지 넘으면 개수만)
- 날짜 열(…Date·…Time): 가장 이른·늦은 날짜(일 단위까지만)와 빈 칸 수
- 글자 열: 빈 칸이 아닌 줄 수만
- --shape 로 고른 글자 열만: '모양' 상위 5개 — 한글→가, 영문→a, 숫자→9 로 바꾸고 같은 글자 반복은 하나로 줄임
  (예: 받는 사람 목록이 'a9;a9' 처럼 ; 로 나뉘는지 알아보는 용도. 이름·길이는 드러나지 않음)

출력 금지(코드로 막음): 글자 열의 값, 숫자라도 깃발 목록에 없는 열의 값(사람 번호 등), 바이트 덤프.
"""
import json
import os
import re
import shutil
import sqlite3
import sys
import tempfile
from collections import Counter
from pathlib import Path

SQLITE_MAGIC = b"SQLite format 3\x00"
GROUPMAP_MAGIC = "groupmap file".encode("utf-16-le")
FLAG_RE = re.compile(r"^(Is[A-Z]\w*|\w*Type|\w*Category|AutoLogin|IsHidden|IsDefault|Depth)$")
DATE_RE = re.compile(r"(Date|Time|DateTime|CreateAt)$")
NEVER = re.compile(r"(Name|Body|Text|Title|Sender|Receiver|HP|MemberID|Path|URL|Url|Info|Data|Keyword|List|Key)$")
MAX_DISTINCT = 20
SHAPE_TOP = 5


def q(name):
    return '"' + str(name).replace('"', '""') + '"'


def head_kind(path):
    try:
        with open(path, "rb") as f:
            head = f.read(256)
    except OSError as e:
        return f"읽기 실패({e.strerror})"
    if head.startswith(SQLITE_MAGIC):
        return "SQLite"
    if GROUPMAP_MAGIC in head or b"groupmap file" in head:
        return "그룹맵(조직도) 파일"
    return "알 수 없음"


def shape(v):
    s = v.decode("utf-8", "replace") if isinstance(v, bytes) else str(v)
    s = re.sub(r"[가-힣]+", "가", s)
    s = re.sub(r"[A-Za-z]+", "a", s)
    s = re.sub(r"[0-9]+", "9", s)
    s = re.sub(r"\s+", " ", s)
    s = re.sub(r"[^가a9 ;,|:()\[\]{}<>=&/\\._@#-]", "?", s)
    s = re.sub(r"\?+", "?", s)
    return s[:40]


def day(v):
    """날짜 값 → 'YYYY-MM-DD' (시각은 버림). 모르는 모양이면 None."""
    if v is None or v == "":
        return None
    m = re.match(r"\s*(\d{4})[-./]?(\d{2})[-./]?(\d{2})", str(v))
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else None


def table_report(conn, t, shape_cols):
    cols = conn.execute(f"PRAGMA table_info({q(t)})").fetchall()
    rows = conn.execute(f"SELECT COUNT(*) FROM {q(t)}").fetchone()[0]
    idx = [r[1] for r in conn.execute(f"PRAGMA index_list({q(t)})")]
    out = {"table": t, "rows": rows, "indexes": idx, "columns": []}
    for _, name, typ, *_ in cols:
        c = {"name": name, "type": typ or ""}
        nonempty = conn.execute(f"SELECT COUNT(*) FROM {q(t)} WHERE {q(name)} IS NOT NULL AND {q(name)} != ''").fetchone()[0]
        c["nonempty"] = nonempty
        if FLAG_RE.match(name) and not NEVER.search(name):
            vals = conn.execute(f"SELECT {q(name)}, COUNT(*) FROM {q(t)} GROUP BY {q(name)} LIMIT {MAX_DISTINCT + 1}").fetchall()
            if all(v is None or isinstance(v, (int, float)) or (isinstance(v, str) and re.fullmatch(r"-?\d{1,4}", v))
                   for v, _ in vals):
                c["values"] = {("NULL" if v is None else str(v)): n for v, n in vals} if len(vals) <= MAX_DISTINCT \
                    else f"{MAX_DISTINCT}가지 넘음"
        elif DATE_RE.search(name):
            days = [day(v) for (v,) in conn.execute(f"SELECT {q(name)} FROM {q(t)}")]
            got = sorted(d for d in days if d)
            c["range"] = [got[0], got[-1]] if got else None
            c["unparsed"] = sum(1 for d, (v,) in zip(days, conn.execute(f"SELECT {q(name)} FROM {q(t)}"))
                                if d is None and v not in (None, ""))
        if name in shape_cols:
            cnt = Counter(shape(v) for (v,) in conn.execute(
                f"SELECT {q(name)} FROM {q(t)} WHERE {q(name)} IS NOT NULL AND {q(name)} != ''"))
            c["shapes"] = cnt.most_common(SHAPE_TOP)
        out["columns"].append(c)
    return out


def sqlite_report(path, shape_cols):
    tmp = tempfile.mkdtemp(prefix="cool-schema-")
    try:
        dst = Path(tmp) / "copy.db"
        shutil.copy2(path, dst)
        for ext in ("-wal", "-shm"):
            if os.path.exists(str(path) + ext):
                shutil.copy2(str(path) + ext, str(dst) + ext)
        conn = sqlite3.connect(f"file:{dst}?mode=ro", uri=True)
        try:
            tables = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
            return [table_report(conn, t, shape_cols) for t in tables]
        finally:
            conn.close()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def files_of(target):
    p = Path(target)
    if p.is_dir():   # Memo 폴더: 바로 아래 .udb·.cache (임시 저장 ~… 파일·하위 폴더는 보지 않음)
        return sorted(f for f in p.iterdir() if f.is_file() and not f.name.startswith("~")
                      and f.suffix.lower() in (".udb", ".cache"))
    return [p]


def label(i, f):
    """파일 이름에는 쿨메신저 아이디가 들어 있으므로 출력에선 번호·꼬리 모양만 (예: 파일2 [_LX.udb])."""
    tail = "_LX.udb" if f.name.endswith("_LX.udb") else (".cache" if f.suffix == ".cache" else
                                                         ("이름_이름.udb" if "_" in f.stem else "이름.udb"))
    return f"파일{i} [{tail}]"


def main(argv):
    args, shape_cols, out_json = [], set(), None
    it = iter(argv)
    for a in it:
        if a == "--shape":
            shape_cols.add(next(it))
        elif a == "--json":
            out_json = next(it)
        else:
            args.append(a)
    if not args:
        sys.exit(__doc__)
    report = []
    for target in args:
        for i, f in enumerate(files_of(target), 1):
            kind = head_kind(f)
            item = {"file": label(i, f), "bytes": f.stat().st_size, "kind": kind}
            if kind == "SQLite":
                try:
                    item["tables"] = sqlite_report(f, shape_cols)
                except (sqlite3.DatabaseError, OSError) as e:
                    item["error"] = f"{type(e).__name__}: {e}"
            report.append(item)
    for item in report:
        print(f"\n## {item['file']}  {item['bytes']:,} 바이트  {item['kind']}" + (f"  오류 {item['error']}" if "error" in item else ""))
        for t in item.get("tables", []):
            print(f"- {t['table']}  줄 {t['rows']}  색인 {', '.join(t['indexes']) or '-'}")
            for c in t["columns"]:
                extra = []
                if "values" in c:
                    extra.append(f"값 {c['values']}")
                if "range" in c:
                    extra.append(f"기간 {c['range']} (못 읽은 값 {c['unparsed']})")
                if "shapes" in c:
                    extra.append(f"모양 {c['shapes']}")
                print(f"    {c['name']:<20} {c['type']:<14} 빈칸아님 {c['nonempty']:<6} {'  '.join(extra)}")
    if out_json:
        with open(out_json, "w", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main(sys.argv[1:])
