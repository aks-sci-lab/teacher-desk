// 엑셀 인쇄 쪽 나누기 셈 (web/js/views/xlsxprintcalc.js) — 2026-12-22
import test from 'node:test';
import assert from 'node:assert/strict';
import { digitWidth, colPx, rowPx, defaults, paperBox, cut, paginate, headText } from '../web/js/views/xlsxprintcalc.js';
import { movePrint } from '../web/js/views/xlsxstructcalc.js';

const pos = (n, size) => Array.from({ length: n + 1 }, (_, i) => i * size);

test('열 너비: 파일 너비 그대로, 화면에서 바꾼 열만 바꾼 값, 없으면 기본', () => {
    assert.equal(digitWidth('맑은 고딕', 11), 8);
    assert.equal(digitWidth('Calibri', 11), 7);
    const sh = { print: { colW: { 0: 3, 1: 20 } }, colWidths: { 0: 56, 1: 300 } };
    assert.equal(colPx(sh, 0, 8), 24);    // 화면은 56px 로 넓혀 보여도 종이는 원래 3글자
    assert.equal(colPx(sh, 1, 8), Math.round((300 - 14) / 8 * 8));
    assert.equal(colPx(sh, 2, 8), 72);
    assert.equal(colPx(sh, 2, 7), 64);
});

test('줄 높이: 정한 높이는 그대로, 나머지는 글이 필요하면 늘림', () => {
    const sh = { rowHt: { 0: 40 }, print: { rowPt: { 1: 33 } } };
    assert.equal(rowPx(sh, 0, 90), 40);
    assert.equal(rowPx(sh, 1), 44);
    assert.equal(rowPx(sh, 2, 60), 60);
    assert.equal(rowPx(sh, 2), 22);
});

test('쪽 나누기: 빠지는 줄도 겹치는 줄도 없음', () => {
    const Y = pos(100, 22), out = cut(Y, 0, 99, 900);
    assert.equal(out[0].a, 0);
    assert.equal(out.at(-1).b, Y[100]);
    out.slice(1).forEach((p, i) => assert.equal(p.a, out[i].b));
    assert.ok(out.every(p => p.b - p.a <= 900.5));
});

test('제목 줄 되풀이는 그만큼 자리를 빼고, 첫 쪽에는 안 붙음', () => {
    const out = cut(pos(20, 10), 0, 19, 100, [], [0, 0]);
    assert.deepEqual(out.map(p => [p.a, p.b, p.title]), [[0, 100, false], [100, 190, true], [190, 200, true]]);
});

test('손으로 넣은 쪽 나눔·숨긴 줄·한 쪽보다 큰 줄', () => {
    assert.deepEqual(cut(pos(4, 10), 0, 3, 100, [2]).map(p => [p.a, p.b]), [[0, 20], [20, 40]]);
    assert.deepEqual(cut([0, 10, 10, 10], 0, 2, 10).map(p => [p.a, p.b]), [[0, 10]]);
    assert.deepEqual(cut([0, 250], 0, 0, 100).map(p => [p.a, p.b]), [[0, 100], [100, 200], [200, 250]]);
});

test('폭에 맞추기·한 쪽에: 들어가는 가장 큰 배율, 키우지는 않음', () => {
    const X = pos(20, 72), Y = pos(120, 22), sh = {}, o = defaults(sh, 1.1), box = paperBox(sh, o), areas = [[0, 0, 119, 19]];
    assert.equal(o.size, 'width');
    const w = paginate({ X, Y, areas, box, o });
    assert.equal(w.maxC, 1);
    assert.ok(X[20] * w.scale / 100 <= box.innerW + 1 && X[20] * (w.scale + 1) / 100 > box.innerW);
    const one = paginate({ X, Y, areas, box, o: { ...o, size: 'one' } });
    assert.equal(one.pages.length, 1);
    assert.equal(paginate({ X: pos(2, 72), Y: pos(3, 22), areas: [[0, 0, 2, 1]], box, o }).scale, 100);
    assert.ok(paginate({ X, Y, areas, box, o: { ...o, size: 'real' } }).pages.length > 2);
});

test('처음 고를 값: 파일 설정이 먼저, 설정 없는 아주 넓은 표는 가로', () => {
    assert.equal(defaults({}, 0.5).size, 'real');
    assert.equal(defaults({}, 1.5).landscape, true);
    const file = defaults({ print: { setup: { paper: 8, landscape: false, scale: 80, fitW: 1, fitH: 1 } } }, 3);
    assert.deepEqual([file.paper, file.landscape, file.size, file.scale], [8, false, 'file', 80]);
    const fit = { print: { fit: true, setup: { paper: 9, landscape: true, scale: 100, fitW: 1, fitH: 0 } } };
    assert.equal(defaults(fit).size, 'width');
    fit.print.setup.fitH = 3;
    const o = defaults(fit), X = pos(5, 72), Y = pos(300, 22);
    assert.equal(o.size, 'file');
    assert.ok(paginate({ X, Y, areas: [[0, 0, 299, 4]], box: paperBox({}, o), o, print: fit.print }).pages.length <= 3);
});

test('쪽 차례: 기본은 아래로 먼저, 파일이 정하면 옆으로 먼저', () => {
    const arg = { X: pos(2, 600), Y: pos(2, 900), areas: [[0, 0, 1, 1]], box: paperBox({}, defaults({})), o: defaults({}) };
    const seq = print => paginate({ ...arg, print }).pages.map(p => `${p.rows.a},${p.cols.a}`);
    assert.deepEqual(seq({}), ['0,0', '900,0', '0,600', '900,600']);
    assert.deepEqual(seq({ setup: { across: true } }), ['0,0', '0,600', '900,0', '900,600']);
});

test('머리말 부호', () => {
    const t = headText('&L&"맑은 고딕,굵게"&12교무부&C&P / &N&R&A && &D', { P: '2', N: '5', A: '명단', D: '2026-12-22' });
    assert.deepEqual(t, { L: '교무부', C: '2 / 5', R: '명단 & 2026-12-22' });
    assert.deepEqual(headText('', {}), { L: '', C: '', R: '' });
});

test('줄을 넣으면 인쇄 영역·제목 줄·쪽 나눔도 같이 밀림', () => {
    const p = { area: [[0, 0, 9, 3]], titleRows: [2, 2], titleCols: null, rowBreaks: [5], colBreaks: [], rowPt: { 4: 30 }, colW: { 1: 9 } };
    const r = movePrint(p, 'row', 1, 2);
    assert.deepEqual([r.area, r.titleRows, r.rowBreaks, r.rowPt], [[[0, 0, 11, 3]], [4, 4], [7], { 6: 30 }]);
    assert.deepEqual(movePrint(p, 'col', 1, -1).area, [[0, 0, 9, 2]]);
    assert.deepEqual(p.area, [[0, 0, 9, 3]]);   // 되돌리기용 옛 모습은 그대로
});
