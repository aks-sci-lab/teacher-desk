"""출결 자료 점검: 이 PC 의 실제 자료(data/desk.db)로 월별 통계가 맞는지 대조 (0.6.30).

학교 PC 에서:  py -I -X utf8 tools\\attendance_check.py 2026-11
  (달을 안 쓰면 이번 달, 다른 폴더에 두었으면 DESK_ROOT 에 앱 폴더)
앱 화면 출결 → 월별 통계·출석부를 열면 자동으로 하는 점검과 같습니다. 앱이 켜져 있어도 됩니다.
자료는 읽기만 하고 바꾸지 않습니다. 결과에는 학생 이름·사유가 없고 번호만 나옵니다.
"""

import json
import os
import re
import sqlite3
import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(os.environ.get("DESK_ROOT") or Path(__file__).resolve().parent.parent)
if not (ROOT / "desk").is_dir() and (ROOT / "teacher-desk" / "desk").is_dir():
    ROOT = ROOT / "teacher-desk"   # 'TeacherDesk 베타테스트' 처럼 윗폴더를 넣은 경우
sys.path.insert(0, str(ROOT))

from desk import attcheck  # noqa: E402


class ReadOnlyDB:
    """점검에 필요한 읽기만 (DB 파일을 바꾸지 않음)."""

    def __init__(self, path):
        self.conn = sqlite3.connect(f"file:{Path(path).as_posix()}?mode=ro", uri=True)
        self.conn.row_factory = sqlite3.Row

    def query(self, sql, args=()):
        return [dict(r) for r in self.conn.execute(sql, args).fetchall()]

    def one(self, sql, args=()):
        rows = self.query(sql, args)
        return rows[0] if rows else None

    def students(self):
        return self.query("SELECT * FROM students ORDER BY number, name")


def settings(root):
    try:
        return json.loads((root / "config.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def main(argv):
    month = argv[1] if len(argv) > 1 else date.today().strftime("%Y-%m")
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
        print("달을 2026-11 처럼 쓰세요.")
        return 2
    conf = settings(ROOT)
    data_dir = Path(conf.get("data_dir") or "data")
    db_path = (data_dir if data_dir.is_absolute() else ROOT / data_dir) / "desk.db"
    if not db_path.exists():
        print(f"자료 파일이 없습니다: {db_path}")
        return 1
    year, number = map(int, month.split("-"))
    first = date(year, number, 1)
    last = (first + timedelta(days=32)).replace(day=1) - timedelta(days=1)
    db = ReadOnlyDB(db_path)
    try:
        result = attcheck.audit(db, first, last, str(conf.get("grade") or ""))
    finally:
        db.conn.close()   # 윈도우에서는 열린 DB 파일을 다른 프로그램이 지우거나 옮기지 못하므로 바로 닫음
    print(attcheck.text(result))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
