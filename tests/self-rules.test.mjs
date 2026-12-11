// 학기 자기 평가서(pass/self) 규칙 시험: 진짜 Firestore·로그인 에뮬레이터에서
// 학생(로그인 없음)은 열린 서식에 정해진 모양으로만 자기 문서를 쓰고, 목록·남의 글 읽기·반 번호 바꾸기는 못 하는지 본다.
// 직접 돌리려면: npx firebase-tools@13.35.1 emulators:exec --config tests/firebase.json --project demo-td-eval --only firestore,auth "node --test tests/self-rules.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createClient, makeWrite, SERVER } from '../pass/eval/js/cloud/fs.js';
import { rulesMark } from '../pass/self/js/cloud.js';
import { studentId } from '../pass/self/js/core.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST;
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT || 'demo-td-eval';

if (!FS || !AUTH) {
    if (process.env.EVAL_RULES_REQUIRED) throw new Error('Firestore·로그인 에뮬레이터가 켜져 있지 않아요(EVAL_RULES_REQUIRED).');
    test('자기 평가서 규칙 시험(에뮬레이터 없음 — 건너뜀)', { skip: 'FIRESTORE_EMULATOR_HOST 가 없어요' }, () => {});
} else {
    const config = { apiKey: 'fake', projectId: PROJECT, hosts: { auth: `http://${AUTH}/identitytoolkit.googleapis.com/v1`, token: `http://${AUTH}/securetoken.googleapis.com/v1`, fs: `http://${FS}/v1` } };
    const root = `projects/${PROJECT}/databases/(default)/documents`;
    const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
    const FID = 'selfformAAAA1111bbbb';
    let teacher;

    // 로그인 없는 학생 요청
    async function anon(method, rel, body) {
        const r = await fetch(`http://${FS}/v1/${root}${rel}?key=fake`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
        return r.status;
    }
    const write = (sid, data, first) => {
        const w = makeWrite(`${root}/selfs/${FID}/subs/${sid}`, { ...data, at: SERVER }, first ? { create: true } : {});
        if (!first) w.currentDocument = { exists: true };
        return anon('POST', ':commit', { writes: [w] });
    };
    const base = (x = {}) => ({ cls: '1-3', no: 5, ar1: '', ar2: '', a: {}, tm: {}, st: 0, pc: 0, fin: false, ...x });
    const SID = 'studentKEY1234567890abcd';

    test.before(async () => {
        const email = `s${Date.now()}@test.local`;
        const j = await (await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'pw-123456', returnSecureToken: true }) })).json();
        const st = mem();
        st.setItem('td-eval:auth:v1', JSON.stringify({ uid: j.localId, refreshToken: j.refreshToken }));
        teacher = createClient(config, { storage: st });
        const text = readFileSync(new URL('../desk/evalcloud.rules', import.meta.url), 'utf8').replace('__TEACHER_UID__', j.localId);
        const r = await fetch(`http://${FS}/emulator/v1/projects/${PROJECT}:securityRules`, { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: text }] } }) });
        assert.equal(r.status, 200, await r.text());
        await teacher.commit([makeWrite(teacher.docName(`selfs/${FID}`), { title: '자기 평가서', classes: ['1-3', '1-4'], status: 'open', createdAt: SERVER }, { create: true })]);
    });

    test('선생님: 합친 규칙의 판(페이지가 rules.txt 에서 읽는 이름)과 옛 이름 s1 은 없음(막히지 않음)', async () => {
        const mark = rulesMark(readFileSync(new URL('../desk/evalcloud.rules', import.meta.url), 'utf8'));
        assert.match(mark, /^v\d+$/);
        assert.equal(await teacher.get(`_rules/${mark}`), null);
        assert.equal(await teacher.get('_rules/s1'), null);
    });

    test('학생: 서식 읽기는 되고 목록은 안 됨', async () => {
        assert.equal(await anon('GET', `/selfs/${FID}`), 200);
        assert.equal(await anon('GET', '/selfs'), 403);
        assert.equal(await anon('GET', `/selfs/${FID}/subs`), 403);
    });

    test('학생은 새 자리를 못 만듦, 선생님이 개인 QR 자리를 만듦', async () => {
        assert.equal(await write(SID, base(), true), 403);
        await teacher.commit([makeWrite(teacher.docName(`selfs/${FID}/subs/${SID}`), { ...base(), at: SERVER }, { create: true })]);
        assert.equal(await write('otherKEY1234567890abcdef', base(), true), 403);
    });

    test('학생: 시작·영역 고르기·칸 저장·소감까지', async () => {
        assert.equal(await write(SID, base({ ar1: '물리', st: 1 })), 200);
        assert.equal(await write(SID, base({ ar1: '물리', st: 2, a: { a12: '에너지 보존' }, tm: { a12: 30 } })), 200);
        assert.equal(await write(SID, base({ ar1: '물리', ar2: '생명', st: 11, fin: true, a: { a12: '에너지 보존', a22: '세포', a0: '재밌었다' }, tm: { a12: 30 } })), 200);
        assert.equal(await anon('GET', `/selfs/${FID}/subs/${SID}`), 200);
        const list = await teacher.list(`selfs/${FID}/subs`);
        assert.equal(list.length, 1);
        assert.equal(list[0].a.a0, '재밌었다');
    });

    test('학생: 반·번호·정한 영역은 못 바꿈, 막힌 수는 못 줄임', async () => {
        const done = base({ ar1: '물리', ar2: '생명', st: 11, fin: true, a: { a0: '재밌었다' } });
        assert.equal(await write(SID, { ...done, no: 6 }), 403);
        assert.equal(await write(SID, { ...done, cls: '1-4' }), 403);
        assert.equal(await write(SID, { ...done, ar1: '화학' }), 403);
        assert.equal(await write(SID, { ...done, pc: 3 }), 200);
        assert.equal(await write(SID, { ...done, pc: 1 }), 403);
    });

    test('학생: 모양이 다르면 막힘(같은 영역 둘·모르는 칸·긴 글·이름 칸·없는 자리)', async () => {
        const ok = base({ ar1: '물리', ar2: '생명', st: 11, fin: true, pc: 3 });
        assert.equal(await write(SID, { ...ok, ar2: '물리' }), 403);
        assert.equal(await write(SID, { ...ok, a: { a11: '없는 칸' } }), 403);
        assert.equal(await write(SID, { ...ok, a: { a12: 'x'.repeat(3001) } }), 403);
        assert.equal(await write(SID, { ...ok, name: '김가온' }), 403);
        assert.equal(await write('otherKEY1234567890abcdef', ok), 403);
    });

    test('공통 QR: common 이 켜져야 학생이 학번·이름 문서를 만듦, 이름은 못 바꿈', async () => {
        const HID = 'a1b2c3d4e5f6a1b2c3d4e5f6';
        const first = base({ cls: '1-4', no: 7, name: '김가온', v: 2 });
        assert.equal(await write(HID, first, true), 403);   // common 꺼짐
        await teacher.commit([makeWrite(teacher.docName(`selfs/${FID}`), { common: true }, { merge: true })]);
        assert.equal(await write(HID, { ...first, name: '' }, true), 403);
        assert.equal(await write(HID, { ...first, st: 5 }, true), 403);
        assert.equal(await write(HID, { ...first, v: 1 }, true), 403);     // 옛 방식(비밀 낱말 없음)으로는 새로 못 만듦
        const { v, ...noV } = first;
        assert.equal(await write(HID, noV, true), 403);
        assert.equal(await write('NOTHEXKEY1234567890abcd', first, true), 403);
        assert.equal(await write(HID, first, true), 200);
        assert.equal(await write(HID, { ...first, ar1: '물리', st: 1 }), 200);
        assert.equal(await write(HID, { ...first, ar1: '물리', st: 1, name: '이하늘' }), 403);
        assert.equal(await write(HID, { ...first, name: 'x'.repeat(21) }), 403);
        assert.equal(await write(HID, { ...first, ar1: '물리', st: 1, v: 3 }), 403);   // 표시(v)는 못 바꿈
    });

    test('공통 QR 보안(12-11 점검): 친구 학번·이름만으로는 남의 글을 읽거나 덮어쓰거나 미리 만들 수 없음', async () => {
        // 피해 학생: 비밀 낱말로 문서를 만들고 씀
        const mine = await studentId(FID, '10408', '이하늘', '푸른바다77');
        const doc = base({ cls: '1-4', no: 8, name: '이하늘', v: 2 });
        assert.equal(await write(mine, doc, true), 200);
        assert.equal(await write(mine, { ...doc, ar1: '화학', st: 2, a: { a12: '내 글' } }), 200);
        // 친구: 학번·이름은 알지만 낱말은 모름 → 다른 문서 이름이 나옴(읽기 404, 덮어쓰기 막힘)
        const guess = await studentId(FID, '10408', '이하늘', '모르는낱말1');
        assert.notEqual(guess, mine);
        assert.equal(await anon('GET', `/selfs/${FID}/subs/${guess}`), 404);
        assert.equal(await write(guess, { ...doc, ar1: '물리', st: 2 }), 403);
        // 친구가 그 이름으로 먼저 만들어도 피해 학생 문서는 그대로 쓸 수 있음
        assert.equal(await write(guess, doc, true), 200);
        assert.equal(await write(mine, { ...doc, ar1: '화학', st: 3, a: { a12: '내 글 더' } }), 200);
        assert.equal(await anon('GET', `/selfs/${FID}/subs/${mine}`), 200);
    });

    test('공통 QR 옛 문서(학번·이름만 섞은 이름, v 없음)는 학생이 읽지도 고치지도 못하고 선생님만 봄', async () => {
        const OLD = 'f0e1d2c3b4a5f0e1d2c3b4a5';
        const old = base({ cls: '1-4', no: 9, name: '김가온', ar1: '물리', st: 2, a: { a12: '옛 글' } });
        await teacher.commit([makeWrite(teacher.docName(`selfs/${FID}/subs/${OLD}`), { ...old, at: SERVER }, { create: true })]);
        assert.equal(await anon('GET', `/selfs/${FID}/subs/${OLD}`), 403);
        assert.equal(await write(OLD, { ...old, st: 3 }), 403);
        assert.equal(await write(OLD, { ...old, st: 3, v: 2 }), 403);
        assert.ok((await teacher.list(`selfs/${FID}/subs`)).some((s) => s.id === OLD && s.a.a12 === '옛 글'));
    });

    test('마감하면 학생은 못 씀, 선생님은 지울 수 있음', async () => {
        await teacher.commit([makeWrite(teacher.docName(`selfs/${FID}`), { status: 'closed' }, { merge: true })]);
        assert.equal(await write(SID, base({ ar1: '물리', ar2: '생명', st: 11, fin: true, pc: 3 })), 403);
        assert.equal(await write('newKEY1234567890abcdefgh', base(), true), 403);
        await teacher.commit([{ delete: teacher.docName(`selfs/${FID}/subs/${SID}`) }]);
        assert.ok(!(await teacher.list(`selfs/${FID}/subs`)).some((s) => s.id === SID));
    });
}
