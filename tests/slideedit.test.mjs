// 슬라이드 직접 고치기의 계산 (web/js/slides/editmath.js, fit.js splitHere)
import test from 'node:test';
import assert from 'node:assert/strict';
import { stepMove, dropSpot, changed, inside, halveFig } from '../web/js/slides/editmath.js';
import { splitHere } from '../web/js/slides/fit.js';

const T = (id, step, more = {}) => ({ id, t: 'text', text: id, step, ...more });
const S = (...cols) => ({ id: 's', kind: 'explain', title: '제목', cols });

test('누르는 차례: 함께 나오던 것은 먼저 떨어지고, 혼자면 옆 차례에 붙음', () => {
    const s = S([T('a', 0), T('b', 1), T('c', 1), T('d', 2)]);
    assert.deepEqual(stepMove(s, 'b', 1), { b: 2, d: 3 });          // a / c / b / d
    assert.deepEqual(stepMove(s, 'c', -1), { b: 2, d: 3 });         // a / c / b / d
    assert.deepEqual(stepMove(s, 'd', -1), { d: 1 });               // a / b c d
    assert.deepEqual(stepMove(s, 'a', 1), { b: 0, c: 0, d: 1 });    // a b c / d
    assert.deepEqual(stepMove(s, 'a', -1), {});
    assert.deepEqual(stepMove(s, 'd', 1), {});
});

test('끌어 놓을 자리: 항목 가운데보다 위면 그 앞, 오른쪽 끝이면 새 단', () => {
    const cols = [{ l: 128, r: 900, t: 200, items: [{ id: 'a', t: 200, b: 260 }, { id: 'b', t: 300, b: 360 }] }, { l: 964, r: 1792, t: 200, items: [{ id: 'c', t: 200, b: 260 }] }];
    const at = (x, y) => { const { col, before } = dropSpot(cols, [x, y]); return [col, before]; };
    assert.deepEqual([at(300, 210), at(300, 290), at(300, 900), at(1000, 100), at(1000, 700), at(1780, 700)], [[0, 'a'], [0, 'b'], [0, null], [1, 'c'], [1, null], [2, null]]);
    assert.deepEqual([dropSpot([], [500, 500]).col, dropSpot([cols[0]], [1700, 500]).col, dropSpot([...cols, cols[1]], [1790, 500]).col], [0, 1, 2]);
});

test('바뀐 칸만 보냄', () => {
    assert.deepEqual(changed({ id: 'a', text: '가', no: '(1)', at: { x: 1 } }, { id: 'a', text: '나', no: '(1)', hl: true }), { text: '나', at: null, hl: true });
    assert.deepEqual(changed({ id: 'a' }, { id: 'a', text: '' }), {});
    assert.deepEqual(inside({ x: -5, y: 2000, w: 5000 }), { x: 0, y: 1040, w: 1920 });
});

test('여기부터 새 장: 누르는 차례로, 처음부터 보이는 것이면 자리로', () => {
    const ids = p => p.map(s => s.cols.map(c => c.map(x => x.id)));
    assert.deepEqual(ids(splitHere(S([T('a', 0), T('b', 1)], [T('c', 0), T('d', 2)]), 'b')), [[['a'], ['c']], [['b'], ['d']]]);
    assert.deepEqual(ids(splitHere(S([T('a', 0), T('b', 0)], [T('c', 0)]), 'b')), [[['a']], [['b'], ['c']]]);
    assert.deepEqual(splitHere(S([T('a', 0), T('b', 1)]), 'b').map(s => s.title), ['제목 (1/2)', '제목 (2/2)']);
    assert.equal(splitHere(S([T('a', 0)]), 'a'), null);
});

test('(가)·(나) 나란한 그림을 자리 둘로', () => {
    const f = { id: 'f', t: 'fig', page: 7, ref: '그림 1-3', step: 1 };
    assert.deepEqual(halveFig(S([T('a', 0)], [f, T('b', 2)]), 'f'), [{ op: 'set', slide: 's', id: 'f', value: { ref: '그림 1-3(가)', at: null } },
        { op: 'add', slide: 's', col: 1, before: 'b', value: { t: 'fig', ref: '그림 1-3(나)', step: 1, page: 7 } }]);
    assert.equal(halveFig(S([f]), 'f')[1].col, 1);
    assert.equal(halveFig(S([{ ...f, ref: '그림 1-3(가)' }]), 'f'), null);
});
