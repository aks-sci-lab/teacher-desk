// 학생 입장 화면(pass/eval/js/gate.js): 평가 정보를 못 읽으면 인증코드 칸이 아니라 기다렸다 다시 읽음(2026-12-29).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readUntil, waitMs, waitText } from '../pass/eval/js/gate.js';

const fail = (kind) => Object.assign(new Error('x'), { kind });

test('사용량이 차거나 끊겨도 읽힐 때까지 기다렸다 그 평가 정보를 돌려준다', async () => {
    const answers = [fail('quota'), fail('offline'), fail('bad'), { open: true }], said = [], waits = [];
    const info = await readUntil(async () => { const a = answers.shift(); if (a instanceof Error) throw a; return a; },
        { onWait: (t) => said.push(t), pause: async (ms) => waits.push(ms) });
    assert.deepEqual(info, { open: true });
    assert.deepEqual(waits, [30000, 5000, 10000]);
    assert.match(said[0], /사용량이 가득/);
    assert.match(said[1], /연결이 안 돼요/);
    assert.ok(said.every((t) => !t.includes('인증코드')));
});

test('없는 평가(null)는 기다리지 않고 바로 돌려준다', async () => {
    assert.equal(await readUntil(async () => null, { onWait: () => assert.fail(), pause: () => assert.fail() }), null);
});

test('기다리다 그만두면(인증코드로 들어가기) 더 읽지 않는다', async () => {
    let n = 0, stop = false;
    const r = await readUntil(async () => { n++; throw fail('offline'); }, { onWait() {}, pause: async () => { stop = true; }, stopped: () => stop });
    assert.deepEqual([r, n], [undefined, 1]);
});

test('기다리는 시간은 늘어나다 멈춘다', () => {
    assert.deepEqual([1, 2, 5, 9].map((n) => waitMs('offline', n)), [3000, 5000, 30000, 30000]);
    assert.deepEqual([1, 2, 9].map((n) => waitMs('quota', n)), [30000, 60000, 60000]);
    assert.notEqual(waitText('quota'), waitText('offline'));
});
