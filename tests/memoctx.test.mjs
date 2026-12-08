// 쪽지 내용으로 문서 채우기·만들기 (memoctx.js) — 가짜 쪽지만 씀
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoSource, sourceText, setTabSource, tabSource } from '../web/js/memoctx.js';

test('쪽지에서 보낸 분·제목·본문만 뽑고 끝의 (받는 사람: …) 줄은 뺀다', () => {
    const s = memoSource({ title: '과학실 운영 계획', who: { name: '김가온' }, body: '12월 12일까지 회신\n\n(받는 사람: 이하늘 외 3명)' });
    assert.equal(s.kind, '쪽지');
    assert.equal(s.from, '김가온');
    assert.equal(s.body, '12월 12일까지 회신');
    const t = sourceText(s);
    assert.match(t, /^\[쪽지 · 보낸 분 김가온\] 과학실 운영 계획\n12월 12일까지 회신$/);
});

test('긴 쪽지는 잘라 보내고 빈 자료는 빈 글', () => {
    const s = memoSource({ title: 't', body: '가'.repeat(5000) });
    assert.equal(s.body.length, 3000);
    assert.ok(sourceText(s).length <= 3400);
    assert.equal(sourceText(null), '');
    assert.equal(memoSource(null).title, '');
});

test('탭마다 자료를 기억', () => {
    setTabSource('t1', { kind: '쪽지', title: 'a', body: '' });
    assert.equal(tabSource('t1').title, 'a');
    assert.equal(tabSource('t2'), null);
});
