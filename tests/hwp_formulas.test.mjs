// 표 계산식(블록 합계)의 칸 주소가 줄·칸 넣기·지우기를 따라가는지 (2026-12-24, 90·87·77=254 표에 줄을 넣고 10 을 적으면 264 가 아니라 187).
// 엔진 시험은 RHWP_DIR(@rhwp/core 를 푼 폴더)이 있을 때만. 가짜 이름·점수만 씀.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mapRefs, inserted, deleted } from '../web/js/hwp/formulas.js';
import * as C from '../web/js/hwp/caret.js';
import * as CB from '../web/js/hwp/cellblock.js';
import * as RC from '../web/js/hwp/rowcol.js';
import * as RD from '../web/js/hwp/rowdel.js';
import * as TP from '../web/js/hwp/tableprops.js';
import { runOp } from '../web/js/hwp/tableplan.js';
import { writeSlot } from '../web/js/hwp/core.js';

const ins = (f, axis, at, n, me, edge) => mapRefs(f, axis, inserted(at, n, me, edge));
const del = (f, axis, lo, hi) => mapRefs(f, axis, deleted(lo, hi));

test('줄 넣기: 범위 안은 늘고, 합계 줄 바로 위·첫 줄 바로 위도 범위에 들어감', () => {
    const f = '=SUM(C2:C4)';   // 합계는 5번째 줄(번호 4)
    assert.equal(ins(f, 'row', 2, 1, 4), '=SUM(C2:C5)', '가운데');
    assert.equal(ins(f, 'row', 4, 2, 4), '=SUM(C2:C6)', '합계 줄 바로 위에 두 줄');
    assert.equal(ins(f, 'row', 1, 1, 4), '=SUM(C2:C5)', '첫 학생 바로 위');
    assert.equal(ins(f, 'row', 0, 1, 4), '=SUM(C3:C5)', '제목 줄 위');
    assert.equal(ins(f, 'row', 5, 1, 4), f, '합계 줄 아래');
    assert.equal(ins('=SUM(B2:D2)', 'row', 2, 1, 1), '=SUM(B2:D2)', '가로 합계 아래에 줄을 넣어도 다음 줄까지 더하지 않음');
    assert.equal(ins('=SUM(B2:D2)', 'row', 1, 1, 1), '=SUM(B3:D3)');
    assert.equal(ins('=SUM(B2:D2)', 'col', 4, 1, 4), '=SUM(B2:E2)', '가로 합계 바로 왼쪽에 칸');
    assert.equal(ins('=SUM(C2:C4)', 'col', 0, 1, 2), '=SUM(D2:D4)');
    assert.equal(ins('=LOG10(C2)+B9*2', 'row', 0, 1, 9), '=LOG10(C3)+B10*2', '함수 이름·숫자는 그대로');
    assert.equal(ins('=SUM(ABOVE)+SUM(?2:?4)', 'row', 0, 1, 9), '=SUM(ABOVE)+SUM(?3:?5)', '한컴의 물음표 칸은 두고 줄 번호만');
    assert.equal(ins('=SUM(Z1:Z2)', 'col', 0, 1, 25), '=SUM(AA1:AA2)');
});

test('줄 지우기: 범위에서 빠지고, 계산할 칸이 모두 없어지면 null', () => {
    const f = '=SUM(C2:C4)';
    assert.equal(del(f, 'row', 2, 2), '=SUM(C2:C3)');
    assert.equal(del(f, 'row', 1, 1), '=SUM(C2:C3)');
    assert.equal(del(f, 'row', 3, 3), '=SUM(C2:C3)');
    assert.equal(del(f, 'row', 0, 0), '=SUM(C1:C3)');
    assert.equal(del(f, 'row', 0, 1), '=SUM(C1:C2)');
    assert.equal(del(f, 'row', 5, 6), f);
    assert.equal(del(f, 'row', 1, 3), null);
    assert.equal(del(f, 'col', 2, 2), null);
    assert.equal(del(f, 'col', 0, 1), '=SUM(A2:A4)');
});

const dir = process.env.RHWP_DIR, skip = !dir && 'RHWP_DIR 없음';
let Doc;
async function make(rows = ['이름', '반', '점수', '김가온', '1', '90', '이하늘', '1', '87', '박바다', '2', '77', '합계', '', ''], cols = 3) {
    if (!Doc) {
        const m = await import(path.join(dir, 'rhwp.js'));
        globalThis.measureTextWidth = (f, t) => 10 * t.length;
        await m.default({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
        Doc = m.HwpDocument;
    }
    const doc = Doc.createEmpty();
    doc.createBlankDocument();
    const t = JSON.parse(doc.createTable(0, 0, 0, rows.length / cols, cols));
    const table = `0|${t.paraIdx}|${t.controlIdx}`;
    const pos = (r, c) => ({ sec: 0, para: t.paraIdx, off: 0, cell: { pp: t.paraIdx, path: [{ controlIndex: t.controlIdx, cellIndex: CB.tableCells(doc, table).find(k => k.row === r && k.col === c).cellIdx, cellParaIndex: 0 }] } });
    const text = (r, c, d = doc) => { const p = pos(r, c); return d.getTextInCellByPath(0, p.cell.pp, JSON.stringify(p.cell.path), 0, C.paraLen(d, p)); };
    const type = (r, c, s) => TP.recalcAt(doc, C.insert(doc, pos(r, c), s));
    const at = (r, c = 0) => ({ table, r1: r, c1: c, r2: r, c2: c });
    rows.forEach((x, i) => x && C.insert(doc, pos(Math.floor(i / cols), i % cols), x));
    return { doc, table, t, pos, text, type, at };
}
async function scores(kind = 'SUM') {
    const m = await make();
    TP.blockCalc(m.doc, { table: m.table, r1: 1, c1: 2, r2: 4, c2: 2 }, kind);
    return m;
}

test('합계 표에 줄 넣기: 가운데·합계 줄 위·첫 학생 위 어디든 264', { skip }, async () => {
    for (const [r, where, row] of [[2, 'below', 3], [2, 'above', 2], [4, 'above', 4], [3, 'below', 4], [1, 'above', 1], [0, 'below', 1]]) {
        const m = await scores();
        assert.equal(m.text(4, 2), '254');
        RC.insert(m.doc, m.at(r, 2), where);
        assert.equal(m.text(5, 2), '254', '빈 줄은 0');
        m.type(row, 2, '10');
        assert.equal(m.text(5, 2), '264', `${r} ${where}`);
        assert.doesNotThrow(() => new Doc(m.doc.exportHwp()));
        assert.equal(m.text(5, 2, new Doc(m.doc.exportHwpx())), '264');
    }
    const m = await scores();
    RC.insert(m.doc, m.at(4, 2), 'above', 3);
    m.type(4, 2, '1'); m.type(5, 2, '2'); m.type(6, 2, '3');
    assert.equal(m.text(7, 2), '260');
});

test('저장했다 다시 연 표도 됨', { skip }, async () => {
    const m = await scores(), again = new Doc(m.doc.exportHwp());
    RC.insert(again, m.at(2, 2), 'below');
    TP.recalcAt(again, C.insert(again, m.pos(3, 2), '10'));
    const k = CB.tableCells(again, m.table).find(x => x.row === 5 && x.col === 2).cellIdx;
    assert.equal(again.getTextInCell(0, m.t.paraIdx, m.t.controlIdx, k, 0, 0, 10), '264');
});

test('합계 표에서 줄·칸 지우기, 칸 넣기', { skip }, async () => {
    let m = await scores();
    RC.deleteRows(m.doc, m.at(2));
    assert.equal(m.text(3, 2), '167');
    m.type(1, 2, '1');   // 90 → 190 (앞에 붙음)
    assert.equal(m.text(3, 2), '267');
    m = await scores();
    RC.deleteCols(m.doc, m.at(0, 1));
    assert.equal(m.text(4, 1), '254');
    m = await scores();
    RC.insert(m.doc, m.at(0, 0), 'left', 2);
    m.type(1, 4, '1');
    assert.equal(m.text(4, 4), '354');
    m = await scores();
    RC.deleteRows(m.doc, { ...m.at(1), r2: 3 });
    assert.equal(m.text(1, 2), '', '더할 줄이 모두 없어지면 옛 합계를 남기지 않음');
    assert.equal(JSON.parse(m.doc.getFieldList()).length, 0);
});

test('평균: 빈 줄을 넣어도 그대로, 적으면 다시 계산', { skip }, async () => {
    const m = await scores('AVG');
    assert.equal(m.text(4, 2), '84.67');
    RC.insert(m.doc, m.at(3, 2), 'below');
    assert.equal(m.text(5, 2), '84.67');
    m.type(4, 2, '10');
    assert.equal(m.text(5, 2), '66.00');
});

test('빈 줄 Backspace 로 지우기·AI 표 고치기·칸 나누기도 합계가 맞음', { skip }, async () => {
    let m = await scores();
    RC.insert(m.doc, m.at(2, 2), 'below');
    RD.deleteRow(m.doc, RD.emptyRow(m.doc, m.pos(3, 0)));
    m.type(1, 2, '1');
    assert.equal(m.text(4, 2), '354');
    m = await scores();
    const t = { sec: 0, para: m.t.paraIdx, prefix: [], ctrl: m.t.controlIdx };
    runOp(m.doc, t, { op: 'add_rows', after: 4 });
    writeSlot(m.doc, { kind: 'cell', sec: 0, para: m.t.paraIdx, path: m.pos(4, 2).cell.path }, '10');
    assert.equal(m.text(5, 2), '264', 'AI 가 넣은 줄·적은 점수');
    runOp(m.doc, t, { op: 'delete_rows', from: 2 });
    assert.equal(m.text(4, 2), '174');
    m = await scores();
    CB.split(m.doc, m.at(3, 2), 2, 1);
    m.type(4, 2, '10');
    assert.equal(m.text(5, 2), '264', '점수 칸을 위아래로 나누면 두 칸 모두 더함');
});

test('표 나누기·붙이기', { skip }, async () => {
    const m = await scores();
    const back = RC.splitTable(m.doc, m.at(3));   // 아래 표 = 박바다 + 합계
    const at = k => m.doc.getTextInCell(0, back.para, 0, k, 0, 0, 10);
    assert.equal(at(5), '77', '아래 표 합계는 아래 표 것만');
    RC.joinNext(m.doc, m.at(0));
    m.type(3, 2, '1');
    assert.equal(m.text(4, 2), '177');
    const n = await scores();
    const b2 = RC.splitTable(n.doc, n.at(4));
    assert.equal(n.doc.getTextInCell(0, b2.para, 0, 2, 0, 0, 10), '254', '합계 줄만 떨어지면 숫자는 보통 글로 남음');
});

test('가로 합계는 줄을 넣어도 제 줄만', { skip }, async () => {
    const m = await make(['이름', '국어', '영어', '합', '김가온', '1', '2', '', '이하늘', '3', '4', ''], 4);
    TP.blockCalc(m.doc, { table: m.table, r1: 1, c1: 1, r2: 2, c2: 3 }, 'SUM');
    assert.deepEqual([m.text(1, 3), m.text(2, 3)], ['3', '7']);
    RC.insert(m.doc, m.at(1), 'below');
    m.type(2, 1, '50');
    assert.deepEqual([m.text(1, 3), m.text(3, 3)], ['3', '7']);
    RC.insert(m.doc, m.at(0, 3), 'left');
    m.type(3, 3, '5');
    assert.equal(m.text(3, 4), '12');
});
