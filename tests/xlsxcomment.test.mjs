// 엑셀 편집기 [댓글로 고치기] 계산 (web/js/views/xlsxcommentcalc.js) — 가짜 자료(김가온·이하늘)
import test from 'node:test';
import assert from 'node:assert/strict';
import { cellsOf, headsOf, check, shifted } from '../web/js/views/xlsxcommentcalc.js';

const sheet = (rows, x = {}) => ({ name: '성적', part: 'a', rows: rows.map(r => [...r]), merges: [], cached: {}, texts: {}, lockedSet: new Set(), hiddenRows: new Set(), hiddenCols: new Set(), ...x });
const grades = x => sheet([
    ['1학기 성적', '', '', '', ''],
    ['이름', '국어', '수학', '합계', ''],
    ['김가온', '90', '85', '=SUM(B3:C3)', ''],
    ['이하늘', '78', '92', '=B4+C4', ''],
    ['', '', '', '', ''],
], x);
const at = sh => (r, c) => sh.rows[r][c];
const T = (sh, r, c) => ({ sheet: '성적', r, c, text: sh.rows[r][c] });

test('고른 칸: 병합으로 숨은 칸·가린 줄·배열 수식은 빼고, 열을 통째로 고르면 쓰인 데까지만', () => {
    const sh = grades({ merges: [[0, 0, 0, 3]], hiddenRows: new Set([3]), lockedSet: new Set(['2,1']) });
    const r = cellsOf(sh, { r1: 0, c1: 0, r2: 4, c2: 1 }, at(sh));
    assert.deepEqual(r.cells.map(t => [t.r, t.c]), [[0, 0], [1, 0], [1, 1], [2, 0]]);
    assert.equal(r.locked, 1);
    assert.equal(cellsOf(sh, { r1: 4, c1: 0, r2: 4, c2: 0 }, at(sh)).cells.length, 1);   // 빈칸 하나도 됨 (채워 달라고)
});

test('자리 이름: 줄 이름·열 이름과 머리글 한 줄', () => {
    const sh = grades({ merges: [[0, 0, 0, 3]] });
    assert.deepEqual(headsOf(sh, T(sh, 3, 2)), { row: '이하늘 78', top: '수학', about: '2줄 머리글 A=이름, B=국어, C=수학, D=합계. 표는 2~4줄' });
    assert.equal(headsOf(sh, T(sh, 1, 1)).row, '');
    for (const r of [2, 3]) sh.rows[r][3] = '';   // 합계 열이 아직 비어 있어도 그 오른쪽 메모 칸의 머리글을 앎
    sh.rows[1][4] = '메모';
    assert.equal(headsOf(sh, T(sh, 3, 4)).top, '메모');
});

test('수식은 값으로 안 바뀌고, 다른 수식이 깨지면 알림', () => {
    const sh = grades(), ts = [T(sh, 2, 3), T(sh, 3, 1)], old = ts.map(t => t.text);
    const a = check([sh], ts, old, ['175', '80']);
    assert.deepEqual(a.texts, ['=SUM(B3:C3)', '80']);
    assert.match(a.note, /수식이 든 칸은 그대로.*D3/);
    const b = check([sh], ts, old, ['=SUM(B3:C3)*2', '결시']);
    assert.deepEqual(b.texts, ['=SUM(B3:C3)*2', '결시']);
    assert.match(b.note, /글자가 돼요 \(B4\)/);
    assert.match(b.note, /오류가 나요 \(D4\)/);   // =B4+C4 는 #VALUE!
    assert.equal(check([sh], ts, old, [old[0], '1,080']).note, '');
    assert.equal(sh.rows[3][1], '78');   // 견주어 보기만, 표는 그대로
});

test('줄·열을 넣고 지우면 따라감', () => {
    const t = { sheet: '성적', r: 3, c: 1, text: '78' };
    assert.equal(shifted(t, '성적', 'row', 2, 2).r, 5);
    assert.equal(shifted(t, '성적', 'col', 2, 1).c, 1);
    assert.equal(shifted(t, '성적', 'row', 3, -1), null);
    assert.equal(shifted(t, '요약', 'row', 0, 1), t);
});
