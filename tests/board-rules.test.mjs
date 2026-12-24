// 전자칠판 규칙(desk/evalcloud.rules 의 boards 부분, 수업 진도표 R3) 시험: 진짜 Firestore·로그인 에뮬레이터에서
// 칠판(익명 로그인 + 주소 # 의 24글자 열쇠)은 진도표를 읽고 정해진 모양의 체크만 더할 수 있는지 본다.
// 평가 규칙 시험과 같은 CI 단계(eval-rules)에서 함께 돈다. 진도표에는 학생 정보가 없으므로 이 시험에도 없다.
// 직접 돌리려면: npx firebase-tools@13.35.1 emulators:exec --config tests/firebase.json --project demo-td-eval --only firestore,auth "node --test tests/board-rules.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createClient, makeWrite, SERVER, ts } from '../pass/eval/js/cloud/fs.js';
import { openBoard, lookupCode, botName } from '../pass/board/js/board.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST;
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT || 'demo-td-eval';

if (!FS || !AUTH) {
    if (process.env.EVAL_RULES_REQUIRED) throw new Error('Firestore·로그인 에뮬레이터가 켜져 있지 않아요(EVAL_RULES_REQUIRED).');
    test('전자칠판 규칙 시험(에뮬레이터 없음 — 건너뜀)', { skip: 'FIRESTORE_EMULATOR_HOST·FIREBASE_AUTH_EMULATOR_HOST 가 없어요' }, () => {});
} else {
    const hosts = { auth: `http://${AUTH}/identitytoolkit.googleapis.com/v1`, token: `http://${AUTH}/securetoken.googleapis.com/v1`, fs: `http://${FS}/v1` };
    const config = { apiKey: 'fake', projectId: PROJECT, hosts };
    const newStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
    const KEY = 'boardaaaa1111bbbb2222ccc';   // 24글자
    const snap = { v: 1, courses: [{ id: 7, subj: '과학', classes: ['2-1'], steps: [{ id: 11, no: 1, title: '가', links: [] }], done: {} }], slots: [], periods: {} };
    assert.equal(KEY.length, 24);
    let teacher;
    const denied = (p, msg) => assert.rejects(p, (e) => { assert.equal(e.kind, 'denied', `${msg}: ${e.kind} ${e.message}`); return true; }, msg);
    const board = (b = KEY) => openBoard({ p: PROJECT, k: 'fake', b }, { hosts, storage: newStorage() });

    test.before(async () => {
        const r = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: `b${Date.now()}@test.local`, password: 'pw-123456', returnSecureToken: true }),
        });
        const j = await r.json();
        const st = newStorage();
        st.setItem('td-eval:auth:v1', JSON.stringify({ uid: j.localId, refreshToken: j.refreshToken }));
        teacher = createClient(config, { storage: st });
        const text = readFileSync(new URL('../desk/evalcloud.rules', import.meta.url), 'utf8').replace('__TEACHER_UID__', j.localId);
        const put = await fetch(`http://${FS}/emulator/v1/projects/${PROJECT}:securityRules`, {
            method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: text }] } }),
        });
        assert.equal(put.status, 200, await put.text());
        await teacher.commit([makeWrite(teacher.docName(`boards/${KEY}`), { v: 1, snap: JSON.stringify(snap), at: SERVER })]);
    });

    test('칠판: 열쇠로 진도표를 읽고 체크를 더한다, 선생님은 체크를 읽고 지운다', async () => {
        const b = board();
        const s = await b.load();
        assert.equal(s.courses[0].subj, '과학');
        await b.mark(7, '2-1', [{ s: 11, m: 'upto' }]);
        const marks = await teacher.list(`boards/${KEY}/marks`);
        assert.equal(marks.length, 1);
        assert.deepEqual([marks[0].c, marks[0].k, marks[0].s, marks[0].m], [7, '2-1', 11, 'upto']);
        await teacher.commit([{ delete: teacher.docName(`boards/${KEY}/marks/${marks[0].id}`) }]);
        assert.equal((await teacher.list(`boards/${KEY}/marks`)).length, 0);
    });

    test('칠판: 목록 보기·진도표 고치기·체크 읽기는 막힘', async () => {
        const b = board();
        await b.client.ensureAuth();
        await denied(b.client.list('boards'), '칠판 목록');
        await denied(b.client.commit([makeWrite(b.client.docName(`boards/${KEY}`), { v: 1, snap: '{}', at: SERVER })]), '진도표 고치기');
        await b.mark(7, '2-1', [{ s: 11, m: 'off' }, { s: 12, m: 'on' }]);
        await denied(b.client.list(`boards/${KEY}/marks`), '체크 목록 읽기');
    });

    test('칠판: 모양이 다른 체크·없는 칠판·짧은 열쇠는 막힘', async () => {
        const b = board();
        await b.client.ensureAuth();
        const W = (rel, data) => b.client.commit([makeWrite(b.client.docName(rel), data, { create: true })]);
        await denied(W(`boards/${KEY}/marks/x1`, { c: 7, k: '2-1', s: 11, m: 'upto', at: SERVER, name: '김가온' }), '칸 더하기');
        await denied(W(`boards/${KEY}/marks/x2`, { c: 7, k: '2-1', s: 11, m: 'wipe', at: SERVER }), '방법 이상');
        await denied(W(`boards/${KEY}/marks/x3`, { c: '7', k: '2-1', s: 11, m: 'upto', at: SERVER }), '과목 번호 글자');
        await denied(W(`boards/${KEY}/marks/x4`, { c: 7, k: '2-1', s: 11, m: 'upto', at: 5 }), '시각 직접 쓰기');
        await denied(W(`boards/zzzzzzzzzzzzzzzzzzzzzzzz/marks/x5`, { c: 7, k: '2-1', s: 11, m: 'upto', at: SERVER }), '없는 칠판');
        await denied(board('short').load(), '짧은 열쇠');
    });

    test('연결 번호: 끝나기 전엔 번호로 칠판 열쇠를 받고, 지나면·틀리면·목록·칠판이 쓰기는 막힘', async () => {
        await teacher.commit([
            makeWrite(teacher.docName('pairs/482913'), { b: KEY, exp: ts(Date.now() + 600_000) }),
            makeWrite(teacher.docName('pairs/111111'), { b: KEY, exp: ts(Date.now() - 1000) }),
        ]);
        const cloud = { p: PROJECT, k: 'fake' };
        const env = { hosts, storage: newStorage() };
        assert.deepEqual(await lookupCode(cloud, '482 913', env), { p: PROJECT, k: 'fake', b: KEY });
        assert.equal(await lookupCode(cloud, '111111', env), null);     // 10분 지남
        assert.equal(await lookupCode(cloud, '999999', env), null);     // 없는 번호
        const b = board();
        await b.client.ensureAuth();
        await denied(b.client.list('pairs'), '번호 목록');
        await denied(b.client.commit([makeWrite(b.client.docName('pairs/222222'), { b: KEY, exp: ts(Date.now() + 600_000) })]), '칠판이 번호 만들기');
    });

    test('휴대폰 QR(16글자 번호)·봇 이름: 칠판은 읽기만, 쓰기는 선생님만', async () => {
        const QR = 'Ab3dEf6hIj9kLm2N';
        const cloud = { p: PROJECT, k: 'fake' };
        const env = { hosts, storage: newStorage() };
        assert.equal(await botName(cloud, env), '');                    // 아직 안 올림
        assert.equal(await lookupCode(cloud, QR, env), null);          // 선생님이 찍기 전
        await teacher.commit([
            makeWrite(teacher.docName(`pairs/${QR}`), { b: KEY, exp: ts(Date.now() + 120_000) }),
            makeWrite(teacher.docName('boardinfo/tg'), { bot: 'td_test_bot' }),
        ]);
        assert.deepEqual(await lookupCode(cloud, QR, env), { p: PROJECT, k: 'fake', b: KEY });
        assert.equal(await botName(cloud, env), 'td_test_bot');
        const b = board();
        await b.client.ensureAuth();
        await denied(b.client.commit([makeWrite(b.client.docName('boardinfo/tg'), { bot: 'evil_bot' })]), '칠판이 봇 이름 바꾸기');
        await denied(b.client.commit([makeWrite(b.client.docName('pairs/Zz3dEf6hIj9kLm2N'), { b: KEY, exp: ts(Date.now() + 120_000) })]), '칠판이 QR 번호 만들기');
        await denied(b.client.list('boardinfo'), '봇 이름 목록');
    });
}
