// 12-11 화면 안정: 알림 길(bus.js) — 그만 듣기, 자료 바뀜 모으기, 숨은 창은 보일 때 한 번
import test from 'node:test';
import assert from 'node:assert/strict';

const docListeners = {};
globalThis.document = { hidden: false, addEventListener: (t, fn) => { docListeners[t] = fn; } };
const { emit, on } = await import('../web/js/bus.js');
const wait = ms => new Promise(r => setTimeout(r, ms));

test('on() 은 그만 듣기 함수를 돌려줌, 다른 알림은 바로 감', () => {
    const got = [];
    const off = on('tab', id => got.push(id));
    emit('tab', 'a');
    off();
    emit('tab', 'b');
    assert.deepEqual(got, ['a']);
});

test('data-changed 를 잇달아 보내도 한 번만', async () => {
    let n = 0;
    const off = on('data-changed', () => { n += 1; });
    emit('data-changed'); emit('data-changed'); emit('data-changed');
    assert.equal(n, 0);
    await wait(400);
    assert.equal(n, 1);
    emit('data-changed');
    await wait(400);
    assert.equal(n, 2);
    off();
});

test('창이 숨어 있으면 보일 때 한 번', async () => {
    let n = 0;
    const off = on('data-changed', () => { n += 1; });
    document.hidden = true;
    emit('data-changed');
    await wait(400);
    emit('data-changed');
    await wait(400);
    assert.equal(n, 0);
    document.hidden = false;
    docListeners.visibilitychange();
    assert.equal(n, 1);
    docListeners.visibilitychange();
    assert.equal(n, 1);
    off();
});
