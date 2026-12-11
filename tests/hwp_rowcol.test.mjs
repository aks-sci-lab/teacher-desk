// 표의 줄·칸 지우기(web/js/hwp/rowcol.js) 시험 — 2026-12-11 선생님 "셀 삭제도 만들어줘". 가짜 표만 씀.
// 엔진 시험은 RHWP_DIR 이 있을 때만. 예: RHWP_DIR=/tmp/rp/package node --test tests/hwp_rowcol.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as RC from '../web/js/hwp/rowcol.js';

const box = w => [{ page: 0, x: 0, y: 0, w, h: 20 }];
const cell = (row, col, rowSpan, colSpan, w) => ({ cellIdx: row * 10 + col, row, col, rowSpan, colSpan, boxes: box(w) });

test('줄마다 너비 합이 같으면 바른 표, 다르면 틀어진 표 (엔진 없이)', () => {
    const ok = [cell(0, 0, 1, 2, 200), cell(1, 0, 1, 1, 100), cell(1, 1, 1, 1, 100)];
    assert.equal(RC.sane(ok), true);
    assert.equal(RC.sane([cell(0, 0, 2, 1, 100), cell(0, 1, 1, 1, 100), cell(1, 1, 1, 1, 100)]), true, '아래로 합친 칸은 걸친 줄마다 셈');
    assert.equal(RC.sane([cell(0, 0, 1, 2, 200), cell(1, 0, 1, 1, 100), cell(1, 1, 1, 1, 60)]), false);
    assert.deepEqual(RC.gridSize(ok), { rows: 2, cols: 2 });
});

test('미리 보기 블록은 줄이면 가로 끝까지, 칸이면 세로 끝까지 (엔진 없이)', () => {
    const doc = { getTableCellBboxes: () => JSON.stringify([0, 1, 2].flatMap(r => [0, 1, 2].map(c => ({ cellIdx: r * 3 + c, row: r, col: c, rowSpan: 1, colSpan: 1, x: 0, y: 0, w: 10, h: 10 })))) };
    const b = { table: '0|1|0', r1: 1, c1: 1, r2: 1, c2: 1, ar: 1, ac: 1 };
    assert.deepEqual([RC.previewBlock(doc, b, 'row').c1, RC.previewBlock(doc, b, 'row').c2], [0, 2]);
    assert.deepEqual([RC.previewBlock(doc, b, 'col').r1, RC.previewBlock(doc, b, 'col').r2], [0, 2]);
    assert.deepEqual(RC.counts(doc, { ...b, r1: 0, r2: 2 }), { rows: 3, cols: 3, nr: 3, nc: 1, allRows: true, allCols: false });
});

// 3줄이 합쳐진 왼쪽 두 칸 + 맨 위 줄은 가운데 두 칸이 가로로 합쳐진 4칸 표
const PY = `
import sys, zipfile, io, re
from desk import docwrite
b = docwrite.hwpx_bytes('| 가 | 나 | 다 | 라 |\\n|---|---|---|---|\\n| 수 | x | 1 | p |\\n| 금 | y | 2 | q |\\n| 토 | z | 3 | r |', title='t')
zi = zipfile.ZipFile(io.BytesIO(b)); out = io.BytesIO(); zo = zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED)
tcs = lambda t: re.findall(r'<hp:tc .*?</hp:tc>', t, re.S)
for n in zi.namelist():
    d = zi.read(n)
    if n == 'Contents/section0.xml':
        x = d.decode(); trs = re.findall(r'<hp:tr>.*?</hp:tr>', x, re.S); new = list(trs)
        c = tcs(trs[0]); new[0] = trs[0].replace(c[2], '', 1)
        old = tcs(new[0])[1]; w = re.search(r'<hp:cellSz width="(\\d+)"', old).group(1)
        new[0] = new[0].replace(old, old.replace('colSpan="1"', 'colSpan="2"', 1).replace(f'width="{w}"', f'width="{int(w) * 2}"', 1), 1)
        for k in (2, 3):
            c = tcs(trs[k]); new[k] = trs[k].replace(c[0], '', 1)
        old = tcs(new[1])[0]; new[1] = new[1].replace(old, old.replace('rowSpan="1"', 'rowSpan="3"'), 1)
        for o, nw in zip(trs, new): x = x.replace(o, nw, 1)
        d = x.encode()
    zo.writestr(n, d)
zo.close(); sys.stdout.buffer.write(out.getvalue())
`;
const root = path.resolve(import.meta.dirname, '..');
const dir = process.env.RHWP_DIR;
async function open() {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    return new HwpDocument(new Uint8Array(execFileSync('python3', ['-c', PY], { cwd: root, env: { ...process.env, PYTHONPATH: root } })));
}
const T = '0|1|0';
const blk = (r1, c1, r2, c2) => ({ table: T, r1, c1, r2, c2, ar: r1, ac: c1 });
const grid = doc => RC.gridSize(JSON.parse(doc.getTableCellBboxes(0, 1, 0, 0)).map(k => ({ ...k, boxes: [k] })));

test('합친 칸이 있는 표에서 줄 두 개를 한꺼번에 지움, 표 모양 그대로·커서는 남은 칸', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const doc = await open();
    assert.deepEqual(grid(doc), { rows: 4, cols: 4 });
    const p = RC.deleteRows(doc, blk(1, 2, 2, 2));
    assert.deepEqual(grid(doc), { rows: 2, cols: 4 });
    const cells = JSON.parse(doc.getTableCellBboxes(0, 1, 0, 0));
    assert.equal(cells.find(k => k.row === 1 && k.col === 0).rowSpan, 1, '세 줄 합친 칸이 한 줄로');
    assert.equal(p.cell.path[0].controlIndex, 0);
    assert.ok(cells.some(k => k.cellIdx === p.cell.path[0].cellIndex), '커서가 남은 칸에 있음');
});

test('가로로 합친 칸이 걸친 칸 지우기, 칸 블록 두 칸도 한 번에', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const doc = await open();
    RC.deleteCols(doc, blk(2, 1, 2, 1));
    assert.deepEqual(grid(doc), { rows: 4, cols: 3 });
    assert.equal(RC.sane(JSON.parse(doc.getTableCellBboxes(0, 1, 0, 0)).map(k => ({ ...k, boxes: [k] }))), true);
    RC.deleteCols(doc, blk(1, 1, 1, 2));
    assert.deepEqual(grid(doc), { rows: 4, cols: 1 });
});

test('줄·칸을 모두 지우려 하면 막고, 표 지우기는 표를 통째로 없앰', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const doc = await open();
    assert.throws(() => RC.deleteRows(doc, blk(0, 0, 3, 0)), /표 지우기/);
    assert.throws(() => RC.deleteCols(doc, blk(0, 0, 0, 3)), /표 지우기/);
    assert.deepEqual(grid(doc), { rows: 4, cols: 4 }, '막으면 그대로');
    const p = RC.deleteTable(doc, blk(0, 0, 0, 0));
    assert.deepEqual(p, { sec: 0, para: 1, off: 0 });
    let left = [];
    try { left = JSON.parse(doc.getTableCellBboxes(0, 1, 0, 0)); } catch { left = []; }
    assert.equal(left.length, 0, '표가 없어짐');
});
