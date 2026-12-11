// 엑셀 편집기 X2 표시 형식·입력 해석 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatValue, parseInput, stepDecimals, isDateCode, borderProps } from '../web/js/views/xlsxfmt.js';

test('formatValue draws common school number/date formats', () => {
    assert.equal(formatValue('1234567', '#,##0'), '1,234,567');
    assert.equal(formatValue('1234.5', '#,##0.00'), '1,234.50');
    assert.equal(formatValue('0.153', '0%'), '15%');
    assert.equal(formatValue('0.153', '0.0%'), '15.3%');
    assert.equal(formatValue('85.25', '0.0'), '85.3');
    assert.equal(formatValue('85', '0"점"'), '85점');
    assert.equal(formatValue('-5', '#,##0;[Red]-#,##0'), '-5');
    assert.equal(formatValue('2026-03-02', 'yyyy"년" m"월" d"일"'), '2026년 3월 2일');
    assert.equal(formatValue('2026-03-02', 'm/d(aaa)'), '3/2(월)');
    assert.equal(formatValue('2026-03-02', 'yyyy-mm-dd'), '2026-03-02');
    assert.equal(formatValue('001', '@'), '001');
    assert.equal(formatValue('김가온', '#,##0'), '김가온');
    assert.equal(formatValue('12', 'General'), '12');
    assert.equal(formatValue('=SUM(A1)', '0%'), '=SUM(A1)');
});

test('parseInput reads input like Excel', () => {
    const today = new Date(2026, 11, 11);
    assert.deepEqual(parseInput('15%'), { v: '0.15', nf: '0%' });
    assert.deepEqual(parseInput('12.5%'), { v: '0.125', nf: '0.0%' });
    assert.deepEqual(parseInput('1,000'), { v: '1000', nf: '#,##0' });
    assert.deepEqual(parseInput('2026.3.2', today), { v: '2026-03-02', nf: 'yyyy-mm-dd' });
    assert.deepEqual(parseInput('2026. 3. 2.', today), { v: '2026-03-02', nf: 'yyyy-mm-dd' });
    assert.deepEqual(parseInput('3/2', today), { v: '2026-03-02', nf: 'yyyy-mm-dd' });
    assert.deepEqual(parseInput('3월 2일', today), { v: '2026-03-02', nf: 'yyyy-mm-dd' });
    assert.deepEqual(parseInput('2026.2.30', today), { v: '2026.2.30' });
    assert.deepEqual(parseInput('김가온'), { v: '김가온' });
    assert.deepEqual(parseInput('=A1*2'), { v: '=A1*2' });
    assert.deepEqual(parseInput('3-1'), { v: '3-1' });
});

test('stepDecimals and date code', () => {
    assert.equal(stepDecimals('General', true), '0.0');
    assert.equal(stepDecimals('#,##0', true), '#,##0.0');
    assert.equal(stepDecimals('0.00%', false), '0.0%');
    assert.equal(stepDecimals('0', false), null);
    assert.equal(isDateCode('yyyy"년"'), true);
    assert.equal(isDateCode('#,##0"원"'), false);
    assert.deepEqual(borderProps('outer', { r1: 0, c1: 0, r2: 1, c2: 1 }, 0, 1), { bd: { t: 'thin', r: 'thin' } });
});
