// 0.6.145 새 쪽지 알림: 지난번보다 새로 온 안 읽은 쪽지만 고름 (web/js/memo-new.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickFresh, unreadMarks } from '../web/js/memo-new.js';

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

test('책갈피: 안 읽은 받은 쪽지를 보낸 사람마다 하나로, 새것부터 · 이름 없으면 ?', () => {
    const list = [
        { id: 3, status: 'new', title: '회의', who: { name: ' 김가온 ' } },
        { id: 5, status: 'read', title: '읽음', who: { name: '이하늘' } },
        { id: 8, status: 'new', title: '동의서', who: { name: '이하늘' } },
        { id: 6, status: 'new', title: '급식', who: { name: '김가온' } },
        { id: 9, status: 'new', title: '보낸 사람 모름' },
    ];
    const r = unreadMarks(list);
    assert.deepEqual(r.map(x => [x.who, x.n, x.id]), [['?', 1, 9], ['이하늘', 1, 8], ['김가온', 2, 6]]);
    assert.equal(r[2].title, '급식');   // 그 사람의 가장 새 쪽지부터 엶
    assert.equal(r[1].m, list[2]);
    assert.deepEqual(r[2].ids, [6, 3]);   // 알림 한 장으로 묶기(12-08): 그 사람의 쪽지 번호 모두 (새것부터)
    assert.deepEqual(unreadMarks(null), []);
});
