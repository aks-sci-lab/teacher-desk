// 교육과정 웹 수강신청 규칙(desk/evalcloud.rules 의 courses 부분, C2-1) 시험: 진짜 Firestore·로그인 에뮬레이터에서
// 학생 기기(익명 로그인 + 8글자 코드)가 자기 자리 하나만, 정해진 모양으로만 고칠 수 있는지 본다.
// 평가 규칙 시험(tests/eval-rules.test.mjs)과 같은 방식·같은 CI 단계(eval-rules)에서 함께 돈다.
// 직접 돌리려면: npx firebase-tools@13.35.1 emulators:exec --config tests/firebase.json --project demo-td-eval --only firestore,auth "node --test tests/course-rules.test.mjs"
// 학생 이름은 클라우드에 없으므로 이 시험에도 이름이 없다(학년·반·번호와 과목만).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createClient, makeWrite, SERVER, ts } from '../pass/eval/js/cloud/fs.js';
import { openCourse } from '../pass/course/js/course.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST;
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT || 'demo-td-eval';

if (!FS || !AUTH) {
    if (process.env.EVAL_RULES_REQUIRED) throw new Error('Firestore·로그인 에뮬레이터가 켜져 있지 않아요(EVAL_RULES_REQUIRED).');
    test('수강신청 규칙 시험(에뮬레이터 없음 — 건너뜀)', { skip: 'FIRESTORE_EMULATOR_HOST·FIREBASE_AUTH_EMULATOR_HOST 가 없어요' }, () => {});
} else {
    const config = {
        apiKey: 'fake', projectId: PROJECT,
        hosts: { auth: `http://${AUTH}/identitytoolkit.googleapis.com/v1`, token: `http://${AUTH}/securetoken.googleapis.com/v1`, fs: `http://${FS}/v1` },
    };
    const newStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
    const student = () => createClient(config, { storage: newStorage() });
    const CID = 'courseaaaa1111bbbb22';
    const cRel = `courses/${CID}`;
    const SUBJ = { 2: ['물리학', '화학', '생명과학', '지구과학', '경제'] };
    let teacher, TUID;

    async function teacherClient() {
        const email = `c${Date.now()}@test.local`;
        const r = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'pw-123456', returnSecureToken: true }),
        });
        const j = await r.json();
        const st = newStorage();
        st.setItem('td-eval:auth:v1', JSON.stringify({ uid: j.localId, refreshToken: j.refreshToken }));
        return { uid: j.localId, client: createClient(config, { storage: st }) };
    }
    async function loadRules(uid) {
        const text = readFileSync(new URL('../desk/evalcloud.rules', import.meta.url), 'utf8').replace('__TEACHER_UID__', uid);
        const r = await fetch(`http://${FS}/emulator/v1/projects/${PROJECT}:securityRules`, {
            method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: text }] } }),
        });
        assert.equal(r.status, 200, await r.text());
    }
    const W = (c, rel, data, o) => makeWrite(c.docName(rel), data, o);
    // desk/coursecloud.py seat_doc 과 같은 모양
    const seat = (classroom, number, extra = {}) => ({ grade: '2', classroom, number, uid: '', sel: [], prev: [], n: 0, by: '', keep: [], canChange: true, updatedAt: SERVER, submittedAt: null, ...extra });
    const denied = (p, msg) => assert.rejects(p, (e) => { assert.equal(e.kind, 'denied', `${msg}: ${e.kind} ${e.message}`); return true; }, msg);

    async function make(cid, over = {}, seats = {}) {
        await teacher.commit([
            W(teacher, `courses/${cid}`, { v: 1, title: '선택과목', year: '2027', round: 1, status: 'open', closesAt: ts(Date.now() + 3600_000), subjects: SUBJ, groups: [], ...over }),
            ...Object.entries(seats).map(([code, s]) => W(teacher, `courses/${cid}/seats/${code}`, s)),
        ]);
    }
    // 학생 페이지(C2-2)가 쓸 모양: 처음 들어갈 때 자리 차지, 고를 때 옛 sel·n 을 그대로 이어서
    const claim = (cl, cid, code) => cl.commit([W(cl, `courses/${cid}/seats/${code}`, { uid: cl.uid(), updatedAt: SERVER }, { merge: true })]);
    async function choose(cl, cid, code, sel, patch = {}) {
        const o = await cl.get(`courses/${cid}/seats/${code}`);
        const data = { sel, prev: o.sel, n: o.n + 1, by: 'student', updatedAt: SERVER, ...(o.submittedAt ? {} : { submittedAt: SERVER }), ...patch };
        return cl.commit([W(cl, `courses/${cid}/seats/${code}`, data, { merge: true })]);
    }

    test.before(async () => {
        const t = await teacherClient();
        teacher = t.client; TUID = t.uid;
        await loadRules(TUID);
        await make(CID, {}, { AAAAAAAA: seat(1, 1), BBBBBBBB: seat(1, 2), CCCCCCCC: seat(1, 3) });
    });

    test('학생: 신청 정보(과목·그룹)는 읽고, 코드로 자기 자리를 차지해 고르고 바꾼다', async () => {
        const cl = student();
        await cl.ensureAuth();
        const meta = await cl.get(cRel);
        assert.deepEqual(meta.subjects['2'], SUBJ[2]);
        await claim(cl, CID, 'AAAAAAAA');
        await choose(cl, CID, 'AAAAAAAA', ['물리학', '화학']);
        await choose(cl, CID, 'AAAAAAAA', ['물리학', '지구과학']);
        const s = await cl.get(`${cRel}/seats/AAAAAAAA`);
        assert.deepEqual([s.sel, s.prev, s.n, s.by], [['물리학', '지구과학'], ['물리학', '화학'], 2, 'student']);
        assert.ok(s.submittedAt > 0);
    });

    test('학생: 남의 자리·자리 목록은 못 보고, 이미 차지된 코드는 못 차지한다', async () => {
        const o = student();
        await o.ensureAuth();
        await denied(o.get(`${cRel}/seats/AAAAAAAA`), '남의 자리 읽기');
        await denied(o.list(`${cRel}/seats`), '자리 목록');
        await denied(o.list('courses'), '신청 목록');
        await denied(claim(o, CID, 'AAAAAAAA'), '이미 차지된 자리');
        await denied(o.commit([W(o, `${cRel}/seats/CCCCCCCC`, { sel: ['물리학'], prev: [], n: 1, by: 'student', updatedAt: SERVER, submittedAt: SERVER }, { merge: true })]), '차지 안 한 자리 고르기');
    });

    test('학생: 정해진 모양이 아니면 막힌다(과목 밖·겹침·n 건너뛰기·prev 거짓·교사 흉내·다른 칸)', async () => {
        const cl = student();
        await cl.ensureAuth();
        await claim(cl, CID, 'BBBBBBBB');
        const rel = `${cRel}/seats/BBBBBBBB`;
        const base = { prev: [], n: 1, by: 'student', updatedAt: SERVER, submittedAt: SERVER };
        const put = (data) => cl.commit([W(cl, rel, data, { merge: true })]);
        await denied(put({ ...base, sel: ['물리학', '없는과목'] }), '과목 밖');
        await denied(put({ ...base, sel: ['물리학', '물리학'] }), '겹침');
        await denied(put({ ...base, sel: ['물리학'], n: 5 }), 'n 건너뛰기');
        await denied(put({ ...base, sel: ['물리학'], prev: ['화학'] }), 'prev 거짓');
        await denied(put({ ...base, sel: ['물리학'], by: 'teacher' }), '교사 흉내');
        await denied(put({ ...base, sel: ['물리학'], grade: '3' }), '학년 바꾸기');
        await denied(put({ ...base, sel: ['물리학'], keep: ['물리학'] }), '잠금 칸 바꾸기');
        await denied(put({ ...base, sel: ['물리학'], updatedAt: ts(Date.now() - 600_000) }), '시각 속이기');
        await denied(put({ ...base, sel: Array.from({ length: 41 }, (_, i) => `과목${i}`) }), '너무 많음');
        await put({ ...base, sel: ['물리학'] });   // 맞는 모양은 됨
        await denied(cl.commit([W(cl, rel, { uid: 'someone-else', updatedAt: SERVER }, { merge: true })]), '자리 넘기기');
    });

    test('학생: 신청 정보 고치기·자리 만들기·지우기는 못 한다', async () => {
        const cl = student();
        await cl.ensureAuth();
        await denied(cl.commit([W(cl, cRel, { status: 'open', closesAt: ts(Date.now() + 9e9) }, { merge: true })]), '마감 늘리기');
        await denied(cl.commit([W(cl, `${cRel}/seats/ZZZZZZZZ`, seat(9, 9, { uid: cl.uid() }), { create: true })]), '자리 만들기');
        await denied(cl.commit([{ delete: cl.docName(`${cRel}/seats/CCCCCCCC`) }]), '자리 지우기');
    });

    test('다음 차수: 남길 과목(keep)은 못 빼고, 바꿀 수 없는 학생(canChange=false)은 못 바꾼다', async () => {
        const cid = 'courseaaaa1111bbbb33';
        await make(cid, { round: 2 }, {
            KKKKKKKK: seat(2, 1, { sel: ['물리학', '경제'], keep: ['물리학', '경제'] }),
            LLLLLLLL: seat(2, 2, { sel: ['화학', '경제'], keep: ['화학', '경제'], canChange: false }),
        });
        const a = student();
        await a.ensureAuth();
        await claim(a, cid, 'KKKKKKKK');
        await denied(choose(a, cid, 'KKKKKKKK', ['물리학', '생명과학']), '남길 과목 빼기');
        await choose(a, cid, 'KKKKKKKK', ['물리학', '경제', '생명과학']);
        const b = student();
        await b.ensureAuth();
        await claim(b, cid, 'LLLLLLLL');   // 들어가 볼 수는 있음(자기 결과 확인)
        await denied(choose(b, cid, 'LLLLLLLL', ['화학', '경제', '지구과학']), '바꿀 수 없는 학생');
    });

    test('마감: 닫힌 신청·마감 시각 지난 신청은 차지도 고르기도 못 한다', async () => {
        for (const [cid, over] of [['courseaaaa1111bbbb44', { status: 'closed' }], ['courseaaaa1111bbbb55', { closesAt: ts(Date.now() - 1000) }], ['courseaaaa1111bbbb66', { status: 'draft' }]]) {
            await make(cid, over, { MMMMMMMM: seat(3, 1) });
            const cl = student();
            await cl.ensureAuth();
            await denied(claim(cl, cid, 'MMMMMMMM'), `${cid} 차지`);
        }
        const cid = 'courseaaaa1111bbbb77';
        await make(cid, {}, { NNNNNNNN: seat(3, 2) });
        const cl = student();
        await cl.ensureAuth();
        await claim(cl, cid, 'NNNNNNNN');
        await teacher.commit([W(teacher, `courses/${cid}`, { status: 'closed' }, { merge: true })]);
        await denied(choose(cl, cid, 'NNNNNNNN', ['물리학']), '마감 뒤 고르기');
        assert.ok(await cl.get(`courses/${cid}/seats/NNNNNNNN`));   // 자기 결과는 계속 볼 수 있음
    });

    test('교사: 자리 목록·바뀐 자리만 찾기·풀기·대신 고르기·지우기', async () => {
        const seats = await teacher.list(`${cRel}/seats`);
        assert.equal(seats.length, 3);
        const t = await teacher.ensureAuth();
        const since = new Date(Date.now() - 3600_000).toISOString();
        const r = await fetch(`http://${FS}/v1/${teacher.docName(cRel)}:runQuery`, {
            method: 'POST', headers: { Authorization: `Bearer ${t.idToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'seats' }], where: { fieldFilter: { field: { fieldPath: 'updatedAt' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: since } } }, limit: 1000 } }),
        });
        assert.equal(r.status, 200, await r.clone().text());
        assert.equal((await r.json()).filter((x) => x.document).length, 3);
        await teacher.commit([W(teacher, `${cRel}/seats/AAAAAAAA`, { uid: '', updatedAt: SERVER }, { merge: true })]);
        const o = await teacher.get(`${cRel}/seats/AAAAAAAA`);
        await teacher.commit([W(teacher, `${cRel}/seats/AAAAAAAA`, { sel: ['경제'], prev: o.sel, n: o.n + 1, by: 'teacher', updatedAt: SERVER }, { merge: true })]);
        assert.equal((await teacher.get(`${cRel}/seats/AAAAAAAA`)).by, 'teacher');
        await teacher.commit([{ delete: teacher.docName(`${cRel}/seats/CCCCCCCC`) }]);
        assert.equal(await teacher.get(`${cRel}/seats/CCCCCCCC`), null);
    });

    test('규칙 판 확인: 합친 규칙의 판(맨 위 한 줄)과 옛 기능별 이름은 교사만 읽기가 허락된다(없음 = 새 규칙)', async () => {
        const rules = readFileSync(new URL('../desk/evalcloud.rules', import.meta.url), 'utf8');
        const mark = /^\/\/ 규칙 판: ([a-z0-9]+)\s*$/m.exec(rules)[1];
        for (const v of [mark, 'c2', 's1', 'r3']) assert.equal(await teacher.get(`_rules/${v}`), null, v);
        await denied(teacher.get('_rules/c1'), '다른 판');
        await denied(teacher.get('_rules/v999'), '아직 없는 판');
        const s = student();
        await s.ensureAuth();
        await denied(s.get(`_rules/${mark}`), '학생');
    });

    // 학생 페이지 코드(pass/course/js/course.js, C2-2)를 그대로 돌림
    const pageOf = (cid, storage = newStorage(), env = {}) => openCourse({ p: PROJECT, k: 'fake', e: cid }, { storage, hosts: config.hosts, ...env });

    test('학생 페이지: 코드로 들어가 고르고 내고, 같은 기기는 다시 이어지고, 다른 기기는 같은 말로 막힌다', async () => {
        const cid = 'courseaaaa1111bbbb88';
        await make(cid, { groups: [{ id: 'g1', name: '과학', grade: '2', semester: '', courses: ['물리학', '화학', '생명과학', '지구과학'], count: 2 }] }, { PPPPPPPP: seat(4, 1), QQQQQQQQ: seat(4, 2) });
        const st = newStorage();
        const pg = pageOf(cid, st);
        const { meta, seat: s0 } = await pg.enter('PPPPPPPP');
        assert.equal(meta.title, '선택과목');
        assert.equal(s0.uid, pg.client.uid());
        await assert.rejects(pg.submit(['물리학']), (e) => e.kind === 'groups');
        const s1 = await pg.submit(['물리학', '화학', '경제']);
        assert.deepEqual([s1.sel, s1.n, s1.by], [['물리학', '화학', '경제'], 1, 'student']);
        const s2 = await pg.submit(['물리학', '지구과학', '경제']);
        assert.deepEqual([s2.prev, s2.n], [['물리학', '화학', '경제'], 2]);
        assert.equal(pg.savedCode(), 'PPPPPPPP');
        const again = pageOf(cid, st);                     // 같은 기기(저장소 같음): 다시 들어가면 이어짐
        assert.deepEqual((await again.enter('PPPPPPPP')).seat.sel, ['물리학', '지구과학', '경제']);
        await assert.rejects(pageOf(cid).enter('PPPPPPPP'), (e) => e.kind === 'code' && /코드를 다시 확인/.test(e.message));
        await assert.rejects(pageOf(cid).enter('ZZZZZZZZ'), (e) => e.kind === 'code' && /코드를 다시 확인/.test(e.message));   // 없는 코드도 같은 말
        await assert.rejects(pageOf('courseaaaa1111bbbb99').enter('PPPPPPPP'), (e) => /코드를 다시 확인/.test(e.message));     // 없는 신청도 같은 말
        await assert.rejects(pageOf(cid).enter('PPP'), (e) => e.kind === 'short');
        again.leave();
        assert.equal(again.savedCode(), '');
        assert.equal(st.getItem('td-course:auth:v1:' + PROJECT), null);
        assert.equal(st.getItem('td-eval:auth:v1'), null);    // 평가 로그인 저장 이름과 섞이지 않음
        await teacher.commit([W(teacher, `courses/${cid}`, { status: 'closed' }, { merge: true })]);
        const q = pageOf(cid);
        await assert.rejects(q.enter('QQQQQQQQ'), (e) => e.kind === 'code');    // 마감 뒤 새로 들어가기 안 됨
    });

    test('학생 페이지: 기기 시계가 두 시간 틀려도 마감 전에는 내고, 마감이 지나면 까닭을 알려 준다', async () => {
        const cid = 'courseaaaa1111bbbbaa';
        await make(cid, {}, { RRRRRRRR: seat(5, 1), SSSSSSSS: seat(5, 2) });
        for (const [code, skew] of [['RRRRRRRR', 2 * 3600_000], ['SSSSSSSS', -2 * 3600_000]]) {
            const pg = pageOf(cid, newStorage(), { now: () => Date.now() + skew });
            await pg.enter(code);
            assert.ok(Math.abs(pg.now() - Date.now()) < 10_000, '서버 시각을 씀');
            assert.deepEqual((await pg.submit(['물리학'])).sel, ['물리학']);
            await teacher.commit([W(teacher, `courses/${cid}`, { closesAt: ts(Date.now() - 1000) }, { merge: true })]);
            await assert.rejects(pg.submit(['화학']), (e) => e.kind === 'locked' && /마감 시각이 지났어요/.test(e.message));
            await teacher.commit([W(teacher, `courses/${cid}`, { closesAt: ts(Date.now() + 3600_000) }, { merge: true })]);
        }
    });
}
