// 표의 빈 줄 지우기(web/js/hwp/rowdel.js) 시험. rhwp 엔진이 필요해서 RHWP_DIR 이 있을 때만. 가짜 표만 씀.
// 예: RHWP_DIR=/tmp/rp/package node --test tests/hwp_rowdel.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const dir = process.env.RHWP_DIR;
// 3줄이 합쳐진 왼쪽 두 칸(수·금·토 줄) + 오른쪽 칸은 줄마다 따로인 표
const PY = `
import sys, zipfile, io, re
from desk import docwrite
b = docwrite.hwpx_bytes('| 가 | 나 | 다 |\\n|---|---|---|\\n| 수 A | x | 1 |\\n| 금 B | y | 2 |\\n| 토 C | z | 3 |', title='t')
zi = zipfile.ZipFile(io.BytesIO(b)); out = io.BytesIO(); zo = zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED)
tcs = lambda t: re.findall(r'<hp:tc .*?</hp:tc>', t, re.S)
for n in zi.namelist():
    d = zi.read(n)
    if n == 'Contents/section0.xml':
        x = d.decode(); trs = re.findall(r'<hp:tr>.*?</hp:tr>', x, re.S); new = list(trs)
        for k in (2, 3):
            c = tcs(trs[k]); new[k] = trs[k].replace(c[0], '', 1).replace(c[1], '', 1)
        for i in (0, 1):
            old = tcs(new[1])[i]; new[1] = new[1].replace(old, old.replace('rowSpan="1"', 'rowSpan="3"'), 1)
        for o, nw in zip(trs, new): x = x.replace(o, nw, 1)
        d = x.encode()
    zo.writestr(n, d)
zo.close(); sys.stdout.buffer.write(out.getvalue())
`;
const root = path.resolve(import.meta.dirname, '..');
const J = JSON.stringify;

test('합친 칸이 있는 표의 빈 마지막 줄만 지워지고 윗줄 칸으로 커서가 감', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const RD = await import('../web/js/hwp/rowdel.js');
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const doc = new HwpDocument(new Uint8Array(execFileSync('python3', ['-c', PY], { cwd: root })));
    const cells = () => JSON.parse(doc.getTableCellBboxes(0, 1, 0, 0));
    const at = (row, col) => cells().find(c => c.row === row && c.col === col);
    const pos = c => ({ sec: 0, para: 1, off: 0, cell: { pp: 1, path: [{ controlIndex: 0, cellIndex: c.cellIdx, cellParaIndex: 0 }] } });
    const last = at(3, 2);
    assert.equal(RD.emptyRow(doc, pos(last)), null, '글자가 든 줄은 안 물음');
    doc.deleteTextInCellByPath(0, 1, J(pos(last).cell.path), 0, 1);   // '3' 지움 → 줄 전체가 빈 칸
    const info = RD.emptyRow(doc, pos(last));
    assert.ok(info && info.row === 3);
    assert.equal(RD.emptyRow(doc, pos(at(2, 2))), null, '글자가 든 줄은 안 물음');
    const before = at(1, 0).w;
    const p = RD.deleteRow(doc, info);
    assert.equal(at(1, 0).rowSpan, 2, '합친 칸이 한 줄 줄어듦');
    assert.ok(!at(3, 2));
    assert.ok(Math.abs(at(1, 0).w - before) < 1, '열 너비 그대로');
    assert.equal(p.cell.path[0].cellIndex, at(2, 2).cellIdx, '커서는 윗줄 같은 칸');
});

test('가로선 끌기: 합친 칸이 덮은 줄도 높이가 바뀜(그 줄에서 시작하는 칸이 정함), 합친 칸뿐인 줄은 알림 (resizeRowBorder)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { TABLE } = await import('../web/js/hwp/core.js');
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const doc = new HwpDocument(new Uint8Array(execFileSync('python3', ['-c', PY], { cwd: root })));
    const cells = () => JSON.parse(doc.getTableCellBboxes(0, 1, 0, 0));
    const at = (row, col) => cells().find(c => c.row === row && c.col === col);
    const bottom = at(2, 2).y + at(2, 2).h;   // 둘째 데이터 줄 아래 경계(합친 칸이 덮은 줄)
    const h0 = at(2, 2).h, total0 = at(1, 0).h;
    TABLE.resizeRowBorder(doc, '0|1|0', bottom, 20);
    assert.ok(Math.abs(at(2, 2).h - h0 - 20) < 1, '그 줄 높이 +20');
    assert.ok(Math.abs(at(1, 0).h - total0 - 20) < 1, '합친 칸도 따라 커짐');
    TABLE.resizeRowBorder(doc, '0|1|0', bottom + 20, -200);   // 너무 줄이면 최소 높이에서 멈춤
    assert.ok(at(2, 2).h >= 11);
    assert.throws(() => TABLE.resizeRowBorder(doc, '0|1|0', 99999, 5), /경계/);
});
