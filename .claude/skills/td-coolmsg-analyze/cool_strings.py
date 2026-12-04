"""쿨메신저 실행 파일·DLL 에서 글자(문자열)를 읽기만 해서 기능 단서를 찾는 도구 (표준 라이브러리만).

스크래치 폴더에서만 쓴다. 받은 파일은 남의 것이므로 `python -I` 로, 파일이 든 폴더 밖에서 실행.
결과는 화면(또는 스크래치 파일)에만 — 저장소에는 표·열 이름 같은 '사실 요약'만 옮겨 적고 원문 덩어리는 넣지 않는다.

    python -I cool_strings.py sql    <파일…>                 # SQL 문장(CREATE·SELECT·INSERT·UPDATE·DELETE·PRAGMA)
    python -I cool_strings.py tables <파일…>                 # SQL 에 나온 표 이름 → 쓰는 문장 종류 (읽기/쓰기) 요약
    python -I cool_strings.py grep   <정규식> <파일…>        # 글자 찾기 (대소문자 무시)
    python -I cool_strings.py hooks  <파일…>                 # 명령줄 스위치·창 메시지·파이프·뮤텍스·주소 형식·레지스트리 키 후보
"""
import re
import sys

MIN = 4
SQL_RE = re.compile(r"\b(CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX|VIEW|TRIGGER)|SELECT\b.+?\bFROM|INSERT\s+(?:OR\s+\w+\s+)?INTO|"
                    r"UPDATE\s+\S+\s+SET|DELETE\s+FROM|PRAGMA\s+\w+|ALTER\s+TABLE|DROP\s+(?:TABLE|INDEX))", re.I | re.S)
TABLE_RE = re.compile(r"\b(?:FROM|INTO|UPDATE|TABLE(?:\s+IF\s+(?:NOT\s+)?EXISTS)?|JOIN|ON)\s+[\"\[`]?([A-Za-z_][A-Za-z0-9_]*)", re.I)
HOOK_RES = {
    "명령줄 스위치": re.compile(r"(?:^|\s)(?:--?|/)[a-zA-Z][a-zA-Z0-9_-]{1,30}=?"),
    "창 메시지(등록)": re.compile(r"WM_[A-Z_]{3,}|RegisterWindowMessage|UM_[A-Z_]{3,}|WM_COPYDATA"),
    "파이프·뮤텍스·이벤트": re.compile(r"\\\\\.\\pipe\\|Global\\|Local\\|Mutex|CreateEvent|OpenEvent", re.I),
    "주소 형식(URL)": re.compile(r"\b[a-z][a-z0-9+.-]{2,20}://", re.I),
    "레지스트리": re.compile(r"Software\\|HKEY_|SOFTWARE\\", re.I),
    "로컬 포트": re.compile(r"127\.0\.0\.1|localhost", re.I),
}


def strings(data):
    """(오프셋, 'a'|'w', 글자) — ASCII 와 UTF-16LE(윈도우 유니코드) 둘 다."""
    for m in re.finditer(rb"[\x20-\x7e\t\r\n]{%d,}" % MIN, data):
        yield m.start(), "a", m.group().decode("ascii")
    for m in re.finditer(rb"(?:[\x20-\x7e\t\r\n]\x00|[\x00-\xff][\xac-\xd7]){%d,}" % MIN, data):
        try:
            s = m.group().decode("utf-16-le")
        except UnicodeDecodeError:
            continue
        yield m.start(), "w", s


def read(path):
    with open(path, "rb") as f:
        return f.read()


def sql(paths):
    seen = set()
    for p in paths:
        for off, kind, s in strings(read(p)):
            if SQL_RE.search(s):
                key = re.sub(r"\s+", " ", s.strip())
                if key not in seen:
                    seen.add(key)
                    print(f"{p.rsplit('/', 1)[-1]}\t{kind}\t0x{off:x}\t{key[:400]}")


def tables(paths):
    use = {}
    for p in paths:
        for _, _, s in strings(read(p)):
            if not SQL_RE.search(s):
                continue
            verb = s.strip().split(None, 1)[0].upper()
            for t in TABLE_RE.findall(s):
                if t.upper() in ("SELECT", "WHERE", "SET", "VALUES", "AS", "NOT", "EXISTS", "IF"):
                    continue
                use.setdefault(t, set()).add(verb)
    for t in sorted(use, key=str.lower):
        print(f"{t}\t{','.join(sorted(use[t]))}")


def grep(pat, paths):
    rx = re.compile(pat, re.I)
    for p in paths:
        for off, kind, s in strings(read(p)):
            if rx.search(s):
                print(f"{p.rsplit('/', 1)[-1]}\t{kind}\t0x{off:x}\t{s.strip()[:300]}")


def hooks(paths):
    for p in paths:
        found = {}
        for _, _, s in strings(read(p)):
            for name, rx in HOOK_RES.items():
                if rx.search(s):
                    found.setdefault(name, set()).add(s.strip()[:160])
        for name in HOOK_RES:
            for s in sorted(found.get(name, ()))[:60]:
                print(f"{p.rsplit('/', 1)[-1]}\t{name}\t{s}")


if __name__ == "__main__":
    cmd, args = sys.argv[1], sys.argv[2:]
    if cmd == "sql":
        sql(args)
    elif cmd == "tables":
        tables(args)
    elif cmd == "grep":
        grep(args[0], args[1:])
    elif cmd == "hooks":
        hooks(args)
    else:
        sys.exit(__doc__)
