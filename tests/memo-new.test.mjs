// 0.6.138 새 쪽지 알림: 지난번보다 새로 온 안 읽은 쪽지만 고름 (web/js/memo-new.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickFresh } from '../web/js/memo-new.js';

const memos = [
    { id: 12, status: 'new', title: '회의 장소 바뀜' },
    { id: 11, status: 'read', title: '이미 읽음' },
    { id: 10, status: 'new', title: '동의서 회수' },
    { id: 7, status: 'done', title: '끝낸 쪽지' },
];

test('처음 켤 때는 기준(가장 큰 번호)과 안 읽은 수만 — 알림 없음', () => {
    const r = pickFresh(memos, null);
    assert.deepEqual(r.fresh, []);
    assert.equal(r.unread, 2);
    assert.equal(r.max, 12);
});

test('지난번 기준보다 큰 번호의 안 읽은 쪽지만, 새것부터', () => {
    const r = pickFresh(memos, 9);
    assert.deepEqual(r.fresh.map(m => m.id), [12, 10]);
    assert.equal(r.max, 12);
    assert.deepEqual(pickFresh(memos, 12).fresh, []);   // 그사이 새 쪽지 없음
});

test('이미 읽은 새 쪽지는 알리지 않음 · 목록이 비어도 기준은 그대로', () => {
    assert.deepEqual(pickFresh([{ id: 20, status: 'read' }], 12).fresh, []);
    const r = pickFresh([], 12);
    assert.equal(r.max, 12);
    assert.equal(r.unread, 0);
    assert.equal(pickFresh(undefined, null).max, 0);
});
