// 0.6.171 AI 답 마크다운 → 평문, 한글 편집기 칸 지도 (가짜 문서)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mdPlain, looksMd } from '../web/js/aidock-md.js';
import { cellMap, cellMapText } from '../web/js/hwp/docput.js';

test('굵게·목록·제목 기호를 지운 평문', () => {
    const md = '**연수주제**\n과학실험 수업 솔루션\n\n## 주요 내용\n- 첫째 *항목*\n  - 안쪽\n1. 번호 `코드`\n---\n| 가 | 나 |\n|---|---|\n| 1 | 2 |';
    assert.equal(mdPlain(md), '연수주제\n과학실험 수업 솔루션\n\n주요 내용\n• 첫째 항목\n  • 안쪽\n1. 번호 코드\n가\t나\n1\t2');
});

test('원래 글머리 ∘ 와 곱하기 별표는 그대로', () => {
    assert.equal(mdPlain('∘ 실습 2*3 계산\n∘ 둘째'), '∘ 실습 2*3 계산\n∘ 둘째');
    assert.equal(looksMd('∘ 실습\n∘ 둘째'), false);
    assert.equal(looksMd('**굵게**'), true);
});

const slot = (key, row, col, text, extra = {}) => ({ key, kind: 'cell', table: 't1', row, col, colSpan: 1, text, ...extra });
const slots = [
    slot('a', 0, 0, '교과'), slot('b', 0, 1, '연수주제'), slot('c', 0, 2, '주요 연수내용'),
    slot('d', 1, 0, '화학(김가온)', { isLabel: true }), slot('e', 1, 1, 'AI 활용 실험', { label: '화학(김가온)' }), slot('f', 1, 2, '∘ 첫째\n∘ 둘째'),
    slot('g', 2, 0, '물리(이하늘)', { isLabel: true }), slot('h', 2, 1, '', { label: '물리(이하늘)' }), slot('i', 2, 2, ''),
    { key: 'p|0|3', kind: 'para', text: '' },
];

test('칸 지도: 줄 머리·열 머리·지금 글', () => {
    const map = cellMap(slots, s => s.label);
    const h = map.find(c => c.key === 'h');
    assert.equal(h.head, '물리(이하늘)');
    assert.equal(h.top, '연수주제');
    const i = map.find(c => c.key === 'i');
    assert.equal(i.top, '주요 연수내용');
    assert.ok(!map.some(c => c.key === 'p|0|3'), '본문 빈 줄은 뺌');
    const text = cellMapText(map);
    assert.match(text, /#\d+ \(줄: 물리\(이하늘\) · 열: 연수주제\) = \(빈칸\)/);
    assert.match(text, /= ∘ 첫째 ⏎ ∘ 둘째/);
});

test('이름 뒤 값이 빈 칸(학년 반:)도 빈칸으로 (12-10 점검 담임)', () => {
    const text = cellMapText([{ id: 3, key: 'x', text: '학년 반:', label: '' }, { id: 4, key: 'y', text: '일시: 12. 10.', label: '' }]);
    assert.match(text, /#3 = 학년 반: \(빈칸: 이름 뒤 값 없음\)/);
    assert.match(text, /#4 = 일시: 12\. 10\.$/);
});
