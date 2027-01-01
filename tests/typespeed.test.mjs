// 한글 글자 입력 빠르기(web/js/hwp/typespeed.js): 100번마다 느린 쪽 값 하나만, 친 글은 안 봄
import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUND, slowSide, TypeSpeed } from '../web/js/hwp/typespeed.js';

const make = (ms, hidden = false) => {
    const logs = [];
    const s = new TypeSpeed((...a) => logs.push(a), { raf: f => f(), now: () => 1000 + ms, hidden: () => hidden });
    return { s, logs };
};

test('빠르면 done, 늦으면 fail 을 100번에 한 줄', () => {
    for (const [ms, kind] of [[40, 'done'], [350, 'fail']]) {
        const { s, logs } = make(ms);
        for (let i = 0; i < ROUND - 1; i++) s.tick({ timeStamp: 1000, data: '가' });
        assert.equal(logs.length, 0);
        s.tick({ timeStamp: 1000, data: '가' });
        assert.deepEqual(logs, [[kind, '한글 글자 입력', { ms }]]);
    }
});

test('한두 번 늦은 것은 넘어가고, 가려진 창은 안 잼', () => {
    assert.equal(slowSide([...Array(97).fill(30), 900, 900, 900]), 30);
    const { s, logs } = make(40, true);
    for (let i = 0; i < ROUND * 2; i++) s.tick({ timeStamp: 1000 });
    assert.equal(logs.length, 0);
});
