// 표 모양 검사 — 파일에 적힌 칸 너비로 (web/js/hwp/tablecheck.js, E1 2026-12-14). 가짜 표만 씀.
// 엔진 시험은 RHWP_DIR 이 있을 때만. 예: RHWP_DIR=/tmp/rp/package node --test tests/hwp_tablecheck.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as TC from '../web/js/hwp/tablecheck.js';
import * as RC from '../web/js/hwp/rowcol.js';

// 엔진 없이: getTableCellBboxes·getCellProperties 만 흉내 낸 문서
const fakeDoc = cells => ({
    getTableCellBboxes: () => JSON.stringify(cells.map(({ w, ...k }) => k)),
    getCellProperties: (s, p, c, idx) => JSON.stringify({ width: cells.find(k => k.cellIdx === idx).w }),
});
const cell = (row, col, rowSpan, colSpan, w) => ({ cellIdx: row * 10 + col, row, col, rowSpan, colSpan, w });

test('줄마다 파일 너비 합 — 아래로 합친 칸은 걸친 줄마다 셈 (엔진 없이)', () => {
    const doc = fakeDoc([cell(0, 0, 2, 1, 10000), cell(0, 1, 1, 1, 20000), cell(1, 1, 1, 1, 20000)]);
    assert.deepEqual(TC.fileRowWidths(doc, 0, 1, 0), [30000, 30000]);
    assert.equal(TC.fileEven(doc, 0, 1, 0), true);
});

test('반올림 차이(150 HWPUNIT)까지는 같은 너비, 넘으면 틀어짐 (엔진 없이)', () => {
    assert.equal(TC.widthsEven([41952, 42100]), true);
    assert.equal(TC.widthsEven([41952, 43452, 41952]), false, '0.9.1 이 어긋난 표에 넣은 새 줄(+1,500)');
    assert.equal(TC.widthsEven([]), true);
});

test('하기 전엔 고른 표였는데 하고 나서 틀어지면 오류, 원래 다르던 표는 그대로 둠 (엔진 없이)', () => {
    const cells = [cell(0, 0, 1, 1, 20000), cell(1, 0, 1, 1, 20000)];
    const doc = fakeDoc(cells);
    assert.throws(() => TC.keepShape(doc, 0, 1, 0, () => { cells[1].w = 21500; }), { message: TC.ADD_ERR });
    // 이미 다른 표(21500 vs 20000)는 더 틀어져도 막지 않음 — 지금 동작 그대로
    assert.equal(TC.keepShape(doc, 0, 1, 0, () => { cells[1].w = 23000; return 'ok'; }), 'ok');
});

const dir = process.env.RHWP_DIR;
async function engine() {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const d = HwpDocument.createEmpty();
    d.createBlankDocument();
    d.insertText(0, 0, 0, '표');
    const t = JSON.parse(d.createTable(0, 0, 1, 3, 3));
    return { d, P: t.paraIdx, C: t.controlIdx };
}
const one = (P, C, r, c = 0) => ({ table: `0|${P}|${C}`, r1: r, c1: c, r2: r, c2: c, ar: r, ac: c });

test('반듯한 표는 줄·칸을 넣어도 파일 너비가 줄마다 같음 (엔진)', { skip: !dir && 'RHWP_DIR 이 없어요' }, async () => {
    const { d, P, C } = await engine();
    RC.insert(d, one(P, C, 1), 'below');
    RC.insert(d, one(P, C, 0), 'right');
    assert.equal(TC.fileEven(d, 0, P, C), true, JSON.stringify(TC.fileRowWidths(d, 0, P, C)));
    assert.equal(TC.fileRowWidths(d, 0, P, C).length, 4);
});

test('칸 경계가 줄마다 다른 표에도 줄을 넣고 파일 너비는 줄마다 같음 — 0.9.2 는 이런 표를 합친 칸으로 봄, K4 에서 풂 (엔진)', { skip: !dir && 'RHWP_DIR 이 없어요' }, async () => {
    const { d, P, C } = await engine();
    // 둘째 줄 첫 칸만 1,500 넓히고 옆 칸을 그만큼 좁힘 (한컴에서 칸 하나만 넓힌 학교 서식 모양)
    const cs = JSON.parse(d.getTableCellBboxes(0, P, C, 0));
    const a = cs.find(x => x.row === 1 && x.col === 0), b = cs.find(x => x.row === 1 && x.col === 1);
    d.resizeTableCells(0, P, C, JSON.stringify([{ cellIdx: a.cellIdx, widthDelta: 1500 }, { cellIdx: b.cellIdx, widthDelta: -1500 }]));
    assert.equal(TC.fileEven(d, 0, P, C), true, '경계만 다르고 줄 너비 합은 같음');
    const cells = JSON.parse(d.getTableCellBboxes(0, P, C, 0));
    assert.ok(cells.some(k => k.colSpan > 1), '0.9.2 는 칸 주소를 나눠 합친 칸으로 봄');
    RC.insert(d, one(P, C, 1), 'below');
    assert.equal(TC.fileRowWidths(d, 0, P, C).length, 4);
    assert.equal(TC.fileEven(d, 0, P, C), true, JSON.stringify(TC.fileRowWidths(d, 0, P, C)));
});

// 12-15 선생님 "이건 안열려": 세 줄을 칸마다 위아래로 합쳐 칸이 하나도 없는 줄이 남은 hwp 는 한컴이 못 엶 → 합칠 때·저장할 때 지움
test('칸 없는 줄 찾기 (엔진 없이)', () => {
    assert.deepEqual(TC.emptyRows([{ row: 0 }, { row: 0 }, { row: 3 }], 4), [1, 2]);
    assert.deepEqual(TC.emptyRows([{ row: 0 }, { row: 1 }], 2), []);
});

test('칸마다 위아래로 합쳐 생긴 칸 없는 줄은 합칠 때 지우고 모양은 그대로 (엔진)', { skip: !dir && 'RHWP_DIR 이 없어요' }, async () => {
    const CB = await import('../web/js/hwp/cellblock.js');
    const bottom = (d, P, C) => Math.max(...JSON.parse(d.getTableCellBboxes(0, P, C, 0)).map(k => k.y + k.h));
    const old = await engine();   // 엔진만으로 합친 표 (빈 줄이 남음) — 화면에 보이던 모양
    for (const col of [0, 1, 2]) old.d.mergeTableCells(0, old.P, old.C, 0, col, 1, col);
    assert.equal(JSON.parse(old.d.getTableDimensions(0, old.P, old.C)).rowCount, 3);
    const { d, P, C } = await engine();
    const table = `0|${P}|${C}`;
    for (const col of [0, 1, 2]) CB.merge(d, { table, r1: 0, c1: col, r2: 1, c2: col });
    const dims = JSON.parse(d.getTableDimensions(0, P, C));
    assert.equal(dims.rowCount, 2, '빈 줄 하나가 지워짐');
    assert.deepEqual(TC.emptyRows(JSON.parse(d.getTableCellBboxes(0, P, C, 0)), dims.rowCount), []);
    assert.ok(Math.abs(bottom(d, P, C) - bottom(old.d, old.P, old.C)) < 1, '표 높이는 빈 줄이 있을 때와 같음');
});

test('저장할 때 본문 표·안쪽 표의 칸 없는 줄을 지움 (엔진)', { skip: !dir && 'RHWP_DIR 이 없어요' }, async () => {
    const { exportChecked } = await import('../web/js/hwp/exportcheck.js');
    const { d, P, C } = await engine();
    for (const col of [0, 1, 2]) d.mergeTableCells(0, P, C, 0, col, 1, col);   // 엔진만으로 합쳐 빈 줄을 남김 (옛 판으로 저장한 파일처럼)
    const J = JSON.stringify;
    const inner = JSON.parse(d.createTableInCellByPath(0, P, J([{ controlIndex: C, cellIndex: 3, cellParaIndex: 0 }]), 0, J({ rowCount: 3, colCount: 2 })));
    assert.equal(inner.ok, true);
    const tp = [{ controlIndex: C, cellIndex: 3, cellParaIndex: inner.cellParaIdx }, { controlIndex: inner.controlIdx }];
    for (const col of [0, 1]) d.mergeTableCellsByPath(0, P, J(tp), 1, col, 2, col);
    const r = exportChecked(d, 'hwp');
    assert.equal(r.rows, 2, '본문 표 1줄 + 안쪽 표 1줄');
    assert.equal(JSON.parse(d.getTableDimensions(0, P, C)).rowCount, 2);
    assert.equal(JSON.parse(d.getTableDimensionsByPath(0, P, J(tp))).rowCount, 2);
    assert.ok(r.bytes.length > 0);
    assert.equal(exportChecked(d, 'hwpx').rows, 0, '한 번 고치면 다시 없음');
});
