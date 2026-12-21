import test from 'node:test';
import assert from 'node:assert/strict';
import { evalFormula, colLetter, rangeBounds, rangeRefText, rangeStats, rangeToTsv } from '../web/js/views/xlsxcalc.js';

const sampleRows = [
    ['이름', '국어', '수학', '총점'],
    ['김가온', '90', '85', '=SUM(B2:C2)'],
    ['이하늘', '78', '92', '=B3+C3'],
    ['평균', '=AVERAGE(B2:B3)', '=ROUND(AVERAGE(C2:C3), 1)', '=IF(B2>=80, "우수", "보통")'],
];

test('colLetter converts 0-based column index', () => {
    assert.equal(colLetter(0), 'A');
    assert.equal(colLetter(25), 'Z');
    assert.equal(colLetter(26), 'AA');
});

test('basic functions: SUM, AVERAGE, COUNT, MIN, MAX, ROUND, IF', () => {
    assert.deepEqual(evalFormula('=SUM(B2:C2)', sampleRows), { ok: true, value: '175' });
    assert.deepEqual(evalFormula('=AVERAGE(B2:B3)', sampleRows), { ok: true, value: '84' });
    assert.deepEqual(evalFormula('=COUNT(A2:C3)', sampleRows), { ok: true, value: '4' });
    assert.deepEqual(evalFormula('=MIN(B2:C3)', sampleRows), { ok: true, value: '78' });
    assert.deepEqual(evalFormula('=MAX(B2:C3)', sampleRows), { ok: true, value: '92' });
    assert.deepEqual(evalFormula('=ROUND(88.56, 1)', sampleRows), { ok: true, value: '88.6' });
    assert.deepEqual(evalFormula('=IF(B2>=80, "우수", "보통")', sampleRows), { ok: true, value: '우수' });
    assert.deepEqual(evalFormula('=IF(B3>=80, "우수", "보통")', sampleRows), { ok: true, value: '보통' });
});

test('absolute refs ($B$2) and nested formulas', () => {
    assert.deepEqual(evalFormula('=$B$2 + $C$2 * 2', sampleRows), { ok: true, value: '260' });
    assert.deepEqual(evalFormula('=ROUND(AVERAGE(B2:C2), 0)', sampleRows), { ok: true, value: '88' });
    assert.deepEqual(evalFormula('=D2+D3', sampleRows), { ok: true, value: '345' });
});

test('cross-sheet references', () => {
    const sheets = [
        { name: '요약', rows: [['=SUM(성적표!B2:B3)', "='성적표'!C2"]] },
        { name: '성적표', rows: sampleRows },
    ];
    assert.deepEqual(evalFormula('=SUM(성적표!B2:B3)', sheets[0].rows, 0, sheets), { ok: true, value: '168' });
    assert.deepEqual(evalFormula("='성적표'!C2", sheets[0].rows, 0, sheets), { ok: true, value: '85' });
});

test('unknown functions and unsupported ops return ok:false so UI uses cached value', () => {
    // VLOOKUP·SUMIF 는 X5b 부터 계산함 (tests/xlsxfuncs.test.mjs)
    assert.equal(evalFormula('=SPARKLE(A2)', sampleRows).ok, false);
    assert.equal(evalFormula('=TEXT(A2,"0")', sampleRows).ok, false);
    assert.equal(evalFormula('=A2&" 학생"', sampleRows).ok, false);
});

test('multi-cell range helpers: ref, stats, tsv', () => {
    const b = rangeBounds({ r: 2, c: 2 }, { r: 1, c: 1 });
    assert.deepEqual(b, { r1: 1, c1: 1, r2: 2, c2: 2 });
    assert.equal(rangeRefText({ r: 1, c: 1 }, { r: 1, c: 1 }), 'B2');
    assert.equal(rangeRefText({ r: 2, c: 2 }, { r: 1, c: 1 }), 'B2:C3');
    const sh = { rows: sampleRows };
    const st = rangeStats(sh, b, (s, r, c) => s.rows[r][c]);
    assert.match(st, /4칸/);
    assert.match(st, /합계 345/);
    assert.equal(rangeToTsv(sh, b, (s, r, c) => s.rows[r][c]), '90\t85\n78\t92');
});
