// 의견 달아 고치기 (web/js/slides/notes.js·editmath.js): 여러 장에 달 때 낱말·기호가 든 장 찾기
import test from 'node:test';
import assert from 'node:assert/strict';
import { pagesWith, wantsLook } from '../web/js/slides/editmath.js';

const s = (id, x, more = {}) => ({ id, title: '가', cols: [[x]], ...more });
test('여러 장: 글·식·목록·표·말풍선에서 찾고, 띄어쓰기와 묶음표는 봐줌', () => {
    const deck = [s('1', { t: 'eq', tex: 'F = ma' }), s('2', { t: 'list', items: ['힘은 $F=ma$'] }), s('3', { t: 'table', head: ['속도'], rows: [['$v_{x}$']] }),
        s('4', { t: 'eq', tex: 'a', bubble: { text: '속 도' } }), s('5', { t: 'text', text: 'F=ma' }, { beyond: {} }), s('6', { t: 'fig', say: '그림' }, { note: '속도' })];
    assert.deepEqual(pagesWith(deck, 'F=ma'), ['1', '2']);   // 교과서 밖 장은 빼고
    assert.deepEqual(pagesWith(deck, '속도'), ['3', '4', '6']);
    assert.deepEqual(pagesWith(deck, 'v_x'), ['3']);
    assert.deepEqual([pagesWith(deck, ' '), pagesWith(deck, '없음')], [[], []]);
});

test('모양 의견: 그림·색·크기·자리 이야기를 알아봄', () => {
    for (const t of ['그래프를 더 크게', '화살표 색을 진하게', '제목을 위로 옮겨 줘', '글자 크기를 키워 줘']) assert.equal(wantsLook(t), true, t);
    for (const t of ['더 짧게 줄여 줘', '이 문장을 크게 고쳐 줘', '단위가 빠졌어요', '소수 둘째 자리까지', '']) assert.equal(wantsLook(t), false, t);
});
