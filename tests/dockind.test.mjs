// 쪽지·공문에서 만들 문서 종류 짐작 (web/js/dockind.js) — 가짜 글
import test from 'node:test';
import assert from 'node:assert/strict';
import { guessKind, KINDS } from '../web/js/dockind.js';

test('낼 문서가 하나로 분명하면 바로', () => {
    assert.deepEqual(guessKind('동아리 운영 안내', '동아리 운영 계획서를 12월 24일까지 제출해 주세요.'), { kind: '운영 계획서', sure: true });
    assert.deepEqual(guessKind('과학의 날', '행사 결과를 보고서로 작성하여 회신 바랍니다.'), { kind: '결과 보고서', sure: true });
});

test('헷갈리면 고르게 하고 짐작을 앞에', () => {
    assert.equal(guessKind('자료 요청', '계획서와 결과 보고서를 제출해 주세요.').sure, false);
    assert.deepEqual(guessKind('비커 몇 개 있나요?', '알려 주시면 고맙겠습니다'), { kind: '회신 문서', sure: false });
    assert.deepEqual(guessKind('교과 협의회 회의록 양식', '참고하십시오'), { kind: '회의록', sure: false });
    for (const [t, b] of [['a', '계획서 제출'], ['', '']]) assert.ok(KINDS.includes(guessKind(t, b).kind));
});
