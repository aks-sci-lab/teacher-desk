// 엑셀 편집기 X6b: 화면 자료에 줄·열 넣기/지우기 (서버 desk/xlsxshift.py 와 같은 규칙) — 가짜 자료(김가온·이하늘)
import test from 'node:test';
import assert from 'node:assert/strict';
import { shiftModel, canShift, moveMerges, moveFreeze } from '../web/js/views/xlsxstructcalc.js';

function sheet(name, rows, extra = {}) {
    return {
        name, part: `xl/worksheets/${name}.xml`, rows: rows.map(r => [...r]),
        merges: [], fills: {}, styles: {}, cached: {}, xf: {}, rowXf: {}, colXf: {}, fmt: {}, fmtSaved: {},
        lockedSet: new Set(), hiddenRows: new Set(), hiddenCols: new Set(), rowHt: {}, colWidths: {}, freeze: [0, 0], ...extra,
    };
}

const grades = () => sheet('성적', [
    ['성적 일람표', '', '', ''],
    ['이름', '국어', '수학', '합계'],
    ['김가온', '90', '85', '=SUM(B3:C3)'],
    ['이하늘', '78', '92', '=SUM(B4:C4)'],
    ['', '', '', '=SUM(D3:D4)'],
    ['', '', '', ''],
    ['', '', '', ''],
], { merges: [[0, 0, 0, 3]], freeze: [2, 0], hiddenRows: new Set([5]), rowHt: { 1: 30 }, xf: { '1,0': 2, '1,1': 2 }, cached: { '2,3': '175' } });

test('줄 넣기: 수식·병합·틀 고정·숨김·줄 높이가 같이 밀리고 새 줄은 위 줄 모양', () => {
    const g = grades(), other = sheet('요약', [['=성적!D5', '=D1']]);
    const orig = new Map([[g.part, new Map([['2,3', '=SUM(B3:C3)'], ['4,3', '=SUM(D3:D4)']])], [other.part, new Map([['0,0', '=성적!D5']])]]);
    shiftModel([g, other], 0, 'row', 2, 1, orig);
    assert.equal(g.rows.length, 7);
    assert.deepEqual(g.rows[2], ['', '', '', '']);
    assert.equal(g.rows[3][3], '=SUM(B4:C4)');
    assert.equal(g.rows[5][3], '=SUM(D4:D5)');   // 범위 첫 줄 앞에 넣으면 범위째 밀림 (엑셀과 같음)
    assert.equal(other.rows[0][0], '=성적!D6');
    assert.equal(other.rows[0][1], '=D1');          // 다른 시트의 자기 주소는 그대로
    assert.deepEqual(g.merges, [[0, 0, 0, 3]]);
    assert.deepEqual(g.freeze, [2, 0]);
    assert.deepEqual([...g.hiddenRows], [6]);
    assert.equal(g.rowHt[1], 30); assert.equal(g.rowHt[2], 30);   // 새 줄은 위 줄 높이
    assert.equal(g.xf['2,0'], 2);                                 // 새 줄은 위 줄 서식
    assert.equal(g.cached['3,3'], '175');
    assert.equal(orig.get(g.part).get('3,3'), '=SUM(B4:C4)');     // 저장 기준도 같이 밀림 → 저장 때 차이 없음
    assert.equal(orig.get(g.part).get('5,3'), '=SUM(D4:D5)');
    assert.equal(orig.get(other.part).get('0,0'), '=성적!D6');
});

test('이름 정의가 가리키는 칸도 같이 밀림 (안 밀면 줄을 넣은 뒤 엉뚱한 칸으로 셈함)', () => {
    const names = { 총액: '성적!$D$5', 딴것: '요약!$A$1' }, g = { ...grades(), names }, other = sheet('요약', [['']], { names });
    shiftModel([g, other], 0, 'row', 2, 1, null);
    assert.deepEqual(g.names, { 총액: '성적!$D$6', 딴것: '요약!$A$1' });
    assert.deepEqual(other.names, g.names);
    assert.equal(names.총액, '성적!$D$5');   // 되돌리기가 기억한 것은 그대로
});

test('줄 지우기: 지운 칸을 가리키던 수식은 #REF!, 끝에 빈 줄을 붙여 크기 그대로', () => {
    const g = grades();
    shiftModel([g], 0, 'row', 2, -1, null);
    assert.equal(g.rows.length, 7);
    assert.equal(g.rows[2][0], '이하늘');
    assert.equal(g.rows[2][3], '=SUM(B3:C3)');
    assert.equal(g.rows[3][3], '=SUM(D3:D3)');
    assert.deepEqual(g.rows[6], ['', '', '', '']);
    const h = grades();
    shiftModel([h], 0, 'row', 2, -2, null);
    assert.equal(h.rows[2][3], '=SUM(#REF!)');
});

test('열 넣기·지우기: 병합·열 너비·숨김', () => {
    const g = grades();
    g.colWidths = { 1: 80 }; g.hiddenCols = new Set([2]);
    g.rows.forEach(r => r.push(''));
    shiftModel([g], 0, 'col', 1, 1, null);
    assert.deepEqual(g.merges, [[0, 0, 0, 4]]);
    assert.equal(g.rows[2][4], '=SUM(C3:D3)');
    assert.equal(g.colWidths[2], 80);
    assert.deepEqual([...g.hiddenCols], [3]);
    shiftModel([g], 0, 'col', 1, -1, null);
    assert.equal(g.rows[2][3], '=SUM(B3:C3)');
});

test('넘침·병합·틀 고정 도우미', () => {
    assert.equal(canShift(grades(), 'row', 0, 2), true);
    assert.equal(canShift(grades(), 'row', 0, 4), false);   // 끝에 내용이 있으면 못 넣음
    assert.deepEqual(moveMerges([[0, 0, 1, 0]], 'row', 1, -1), []);   // 한 칸만 남은 병합은 풂
    assert.deepEqual(moveFreeze([2, 0], 'row', 0, 1), [3, 0]);
    assert.deepEqual(moveFreeze([2, 0], 'row', 0, -2), [0, 0]);
});
