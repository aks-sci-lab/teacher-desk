// 밖으로 나가는 종이·파일에는 '(전출)' 표시 없이 원래 이름이 나오는지
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL(`../web/js/${p}`, import.meta.url), 'utf-8');
const plainName = new Function(`return ${read('ui.js').match(/plainName = (.*);/)[1]}`)();

test('끝에 붙은 (전출) 만 뗀다', () => {
    assert.equal(plainName('김가온(전출)'), '김가온');
    assert.equal(plainName('김가온'), '김가온');
    assert.equal(plainName(null), '');
});

test('인쇄·내려받기·공유 링크는 원래 이름을 쓴다', () => {
    for (const [file, code] of [
        ['passes', "['성 명', plainName(p.student_name)]"],
        ['passes', 'student_name: plainName(p.student_name) }, store.settings'],
        ['absence', "'성 명'), el('td', plainName(a.student_name))"],
        ['attreport', "row.student_number ?? '', plainName(row.student_name)"],
        ['classrecords', '${c.number} ${plainName(c.student_name)}'],
        ['classrecords', '번 ${plainName(s.name)}`, el('],
    ]) assert.ok(read(`views/${file}.js`).includes(code), `${file}: ${code}`);
});
