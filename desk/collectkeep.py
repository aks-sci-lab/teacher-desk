"""수집 기록(files_seen) 손질: 여러 줄 쓰기를 모아 한 번에 저장하고, 폴더에서 사라진 파일의 기록을 지움.

collect.py 가 길어지지 않게 나눈 것. DB 잠금은 저장하는 순간에만 잡음 (파일 읽기·분석 동안에는 놓아 둠).
"""

import os

FLUSH_EVERY = 200   # 이만큼 모이면 한 번 저장 (중간에 꺼져도 잃는 것이 적게)


class Batch:
    """db.execute 와 같은 모양으로 받아 두었다가 flush() 때 한 거래(transaction)로 저장."""

    def __init__(self, db, size=FLUSH_EVERY):
        self.db, self.size, self.ops = db, size, []

    def execute(self, sql, args=()):
        self.ops.append((sql, args))
        if len(self.ops) >= self.size:
            self.flush()

    def flush(self):
        ops, self.ops = self.ops, []
        if ops:
            with self.db.lock, self.db.conn:
                for sql, args in ops:
                    self.db.conn.execute(sql, args)


def gone_paths(seen_rows, present, folder, exists=os.path.exists):
    """이번에 끝까지 살펴본 폴더 안에서 사라진 파일의 기록 경로. 지운 항목을 다시 수집하지 않게 하는 기록이라
    파일이 정말 없을 때만 (os.path.exists 로 한 번 더 확인), 폴더 기록의 절반 넘게 사라졌으면 이상하므로 아무것도 안 지움."""
    root = os.path.join(str(folder), "")
    mine = [p for p in seen_rows if p.startswith(root)]
    gone = [p for p in mine if p not in present]
    if not gone or len(gone) * 2 > len(mine):
        return []
    return [p for p in gone if not exists(p)]
