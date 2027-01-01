// 학생 AI 준비 확인 결과 글 (2026-12-29, web/js/views/evalwb-aihelp.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

installDom(() => ({}));
const { checkLines } = await import('../web/js/views/evalwb-aihelp.js');
const good = { why_not: '', connected: true, rules_ok: true, local_guard: false, sample: { answer: '힌트', rej: '', err: '', sec: 3 } };
const marks = r => checkLines(r).map(x => x.ok);

test('모두 되면 ✓ 셋', () => assert.deepEqual(marks(good), [true, true, true]));
test('API 방식이 아니면 질문을 보내지 않았다고 숨기지 않고 까닭을 보여 줌', () => {
    const r = checkLines({ ...good, why_not: 'CLI 방식이에요.', sample: null });
    assert.deepEqual(r.map(x => x.ok), [false, true]);
    assert.match(r[0].text, /CLI/);
});
test('옛 규칙·확인 못 함·연결 끊김·로컬 가리기·답 실패를 가름', () => {
    assert.deepEqual(marks({ ...good, rules_ok: false }), [true, false, true]);
    assert.deepEqual(marks({ ...good, rules_ok: null, local_guard: true }), [true, null, null, true]);
    assert.deepEqual(marks({ ...good, connected: false, sample: { answer: '', err: '시간 초과', sec: 80 } }), [true, false, false]);
});
