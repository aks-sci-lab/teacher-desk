// 엑셀 편집기 X6: 줄·열 넣기/지우기 주소 밀기 — 서버(desk/xlsxrefshift.py, tests/test_xlsxshift.py)와 같은 시험 표
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shiftFormulaRefs, shiftRef } from '../web/js/views/xlsxrefshift.js';

const cases = JSON.parse(readFileSync(new URL('./xlsx_shift_cases.json', import.meta.url), 'utf8'));

test('시험 표 그대로 (서버와 같음)', () => {
    for (const c of cases) {
        assert.equal(shiftFormulaRefs(c.f, c.sheet || '시트', c.home, c.axis, c.at, c.n), c.want, c.f);
    }
});

test('범위 하나 밀기', () => {
    assert.equal(shiftRef('A1:B2', 'col', 0, 1), 'B1:C2');
    assert.equal(shiftRef('B2', 'row', 1, -1), '#REF!');
});
