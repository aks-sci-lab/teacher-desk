"""규칙 지킴이: DB 표(CREATE TABLE)는 desk/db*.py 에서만 새로 만든다(뼈대 S5, 2026-12-10).

표 57개가 15개 파일에 흩어져 있어 '이 자료는 어느 표에 있나'를 찾기 어려웠다. 지금 있는 파일은 그대로 두고(OLD_PLACES,
줄이기만 하는 목록), 새 표는 db.py 또는 db_<주제>.py(예: db_exam.py·db_pumui.py)에 만든다. 표 이름은 한 곳에서만.
표를 바꾸면 옛 DB 를 옮기는 코드도 같은 파일에(AGENTS.md '고칠 곳').
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DESK = ROOT / "desk"
CREATE = re.compile(r"CREATE TABLE(?: IF NOT EXISTS)?\s+([A-Za-z_][A-Za-z0-9_]*)", re.I)

# db*.py 가 아닌데 이미 표를 만드는 파일(2026-12-10). 그 표를 db*.py 로 옮기면 여기서 지움.
OLD_PLACES = {
    "desk/attachfile.py", "desk/chatmem.py", "desk/chatrelay.py", "desk/chatsum.py", "desk/filefeedback.py",
    "desk/fileopened.py", "desk/filetags.py", "desk/folderdoc.py", "desk/gcal.py", "desk/lessons.py",
    "desk/sidechat.py", "desk/tidybase.py",
}


def tables_by_file():
    out = {}
    for p in sorted(DESK.rglob("*.py")):
        names = CREATE.findall(p.read_text(encoding="utf-8"))
        if names:
            out[p.relative_to(ROOT).as_posix()] = names
    return out


class DbTablesTests(unittest.TestCase):
    def test_new_tables_only_in_db_files(self):
        bad = [rel for rel in tables_by_file()
               if not re.fullmatch(r"desk/db(_[a-z0-9]+)?\.py", rel) and rel not in OLD_PLACES]
        self.assertEqual(bad, [], "새 DB 표는 desk/db.py 나 desk/db_<주제>.py 에 만들기")

    def test_old_places_list_only_shrinks(self):
        found = set(tables_by_file())
        gone = sorted(OLD_PLACES - found)
        self.assertEqual(gone, [], "이제 표를 만들지 않는 파일은 OLD_PLACES 에서 지움(줄이기만 하는 목록)")

    def test_each_table_made_in_one_place(self):
        where = {}
        for rel, names in tables_by_file().items():
            for n in names:
                where.setdefault(n.lower(), []).append(rel)
        twice = {n: files for n, files in where.items() if len(files) > 1}
        self.assertEqual(twice, {}, "같은 표를 두 파일에서 만들지 않기")


if __name__ == "__main__":
    unittest.main()
