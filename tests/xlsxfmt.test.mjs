// 엑셀 편집기 X2 표시 형식·입력 해석 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import { styleClass, formatValue, parseInput, parsePasted, stepDecimals, isDateCode, borderProps } from '../web/js/views/xlsxfmt.js';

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

test('왼쪽·위 테두리는 이웃 칸의 선 자리에 겹쳐 그림 (안쪽 선이 두 배로 보이지 않게)', () => {
    const rules = [];
    const old = globalThis.document;
    globalThis.document = {
        createElement: () => ({ sheet: { cssRules: rules, insertRule: (r, i) => rules.splice(i, 0, r) } }),
        head: { append: () => {} },
    };
    try {
        styleClass({ id: 'x1' }, { bd: { l: 'thin', r: 'thin', t: 'medium', b: 'thin' } });
    } finally { globalThis.document = old; }
    const [cell, edge, firstCol, firstRow] = rules;
    assert.ok(!cell.includes('box-shadow'), '칸 안쪽에 선을 더 그리지 않음');
    assert.match(edge, /::before\{.*top:-2px;left:-1px;border-left:1px solid var\(--ink\);border-top:2px solid/);
    assert.match(firstCol, /\[data-c="0"\]::before\{left:0\}/);   // 줄 번호에 가리지 않게
    assert.match(firstRow, /\[data-r="0"\]::before\{top:0\}/);
});

test("붙인 글: 쉼표 금액·백분율만 숫자로, 학번·전화번호·날짜는 그대로 (12-28)", () => {
    assert.deepEqual(parsePasted('1,200'), { v: '1200', nf: '#,##0' });
    assert.deepEqual(parsePasted('-1,234,567.50'), { v: '-1234567.50', nf: '#,##0.00' });
    assert.deepEqual(parsePasted(' 2,500 '), { v: '2500', nf: '#,##0' });   // 엑셀 회계 서식
    assert.deepEqual(parsePasted('15%'), { v: '0.15', nf: '0%' });
    assert.deepEqual(parsePasted(' 950 '), { v: '950' });
    for (const same of ['00123', '010-1234-5678', '01012345678', '0,123', '12-3', '3/2', '2026.3.2', '2026-03-02', '3월 2일', '1,2', '1,2,3', '1,20', '1,200원', '1.2.3',
        '김가온', ' 김가온 ', '', '=SUM(A1:A2)', '1,234,567,890,123,456', ' 00123 '])
        assert.deepEqual(parsePasted(same), { v: same }, same);
});
