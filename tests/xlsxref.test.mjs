// 엑셀 편집기 '엑셀처럼' 계산 시험 (수식 주소 옮기기·채우기 핸들·Ctrl+방향키)
import test from 'node:test';
import assert from 'node:assert/strict';
import { shiftFormula, fillSeries, dataEdge, lastUsed, todayText, parseTsv } from '../web/js/views/xlsxref.js';
import { rangeToTsv } from '../web/js/views/xlsxcalc.js';

test('shiftFormula moves relative refs, keeps $ and quoted text', () => {
    assert.equal(shiftFormula('=SUM(B2:C2)', 1, 0), '=SUM(B3:C3)');
    assert.equal(shiftFormula('=$B$2+B2', 2, 1), '=$B$2+C4');
    assert.equal(shiftFormula('=B$2+$B2', 3, 3), '=E$2+$B5');
    assert.equal(shiftFormula('=IF(A1>0,"A1 칸","")', 1, 0), '=IF(A2>0,"A1 칸","")');
    assert.equal(shiftFormula("='1학기'!B2*2", 1, 0), "='1학기'!B3*2");
    assert.equal(shiftFormula('=LOG10(A1)', 1, 0), '=LOG10(A2)');
    assert.equal(shiftFormula('=A1', -1, 0), '=#REF!');
    assert.equal(shiftFormula('김가온', 1, 1), '김가온');
});

test('fillSeries works like the Excel fill handle', () => {
    assert.deepEqual(fillSeries(['1', '2'], 3), ['3', '4', '5']);
    assert.deepEqual(fillSeries(['10', '8'], 2), ['6', '4']);
    assert.deepEqual(fillSeries(['5'], 2), ['5', '5']);
    assert.deepEqual(fillSeries(['1반'], 3), ['2반', '3반', '4반']);
    assert.deepEqual(fillSeries(['3-1', '3-3'], 2), ['3-5', '3-7']);
    assert.deepEqual(fillSeries(['001'], 2), ['002', '003']);
    assert.deepEqual(fillSeries(['2026-12-30'], 3), ['2026-12-31', '2027-01-01', '2027-01-02']);
    assert.deepEqual(fillSeries(['2026-03-02', '2026-03-09'], 1), ['2026-03-16']);
    assert.deepEqual(fillSeries(['금'], 3), ['토', '일', '월']);
    assert.deepEqual(fillSeries(['월요일'], 2), ['화요일', '수요일']);
    assert.deepEqual(fillSeries(['김가온', '이하늘'], 3), ['김가온', '이하늘', '김가온']);
    assert.deepEqual(fillSeries(['=B2*2'], 2, [1, 0]), ['=B3*2', '=B4*2']);
    assert.deepEqual(fillSeries(['=A1', '=A2'], 2, [1, 0]), ['=A3', '=A4']);
    assert.deepEqual(fillSeries(['=B2'], 1, [0, 1]), ['=C2']);
    assert.deepEqual(fillSeries(['=B5'], 1, [-1, 0]), ['=B4']);
});

test('dataEdge jumps like Ctrl+arrow', () => {
    const rows = [
        ['a', 'b', 'c', '', '', 'f'],
        ['1', '', '', '', '', ''],
        ['2', '', '', '', '', ''],
        ['', '', '', '', '', ''],
    ];
    assert.deepEqual(dataEdge(rows, 0, 0, 0, 1), { r: 0, c: 2 });   // 자료 덩어리 끝
    assert.deepEqual(dataEdge(rows, 0, 2, 0, 1), { r: 0, c: 5 });   // 빈칸 건너 다음 자료
    assert.deepEqual(dataEdge(rows, 0, 0, 1, 0), { r: 2, c: 0 });
    assert.deepEqual(dataEdge(rows, 2, 0, 1, 0), { r: 3, c: 0 });   // 아래 자료 없으면 끝
    assert.deepEqual(dataEdge(rows, 0, 0, -1, 0), { r: 0, c: 0 });
    assert.deepEqual(lastUsed(rows), { r: 2, c: 5 });
});

test('todayText is yyyy-mm-dd', () => {
    assert.equal(todayText(new Date(2026, 11, 1)), '2026-12-01');
});

test('two-line cells survive copy (rangeToTsv) and paste (parseTsv) like Excel', () => {
    const sh = { rows: [['음악 감상과 비평,\n미술 감상과 비평', 'a"b'], ['x', 'y']] };
    const tsv = rangeToTsv(sh, { r1: 0, c1: 0, r2: 1, c2: 1 }, (s, r, c) => s.rows[r][c]);
    assert.equal(tsv, '"음악 감상과 비평,\n미술 감상과 비평"\t"a""b"\nx\ty');
    assert.deepEqual(parseTsv(tsv), sh.rows);
    assert.deepEqual(parseTsv('1\t2\r\n3\t4\r\n'), [['1', '2'], ['3', '4']]);
    assert.deepEqual(parseTsv('"따옴표"글\t5'), [['"따옴표"글', '5']]);
    assert.deepEqual(parseTsv('김가온'), [['김가온']]);
});
