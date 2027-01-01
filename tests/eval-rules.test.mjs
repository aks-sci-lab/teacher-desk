// 수행평가 클라우드 규칙(desk/evalcloud.rules) 시험: 진짜 Firestore 에뮬레이터 + 로그인 에뮬레이터에서
// 학생 페이지가 쓰는 코드(pass/eval/js/cloud)를 그대로 돌려, 되어야 하는 것은 되고 막아야 하는 것은 막히는지 본다.
// 에뮬레이터가 있을 때만 돌고(로컬에서는 건너뜀), GitHub 시험(.github/workflows/desk-portable.yml 의 eval-rules)은 EVAL_RULES_REQUIRED=1 로 돌려
// 에뮬레이터가 없으면 건너뛰지 않고 실패하게 한다. 직접 돌리려면: npx firebase-tools emulators:exec --only firestore,auth "node --test tests/eval-rules.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createClient, makeWrite, SERVER, ts } from '../pass/eval/js/cloud/fs.js';
import { createSession } from '../pass/eval/js/cloud/session.js';
import { normalizeSheet } from '../pass/eval/js/sheet.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST;
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT || 'demo-td-eval';

if (!FS || !AUTH) {
    if (process.env.EVAL_RULES_REQUIRED) throw new Error('Firestore·로그인 에뮬레이터가 켜져 있지 않아요(EVAL_RULES_REQUIRED).');
    test('수행평가 규칙 시험(에뮬레이터 없음 — 건너뜀)', { skip: 'FIRESTORE_EMULATOR_HOST·FIREBASE_AUTH_EMULATOR_HOST 가 없어요' }, () => {});
} else {
    const config = {
        apiKey: 'fake', projectId: PROJECT,
        hosts: { auth: `http://${AUTH}/identitytoolkit.googleapis.com/v1`, token: `http://${AUTH}/securetoken.googleapis.com/v1`, fs: `http://${FS}/v1` },
    };
    const newStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
    const student = () => createClient(config, { storage: newStorage() }); // 학생 기기 하나 = 익명 로그인 하나
    const EID = 'evalaaaa1111bbbb2222';
    const eRel = `evals/${EID}`;
    const SHEET = {
        v: 1, id: EID, title: '시험 평가', pages: [{ acts: [{ t: '', items: [
            { id: 'q1', kind: 'lines', ask: '쓰세요', max: 500 },
            { id: 'ph', kind: 'photo', ask: '사진', max: 3 },
            { id: 'dr', kind: 'draw', ask: '그림' },
            { id: 'ai1', kind: 'ai', ask: '질문' },
            { id: 'ai2', kind: 'ai', ask: '두 번째 AI 칸' },
        ] }] }],
        ai: { n: 3, qMin: 5, qMax: 50 }, // 학생 AI 설정(평가 전체, D5)
    };
    const sheet = normalizeSheet(SHEET);
    let teacher, TUID;

    async function teacherClient() {
        const email = `t${Date.now()}@test.local`;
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
    const seatFields = { uid: '', status: 'new', done: 0, total: 0, submittedAt: null, savedAt: null, claimedAt: null, updatedAt: SERVER, trace: { away: 0, awayMs: 0, pa: 0, big: 0 } };
    async function setup(over = {}) {
        // 새 평가(열림, 한 시간 뒤 마감) + 자리 코드 3개
        const writes = [
            W(teacher, eRel, { v: 1, title: '시험 평가', status: 'open', closesAt: ts(Date.now() + 3600_000), ids: ['q1', 'ph', 'ph-p0', 'ph-p1', 'ph-p2', 'dr', 'ai1', 'ai2'], ai: { n: 3, qMin: 5, qMax: 50, items: ['ai1', 'ai2'] }, ...over }),
            W(teacher, `${eRel}/pub/sheet`, { json: JSON.stringify(SHEET) }),
            ...['AAAAAA', 'BBBBBB', 'CCCCCC'].map((c) => W(teacher, `${eRel}/seats/${c}`, seatFields)),
        ];
        await teacher.commit(writes);
    }
    async function enterAs(code, cl = student()) {
        const s = createSession(cl, EID, code, { aiWaitMs: 300, aiPollMs: 50 });
        const e = await s.enter();
        return { cl, s, e };
    }
    const denied = (p, msg) => assert.rejects(p, (e) => { assert.equal(e.kind, 'denied', `${msg}: ${e.kind} ${e.message}`); return true; }, msg);

    test.before(async () => {
        const t = await teacherClient();
        teacher = t.client; TUID = t.uid;
        await loadRules(TUID);
        await setup();
    });

    test('입장: 맞는 코드는 들어가고 문항을 읽는다', async () => {
        const { e } = await enterAs('AAAAAA');
        assert.equal(e.meta.status, 'open');
        assert.equal(e.sheetJson.title, '시험 평가');
        assert.equal(e.seat.status, 'in');
    });

    test('입장: 다른 기기가 같은 코드로는 못 들어간다, 없는 코드도 못 들어간다', async () => {
        await assert.rejects(enterAs('AAAAAA'), (e) => e.kind === 'code');
        await assert.rejects(enterAs('ZZZZZZ'), (e) => e.kind === 'code');
    });

    test('입장: 같은 기기가 다시 들어오면 이어진다(열쇠가 저장돼 있어서)', async () => {
        const cl = student();
        await enterAs('BBBBBB', cl);
        const { e } = await enterAs('BBBBBB', cl);
        assert.equal(e.seat.uid, cl.uid());
    });

    test('들어오지 않은 기기는 문항·자리·답을 못 읽고, 목록도 못 본다', async () => {
        const o = student();
        await o.ensureAuth();
        await denied(o.get(`${eRel}/pub/sheet`), '문항');
        await denied(o.get(`${eRel}/seats/AAAAAA`), '남의 자리');
        await denied(o.list(`${eRel}/seats`), '자리 목록');
        await denied(o.list(`${eRel}/seats/AAAAAA/ans`), '남의 답 목록');
        await denied(o.list('evals'), '평가 목록');
        await denied(o.get(`${eRel}/members/${o.uid()}`).then(() => o.commit([W(o, `${eRel}/members/${o.uid()}`, { code: 'AAAAAA', at: SERVER })])), '가짜 입장 도장');
        assert.ok(await o.get(eRel), '평가 제목·상태는 주소를 아는 사람이 볼 수 있다');
    });

    test('저장: 내 답은 쓰고 읽고, 남은 읽지도 쓰지도 못한다. 선생님은 다 읽는다', async () => {
        const { cl, s } = await enterAs('CCCCCC');
        const ans = { q1: '내 답', ph: [{ w: 10, h: 10, data: 'data:image/jpeg;base64,AAAA' }], dr: { strokes: [] }, ai1: { log: [], used: 0, ack: false } };
        await s.save(sheet, ans, { away: 1, awayMs: 2000, pa: 2, big: 0 });
        const loaded = await s.load(sheet);
        assert.equal(loaded.answers.q1, '내 답');
        assert.equal(loaded.answers.ph.length, 1);
        assert.equal(loaded.trace.pa, 2);
        const seat = await teacher.get(`${eRel}/seats/CCCCCC`);
        assert.equal(seat.status, 'writing');
        assert.equal(seat.done, 2);
        assert.ok(seat.savedAt > 0);
        assert.equal((await cl.getTimed(eRel)).status, 'open'); // 문서와 서버 시각을 함께 읽음
        assert.ok(Math.abs(cl.serverNow() - Date.now()) < 10_000);
        const mine = await teacher.get(`${eRel}/seats/CCCCCC/ans/q1`);
        assert.equal(JSON.parse(mine.t), '내 답');
        // 다른 기기(자리 A 주인)는 C 의 답을 못 읽고 못 쓴다
        const other = student();
        await other.ensureAuth();
        await denied(other.get(`${eRel}/seats/CCCCCC/ans/q1`), '남의 답 읽기');
        await denied(other.commit([W(other, `${eRel}/seats/CCCCCC/ans/q1`, { t: '"바꿈"', at: SERVER })]), '남의 답 쓰기');
        await denied(other.commit([W(other, `${eRel}/seats/CCCCCC`, { done: 1, status: 'writing', savedAt: SERVER, updatedAt: SERVER, trace: { away: 0 } }, { merge: true })]), '남의 자리 고치기');
        // 바뀌지 않은 답은 다시 보내지 않는다
        const before = (await teacher.get(`${eRel}/seats/CCCCCC/ans/q1`))._updated;
        await s.save(sheet, ans, { away: 1, awayMs: 2000, pa: 2, big: 0 });
        assert.equal((await teacher.get(`${eRel}/seats/CCCCCC/ans/q1`))._updated, before);
    });

    test('자리 고치기: 입장 기기·진행 칸 말고는 못 바꾸고, 시각은 서버 시각만, 제출은 서버 시각', async () => {
        const cl = student();
        await teacher.commit([W(teacher, `${eRel}/seats/DDDDDD`, seatFields)]);
        const { s } = await enterAs('DDDDDD', cl);
        const seatRel = `${eRel}/seats/DDDDDD`;
        const ok = { status: 'writing', done: 1, total: 3, savedAt: SERVER, updatedAt: SERVER, trace: { away: 0, awayMs: 0, pa: 0, big: 0 } };
        await cl.commit([W(cl, seatRel, ok, { merge: true })]);
        await denied(cl.commit([W(cl, seatRel, { ...ok, uid: 'someone-else' }, { merge: true })]), '주인 바꾸기');
        await denied(cl.commit([W(cl, seatRel, { ...ok, status: 'new' }, { merge: true })]), '상태 되돌리기');
        await denied(cl.commit([W(cl, seatRel, { ...ok, done: 9999 }, { merge: true })]), '진행 칸 범위');
        await denied(cl.commit([W(cl, seatRel, { ...ok, savedAt: ts(1000) }, { merge: true })]), '내 마음대로 시각');
        await denied(cl.commit([W(cl, seatRel, { ...ok, status: 'submitted', submittedAt: ts(1000) }, { merge: true })]), '내 마음대로 제출 시각');
        await denied(cl.commit([W(cl, seatRel, { ...ok, trace: { away: 0, awayMs: 0, pa: 0, big: 0, memo: 'x' } }, { merge: true })]), '기록에 낯선 칸');
        await denied(cl.commit([W(cl, seatRel, { ...ok, extra: 1 }, { merge: true })]), '낯선 칸');
        await cl.commit([W(cl, seatRel, { ...ok, status: 'submitted', submittedAt: SERVER }, { merge: true })]);
        const seat = await teacher.get(seatRel);
        assert.equal(seat.status, 'submitted');
        assert.ok(seat.submittedAt > 0);
        // 제출한 뒤에도 열려 있는 동안은 다시 제출할 수 있다
        const r = await s.save(sheet, { q1: '고침' }, {}, { submit: true, force: true });
        assert.ok(r.at > 0);
        await denied(cl.commit([W(cl, seatRel, { done: 1 }, { merge: true })]), '진행 칸만 고치려 해도 시각 칸이 없으면 안 됨');
        await denied(cl.commit([W(cl, `${eRel}/seats/DDDDDD`, seatFields)]), '자리 통째로 덮어쓰기(학생)');
        await denied(cl.commit([{ delete: cl.docName(seatRel) }]), '자리 지우기');
    });

    test('답 문서: 낯선 칸·이름·너무 큰 글·내 마음대로 시각은 막힌다', async () => {
        const cl = student();
        await teacher.commit([W(teacher, `${eRel}/seats/EEEEEE`, seatFields)]);
        await enterAs('EEEEEE', cl);
        const a = (id, data) => cl.commit([W(cl, `${eRel}/seats/EEEEEE/ans/${id}`, data)]);
        await a('q1', { t: '"ok"', at: SERVER });
        await denied(a('q1', { t: '"ok"', at: SERVER, x: 1 }), '낯선 칸');
        await denied(a('q1', { t: '"ok"', at: ts(5) }), '시각');
        await denied(a('q1', { t: 5, at: SERVER }), '글 아님');
        await denied(a('bad/name', { t: '"x"', at: SERVER }).catch((e) => { throw Object.assign(e, { kind: 'denied' }); }), '이름');
        await denied(a('x'.repeat(41), { t: '"x"', at: SERVER }), '긴 이름');
        await denied(a('memo9', { t: '"x"', at: SERVER }), '문항 목록에 없는 이름(저장 공간 채우기)');
        await denied(cl.commit([{ delete: cl.docName(`${eRel}/seats/EEEEEE/ans/q1`) }]), '답 지우기');
        await assert.rejects(s2big(cl), (e) => e.kind === 'toobig' || e.kind === 'denied');
        async function s2big() { return a('q1', { t: 'x'.repeat(1_100_000), at: SERVER }); }
    });

    test('AI 질문: 번호는 평가 전체에서 한도 안·차례대로(AI 칸이 여럿이어도), 글자 수는 범위 안, 한 번 보내면 못 고치고 못 지운다', async () => {
        const cl = student();
        await teacher.commit([W(teacher, `${eRel}/seats/FFFFFF`, seatFields)]);
        const { s } = await enterAs('FFFFFF', cl);
        const Q = (n, text, item = 'ai1', o = {}) => ({ n, item, text, at: SERVER, ms: 1000, pa: 0, big: 0, st: 'pending', ...o });
        const q = (n, text, item, o) => cl.commit([W(cl, `${eRel}/qs/FFFFFF~${n}`, Q(n, text, item, o), { create: true })]);
        await denied(q(2, '두 번째 질문입니다'), '건너뛰기');
        await q(1, '첫 번째 질문입니다');
        await assert.rejects(q(1, '같은 번호 또 보내기'), (e) => e.kind === 'exists', '이미 있는 번호는 새로 만들 수 없다');
        await denied(q(2, '짧'), '너무 짧음');
        await denied(q(2, 'ㅁ'.repeat(51)), '너무 김');
        await denied(q(2, '두 번째 질문입니다', 'ai1', { st: 'answered' }), '스스로 답했다고 표시');
        await denied(q(2, '두 번째 질문입니다', 'ai1', { at: ts(5) }), '내 마음대로 시각');
        await denied(q(2, '두 번째 질문입니다', 'ai1', { extra: 1 }), '낯선 칸');
        await denied(q(2, '없는 문항 질문', 'q1'), '질문 칸이 아닌 문항');
        await denied(q(2, '없는 문항 질문', 'nope'), '없는 문항');
        await denied(cl.commit([W(cl, `${eRel}/qs/FFFFFF~ai1~2`, Q(2, '옛 이름 모양입니다'), { create: true })]), '옛 문서 이름(코드~문항~번호)');
        await q(2, '두 번째 칸 질문입니다', 'ai2');            // 다른 AI 칸이어도 번호는 이어짐
        await q(3, '세 번째 질문입니다');
        await denied(q(4, '네 번째 질문입니다', 'ai2'), '평가 전체 한도 넘김(칸을 바꿔도)');
        await denied(cl.commit([W(cl, `${eRel}/qs/FFFFFF~2`, Q(2, '고친 질문입니다', 'ai2'))]), '질문 고치기');
        await denied(cl.commit([{ delete: cl.docName(`${eRel}/qs/FFFFFF~1`) }]), '질문 지우기');
        // 남의 자리 이름으로 질문 만들기
        const other = student(); await other.ensureAuth();
        await denied(other.commit([W(other, `${eRel}/qs/FFFFFF~1`, Q(1, '내가 대신 보냄'), { create: true })]), '남의 이름 질문');
        await denied(other.get(`${eRel}/qs/FFFFFF~1`), '남의 질문 읽기');
        // 선생님 데스크 AI 가 답하면 학생은 읽는다
        await teacher.commit([W(teacher, `${eRel}/qs/FFFFFF~1`, { st: 'answered', a: '힌트: 에너지부터 생각해 보세요', aAt: SERVER }, { merge: true })]);
        const got = await s.askAI('ai1', '첫 번째 질문입니다', { n: 1, ms: 1000, pa: 0, big: 0 });
        assert.deepEqual(got, { a: '힌트: 에너지부터 생각해 보세요' });
        // 답이 안 오면 kept === true 오류, 나중에 checkAI 로 받음
        await assert.rejects(s.askAI('ai2', '두 번째 칸 질문입니다', { n: 2, ms: 0 }), (e) => e.kind === 'noanswer' && e.kept === true);
        assert.equal(await s.checkAI(2), null);
        await teacher.commit([W(teacher, `${eRel}/qs/FFFFFF~2`, { st: 'answered', a: '늦은 답', aAt: SERVER }, { merge: true })]);
        assert.deepEqual(await s.checkAI(2), { a: '늦은 답' });
        // 한도를 넘는 질문은 전달되지 않는다(kept === false)
        await assert.rejects(s.askAI('ai1', '네 번째 질문입니다', { n: 4, ms: 0 }), (e) => e.kept === false);
    });

    test('질문 더 주기(D4): 선생님이 자리에 aiExtra 를 주면 그 학생만 한도가 늘고, 학생은 aiExtra 를 못 바꾼다', async () => {
        const cl = student();
        await teacher.commit([W(teacher, `${eRel}/seats/GGGGGG`, seatFields)]);
        const { s } = await enterAs('GGGGGG', cl);
        const Q = (n) => ({ n, item: 'ai1', text: `질문 ${n}번입니다`, at: SERVER, ms: 0, pa: 0, big: 0, st: 'pending' });
        const q = (n) => cl.commit([W(cl, `${eRel}/qs/GGGGGG~${n}`, Q(n), { create: true })]);
        await q(1); await q(2); await q(3);
        await denied(q(4), '한도 3번 넘김');
        const seatRel = `${eRel}/seats/GGGGGG`;
        const ok = { status: 'writing', done: 1, total: 3, savedAt: SERVER, updatedAt: SERVER, trace: { away: 0, awayMs: 0, pa: 0, big: 0 } };
        await denied(cl.commit([W(cl, seatRel, { ...ok, aiExtra: 5 }, { merge: true })]), '학생이 스스로 질문 더 받기');
        await teacher.commit([W(teacher, seatRel, { aiExtra: 2 }, { merge: true })]);
        await q(4); await q(5);
        await denied(q(6), '더 받은 것까지 넘김');
        assert.deepEqual(await s.aiLimit(), { n: 3, extra: 2 });
        // 다른 학생은 그대로 3번
        const other = student();
        await teacher.commit([W(teacher, `${eRel}/seats/HHHHHH`, seatFields)]);
        await enterAs('HHHHHH', other);
        for (const n of [1, 2, 3]) await other.commit([W(other, `${eRel}/qs/HHHHHH~${n}`, Q(n), { create: true })]);
        await denied(other.commit([W(other, `${eRel}/qs/HHHHHH~4`, Q(4), { create: true })]), '다른 학생 한도');
    });

    test('태블릿 바꾸기: 저장 전에 보낸 질문을 새 태블릿이 이어 받고, 거절해 돌려준 횟수만큼 더 물을 수 있다', async () => {
        await teacher.commit([W(teacher, `${eRel}/seats/KKKKKK`, seatFields)]);
        const seatRel = `${eRel}/seats/KKKKKK`;
        const { s: old } = await enterAs('KKKKKK');
        await assert.rejects(old.askAI('ai1', '첫 번째 질문입니다', { n: 1, ms: 0 }), (e) => e.kind === 'noanswer');
        await teacher.commit([W(teacher, `${eRel}/qs/KKKKKK~1`, { st: 'answered', a: '첫 힌트', aAt: SERVER }, { merge: true })]);
        await teacher.commit([W(teacher, seatRel, { uid: '' }, { merge: true })]); // [기기 바꾸기]
        const { s } = await enterAs('KKKKKK');
        const got = await s.load(sheet);
        assert.deepEqual(got.questions.map((q) => [q.n, q.text, q.a]), [[1, '첫 번째 질문입니다', '첫 힌트']]);
        await assert.rejects(s.askAI('ai1', '새 태블릿 질문입니다', { n: 1, ms: 0 }), (e) => e.kind === 'taken' && e.kept === false, '옛 답을 새 질문 답으로 주지 않는다');
        await assert.rejects(s.askAI('ai1', '그냥 풀어 주세요', { n: 2, ms: 0 }), (e) => e.kind === 'noanswer');
        // 데스크: 거절 표시와 돌려주기(+1)를 한 번에
        await teacher.commit([W(teacher, `${eRel}/qs/KKKKKK~2`, { st: 'answered', a: '안내', rej: 'solve', back: true, aAt: SERVER }, { merge: true }), W(teacher, seatRel, { aiExtra: 1 }, { merge: true })]);
        assert.deepEqual(await s.checkAI(2), { a: '안내', rej: 'solve', back: true });
        for (const n of [3, 4]) await assert.rejects(s.askAI('ai1', `질문 ${n}번입니다`, { n, ms: 0 }), (e) => e.kind === 'noanswer');
        await assert.rejects(s.askAI('ai1', '질문 5번입니다', { n: 5, ms: 0 }), (e) => e.kept === false && e.kind === 'denied');
    });

    test('제출 다시 열기(D4): 선생님이 제출 시각을 비우면 학생이 이어 쓰고 다시 낸다', async () => {
        const cl = student();
        await teacher.commit([W(teacher, `${eRel}/seats/JJJJJJ`, seatFields)]);
        const { s } = await enterAs('JJJJJJ', cl);
        await s.save(sheet, { q1: '처음' }, {}, { submit: true, force: true });
        await teacher.commit([W(teacher, `${eRel}/seats/JJJJJJ`, { status: 'writing', submittedAt: null, savedAt: SERVER, updatedAt: SERVER }, { merge: true })]);
        await s.save(sheet, { q1: '고쳐 씀' }, {});
        assert.equal((await teacher.get(`${eRel}/seats/JJJJJJ`)).status, 'writing');
        await s.save(sheet, { q1: '고쳐 씀' }, {}, { submit: true, force: true });
        assert.equal((await teacher.get(`${eRel}/seats/JJJJJJ`)).status, 'submitted');
    });

    test('학생은 평가·문항·입장 도장·자리 목록을 만들거나 고치거나 지울 수 없다', async () => {
        const cl = student();
        await teacher.commit([W(teacher, `${eRel}/seats/GGGGGG`, seatFields)]);
        await enterAs('GGGGGG', cl);
        await denied(cl.commit([W(cl, eRel, { title: '바꿈', status: 'open' }, { merge: true })]), '평가 고치기');
        await denied(cl.commit([W(cl, `${eRel}/pub/sheet`, { json: '{}' })]), '문항 고치기');
        await denied(cl.commit([W(cl, `evals/newone1234567890/pub/sheet`, { json: '{}' })]), '새 평가 만들기');
        await denied(cl.commit([W(cl, `${eRel}/seats/NEWSEAT`, seatFields)]), '자리 만들기');
        await denied(cl.commit([W(cl, 'other/doc', { a: 1 })]), '다른 컬렉션');
        await denied(cl.commit([{ delete: cl.docName(`${eRel}/members/${cl.uid()}`) }]), '입장 도장 지우기');
    });

    test('입장 도장: 남의 자리 코드로는 못 만들고, 다른 기기 이름으로도 못 만든다', async () => {
        const o = student(); await o.ensureAuth();
        await denied(o.commit([W(o, `${eRel}/members/${o.uid()}`, { code: 'CCCCCC', at: SERVER })]), '남의 자리');
        await denied(o.commit([
            W(o, `${eRel}/seats/NEWSEAT`, { uid: o.uid(), status: 'in', claimedAt: SERVER }, { merge: true }),
            W(o, `${eRel}/members/${o.uid()}`, { code: 'NEWSEAT', at: SERVER }),
        ]), '없는 자리를 스스로 만들어 입장');
    });

    test('자리 바꾸기: 선생님이 비우면 다른 기기가 같은 자리로 들어와 쓰던 답을 이어 쓴다', async () => {
        const cl1 = student();
        await teacher.commit([W(teacher, `${eRel}/seats/HHHHHH`, seatFields)]);
        const { s } = await enterAs('HHHHHH', cl1);
        await s.save(sheet, { q1: '쓰던 답' }, {});
        await teacher.commit([W(teacher, `${eRel}/seats/HHHHHH`, { uid: '' }, { merge: true })]);
        await denied(cl1.get(`${eRel}/seats/HHHHHH`), '비운 뒤 옛 기기');
        const { s: s2 } = await enterAs('HHHHHH', student());
        const loaded = await s2.load(sheet);
        assert.equal(loaded.answers.q1, '쓰던 답');
    });

    test('마감: 닫으면 학생은 읽기만, 더 쓰지도 입장하지도 못한다', async () => {
        const cl = student();
        await teacher.commit([W(teacher, `${eRel}/seats/IIIIII`, seatFields)]);
        const { s } = await enterAs('IIIIII', cl);
        await s.save(sheet, { q1: '마감 전' }, {});
        await teacher.commit([W(teacher, eRel, { status: 'closed' }, { merge: true })]);
        await assert.rejects(s.save(sheet, { q1: '마감 뒤' }, {}), (e) => e.kind === 'denied');
        await assert.rejects(s.save(sheet, { q1: '마감 뒤' }, {}, { submit: true, force: true }), (e) => e.kind === 'denied');
        await assert.rejects(s.askAI('ai1', '마감 뒤 질문입니다', { n: 1, ms: 0 }), (e) => e.kept === false);
        await assert.rejects(enterAs('BBBBBB', student()), (e) => e.kind === 'closed');
        assert.equal((await s.load(sheet)).answers.q1, '마감 전');
        // 다시 열고 시각이 지난 경우도 막힌다
        await teacher.commit([W(teacher, eRel, { status: 'open', closesAt: ts(Date.now() - 1000) }, { merge: true })]);
        await assert.rejects(s.save(sheet, { q1: '시각 뒤' }, {}), (e) => e.kind === 'denied');
        await teacher.commit([W(teacher, eRel, { status: 'open', closesAt: ts(Date.now() + 3600_000) }, { merge: true })]);
        await s.save(sheet, { q1: '다시 열림' }, {});
    });

    test('아직 열리지 않은(draft) 평가는 문항을 읽을 수 없고 입장도 안 된다', async () => {
        const DRAFT = 'draftaaaa1111bbbb222';
        await teacher.commit([
            makeWrite(teacher.docName(`evals/${DRAFT}`), { v: 1, title: '미리', status: 'draft', closesAt: ts(Date.now() + 3600_000), ids: ['q1'], limits: {} }),
            makeWrite(teacher.docName(`evals/${DRAFT}/pub/sheet`), { json: JSON.stringify(SHEET) }),
            makeWrite(teacher.docName(`evals/${DRAFT}/seats/DRAFT1`), seatFields),
        ]);
        const cl = student();
        await assert.rejects(createSession(cl, DRAFT, 'DRAFT1').enter(), (e) => e.kind === 'notopen');
        await denied(cl.commit([
            makeWrite(cl.docName(`evals/${DRAFT}/seats/DRAFT1`), { uid: cl.uid(), status: 'in', claimedAt: SERVER }, { merge: true }),
            makeWrite(cl.docName(`evals/${DRAFT}/members/${cl.uid()}`), { code: 'DRAFT1', at: SERVER }),
        ]), '열리지 않은 평가에 몰래 입장');
        await denied(cl.get(`evals/${DRAFT}/pub/sheet`), '문항');
    });

    test('없는 평가는 찾지 못했다고 알려 준다', async () => {
        await assert.rejects(createSession(student(), 'nopenopenopenopeno1', 'AAAAAA').enter(), (e) => e.kind === 'notfound');
    });

    test('제출: 그림 문항의 PNG(p 칸)가 함께 올라가고, 다른 칸이나 너무 큰 p 는 막힌다', async () => {
        const { cl, s } = await enterAs('DRAW01').catch(async () => {
            await teacher.commit([W(teacher, `${eRel}/seats/DRAW01`, seatFields)]);
            return enterAs('DRAW01');
        });
        const png = 'data:image/png;base64,' + 'A'.repeat(2000);
        await s.save(sheet, { dr: { strokes: [] } }, {}, { submit: true, force: true, drawings: { dr: png } });
        const docs = await s.load(sheet);
        assert.ok(docs.submittedAt > 0);
        const raw = await cl.get(`${eRel}/seats/DRAW01/ans/dr`);
        assert.equal(raw.p, png);
        await denied(cl.commit([W(cl, `${eRel}/seats/DRAW01/ans/dr`, { t: '{}', z: 'x', at: SERVER })]), '모르는 칸');
        await denied(cl.commit([W(cl, `${eRel}/seats/DRAW01/ans/dr`, { t: '{}', p: 5, at: SERVER })]), '숫자 p');
    });

    // 공통 QR 설문(2026-12-16 "일련번호 없애고 큐알코드 하나만으로 하고 자신의 이름과 학번을 입력"): 학생 기기가 자리를 스스로 만듦
    test('공통 QR 설문: 학번·이름 지문으로 내 자리를 만들고, 남은 못 읽고 못 덮어쓴다', async () => {
        const SID = 'evalself1111bbbb2222';
        const rel = `evals/${SID}`;
        await teacher.commit([
            W(teacher, rel, { v: 1, title: '설문', status: 'open', closesAt: ts(Date.now() + 3600_000), ids: ['q1'], ai: { n: 0, qMin: 5, qMax: 50, items: [] }, open: true, route: {} }),
            W(teacher, `${rel}/pub/sheet`, { json: JSON.stringify({ ...SHEET, id: SID }) }),
        ]);
        const nh = 'a1b2c3d4e5f6';
        const self = { selfSeat: { sid: '10101', nh } };
        const a = student();
        const s = createSession(a, SID, 'SELFCODE000001', self);
        const e = await s.enter();
        assert.equal(e.seat.uid, a.uid());
        assert.equal(e.seat.sid, '10101');
        assert.equal((await createSession(a, SID, 'SELFCODE000001', self).enter()).seat.uid, a.uid(), '같은 기기는 이어 쓰기');
        await s.save(normalizeSheet({ ...SHEET, id: SID }), { q1: '내 설문 답' }, { away: 0, awayMs: 0, pa: 0, big: 0 });
        await assert.rejects(createSession(student(), SID, 'SELFCODE000001', self).enter(), (x) => x.kind === 'code', '남의 자리 코드로 들어가기');
        const o = student();
        await o.ensureAuth();
        await denied(o.get(`${rel}/seats/SELFCODE000001`), '남의 자리 읽기');
        await denied(o.list(`${rel}/seats/SELFCODE000001/ans`), '남의 답 읽기');
        await denied(o.commit([W(o, `${rel}/seats/SELFCODE000001/ans/q1`, { t: '"덮어쓰기"', at: SERVER })]), '남의 답 덮어쓰기');
        const mk = (code, data) => o.commit([W(o, `${rel}/seats/${code}`, { uid: o.uid(), status: 'in', claimedAt: SERVER, sid: '10102', nh, ...data }, { create: true })]);
        await assert.rejects(mk('SELFCODE000001', {}), (x) => ['denied', 'exists'].includes(x.kind), '있는 자리 새로 만들기');
        await denied(o.commit([W(o, `${rel}/seats/SELFCODE000001`, { uid: o.uid(), status: 'in', claimedAt: SERVER }, { merge: true })]), '남의 자리 가로채기');
        await denied(mk('SELFCODE000002', { sid: '40101' }), '틀린 학번');
        await denied(mk('SELFCODE000002', { nh: '김가온' }), '이름 지문이 아닌 글');
        await denied(mk('SELFCODE000002', { name: '김가온' }), '이름 칸');
        await denied(mk('SELFCODE000002', { uid: 'someone-else' }), '남의 기기 이름으로');
        await denied(mk('SELFCODE000002', { status: 'submitted' }), '처음부터 제출');
        await denied(mk('SHORT1', {}), '짧은 코드');
        await denied(o.commit([W(o, `${eRel}/seats/SELFCODE000003`, { uid: o.uid(), status: 'in', claimedAt: SERVER, sid: '10102', nh }, { create: true })]), '공통 QR 이 아닌 평가');
        await assert.rejects(createSession(student(), EID, 'SELFCODE000004', self).enter(), (x) => x.kind === 'code', '인증코드 평가에 학번으로');
        await mk('SELFCODE000002', {});   // 맞는 모양이면 만들어짐
        const all = await teacher.list(`${rel}/seats`);
        assert.deepEqual(all.map((x) => x.sid).sort(), ['10101', '10102']);
        assert.ok(all.every((x) => !('name' in x)), '클라우드에는 이름이 없음');
        await teacher.commit([W(teacher, rel, { status: 'closed' }, { merge: true })]);
        await denied(mk('SELFCODE000005', {}), '닫힌 설문');
    });

    test('공통 QR 설문: 선생님이 옛 자리를 비우면, 새 자리를 만든 기기도 옛 자리 코드로 들어와 앞 글을 이어 쓴다', async () => {
        const SID = 'evalself3333bbbb4444';
        const rel = `evals/${SID}`;
        const sh = normalizeSheet({ ...SHEET, id: SID });
        const self = { selfSeat: { sid: '10101', nh: 'a1b2c3d4e5f6' } };
        const trace = { away: 0, awayMs: 0, pa: 0, big: 0 };
        await teacher.commit([
            W(teacher, rel, { v: 1, title: '설문', status: 'open', closesAt: ts(Date.now() + 3600_000), ids: ['q1'], ai: { n: 0, qMin: 5, qMax: 50, items: [] }, open: true, route: {} }),
            W(teacher, `${rel}/pub/sheet`, { json: JSON.stringify({ ...SHEET, id: SID }) }),
        ]);
        const old = student(), now = student();
        const s1 = createSession(old, SID, 'SELFCODE000011', self);
        await s1.enter();
        await s1.save(sh, { q1: '앞에 쓴 글' }, trace);
        const s2 = createSession(now, SID, 'SELFCODE000012', self);   // 다른 기기 = 빈 새 자리
        await s2.enter();
        assert.equal((await s2.load(sh)).answers.q1, undefined);
        await assert.rejects(createSession(now, SID, 'SELFCODE000011').enter(), (x) => x.kind === 'code', '비우기 전에는 코드를 알아도 못 들어감');
        await teacher.commit([W(teacher, `${rel}/seats/SELFCODE000011`, { uid: '' }, { merge: true })]);
        const s3 = createSession(now, SID, 'SELFCODE000011');   // 이어 쓰기 QR(#평가&c=코드) 로 들어온 것과 같음
        await s3.enter();
        assert.equal((await s3.load(sh)).answers.q1, '앞에 쓴 글');
        await s3.save(sh, { q1: '앞에 쓴 글에 이어서' }, trace, { submit: true });
        const seat = await teacher.get(`${rel}/seats/SELFCODE000011`);
        assert.deepEqual([seat.sid, seat.nh, seat.status], ['10101', 'a1b2c3d4e5f6', 'submitted'], '학번·이름 지문은 그대로');
        await denied(old.get(`${rel}/seats/SELFCODE000011`), '옛 기기');
        await assert.rejects(createSession(student(), SID, 'SELFCODE000011').enter(), (x) => x.kind === 'code', '들어간 뒤에는 다른 기기가 같은 QR 로 못 들어감');
    });

    test('공통 QR 설문 명렬 맞춰 보기: 지문 문서가 있는지만 보고, 목록·쓰기는 못 한다', async () => {
        const SID = 'evalwhoo1111bbbb2222';
        const rel = `evals/${SID}`;
        const good = 'a'.repeat(24);
        await teacher.commit([
            W(teacher, rel, { v: 1, title: '설문', status: 'open', closesAt: ts(Date.now() + 3600_000), ids: ['q1'], ai: { n: 0, qMin: 5, qMax: 50, items: [] }, open: true, route: {}, check: true }),
            W(teacher, `${rel}/pub/sheet`, { json: JSON.stringify({ ...SHEET, id: SID }) }),
            W(teacher, `${rel}/who/${good}`, { v: 1 }),
        ]);
        const o = student();
        await o.ensureAuth();
        assert.ok(await o.get(`${rel}/who/${good}`));
        assert.equal(await o.get(`${rel}/who/${'b'.repeat(24)}`), null);
        await denied(o.list(`${rel}/who`), '지문 목록');
        await denied(o.commit([W(o, `${rel}/who/${'c'.repeat(24)}`, { v: 1 })]), '지문 만들기');
        const sel = (who, force = false) => ({ selfSeat: { sid: '10101', nh: 'a1b2c3d4e5f6', who, force } });
        await assert.rejects(createSession(student(), SID, 'WHOCODE0000001', sel('b'.repeat(24))).enter(), (x) => x.kind === 'who', '명렬과 다름');
        assert.ok((await createSession(student(), SID, 'WHOCODE0000002', sel(good)).enter()).seat, '명렬과 맞음');
        assert.ok((await createSession(student(), SID, 'WHOCODE0000003', sel('b'.repeat(24), true)).enter()).seat, '그대로 들어가기');
    });
}
