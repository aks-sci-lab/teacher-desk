import test from 'node:test';
import assert from 'node:assert/strict';
import { dueText } from '../web/js/memodue.js';

const ev = (date, text, kind = 'deadline', more = {}) => ({ date, text, kind, done: 0, ...more });
test('제출·회신 날짜를 기한으로, 헷갈리면 안 붙임 (2차 점검 D5)', () => {
    assert.equal(dueText({ events: [ev('2026-12-23', '의견은 12. 23.까지 모아 주세요'), ev('2026-12-28', '제출: 12. 28.(월)', 'event')] }), ' (기한: 2026-12-28)');
    assert.equal(dueText({ events: [ev('2026-12-23', '신청 마감'), ev('2026-12-28', '등록 마감')] }), '');
    assert.equal(dueText({ events: [ev('2026-12-23', '신청 마감'), ev('2026-12-24', '협의회', 'event')] }), ' (기한: 2026-12-23)');
    assert.equal(dueText({ events: [ev('2026-12-21', '제출 기간', 'deadline', { end_date: '2026-12-28' })] }), ' (기한: 2026-12-28)');
    assert.equal(dueText({ events: [ev('2026-12-23', '제출', 'deadline', { done: 1 })] }), '');
});
test('AI 요약의 마감이 먼저', () => {
    assert.equal(dueText({ ai: { text: '마감 기한: 12. 28.(월)\n' }, events: [ev('2026-12-23', '제출')] }), ' (기한: 12. 28.(월))');
    assert.equal(dueText({ ai: { text: '마감 기한: 없음' }, events: [] }), '');
});
