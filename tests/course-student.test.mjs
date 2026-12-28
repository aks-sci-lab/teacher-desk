// 수강신청 학생 페이지 계산(pass/course/js/pick.js, 교육과정 C2-2) 시험 — 화면·인터넷 없이.
// 클라우드까지 이어진 시험은 tests/course-rules.test.mjs(에뮬레이터).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHash, hashWithoutCode, blocksFor, check, toggle, choiceData, lockReason, codeOk, normCode } from '../pass/course/js/pick.js';
import { openCourse } from '../pass/course/js/course.js';
import { decFields, enc, ts } from '../pass/eval/js/cloud/fs.js';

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
    const now = META.closesAt - 1000;
    assert.equal(lockReason(META, SEAT, now), '');
    assert.match(lockReason({ ...META, status: 'draft' }, SEAT, now), /열리지 않았/);
    assert.match(lockReason({ ...META, status: 'closed' }, SEAT, now), /마감/);
    // 고르기만 하고 안 낸 학생에게 '낸 과목'이라고 하지 않음(점검 139)
    assert.match(lockReason({ ...META, status: 'closed' }, { ...SEAT, submittedAt: null }, now), /한 번도 내지 않/);
    assert.match(lockReason({ ...META, status: 'closed' }, { ...SEAT, submittedAt: 5 }, now), /낸 과목은 아래/);
    assert.match(lockReason(META, SEAT, META.closesAt), /지났/);
    assert.match(lockReason(META, { ...SEAT, canChange: false }, now), /다시 고를 과목이 없/);
});

// 가짜 서버: 신청 하나·자리 하나. srv.now = 서버 시각, 마감이 지난 쓰기는 규칙처럼 막음(403)
const H = { p: 'demo-td-eval', k: 'AIzaSyFAKEFAKEFAKE_12', e: 'abcdefghij0123456789', c: '' };
function fakeCourse(srv) {
    const root = `projects/${H.p}/databases/(default)/documents`;
    const seat = { grade: '2', classroom: 1, number: 1, uid: '', sel: [], prev: [], n: 0, keep: [], canChange: true, submittedAt: null };
    const fields = (o) => enc(o).mapValue.fields;
    const metaDoc = () => ({ name: `${root}/courses/${H.e}`, fields: fields({ ...META, closesAt: ts(srv.closesAt), status: srv.status || 'open' }) });
    const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
    srv.commits = 0;
    return async (url, init) => {
        const at = new Date(srv.now).toISOString();
        if (url.includes('accounts:signUp')) return reply({ localId: 'u1', idToken: 't', refreshToken: 'r', expiresIn: '3600' });
        if (url.includes('/token?')) return reply({ user_id: 'u1', id_token: 't', refresh_token: 'r', expires_in: '3600' });
        if (url.endsWith(':batchGet')) return reply([{ found: metaDoc(), readTime: at }]);
        if (url.endsWith(':commit')) {
            if ((srv.status || 'open') !== 'open' || srv.now >= srv.closesAt) return reply({ error: { status: 'PERMISSION_DENIED' } }, 403);
            const w = JSON.parse(init.body).writes[0];
            Object.assign(seat, decFields(w.update.fields));
            for (const t of w.updateTransforms || []) seat[t.fieldPath] = srv.now;
            srv.commits += 1;
            return reply({ commitTime: at });
        }
        if (url.includes('/seats/')) return reply({ name: `${root}/courses/${H.e}/seats/AB2C3DEF`, fields: fields(seat) });
        if (url.endsWith(`/courses/${H.e}`)) return reply(metaDoc());
        throw new Error(`모르는 주소 ${url}`);
    };
}
const SERVER_NOW = Date.UTC(2026, 11, 24, 3);
const open = (srv, device) => openCourse(H, { fetch: fakeCourse(srv), storage: null, now: () => device.wall, mono: () => device.mono });

test('마감은 서버 시각으로: 기기 시계가 빠르거나 느려도 마감 전에는 내고, 지나면 못 냄', async () => {
    for (const skew of [2 * 3600_000, -2 * 3600_000, 0]) {
        const srv = { now: SERVER_NOW, closesAt: SERVER_NOW + 3600_000 };
        const device = { wall: SERVER_NOW + skew, mono: 5000 };
        const c = open(srv, device);
        const { meta, seat } = await c.enter('AB2C3DEF');
        assert.equal(lockReason(meta, seat, c.now()), '', `시계 ${skew}`);
        assert.deepEqual((await c.submit(['물리학', '화학', '경제'])).sel, ['물리학', '화학', '경제']);
        const n = srv.commits;
        // 화면을 열어 둔 채 마감이 지남
        srv.now += 3600_000; device.mono += 3600_000; device.wall += 3600_000;
        assert.match(lockReason(meta, seat, c.now()), /지났/);
        await assert.rejects(c.submit(['물리학', '화학', '정치와 법']), /마감 시각이 지났어요/);
        assert.equal(srv.commits, n);
    }
});

test('열어 둔 화면: 기기가 잠들어 시계가 멈췄거나 선생님이 마감을 바꿔도 낼 때 다시 봄', async () => {
    const srv = { now: SERVER_NOW, closesAt: SERVER_NOW + 60_000 };
    const device = { wall: SERVER_NOW, mono: 0 };
    const c = open(srv, device);
    await c.enter('AB2C3DEF');
    srv.now += 120_000;   // 서버는 2분 지났는데 기기의 흐른 시간은 그대로(잠듦)
    await assert.rejects(c.submit(['물리학', '화학', '경제']), /마감 시각이 지났어요/);
    srv.closesAt += 3600_000;   // 선생님이 마감을 늦춤 → 새로 들어오지 않아도 낼 수 있음
    assert.equal((await c.submit(['물리학', '화학', '경제'])).n, 1);
    srv.status = 'closed';
    await assert.rejects(c.submit(['물리학', '화학', '정치와 법']), /신청이 마감됐어요/);
});

// ---- 이수 점검: 교육과정 창(web/curriculum/course-checks.js)과 같은 답인지 ----
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { applicationState, issueText, semesterText, isCore, family } from '../pass/course/js/checks.js';
import { totals, twinOf } from '../pass/course/js/pick.js';

function curriculumChecks() {
    const ctx = { console, document: undefined, window: undefined };
    vm.createContext(ctx);
    vm.runInContext(readFileSync(new URL('../web/curriculum/course-checks.js', import.meta.url), 'utf8') +
        '\n;globalThis.__cc = { courseCheckApplicationState, courseCheckIssueText, courseCheckSemesterText };', ctx);
    return ctx.__cc;
}

const APP = {
    student: { grade: 1 },
    courses: [
        { subject: '물리학', credit: 4, semester: '1', area: '과학', family: '과학', requires: [{ name: '통합과학', options: [], prior: 'elective' }] },
        { subject: '역학과 에너지', credit: 4, semester: '1', area: '과학', family: '과학', requires: [{ name: '물리학', options: ['물리학'] }] },
        { subject: '화학', credit: 4, semester: '2', area: '과학', family: '과학', requires: [{ name: '물리학', options: ['물리학'] }] },
        { subject: '미적분Ⅰ', credit: 4, semester: '1', area: '수학', family: '수학', requires: [{ name: '대수', options: ['대수'], designatedSemester: '2' }] },
        { subject: '대수', credit: 4, semester: '', area: '수학', family: '수학' },
        { subject: '경제 (1학기)', groupSubject: '경제', credit: 3, semester: '1', area: '사회', family: '사회' },
        { subject: '경제 (2학기)', groupSubject: '경제', credit: 3, semester: '2', area: '사회', family: '사회' },
    ],
    groups: [
        { id: 'g1', name: '2-1 과학', grade: '2', semester: '1', courses: ['물리학', '역학과 에너지'], count: 1,
            checks: { v: 1, grade: '2', semesters: { 1: { label: '2-1', designated: 20, target: 31 }, 2: { label: '2-2', designated: 22, target: 31 } },
                families: [{ family: '과학', required: 10, base: 6, possible: 2 }, { family: '수학', required: 8, base: 4, possible: 0 }, { family: '사회', required: 8, base: 0, possible: 0 }],
                cumulative: { before: 58, after: 58, target: 174, creative: 18, total: 192 } } },
        { id: 'g2', name: '2-2 과학', grade: '2', semester: '2', courses: ['화학'], count: 1 },
        { id: 'g3', name: '사회', grade: '2', semester: '0', courses: ['경제 (1학기)', '경제 (2학기)'], count: 1 },
    ],
};

test('이수 점검: 학생 페이지 계산 = 교육과정 창 계산(같은 자료 여러 고르기)', () => {
    const cc = curriculumChecks();
    const picks = [[], ['물리학'], ['역학과 에너지'], ['물리학', '화학'], ['역학과 에너지', '화학', '미적분Ⅰ'], ['미적분Ⅰ', '대수', '경제 (2학기)'], ['물리학', '경제 (1학기)', '화학', '대수']];
    for (const sel of picks) {
        const mine = applicationState(APP, sel);
        const theirs = JSON.parse(JSON.stringify(cc.courseCheckApplicationState(APP, sel)));
        assert.deepEqual(JSON.parse(JSON.stringify(mine)), theirs, sel.join(','));
        for (const issue of mine.issues) assert.equal(issueText(issue, { student: true }), cc.courseCheckIssueText(issue, { student: true }));
        for (const row of mine.semesters) assert.equal(semesterText(row), cc.courseCheckSemesterText(row));
    }
    assert.equal(applicationState({ courses: [{ subject: 'a' }], groups: [] }, ['a']), null);   // 점검 정보 없으면 점검표 없음
});

test('국·영·수·교과(군)·합계·같은 과목 두 학기', () => {
    assert.equal(isCore({ subject: '대수' }), true);
    assert.equal(isCore({ subject: '물리학', area: '과학' }), false);
    assert.equal(isCore({ subject: '물리학', core: true }), true);
    assert.equal(family({ area: '기술·가정' }, '정보'), '기술·가정/정보/제2외국어/한문/교양');
    assert.equal(family({}, '한국사1'), '한국사');
    const meta = { courses: { 2: APP.courses } };
    assert.deepEqual(totals(meta, '2', ['물리학', '대수']), { count: 2, credits: 8, core: 4, corePercent: 50 });
    assert.equal(twinOf(['경제 (1학기)'], '경제 (2학기)'), '경제 (1학기)');
    assert.equal(twinOf(['경제 (1학기)'], '경제 (1학기)'), '');
    const meta2 = { ...META, groups: [], subjects: { 2: ['경제 (1학기)', '경제 (2학기)'] } };
    const r = toggle(meta2, SEAT, ['경제 (1학기)'], '경제 (2학기)');
    assert.match(r.msg, /한 학기만/);
    assert.equal(check(meta2, '2', ['경제 (1학기)', '경제 (2학기)']).ok, false);
});
