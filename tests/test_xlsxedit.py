"""0.6.167 엑셀(.xlsx) 작성·수정 편집기 시험 (desk/xlsx.py + desk/api/xlsxedit.py)."""

import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from desk import db, xlsx
from desk.api import xlsxedit
from desk.config import Config


class XlsxWriteReadTests(unittest.TestCase):
    def test_write_and_read_roundtrip_with_formulas_and_merges(self):
        sheets = [
            {
                "name": "성적표",
                "rows": [
                    ["번호", "이름", "국어", "영어", "합계"],
                    [1, "김가온", 90, 85, "=SUM(C2:D2)"],
                    [2, "이하늘", 80, 95, "=SUM(C3:D3)"],
                    ["010", "특수<>&문자", "007", 3.14, "=AVERAGE(C2:C3)"],
                ],
                "merges": [[0, 0, 0, 1]],
            },
            {
                "name": "메모:시트/2",
                "rows": [["비고", "테스트"]],
            },
        ]
        raw = xlsx.write(sheets)
        self.assertTrue(raw.startswith(b"PK\x03\x04"))

        # 편집기용 읽기: 수식 보존, 한글·특수문자·앞자리 0 문자열 보존
        ed = xlsx.read_editable(raw)
        self.assertEqual(len(ed), 2)
        self.assertEqual(ed[0]["name"], "성적표")
        self.assertEqual(ed[0]["rows"][1][1], "김가온")
        self.assertEqual(ed[0]["rows"][1][2], 90)
        self.assertEqual(ed[0]["rows"][1][4], "=SUM(C2:D2)")
        self.assertEqual(ed[0]["rows"][3][0], "010")
        self.assertEqual(ed[0]["rows"][3][1], "특수<>&문자")
        self.assertEqual(ed[0]["rows"][3][2], "007")
        self.assertEqual(ed[0]["merges"], [[0, 0, 0, 1]])
        self.assertEqual(ed[1]["name"], "메모_시트_2")

        # 기존 읽기(xlsx.read)도 깨지지 않고 정상 동작
        plain = xlsx.read(raw)
        self.assertEqual(plain[0]["rows"][1][1], "김가온")
        self.assertEqual(plain[0]["rows"][1][2], 90.0)


class XlsxEditApiTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="td-xlsx-test-"))
        self.work = self.tmp / "work"
        self.work.mkdir()
        self.cfg = Config(self.tmp / "config.json")
        self.cfg.update({"data_dir": str(self.tmp / "data"), "folderdoc_folder": str(self.work)})
        self.db = db.DB(self.cfg.data_dir / "desk.db")
        self.app = SimpleNamespace(config=self.cfg, db=self.db)

    def tearDown(self):
        import shutil
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_save_new_output_and_reopen(self):
        sheets = [{"name": "시트1", "rows": [["이름", "점수"], ["김가온", 100]]}]
        res = xlsxedit.post_xlsxedit_save(self.app, {}, {"name": "학급_점수표", "sheets": sheets})
        self.assertTrue(res["ok"])
        self.assertEqual(res["where"], "outputs")
        self.assertEqual(res["name"], "학급_점수표.xlsx")

        opened = xlsxedit.get_xlsxedit_file(self.app, {"output": res["output"]}, {})
        self.assertEqual(opened["sheets"][0]["rows"][1], ["김가온", 100])

    def test_save_folder_file_never_overwrites_original(self):
        orig = self.work / "명단.xlsx"
        orig_bytes = xlsx.write([{"name": "시트1", "rows": [["김가온"]]}])
        orig.write_bytes(orig_bytes)

        res1 = xlsxedit.post_xlsxedit_save(self.app, {}, {
            "name": "명단.xlsx",
            "source_path": "명단.xlsx",
            "sheets": [{"name": "시트1", "rows": [["이하늘"]]}],
        })
        self.assertEqual(res1["where"], "folder")
        self.assertEqual(res1["name"], "명단_고침.xlsx")
        # 원본은 그대로
        self.assertEqual(xlsx.read_editable(orig.read_bytes())[0]["rows"][0][0], "김가온")
        # _고침.xlsx 를 다시 저장하면 같은 _고침 파일에 이어 씀
        res2 = xlsxedit.post_xlsxedit_save(self.app, {}, {
            "name": res1["name"],
            "source_path": res1["path"],
            "sheets": [{"name": "시트1", "rows": [["박서윤"]]}],
        })
        self.assertEqual(res2["name"], "명단_고침.xlsx")
        self.assertEqual(xlsx.read_editable((self.work / "명단_고침.xlsx").read_bytes())[0]["rows"][0][0], "박서윤")

    def test_parse_and_export(self):
        raw = xlsx.write([{"name": "표", "rows": [["A", 10], ["B", "=B1*2"]]}])
        parsed = xlsxedit.post_xlsxedit_parse(self.app, {}, {"name": "올린파일.xlsx", xlsxedit.RAW_KEY: raw})
        self.assertEqual(parsed["name"], "올린파일.xlsx")
        self.assertEqual(parsed["sheets"][0]["rows"][1][1], "=B1*2")

        status, out_bytes, ctype, _ = xlsxedit.post_xlsxedit_export(self.app, {}, {"sheets": parsed["sheets"]})
        self.assertEqual(status, 200)
        self.assertIn("spreadsheetml", ctype)
        self.assertEqual(xlsx.read_editable(out_bytes)[0]["rows"][1][1], "=B1*2")


if __name__ == "__main__":
    unittest.main()
