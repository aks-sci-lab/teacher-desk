"""태블릿에서 낸 사진·그림을 선생님 화면에서 보기(전체 점검 132): 획 → 그림(desk/evalfig.py), 제출 안 누른 학생의 그림,
진행 화면 학생 창(seatlog 의 figs). 가짜 이름만 씀."""

import json
import re
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

from desk import evalfig, evalseats, evaltake
from desk.db import DB
from tests.test_evaltake import NOW, answer, make_world

LINE = {"t": "p", "c": "#dc2626", "w": 8, "p": [10, 20, 300, 400]}
DRAW = {"strokes": [LINE, {"t": "e", "c": "#ffffff", "w": 28, "p": [50, 50]}]}


class SvgTests(unittest.TestCase):
    def test_same_strokes_and_ratio(self):
        root = ET.fromstring(evalfig.svg(json.dumps(DRAW), 0.75))
        self.assertEqual(root.get("viewBox"), "0 0 1000 750")
        paths = root.findall(".//{*}path")
        self.assertEqual([(p.get("stroke"), p.get("stroke-width")) for p in paths], [("#dc2626", "8"), ("#ffffff", "28")])
        self.assertEqual(paths[0].get("d"), "M10 20L300 400")
        self.assertEqual(paths[1].get("d"), "M50 50L50 50")   # 점 하나

    def test_untrusted_values_never_reach_the_picture(self):
        bad = {"strokes": [{"c": '"/><script>alert(1)</script>', "w": "1", "p": [1, 2, 3, 4]}, {"c": "#000", "w": 3, "p": ["<x>", 2]},
                           {"c": "#000", "w": 3, "p": [float("nan"), 1]}, {"c": "#000", "w": 3, "p": [1e99, 1]}, "글", {"p": [1]}, {"c": "url(http://x)", "p": [1, True]}]}
        out = evalfig.svg(json.dumps(bad), '"><x>')
        self.assertEqual(len(re.findall("<path", out)), 1)
        for word in ("script", "url", "nan", "e+", '"><x>'):
            self.assertNotIn(word, out)
        ET.fromstring(out)
        for empty in ("", "null", "{}", "[]", '{"strokes": 3}', "깨진 글"):
            self.assertEqual(evalfig.svg(empty), "")


class ViewTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = DB(Path(self.tmp.name) / "desk.db")
        self.d = make_world(self.db)

    def tearDown(self):
        self.db.conn.close()
        self.tmp.cleanup()

    def stu(self, code):
        return next(s for s in evaltake.pack(self.db, self.d["id"], NOW)["students"] if s["code"] == code)

    def test_drawing_without_submit_is_visible(self):
        """132b: [제출]을 안 눌러 그림 파일(p)이 없어도 저장된 획으로 보임."""
        answer(self.db, "EEE555", "q5", DRAW)
        self.assertEqual([f["key"] for f in self.stu("EEE555")["imgs"]["e1"]], ["q5"])
        raw, mime = evaltake.image(self.db, self.d["id"], "ev-1", "EEE555", "q5")
        self.assertEqual(mime, "image/svg+xml")
        self.assertIn(b"M10 20L300 400", raw)

    def test_submitting_the_same_drawing_is_not_a_change(self):
        answer(self.db, "EEE555", "q5", DRAW)
        before = self.stu("EEE555")["fp"]
        answer(self.db, "EEE555", "q5", DRAW, p="data:image/png;base64,AAAA")
        self.assertEqual(self.stu("EEE555")["fp"], before)
        answer(self.db, "EEE555", "q5", {"strokes": [LINE]}, p="data:image/png;base64,AAAA")
        self.assertNotEqual(self.stu("EEE555")["fp"], before)

    def test_seat_log_tells_which_pictures(self):
        log = evalseats.Seats(self.db, None).seat_log("ev-1", "AAA111")
        figs = {a["item"]: a["figs"] for a in log["answers"] if "figs" in a}
        self.assertEqual(list(figs.values()), [["q5"], ["q6-p0"]])
        self.assertNotIn("base64", json.dumps(log))


if __name__ == "__main__":
    unittest.main()
