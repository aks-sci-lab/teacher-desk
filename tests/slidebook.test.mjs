// 교과서 쪽 고르기 계산 (web/js/slides/pages.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { pageList, sectionOn, startPage, withRange } from '../web/js/slides/pages.js';

const nos = [null, 1, 2, 3, 4, null, null, 5, 6];   // 표지 1장, 4쪽 뒤에 별지 2장

test('고른 쪽 줄여 적기: 이어진 쪽끼리, 번호 없는 쪽은 PDF 번호로', () => {
    assert.equal(pageList([2, 3, 4, 8], nos), '1~3, 5쪽');
    assert.equal(pageList([1, 2], nos), 'PDF 1, 1쪽');
    assert.equal(pageList([5, 6, 7, 8], nos), '4, PDF 6~7, 5쪽');
    assert.equal(pageList([], nos), '');
});

test('끌어서 고르기: 되돌아오면 처음 고른 것으로', () => {
    assert.deepEqual(withRange([2], 4, 6, true), [2, 4, 5, 6]);
    assert.deepEqual(withRange([2], 4, 1, true), [1, 2, 3, 4]);
    assert.deepEqual(withRange([2, 3, 4, 5], 3, 4, false), [2, 5]);
});

test('소단원 고른 정도와 처음 보일 쪽', () => {
    const s = { title: '02 운동 법칙', first: 3, last: 5 };
    assert.deepEqual([[], [3], [3, 4, 5, 9]].map(p => sectionOn(s, p)), ['none', 'some', 'all']);
    const at = more => startPage({ picked: [], title: '', sections: [{ title: '01 운동', first: 2, last: 2 }, s], after: 0, total: 9, ...more });
    assert.equal(at({ picked: [7, 8] }), 7);
    assert.equal(at({ title: '운동 법칙' }), 3);
    assert.equal(at({ title: '1. 뉴턴 운동 법칙 알아보기' }), 3);
    assert.equal(at({ title: '없는 이름', after: 5 }), 6);
    assert.equal(at({ after: 9 }), 9);
    assert.equal(at({}), 1);
});
