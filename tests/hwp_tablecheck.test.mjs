// 표 모양 검사 — 파일에 적힌 칸 너비로 (web/js/hwp/tablecheck.js, E1 2026-12-14). 가짜 표만 씀.
// 엔진 시험은 RHWP_DIR 이 있을 때만. 예: RHWP_DIR=/tmp/rp/package node --test tests/hwp_tablecheck.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as TC from '../web/js/hwp/tablecheck.js';
import { TABLE } from '../web/js/hwp/core.js';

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
const slot = (P, C, row) => ({ table: `0|${P}|${C}`, row, col: 0, colSpan: 1 });

test('반듯한 표는 줄·칸을 넣어도 파일 너비가 줄마다 같음 (엔진)', { skip: !dir && 'RHWP_DIR 이 없어요' }, async () => {
    const { d, P, C } = await engine();
    TABLE.rowBelow(d, slot(P, C, 1));
    TABLE.colRight(d, slot(P, C, 0));
    assert.equal(TC.fileEven(d, 0, P, C), true, JSON.stringify(TC.fileRowWidths(d, 0, P, C)));
    assert.equal(TC.fileRowWidths(d, 0, P, C).length, 4);
});

test('칸 경계가 줄마다 다른 표에 줄 넣기는 막힘 — 0.9.1 은 파일 너비 검사, 0.9.2 는 합친 칸으로 봄 (엔진)', { skip: !dir && 'RHWP_DIR 이 없어요' }, async () => {
    const { d, P, C } = await engine();
    // 둘째 줄 첫 칸만 1,500 넓히고 옆 칸을 그만큼 좁힘 (한컴에서 칸 하나만 넓힌 학교 서식 모양)
    const cs = JSON.parse(d.getTableCellBboxes(0, P, C, 0));
    const a = cs.find(x => x.row === 1 && x.col === 0), b = cs.find(x => x.row === 1 && x.col === 1);
    d.resizeTableCells(0, P, C, JSON.stringify([{ cellIdx: a.cellIdx, widthDelta: 1500 }, { cellIdx: b.cellIdx, widthDelta: -1500 }]));
    assert.equal(TC.fileEven(d, 0, P, C), true, '경계만 다르고 줄 너비 합은 같음');
    assert.throws(() => TABLE.rowBelow(d, slot(P, C, 1)));
});
