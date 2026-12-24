// 한글 편집기 자동 저장 간격: 저장이 계속 안 되면 1초마다 되풀이하지 않고 간격을 늘림 (2026-12-24)
import test from 'node:test';
import assert from 'node:assert/strict';
import { autoWait, retryAfter } from '../web/js/hwp/autowait.js';

test('평소: 손을 멈추고 10초, 계속 치면 1분에 한 번', () => {
    assert.equal(autoWait(1000, 1000), 10000);
    assert.equal(autoWait(56000, 1000), 5000);
    assert.equal(autoWait(200000, 1000), 1000);
});

test('저장이 안 되면 간격을 두 배씩, 5분까지', () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 20].map(retryAfter), [15000, 30000, 60000, 120000, 240000, 300000, 300000]);
    // 고친 지 오래돼도(1분 넘음) 정한 때까지 기다리고, 그 사이 글을 쳐서 다시 불러도 때가 밀리지 않음
    assert.equal(autoWait(200000, 1000, 230000), 30000);
    assert.equal(autoWait(210000, 1000, 230000), 20000);
    assert.equal(autoWait(240000, 1000, 230000), 1000);
});
