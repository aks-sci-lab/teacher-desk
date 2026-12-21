// 표의 줄·칸 지우기(web/js/hwp/rowcol.js) 시험 — 2026-12-11 선생님 "셀 삭제도 만들어줘". 가짜 표만 씀.
// 엔진 시험은 RHWP_DIR 이 있을 때만. 예: RHWP_DIR=/tmp/rp/package node --test tests/hwp_rowcol.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as RC from '../web/js/hwp/rowcol.js';
import * as B from '../web/js/hwp/cellblock.js';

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

// ---- K4(12-21): 줄·칸 넣기(합친 칸 표·표 속 표), 표 나누기·붙이기 ----
async function blank(rows, cols) {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const d = HwpDocument.createEmpty();
    d.createBlankDocument();
    d.insertText(0, 0, 0, '표');
    const t = JSON.parse(d.createTable(0, 0, 1, rows, cols));
    return { d, H: HwpDocument, T: `0|${t.paraIdx}|${t.controlIdx}` };
}
const one = (T, r, c, r2 = r, c2 = c) => ({ table: T, r1: r, c1: c, r2, c2, ar: r, ac: c });
const spans = (d, T) => B.tableCells(d, T).filter(k => k.rowSpan > 1 || k.colSpan > 1).map(k => `${k.row},${k.col}:${k.rowSpan}x${k.colSpan}`);
const even = (d, T) => { const s = RC.fileWidths(d, T).sum; return Math.max(...s) - Math.min(...s) <= 150; };

test('K4 합친 칸 표에 줄 넣기: 합친 칸 안이면 그 칸이 늘고, 합친 칸 끝 아래면 그대로 · 파일 너비 줄마다 같음 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    let { d, T } = await blank(4, 3);
    d.mergeTableCells(0, 1, 0, 0, 0, 2, 0);
    RC.insert(d, one(T, 0, 1), 'below');
    assert.deepEqual(spans(d, T), ['0,0:4x1'], '합친 칸 안 → 네 줄');
    assert.ok(even(d, T));
    ({ d, T } = await blank(4, 3));
    d.mergeTableCells(0, 1, 0, 0, 0, 2, 0);
    const pos = RC.insert(d, B.blockOf(d, T, 0), 'below', 2);   // 합친 칸을 고르면 그 칸이 끝나는 줄 아래에
    assert.deepEqual(spans(d, T), ['0,0:3x1']);
    assert.equal(RC.gridSize(B.tableCells(d, T)).rows, 6);
    assert.equal(pos.cell.path[0].cellIndex, 0, '커서는 고른 칸 그대로');
    assert.ok(even(d, T));
});

test('K4 칸 넣기: 옆으로 합친 칸 안이면 늘고, 표 너비는 그대로 · 왼쪽에 넣으면 커서가 따라 옮김 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { d, T } = await blank(3, 3);
    d.mergeTableCells(0, 1, 0, 0, 1, 0, 2);
    const w0 = Math.max(...RC.fileWidths(d, T).sum);
    RC.insert(d, one(T, 1, 1), 'right');
    assert.deepEqual(spans(d, T), ['0,1:1x3'], '합친 칸 안 → 세 칸');
    assert.ok(Math.abs(Math.max(...RC.fileWidths(d, T).sum) - w0) <= 150, '표 너비 그대로');
    assert.ok(even(d, T));
    const pos = RC.insert(d, one(T, 2, 2), 'left', 2);
    const k = B.tableCells(d, T).find(x => x.cellIdx === pos.cell.path[0].cellIndex);
    assert.deepEqual([k.row, k.col], [2, 4], '왼쪽에 두 칸 → 고른 칸은 두 칸 오른쪽으로');
    assert.ok(even(d, T));
});

test('K4 칸 경계가 줄마다 다른 표·표 속 표에도 줄·칸 넣기, 저장 뒤에도 너비 그대로 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { d, H, T } = await blank(3, 3);
    const cs = JSON.parse(d.getTableCellBboxes(0, 1, 0, 0));
    const a = cs.find(x => x.row === 1 && x.col === 0), b = cs.find(x => x.row === 1 && x.col === 1);
    d.resizeTableCells(0, 1, 0, JSON.stringify([{ cellIdx: a.cellIdx, widthDelta: 1500 }, { cellIdx: b.cellIdx, widthDelta: -1500 }]));
    RC.insert(d, B.blockOf(d, T, a.cellIdx), 'below');
    RC.insert(d, one(T, 0, 0), 'right');
    assert.ok(even(d, T));
    const back = new H(d.exportHwp());
    assert.ok(even(back, T), '저장했다 열어도');
    const inner = JSON.parse(d.createTableInCellByPath(0, 1, JSON.stringify([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }]), 0, JSON.stringify({ rowCount: 2, colCount: 2 })));
    const NT = `0|1|${JSON.stringify([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }, { controlIndex: inner.controlIdx ?? 0 }])}`;
    RC.insert(d, one(NT, 0, 0), 'below');
    RC.insert(d, one(NT, 0, 0), 'right');
    assert.deepEqual(RC.gridSize(B.tableCells(d, NT)), { rows: 3, cols: 3 }, '표 속 표');
    assert.ok(even(d, NT));
});

test('K4 넣은 뒤 줄마다 너비가 틀어지면 오류(되돌림은 Editor.change) · 줄 수가 안 늘어도 오류 (엔진 없이)', () => {
    const mk = (after) => {
        let cells = [[0, 0], [0, 1], [1, 0], [1, 1]].map(([r, c], i) => ({ cellIdx: i, row: r, col: c, rowSpan: 1, colSpan: 1, x: c * 10, y: r * 10, w: 10, h: 10, width: 1000 }));
        return {
            getTableCellBboxes: () => JSON.stringify(cells),
            getCellProperties: (a, p, c, i) => JSON.stringify({ width: cells.find(k => k.cellIdx === i).width }),
            insertTableRow: () => { cells = after(cells); return '{"ok":true}'; },
        };
    };
    const grow = cells => [...cells, { cellIdx: 4, row: 2, col: 0, rowSpan: 1, colSpan: 1, x: 0, y: 20, w: 10, h: 10, width: 1000 }, { cellIdx: 5, row: 2, col: 1, rowSpan: 1, colSpan: 1, x: 10, y: 20, w: 10, h: 10, width: 1500 }];
    assert.throws(() => RC.insert(mk(grow), one('0|1|0', 0, 0), 'below'), /모양이 틀어져서/);
    assert.throws(() => RC.insert(mk(c => c), one('0|1|0', 0, 0), 'below'), /모양이 틀어져서/, '줄이 안 늘었음');
    const ok = mk(c => grow(c).map(k => (k.cellIdx === 5 ? { ...k, width: 1000 } : k)));
    assert.equal(RC.insert(ok, one('0|1|0', 0, 0), 'below').cell.path[0].cellIndex, 0);
});

test('K4 표 나누기·붙이기: 첫 줄·합친 칸이 걸친 줄·표 속 표는 알아듣는 말로 막고, 나눈 뒤 붙이면 처음 표 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { d, H, T } = await blank(4, 2);
    d.mergeTableCells(0, 1, 0, 1, 0, 2, 0);
    assert.throws(() => RC.splitTable(d, one(T, 0, 0)), /맨 윗줄/);
    assert.throws(() => RC.splitTable(d, one(T, 2, 1)), /합친 칸이 나눌 자리에/);
    const pos = RC.splitTable(d, one(T, 3, 1));
    const BT = `0|${pos.para}|0`;
    assert.equal(RC.gridSize(B.tableCells(d, T)).rows, 3);
    assert.equal(RC.gridSize(B.tableCells(d, BT)).rows, 1);
    assert.equal(B.tableCells(d, BT).find(k => k.cellIdx === pos.cell.path[0].cellIndex).col, 1, '커서는 아래 표의 같은 칸');
    const back = new H(d.exportHwpx());
    assert.equal(RC.gridSize(B.tableCells(back, BT)).rows, 1, '저장했다 열어도 두 표');
    RC.joinNext(d, one(T, 0, 0));
    assert.equal(RC.gridSize(B.tableCells(d, T)).rows, 4);
    assert.deepEqual(spans(d, T), ['1,0:2x1']);
    assert.throws(() => RC.joinNext(d, one(T, 0, 0)), /붙일 표가 없어요/);
    const inner = JSON.parse(d.createTableInCellByPath(0, 1, JSON.stringify([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }]), 0, JSON.stringify({ rowCount: 2, colCount: 2 })));
    const NT = `0|1|${JSON.stringify([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }, { controlIndex: inner.controlIdx ?? 0 }])}`;
    assert.throws(() => RC.splitTable(d, one(NT, 1, 0)), /표 속 표/);
});

test('K4 너비가 다른 두 표는 붙이지 않음, 칸 수만 다르고 너비가 같으면 붙임 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    let { d, T } = await blank(2, 2);
    let pos = RC.splitTable(d, one(T, 1, 0));
    d.insertTableColumn(0, pos.para, 0, 0, true);   // 아래 표만 넓어짐
    assert.throws(() => RC.joinNext(d, one(T, 0, 0)), /너비가 달라/);
    ({ d, T } = await blank(2, 2));
    pos = RC.splitTable(d, one(T, 1, 0));
    RC.insert(d, one(`0|${pos.para}|0`, 0, 0), 'right');   // 칸은 셋, 너비는 그대로
    RC.joinNext(d, one(T, 0, 0));
    assert.equal(RC.gridSize(B.tableCells(d, T)).rows, 2);
    assert.ok(even(d, T));
});
