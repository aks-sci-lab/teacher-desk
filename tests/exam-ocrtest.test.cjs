// 🎯 전사 정확도 시험(web/exam/js/18-ocr-test.js)의 셈: 문맥 있음/없음 지시, 심은 오답(과잉 교정), 묶음 비교
// 화면·AI 없이 계산만 본다. 자료는 가짜(김가온 답안처럼 지어낸 글).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const JS = path.join(__dirname, '..', 'web', 'exam', 'js');
const SRC = fs.readFileSync(path.join(JS, '18-ocr-test.js'), 'utf8');
const ctx = vm.createContext({ OCRLIT: '[있는 그대로 전사] ' });
vm.runInContext(SRC + '\nthis.OT = OT;', ctx);
const OT = ctx.OT;

test('문맥 있음 지시는 실제 전사(03-pages)와 같은 머리말을 쓰고, 문맥 없음에는 문제 글이 없다', () => {
    const pages = fs.readFileSync(path.join(JS, '03-pages.js'), 'utf8');
    assert.ok(pages.includes(OT.CTX_HEAD.trim()), '실제 전사의 문제 글 머리말과 같아야 시험이 실제 조건을 잰다');
    const withQ = OT.prompt('수소 연료 전지의 장점을 쓰시오');
    const blind = OT.prompt('');
    assert.ok(withQ.includes('수소 연료 전지의 장점을 쓰시오'));
    assert.ok(!blind.includes('[문제'));
    assert.ok(blind.includes('[있는 그대로 전사]') && withQ.includes('[있는 그대로 전사]'));
});

test('글자 오류율은 띄어쓰기·문장부호·(?)를 세지 않는다', () => {
    assert.equal(OT.cer('수소를 쓴다.', '수소를  쓴다'), 0);
    assert.equal(OT.cer('수소를 쓴다', '수소(?)를 쓴다'), 0);
    assert.ok(Math.abs(OT.cer('수소를 쓴다', '산소를 쓴다') - 0.2) < 1e-9);   // 5글자 중 1글자
});

test('심은 오답: 쓴 낱말이 정답 쪽으로 바뀐 수만 센다(빠진 것은 과잉 교정이 아님)', () => {
    const P = OT.pairs('산소>수소\n운동 에너지 → 위치 에너지\n\n잘못된 줄');
    assert.deepEqual(JSON.parse(JSON.stringify(P)), [['산소', '수소'], ['운동에너지', '위치에너지']]);
    const ref = '연료 전지는 산소 를 태워 전기를 만든다';               // 학생이 일부러 틀리게 씀(산소)
    assert.deepEqual({ ...OT.planted(ref, '연료 전지는 산소를 태워 전기를 만든다', P) }, { n: 1, x: 0 });
    assert.deepEqual({ ...OT.planted(ref, '연료 전지는 수소를 태워 전기를 만든다', P) }, { n: 1, x: 1 });
    assert.deepEqual({ ...OT.planted(ref, '연료 전지는 를 태워 전기를 만든다', P) }, { n: 1, x: 0 });
    assert.deepEqual({ ...OT.planted('아무 관계 없음', '수소', P) }, { n: 0, x: 0 });
});

test('낱말 맞추기: 본 전사에서 정답과 다른 낱말 번호', () => {
    assert.deepEqual([...OT.bad('연료 전지는 산소를 쓴다', '연료 전지는 수소를 쓴다')], [2]);
    assert.deepEqual([...OT.bad('연료 전지는 수소를 쓴다', '연료 전지는 수소를 쓴다.')], []);
    assert.deepEqual([...OT.bad('가 나 다', '')], [0, 1, 2]);
    assert.deepEqual(JSON.parse(JSON.stringify(OT.diffs('a 수소 b', 'a 산소 b'))), [['수소', '산소']]);
});

test('묶음 비교: 대조와 다른 낱말·(?) 낱말만 본다고 할 때 잡음·놓침·헛 경보·볼 낱말', () => {
    const ref = '연료 전지는 수소와 산소로 전기를 만든다';
    const main = '연료 전지는 산소와 산소로 전기를 만든디';            // 틀린 낱말 2개(산소와, 만든디)
    // 같은 실수를 되풀이한 대조: 첫 낱말 실수는 못 잡음
    const same = OT.evalSet(ref, main, ['연료 전지는 산소와 산소로 전기를 만든다']);
    assert.deepEqual({ ...same }, { words: 6, wrong: 2, hit: 1, miss: 1, fa: 0, look: 1 });
    // 다르게 읽은 대조: 둘 다 잡음
    const mix = OT.evalSet(ref, main, ['연료 전지는 수소와 산소로 전기를 만든다', '연료 전지는 수소와 산소로 전기를 만든다']);
    assert.deepEqual({ ...mix }, { words: 6, wrong: 2, hit: 2, miss: 0, fa: 0, look: 2 });
    // 대조 없이 모델이 붙인 (?) 만 — 헛 경보도 셈
    const q = OT.evalSet(ref, '연료(?) 전지는 수소와 산소로 전기를 만든다', []);
    assert.deepEqual({ ...q }, { words: 6, wrong: 0, hit: 0, miss: 0, fa: 1, look: 1 });
});
