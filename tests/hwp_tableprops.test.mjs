// 표/셀 속성·블록 계산(web/js/hwp/tableprops.js) 시험 — K4b 2026-12-21 선생님 "K4 시작". 가짜 표만 씀.
// 엔진 시험은 RHWP_DIR 이 있을 때만. 예: RHWP_DIR=/tmp/rp/package node --test tests/hwp_tableprops.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as TP from '../web/js/hwp/tableprops.js';

test('칸 변이 블록의 바깥 선인지 안쪽 선인지, 열 이름·같은 선 (엔진 없이)', () => {
    const b = { r1: 1, c1: 1, r2: 2, c2: 3 };
    const k = (row, col, rowSpan = 1, colSpan = 1) => ({ row, col, rowSpan, colSpan });
    assert.deepEqual(['top', 'bottom', 'left', 'right'].map(s => TP.edgeOf(k(1, 1), b, s)), ['top', 'innerH', 'left', 'innerV']);
    assert.deepEqual(['top', 'bottom', 'left', 'right'].map(s => TP.edgeOf(k(1, 2, 2, 2), b, s)), ['top', 'bottom', 'innerV', 'right'], '합친 칸은 끝 줄·칸으로 봄');
    assert.deepEqual([0, 1, 25, 26, 27].map(TP.colName), ['A', 'B', 'Z', 'AA', 'AB']);
    assert.equal(TP.sameLine({ type: 0, width: 3, color: '#fff' }, TP.NONE), true, '선 없음은 굵기·색 상관없이 같음');
    assert.equal(TP.sameLine({ type: 1, width: 1, color: '#C00000' }, { type: 1, width: 1, color: '#c00000' }), true);
    assert.equal(TP.sameLine({ type: 1, width: 1, color: '#000000' }, { type: 3, width: 1, color: '#000000' }), false);
    assert.equal(TP.WIDTHS.length, 16);
    assert.deepEqual(TP.BREAKS.map(([v]) => v).sort(), [0, 1, 2]);
});

const dir = process.env.RHWP_DIR;
async function blank(rows, cols) {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const d = HwpDocument.createEmpty();
    d.createBlankDocument();
    d.insertText(0, 0, 0, '표');
    const t = JSON.parse(d.createTable(0, 0, 1, rows, cols));
    return { d, H: HwpDocument, P: t.paraIdx, C: t.controlIdx, T: `0|${t.paraIdx}|${t.controlIdx}` };
}
const blk = (T, r1, c1, r2 = r1, c2 = c1) => ({ table: T, r1, c1, r2, c2, ar: r1, ac: c1 });

test('K4b 블록 테두리: 바깥 굵은 선·안쪽 세로 선 없음, 이웃 칸 맞은쪽도 같이 · 배경·안 여백·제목 줄 반복·쪽 경계 · 저장 뒤 남음 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { d, H, P, C, T } = await blank(4, 4);
    const b = blk(T, 1, 1, 2, 2);
    const a = TP.read(d, b);
    assert.equal(a.n, 4);
    assert.equal(a.pageBreak, 0, '새 표는 나누지 않음(엔진 기본)');
    const thick = { type: 1, width: 7, color: '#0070c0' };
    const done = TP.write(d, b, { edges: { top: thick, bottom: thick, left: thick, right: thick, innerV: TP.NONE }, fill: '#fff2cc',
        pad: { left: 2, right: 2, top: 1, bottom: 1 }, repeat: true, headRows: 1, pageBreak: 1 }, a);
    assert.deepEqual(done, ['테두리', '배경', '안 여백', '제목 줄 반복', '쪽 나눔']);
    const check = doc => {
        const g = i => JSON.parse(doc.getCellProperties(0, P, C, i));
        assert.deepEqual(g(5).borderTop, thick, '(1,1) 위 = 바깥 선');
        assert.equal(g(5).borderRight.type, 0, '(1,1) 오른쪽 = 안쪽 세로 선 없음');
        assert.deepEqual(g(1).borderBottom, thick, '블록 위 이웃 (0,1) 아래 선도 같이');
        assert.equal(g(5).borderBottom.width, 1, '안쪽 가로 선은 안 건드림');
        assert.equal(g(10).fillColor, '#fff2cc');
        assert.equal(g(0).fillType, 'none', '블록 밖은 그대로');
        assert.equal(g(6).paddingLeft, Math.round(2 * TP.HU_PER_MM));
        assert.deepEqual([g(0).isHeader, g(3).isHeader, g(4).isHeader], [true, true, false], '맨 위 한 줄이 제목 셀');
        const tp = JSON.parse(doc.getTableProperties(0, P, C));
        assert.deepEqual([tp.repeatHeader, tp.pageBreak], [true, 1]);
    };
    check(d);
    assert.deepEqual(TP.write(d, b, { fill: '#fff2cc', pad: { left: 2, right: 2, top: 1, bottom: 1 }, repeat: true, headRows: 1, pageBreak: 1 }), [], '같은 값이면 바뀐 것 없음');
    check(new H(new Uint8Array(d.exportHwp())));
    check(new H(new Uint8Array(d.exportHwpx())));
});

test('K4b 표 속 표도 테두리·제목 줄 반복, 바깥 표는 그대로 · 블록 계산은 알아듣는 말로 막음 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { d, P, C } = await blank(2, 2);
    const r = JSON.parse(d.createTableInCellByPath(0, P, JSON.stringify([{ controlIndex: C, cellIndex: 0, cellParaIndex: 0 }]), 0, JSON.stringify({ rowCount: 2, colCount: 2 })));
    const NT = `0|${P}|${JSON.stringify([{ controlIndex: C, cellIndex: 0, cellParaIndex: 0 }, { controlIndex: r.controlIdx ?? 0 }])}`;
    const b = blk(NT, 0, 0, 1, 1);
    assert.equal(TP.read(d, b).nested, true);
    assert.deepEqual(TP.write(d, b, { edges: { innerH: { type: 3, width: 2, color: '#c00000' } }, repeat: true, headRows: 1 }), ['테두리', '제목 줄 반복']);
    assert.equal(JSON.parse(d.getTableProperties(0, P, C)).repeatHeader, false, '바깥 표는 그대로');
    assert.throws(() => TP.blockCalc(d, b, 'SUM'), /표 속 표/);
});

test('K4b 블록 합계: 맨 아래 빈 줄·맨 오른쪽 빈 칸·모서리에 계산식, 쉼표 숫자도 · 고치면 다시 계산 · 저장 뒤 남음 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const { d, H, P, C, T } = await blank(4, 4);
    for (const [i, t] of [[0, '1'], [1, '2'], [2, '3'], [4, '4'], [5, '5'], [6, '1,000'], [8, '7'], [9, '8'], [10, '9']]) d.insertTextInCell(0, P, C, i, 0, 0, t);
    const b = blk(T, 0, 0, 3, 3);
    assert.deepEqual(TP.blockCalc(d, b, 'SUM'), { n: 7, dir: 'both' });
    const tx = (doc, i) => doc.getTextInCell(0, P, C, i, 0, 0, 50);
    assert.deepEqual([3, 7, 11].map(i => tx(d, i)), ['6', '1,009', '24'], '줄마다 오른쪽 칸에 (원래 숫자에 쉼표가 있으면 결과에도)');
    assert.deepEqual([12, 13, 14, 15].map(i => tx(d, i)), ['12', '15', '1,012', '1,039'], '칸마다 아래 줄에, 모서리는 전체');
    d.insertTextInCell(0, P, C, 0, 0, 0, '1');   // 1 → 11
    assert.equal(TP.recalc(d, T, 0), 3, '고친 칸을 쓰는 계산식 셋');
    assert.deepEqual([tx(d, 3), tx(d, 12), tx(d, 15)], ['16', '22', '1,049']);
    assert.throws(() => TP.blockCalc(d, b, 'SUM'), /빈 줄/, '결과 칸이 이미 찼으면 막음');
    const back = new H(new Uint8Array(d.exportHwp()));
    back.insertTextInCell(0, P, C, 1, 0, 0, '1');   // 2 → 12
    assert.equal(TP.recalc(back, T, 1), 3, '저장해서 다시 연 뒤에도 계산식');
    assert.equal(tx(back, 3), '26');
});

test('K4b 블록 평균은 소수 둘째 자리, 곱은 오른쪽 빈 칸 · 결과 칸 없으면 막음 · 계산식 없는 표 다시 계산은 0 (엔진)', { skip: !dir && 'RHWP_DIR 없음' }, async () => {
    const a = await blank(3, 2);
    for (const [i, t] of [[0, '1'], [2, '2'], [1, '7'], [3, '8']]) a.d.insertTextInCell(0, a.P, a.C, i, 0, 0, t);
    assert.throws(() => TP.blockCalc(a.d, blk(a.T, 0, 0, 1, 1), 'SUM'), /빈 줄/);
    assert.equal(TP.recalc(a.d, a.T, 0), 0);
    assert.deepEqual(TP.blockCalc(a.d, blk(a.T, 0, 0, 2, 1), 'AVG'), { n: 2, dir: 'down' });
    assert.deepEqual([4, 5].map(i => a.d.getTextInCell(0, a.P, a.C, i, 0, 0, 20)), ['1.50', '7.50']);
    const p = await blank(2, 3);
    for (const [i, t] of [[0, '2'], [1, '3'], [3, '4'], [4, '5']]) p.d.insertTextInCell(0, p.P, p.C, i, 0, 0, t);
    assert.deepEqual(TP.blockCalc(p.d, blk(p.T, 0, 0, 1, 2), 'PRODUCT'), { n: 2, dir: 'right' });
    assert.deepEqual([2, 5].map(i => p.d.getTextInCell(0, p.P, p.C, i, 0, 0, 20)), ['6', '20']);
});
