// 수강신청 학생 페이지 계산(pass/course/js/pick.js, 교육과정 C2-2) 시험 — 화면·인터넷 없이.
// 클라우드까지 이어진 시험은 tests/course-rules.test.mjs(에뮬레이터).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHash, hashWithoutCode, blocksFor, check, toggle, choiceData, lockReason, codeOk, normCode } from '../pass/course/js/pick.js';

const META = {
    status: 'open', closesAt: Date.now() + 3600_000,
    subjects: { 2: ['물리학', '화학', '생명과학', '지구과학', '경제', '정치와 법', '미술 창작'] },
    groups: [
        { id: 'g1', name: '과학 탐구', grade: '2', semester: '', courses: ['물리학', '화학', '생명과학', '지구과학'], count: 2 },
        { id: 'g2', name: '사회 탐구', grade: '2', semester: '1', courses: ['경제', '정치와 법'], count: 1 },
        { id: 'g3', name: '3학년 것', grade: '3', semester: '', courses: ['물리학'], count: 1 },
    ],
};
const SEAT = { grade: '2', classroom: 1, number: 1, sel: [], n: 0, keep: [], canChange: true, submittedAt: null };

test('주소 # 읽기: 모양이 맞는 값만, 코드는 대문자로, 코드 뺀 주소', () => {
    const h = parseHash('#p=td-eval-90696&k=AIzaSyFAKEFAKEFAKE_12&e=abcdefghij0123456789&c=ab2c-3dEF');
    assert.deepEqual(h, { p: 'td-eval-90696', k: 'AIzaSyFAKEFAKEFAKE_12', e: 'abcdefghij0123456789', c: 'AB2C3DEF' });
    assert.equal(hashWithoutCode(h), '#p=td-eval-90696&k=AIzaSyFAKEFAKEFAKE_12&e=abcdefghij0123456789');
    assert.deepEqual(parseHash('#p=Evil.com/x&k=a&e=short&c='), { p: '', k: '', e: '', c: '' });
    assert.deepEqual(parseHash(''), { p: '', k: '', e: '', c: '' });
    assert.equal(codeOk('AB2C3DEF'), true);
    assert.equal(codeOk('AB2C3DE0'), false);   // 0 은 코드 글자에 없음
    assert.equal(normCode(' ab 12 '), 'AB12');
});

test('묶음: 학년 그룹 + 그 밖의 과목(개수 자유), 다른 학년 그룹은 안 보임', () => {
    const b = blocksFor(META, '2');
    assert.deepEqual(b.map((x) => [x.name, x.need, x.sem]), [['과학 탐구', 2, ''], ['사회 탐구', 1, '1학기'], ['그 밖의 과목', null, '']]);
    assert.deepEqual(b[2].courses, ['미술 창작']);
});

test('검사: 그룹마다 정확히 N과목이어야 낼 수 있음(데스크 check_groups 와 같은 약속)', () => {
    assert.equal(check(META, '2', ['물리학', '화학', '경제']).ok, true);
    assert.equal(check(META, '2', ['물리학', '화학', '경제', '미술 창작']).ok, true);
    assert.equal(check(META, '2', ['물리학', '경제']).ok, false);
    assert.equal(check(META, '2', ['물리학', '화학']).ok, false);
});

test('누르기: 그룹이 차면 더 못 고르고, 남길 과목은 못 뺌', () => {
    let r = toggle(META, SEAT, ['물리학', '화학'], '지구과학');
    assert.deepEqual(r.sel, ['물리학', '화학']);
    assert.match(r.msg, /2과목만/);
    r = toggle(META, SEAT, ['물리학', '화학'], '화학');
    assert.deepEqual(r.sel, ['물리학']);
    r = toggle(META, SEAT, ['물리학'], '미술 창작');
    assert.deepEqual(r.sel, ['물리학', '미술 창작']);
    r = toggle(META, { ...SEAT, keep: ['물리학'] }, ['물리학'], '물리학');
    assert.deepEqual(r.sel, ['물리학']);
    assert.match(r.msg, /뺄 수 없어요/);
    assert.match(toggle(META, SEAT, [], '없는과목').msg, /고를 수 없는/);
});

test('내는 모양: prev = 옛 sel, n + 1, 처음만 submittedAt', () => {
    const S = { s: 1 };
    assert.deepEqual(choiceData({ sel: [], n: 0, submittedAt: null }, ['물리학'], S), { sel: ['물리학'], prev: [], n: 1, by: 'student', updatedAt: S, submittedAt: S });
    assert.deepEqual(choiceData({ sel: ['물리학'], n: 1, submittedAt: 5 }, ['화학'], S), { sel: ['화학'], prev: ['물리학'], n: 2, by: 'student', updatedAt: S });
});

test('잠김 까닭: 준비 중·마감·마감 시각·다시 고를 것 없음', () => {
    assert.equal(lockReason(META, SEAT), '');
    assert.match(lockReason({ ...META, status: 'draft' }, SEAT), /열리지 않았/);
    assert.match(lockReason({ ...META, status: 'closed' }, SEAT), /마감/);
    assert.match(lockReason({ ...META, closesAt: 1 }, SEAT), /지났/);
    assert.match(lockReason(META, { ...SEAT, canChange: false }), /다시 고를 과목이 없/);
});
