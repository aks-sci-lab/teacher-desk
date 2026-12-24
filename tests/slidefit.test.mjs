// AI 가 쓴 장이 넘칠 때 나누기 (web/js/slides/fit.js). 원고는 지어낸 것
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitSlide, sortOut, textOutside } from '../web/js/slides/fit.js';

const eq = (id, tex, step, more = {}) => ({ id, t: 'eq', tex, step, ...more });
const label = (id, step) => ({ id, t: 'label', text: id, step });
const slide = (cols, more = {}) => ({ id: 's', kind: 'derive', title: '넓이 구하기', eye: '', note: '메모', cols, ...more });
const even = (s, h) => Object.fromEntries(s.cols.flat().map(x => [x.id, h]));

test('식 하나의 줄들은 되도록 한 장에: 식 번호가 끝나는 곳에서 나눔', () => {
    const s = slide([[eq('a', 'U=1', 0, { of: '(1)' }), eq('b', '=2', 1, { of: '(1)', no: '(1)' }), eq('c', 'W=3', 2), eq('d', '=4', 3), eq('e', '=5', 4)]]);
    const [p, q] = splitSlide(s, even(s, 150), 680);
    assert.deepEqual([p.title, q.title, q.note], ['넓이 구하기 (1/2)', '넓이 구하기 (2/2)', '메모']);
    assert.deepEqual(p.cols[0].map(x => x.id), ['a', 'b']);
    assert.deepEqual(q.cols[0].map(x => [x.id, x.tex, !!x.again]), [['br', 'U =2', true], ['c', 'W=3', false], ['d', '=4', false], ['e', '=5', false]]);
    assert.ok(!('no' in q.cols[0][0]));
});

test('도중에 자를 수밖에 없으면 왼쪽 변을 다시 씀', () => {
    const s = slide([[eq('a', 'U=1', 0), eq('b', '=2', 1), eq('c', '=3', 2), eq('d', '=4', 3)]]);
    const [, q] = splitSlide(s, even(s, 200), 660);
    assert.deepEqual(q.cols[0].map(x => x.tex), ['U =2', 'U =3', '=4']);
    assert.equal(s.cols[0][2].tex, '=3');   // 원래 장은 그대로
});

test('그림이 있던 단은 뒤 장에도 그림을 둠', () => {
    const s = slide([[label('a', 0), label('b', 1), label('c', 2), label('d', 3)], [{ id: 'f', t: 'fig', page: 3, step: 0 }]], { kind: 'explain' });
    const [p, q] = splitSlide(s, { ...even(s, 200), f: 180 }, 680);
    assert.deepEqual([p, q].map(x => x.cols.map(c => c.map(i => i.id))), [[['a', 'b'], ['f']], [['c', 'd'], ['fr']]]);
});

test('나눠도 안 되는 장은 그대로 돌려주지 않음', () => {
    const one = slide([[label('a', 0), label('b', 0), label('c', 0)]]);
    assert.equal(splitSlide(one, even(one, 400), 680), null);
    const big = slide([[label('a', 0), label('b', 1)]]);
    assert.equal(splitSlide(big, { a: 900, b: 50 }, 680), null);
});

test('잰 결과 고르기: 나누기, 한 번만 다시 묻기, 재지 않은 장은 건드리지 않음', () => {
    const tall = slide([[label('a', 0), label('b', 1)]]), wide = { ...slide([[eq('w', 'a=b', 0)]]), id: 'w' };
    const slides = [tall, wide, { ...wide, id: 'w2' }, { ...wide, id: 'old' }, { ...wide, id: 'good' }];
    const fine = { over: { down: 0, right: 0 }, wide: [], bad: 0, say: [], sizes: {}, room: 680 };
    const far = { ...fine, wide: ['w'], say: ['식 1개가 단보다 넓어요'] };
    const got = sortOut(slides, [{ ...fine, over: { down: 90, right: 0 }, sizes: { a: 400, b: 400 } }, far, far, far, fine], { s: 0, w: 0, w2: 1, good: 0 });
    assert.deepEqual([Object.keys(got.swap), got.asks.map(a => a.slide), got.ok], [['s'], ['w'], ['w2', 'good']]);
    assert.ok(got.asks[0].say.some(t => t.includes('w')));
});

test('한쪽이 거의 비면 나누지 않고 먼저 다시 묻고, 그래도 넘치면 나눔', () => {
    const s = slide([[label('a', 0), label('b', 1)]], { kind: 'explain' });
    const c = { over: { down: 60, right: 0 }, wide: [], bad: 0, say: ['아래로 60px 넘쳐요'], sizes: { a: 55, b: 660 }, room: 680 };
    assert.deepEqual(sortOut([s], [c], { s: 0 }).asks.map(a => a.slide), ['s']);
    assert.deepEqual(Object.keys(sortOut([s], [c], { s: 1 }).swap), ['s']);
});

test('가린 자리에 조금이라도 걸친 글은 보내지 않음', () => {
    const line = (str, t, more = {}) => ({ str, l: 10, r: 90, t, b: t + 10, eol: true, ...more });
    const items = [line('앞 글', 0), line('숨긴 문제', 20), line('걸친 줄', 38), line('뒤 글', 60), line('옆 단', 20, { l: 150, r: 190 })];
    assert.equal(textOutside(items, 200, 100, [[0, 0.2, 0.5, 0.4]]), '앞 글\n\n뒤 글\n옆 단');
    assert.equal(textOutside(items, 200, 100, []), '앞 글\n숨긴 문제\n걸친 줄\n뒤 글\n옆 단');
});
