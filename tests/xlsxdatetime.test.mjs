// 엑셀 편집기 12-24 점검: 날짜와 시각, 필터한 채 복사·합계
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatValue, isDateCode, isTimeCode, timeText, timeInput, parseInput, asDateText } from '../web/js/views/xlsxfmt.js';
import { dateToSerial, serialToDateTime } from '../web/js/views/xlsxeval.js';
import { evalFormula, rangeToTsv, rangeStats, shownRows } from '../web/js/views/xlsxcalc.js';
import { fillSeries } from '../web/js/views/xlsxref.js';

test('날짜와 시각이 일련번호로 갔다 와도 그대로', () => {
    for (const t of ['2026-03-02 08:30', '2026-03-02 23:59:59', '2026-03-02 12:00:15.250', '2026-03-02']) assert.equal(serialToDateTime(dateToSerial(t)), t);
    assert.equal(dateToSerial('2026-03-02 08:30'), 46083.3541666667);
    assert.equal(dateToSerial('2026-03-02 25:00'), null);
    assert.equal(asDateText('46083.3541666667', 'yyyy-mm-dd h:mm'), '2026-03-02 08:30');
    assert.equal(evalFormula('=A1+1', [['2026-03-02 08:30']]).value, '46084.3541666667');
});

test('날짜·시각 형식대로 보임', () => {
    const v = '2026-03-02 14:05:09';
    assert.equal(formatValue(v, 'yyyy-mm-dd h:mm'), '2026-03-02 14:05');
    assert.equal(formatValue(v, 'm/d/yy hh:mm:ss'), '3/2/26 14:05:09');
    assert.equal(formatValue(v, 'm"월" d"일" AM/PM h:mm'), '3월 2일 PM 2:05');
    assert.equal(formatValue(v, '[$-412]AM/PM h:mm'), '오후 2:05');
    assert.equal(formatValue(v, 'yyyy-mm-dd;@'), '2026-03-02');
    assert.equal(formatValue('0.354166666666667', 'h:mm'), '8:30');
    assert.equal(formatValue('0.354166666666667', 'h:mm:ss'), '8:30:00');
    assert.equal(formatValue('1.5', '[h]:mm'), '36:00');
    assert.equal(formatValue('0.05', 'mm:ss.0'), '12:00.0');
    assert.equal(formatValue('8:30', 'h:mm'), '8:30');
    assert.deepEqual([isDateCode('[h]:mm'), isTimeCode('[h]:mm'), isDateCode('m"월"'), isTimeCode('yyyy-mm-dd h:mm'), isTimeCode('#,##0'), isTimeCode('General')], [false, true, true, false, false, false]);
});

test('시각 칸은 8:30 으로 고치고 숫자로 들어감', () => {
    assert.equal(timeText('0.354166666666667', 'h:mm'), '8:30');
    assert.equal(timeText('0.354166666666667', '0.00'), null);
    assert.equal(timeInput('9:00', 'h:mm'), '0.375');
    assert.equal(timeInput('9:00', 'General'), null);
    assert.deepEqual(parseInput('2026.3.2 9:05'), { v: '2026-03-02 09:05', nf: 'yyyy-mm-dd h:mm' });
    assert.deepEqual(parseInput('3-1 9:05'), { v: '3-1 9:05' });
});

test('날짜와 시각 채우기는 하루씩, 시각은 그대로', () => {
    assert.deepEqual(fillSeries(['2026-03-31 08:30'], 2), ['2026-04-01 08:30', '2026-04-02 08:30']);
});

test('필터로 가린 줄은 복사·합계에서 빠짐', () => {
    const sh = { rows: [['이름', '점수'], ['김가온', '90'], ['이하늘', '80'], ['박나래', '70']], filterHidden: new Set([2]) };
    const b = { r1: 0, c1: 0, r2: 3, c2: 1 }, show = (s, r, c) => s.rows[r][c];
    assert.deepEqual(shownRows(sh, 0, 3), [0, 1, 3]);
    assert.equal(rangeToTsv(sh, b, show), '이름\t점수\n김가온\t90\n박나래\t70');
    assert.match(rangeStats(sh, b, show), /^6칸 · 값 6 · 합계 160 /);
});
