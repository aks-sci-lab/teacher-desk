import test from 'node:test';
import assert from 'node:assert/strict';
import { evalFormula, colLetter, rangeBounds, rangeRefText, rangeStats, rangeToTsv, keepsText } from '../web/js/views/xlsxcalc.js';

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

test('이름을 정의해 쓴 수식 (12-24 점검 D2: 옛 값이 보이던 것)', () => {
    const rows = [['1000', '2000'], ['=ROUND(총액*0.1,0)', '']];
    const names = { 총액: '예산!$A$1', 비율: '0.1', 두칸: '예산!$A$1:$B$1', 합: 'SUM(예산!$A$1:$B$1)', 제꼬리: '제꼬리+1', 움직임: '예산!A1', 바깥: '[1]Sheet1!$A$1' };
    const sheets = [{ name: '예산', rows, names }, { name: '다른', rows: [['']], names }];
    const ev = f => evalFormula(f, rows, sheets);
    assert.deepEqual(ev('=ROUND(총액*0.1,0)'), { ok: true, value: '100' });
    assert.deepEqual(ev('=총액*비율+합'), { ok: true, value: '3100' });
    assert.deepEqual(ev('=SUM(두칸)'), { ok: true, value: '3000' });
    assert.deepEqual(ev('=SUM(다른!두칸)'), { ok: true, value: '3000' });
    rows[0][0] = '5000';
    assert.deepEqual(ev('=ROUND(총액*0.1,0)'), { ok: true, value: '500' });
    for (const f of ['=없는이름', '=제꼬리', '=움직임', '=바깥', '=표1[금액]', '=두칸:B2']) assert.deepEqual(ev(f), { ok: false }, f);   // 어림하지 않음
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
    assert.deepEqual(evalFormula('=SUM(성적표!B2:B3)', sheets[0].rows, sheets), { ok: true, value: '168' });
    assert.deepEqual(evalFormula("='성적표'!C2", sheets[0].rows, sheets), { ok: true, value: '85' });
});

test('unknown functions and unsupported ops return ok:false so UI uses cached value', () => {
    // VLOOKUP·SUMIF 는 X5b 부터 계산함 (tests/xlsxfuncs.test.mjs)
    assert.equal(evalFormula('=SPARKLE(A2)', sampleRows).ok, false);
    assert.equal(evalFormula('=[1]성적!A2', sampleRows).ok, false);        // 바깥 파일
    assert.equal(evalFormula('=SUM(우리반)', sampleRows).ok, false);        // 이름 정의
    assert.equal(evalFormula('=없는시트!A1', sampleRows).ok, false);
    assert.equal(evalFormula('=IF(B2>0,"참",SPARKLE(1))', sampleRows).value, '참');   // 안 쓰는 쪽은 몰라도 됨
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

test('keepsText: 글자로 적힌 03·날짜 모양 글은 고치기 전까지 글 그대로, 앞 0 은 저장도 글이라 늘 글', () => {
    // 12-21 선생님 "셀에 표시되는것과 수식창에 표시되는게 달라"
    const sh = { rows: [['03', '3', '2026-03-02', '4', '007', '0.5', '=A1', '']], texts: { '0,0': '03', '0,2': '2026-03-02', '0,3': '03' } };
    assert.equal(keepsText(sh, 0, 0), true);    // 파일에 글자 '03'
    assert.equal(keepsText(sh, 0, 1), false);   // 숫자 3
    assert.equal(keepsText(sh, 0, 2), true);    // 글자 날짜
    assert.equal(keepsText(sh, 0, 3), false);   // '03' 을 '4' 로 고침 → 숫자로 봄
    assert.equal(keepsText(sh, 0, 4), true);    // 새로 친 '007' 은 저장 때 글자
    assert.equal(keepsText(sh, 0, 5), false);   // 0.5 는 숫자
    assert.equal(keepsText(sh, 0, 6), false);   // 수식
    assert.equal(keepsText(sh, 0, 7), false);   // 빈칸
    assert.equal(keepsText({ rows: [['3']] }, 0, 0), false);   // texts 없는 새 엑셀
});
