"""옛 엑셀(.xls) 쓰기 시험 — 에듀파인 품목 [파일] 올리기 양식(품목내역통합.xls)과 같은 모양인지."""
import shutil
import struct
import subprocess
import tempfile
import unittest
from pathlib import Path

from desk import cfb, xlswrite


def read_xls(data):
    """시험용 작은 BIFF8 읽기: (첫 시트 이름, 줄 목록). 글자는 LABEL, 숫자는 NUMBER 만."""
    wb = cfb.CompoundFile(data).read("Workbook")
    pos, name, cells, nrows = 0, "", {}, 0
    while pos + 4 <= len(wb):
        rid, ln = struct.unpack_from("<HH", wb, pos)
        body = wb[pos + 4:pos + 4 + ln]
        pos += 4 + ln
        if rid == 0x0085 and not name:
            cch, flag = body[6], body[7]
            name = body[8:8 + cch * 2].decode("utf-16-le") if flag & 1 else body[8:8 + cch].decode("latin-1")
        elif rid == 0x0200:
            nrows = struct.unpack_from("<I", body, 4)[0]
        elif rid == 0x0204:
            r, c, _x, cch, flag = struct.unpack_from("<HHHHB", body)
            cells[(r, c)] = body[9:9 + cch * 2].decode("utf-16-le") if flag & 1 else body[9:9 + cch].decode("latin-1")
        elif rid == 0x0203:
            r, c, _x, v = struct.unpack_from("<HHHd", body)
            cells[(r, c)] = int(v) if v == int(v) else v
    ncols = max((c for _r, c in cells), default=-1) + 1
    return name, [[cells.get((r, c), "") for c in range(ncols)] for r in range(nrows)]


class XlsWriteTest(unittest.TestCase):
    ROWS = [["내용", "규격", "단위", "수량", "예상단가"], ["비커", "500mL", "개", 2, 3000], ["배송비(G마켓)", "", "식", 1, 3000.5]]

    def test_roundtrip(self):
        data = xlswrite.write("품목내역", self.ROWS, [3600] * 5)
        self.assertEqual(data[:8], bytes.fromhex("D0CF11E0A1B11AE1"))
        self.assertEqual(len(data) % 512, 0)
        self.assertEqual(read_xls(data), ("품목내역", self.ROWS))

    def test_many_rows(self):
        rows = [self.ROWS[0]] + [[f"물건 {i} " + "가" * 50, "규격", "개", i, i * 100] for i in range(1, 400)]
        name, got = read_xls(xlswrite.write("품목내역", rows, [3600] * 5))
        self.assertEqual(got, rows)

    def test_libreoffice_opens(self):
        """LibreOffice 가 깔린 곳(작업 PC)에선 실제 프로그램으로도 열어 CSV 로 바꿔 봄."""
        soffice = shutil.which("soffice")
        if not soffice:
            return   # 학교 PC·CI 에는 없을 수 있음: 위 두 시험이 모양을 지킴
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "t.xls"
            p.write_bytes(xlswrite.write("품목내역", self.ROWS, [3600] * 5))
            subprocess.run([soffice, "--headless", f"-env:UserInstallation=file://{d}/u", "--convert-to",
                            "csv:Text - txt - csv (StarCalc):44,34,76", "--outdir", d, str(p)],
                           capture_output=True, timeout=120, check=False)
            self.assertEqual((Path(d) / "t.csv").read_text(encoding="utf-8").splitlines(),
                             ["내용,규격,단위,수량,예상단가", "비커,500mL,개,2,3000", "배송비(G마켓),,식,1,3000.5"])


if __name__ == "__main__":
    unittest.main()
