// 수행평가 클라우드 학생 쪽(pass/eval/js/cloud) 시험 — 가짜 fetch 로: 값 바꾸기·익명 로그인·오류 말·답 문서 나누기/합치기·입장·저장(바뀐 것만)·제출·AI 질문.
// 규칙이 실제로 막는지는 tests/eval-rules.test.mjs(진짜 에뮬레이터)가 시험한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { enc, dec, decFields, makeWrite, SERVER, ts, createClient, CloudError } from '../pass/eval/js/cloud/fs.js';
import { createSession, splitAnswers, joinAnswers, answerDocIds, MAX_DOC, cloudDelay, CLOUD_EVERY_MS, CLOUD_LAST_MS } from '../pass/eval/js/cloud/session.js';
import { nextNumber } from '../pass/eval/js/studentai/rules.js';
import { applyQuestions, qLabels } from '../pass/eval/js/studentai/questions.js';
import { normalizeSheet, allItems, cleanAnswers } from '../pass/eval/js/sheet.js';
import { openEval, OpenError } from '../pass/eval/js/loader.js';

// ---------------------------------------------------------------- 가짜 Firebase(fetch 자리에 끼움)
function fakeFirebase() {
    const f = { docs: new Map(), calls: [], users: 0, fail: null, refreshOk: true, now: () => new Date(f.clock()).toISOString(), clock: () => Date.now() };
    const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
    const err = (status, st, message = '') => json(status, { error: { status: st, message } });
    f.fetch = async (url, init = {}) => {
        f.calls.push(`${init.method || 'GET'} ${url.replace(/\?.*/, '')}`);
        if (f.fail === 'offline') throw new TypeError('network');
        const u = new URL(url);
        if (u.pathname.endsWith('accounts:signUp')) { f.users++; return json(200, { idToken: `ID-anon${f.users}`, refreshToken: `RT${f.users}`, localId: `anon${f.users}`, expiresIn: '3600' }); }
        if (u.pathname.endsWith('/token')) {
            if (!f.refreshOk) return err(400, '', 'INVALID_REFRESH_TOKEN');
            const rt = new URLSearchParams(init.body).get('refresh_token');
            return json(200, { id_token: `ID-${rt.replace('RT', 'anon')}`, refresh_token: rt, user_id: rt.replace('RT', 'anon'), expires_in: '3600' });
        }
        if (f.fail === 'quota') return err(429, 'RESOURCE_EXHAUSTED');
        if (f.fail === '401once') { f.fail = null; return err(401, 'UNAUTHENTICATED'); }
        const prefix = '/v1/projects/td-eval-90696/databases/(default)/documents';
        if (u.pathname === `${prefix}:commit`) {
            const writes = JSON.parse(init.body).writes;
            const staged = new Map(f.docs);
            for (const w of writes) {
                const key = w.update.name.replace(/^projects\/[^/]+\/databases\/\(default\)\/documents\//, '');
                if (f.denyPath && key.includes(f.denyPath)) return err(403, 'PERMISSION_DENIED');
                if (w.currentDocument && w.currentDocument.exists === false && staged.has(key)) return err(409, 'ALREADY_EXISTS');
                let fields = { ...w.update.fields };
                if (w.updateMask && staged.has(key)) fields = { ...staged.get(key), ...Object.fromEntries(w.updateMask.fieldPaths.filter((k) => k in fields).map((k) => [k, fields[k]])) };
                for (const t of w.updateTransforms || []) fields[t.fieldPath] = { timestampValue: f.now() };
                staged.set(key, fields);
            }
            f.docs = staged;
            return json(200, { commitTime: f.now(), writeResults: writes.map(() => ({})) });
        }
        if (u.pathname === `${prefix}:batchGet`) {
            return json(200, JSON.parse(init.body).documents.map((name) => {
                const k = name.replace(/^projects\/[^/]+\/databases\/\(default\)\/documents\//, '');
                return { readTime: f.now(), ...(f.docs.has(k) ? { found: { name, fields: f.docs.get(k), updateTime: f.now() } } : { missing: name }) };
            }));
        }
        const key = decodeURIComponent(u.pathname.slice(prefix.length + 1));
        if (key.split('/').length % 2 === 0) {
            if (!f.docs.has(key)) return err(404, 'NOT_FOUND');
            if (f.denyGet && f.denyGet.includes(key)) return err(403, 'PERMISSION_DENIED');
            return json(200, { name: `projects/x/databases/(default)/documents/${key}`, fields: f.docs.get(key), updateTime: f.now() });
        }
        const names = [...f.docs.keys()].filter((k) => k.startsWith(`${key}/`) && k.split('/').length === key.split('/').length + 1).sort();
        const start = Number(u.searchParams.get('pageToken') || 0);
        const size = f.pageSize || 300;
        const page = names.slice(start, start + size);
        return json(200, { documents: page.map((k) => ({ name: `projects/x/databases/(default)/documents/${k}`, fields: f.docs.get(k) })), ...(start + size < names.length ? { nextPageToken: String(start + size) } : {}) });
    };
    f.put = (key, data) => f.docs.set(key, Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v && v.__ts !== undefined ? { timestampValue: new Date(v.__ts).toISOString() } : enc(v)])));
    f.get = (key) => (f.docs.has(key) ? decFields(f.docs.get(key)) : undefined);
    return f;
}
const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const client = (f, storage = memStore()) => createClient({ apiKey: 'k', projectId: 'td-eval-90696' }, { fetch: f.fetch, storage });

const SAMPLE = {
    v: 1, title: '표본', pages: [{ acts: [{ items: [
        { id: 'q1', kind: 'lines' }, { id: 'info1', kind: 'info' }, { kind: 'box' },
        { id: 'ph', kind: 'photo', max: 3 }, { id: 'ai1', kind: 'ai', limit: 4, qMin: 8, qMax: 120 },
        { id: 'q1', kind: 'choice' }, { id: 'weird', kind: 'nope' }, { id: 'sub', kind: 'submit' }] }] }],
};

test('값 바꾸기: 글·정수·소수·참거짓·빈 값·목록·묶음·시각이 되돌아온다', () => {
    const v = { a: 1, b: 2.5, c: '글', d: null, e: true, f: [1, 'x', { y: 2 }], g: { h: { i: 3 } }, t: ts(1_700_000_123_456) };
    const back = decFields(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])));
    assert.deepEqual(back, { ...v, t: 1_700_000_123_456 });
    assert.equal(enc(7).integerValue, '7');
    assert.equal(dec({ unknown: 1 }), null);
});

test('쓰기 만들기: 서버 시각 칸은 transform 으로, merge 는 적은 칸만, create 는 없을 때만', () => {
    const w = makeWrite('n', { uid: 'a', at: SERVER, n: 2 }, { merge: true, create: true });
    assert.deepEqual(Object.keys(w.update.fields), ['uid', 'n']);
    assert.deepEqual(w.updateMask.fieldPaths, ['uid', 'n']);
    assert.deepEqual(w.updateTransforms, [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }]);
    assert.deepEqual(w.currentDocument, { exists: false });
});

test('답 문서 이름은 학생 페이지와 데스크가 같다(문항 번호, 사진은 -p0…)', () => {
    const sheet = normalizeSheet(SAMPLE);
    assert.deepEqual(allItems(sheet).map((i) => i.id), ['q1', 'info1', 'q3', 'ph', 'ai1', 'q1_', 'weird', 'sub']);
    assert.deepEqual(answerDocIds(sheet), ['q1', 'q3', 'ph', 'ph-p0', 'ph-p1', 'ph-p2', 'ai1', 'q1_']); // tests/test_evalcloud.py 의 SAMPLE_IDS 와 같은 값
});

test('익명 로그인: 열쇠를 저장해 같은 사람으로 계속, 못 쓰게 되면 새로, 만료(401)면 한 번 다시', async () => {
    const f = fakeFirebase();
    const st = memStore();
    const a = client(f, st);
    await a.ensureAuth();
    assert.equal(a.uid(), 'anon1');
    assert.equal(f.users, 1);
    const b = client(f, st); // 같은 기기에서 다시 열기 = 같은 열쇠
    await b.ensureAuth();
    assert.equal(b.uid(), 'anon1');
    assert.equal(f.users, 1);
    f.refreshOk = false; // 열쇠가 못 쓰게 됨 → 새로 로그인
    const c = client(f, st);
    await c.ensureAuth();
    assert.equal(f.users, 2);
    f.put('x/y', { a: 1 });
    f.fail = '401once';
    assert.deepEqual((await c.get('x/y')).a, 1);
});

test('오류는 학생이 알아볼 종류로: 없음은 null, 규칙은 denied, 한도는 quota, 인터넷 끊김은 offline', async () => {
    const f = fakeFirebase();
    const c = client(f);
    assert.equal(await c.get('evals/none'), null);
    f.put('evals/x', { a: 1 });
    f.denyGet = ['evals/x'];
    await assert.rejects(c.get('evals/x'), (e) => e instanceof CloudError && e.kind === 'denied');
    f.fail = 'quota';
    await assert.rejects(c.get('evals/x'), (e) => e.kind === 'quota' && /하루/.test(e.message));
    f.fail = 'offline';
    await assert.rejects(c.get('evals/x'), (e) => e.kind === 'offline' && /인터넷/.test(e.message));
});

test('목록은 쪽을 넘겨 모두 읽는다', async () => {
    const f = fakeFirebase();
    f.pageSize = 2;
    for (let i = 0; i < 5; i++) f.put(`evals/e/seats/S${i}/ans/q${i}`, { t: `"${i}"` });
    for (let i = 0; i < 5; i++) f.put(`evals/e/seats/S${i}`, { uid: '' });
    const c = client(f);
    assert.equal((await c.list('evals/e/seats')).length, 5);
});

test('답 나누기·합치기: 사진은 한 장씩 따로, 그림은 PNG 를 p 칸에, 되돌리면 같다', () => {
    const sheet = normalizeSheet({ v: 1, pages: [{ acts: [{ items: [{ id: 'ph', kind: 'photo', max: 3 }, { id: 'dr', kind: 'draw' }, { id: 'q', kind: 'lines' }] }] }] });
    const ans = { ph: [{ w: 2, h: 3, data: 'data:image/jpeg;base64,AAA' }, { w: 4, h: 5, data: 'data:image/jpeg;base64,BBB' }], dr: { strokes: [[1, 2]] }, q: '글' };
    const docs = splitAnswers(sheet, ans, { dr: 'data:image/png;base64,PNG' });
    assert.deepEqual([...docs.keys()], ['ph-p0', 'ph-p1', 'ph', 'dr', 'q']);
    assert.equal(docs.get('dr').p, 'data:image/png;base64,PNG');
    assert.equal(docs.get('ph-p1').t, 'data:image/jpeg;base64,BBB');
    const back = joinAnswers(sheet, [...docs].map(([id, d]) => ({ id, ...d })));
    assert.deepEqual(back, ans);
    // 사진이 줄어들면(한 장 지움) 남은 옛 문서는 무시
    const one = splitAnswers(sheet, { ...ans, ph: [ans.ph[0]] });
    const merged = joinAnswers(sheet, [...docs].map(([id, d]) => ({ id, ...d })).map((d) => (d.id === 'ph' ? { id: 'ph', t: one.get('ph').t } : d)));
    assert.equal(merged.ph.length, 1);
    // 깨진 글은 그 문항만 건너뜀
    assert.deepEqual(joinAnswers(sheet, [{ id: 'q', t: '{깨짐' }, { id: 'ph', t: '[]' }]), { ph: [] });
});

test('너무 큰 사진·그림은 문서 한계 전에 알려 준다(toobig)', () => {
    const sheet = normalizeSheet({ v: 1, pages: [{ acts: [{ items: [{ id: 'ph', kind: 'photo', max: 1 }] }] }] });
    assert.throws(() => splitAnswers(sheet, { ph: [{ w: 1, h: 1, data: 'x'.repeat(MAX_DOC + 1) }] }), (e) => e.kind === 'toobig');
});

const SHEET = { v: 1, id: 'evalaaaa1111bbbb2222', title: '시험', pages: [{ acts: [{ items: [{ id: 'q1', kind: 'lines' }, { id: 'ai1', kind: 'ai', limit: 3, qMin: 5, qMax: 50 }] }] }] };
function seedEval(f, over = {}) {
    f.put('evals/evalaaaa1111bbbb2222', { v: 1, title: '시험', status: 'open', closesAt: ts(Date.now() + 3600_000), ids: ['q1', 'ai1'], limits: { ai1: { n: 3, qMin: 5, qMax: 50 } }, ...over });
    f.put('evals/evalaaaa1111bbbb2222/pub/sheet', { json: JSON.stringify(SHEET) });
    f.put('evals/evalaaaa1111bbbb2222/seats/AAAAAA', { uid: '', status: 'new', done: 0, total: 0 });
}
const EID = 'evalaaaa1111bbbb2222';
const mk = (f, code = 'AAAAAA', o = {}) => createSession(client(f), EID, code, { aiWaitMs: 200, aiPollMs: 20, ...o });

test('입장: 열린 평가의 자리를 잡고 문항을 읽는다. 자리 주인·도장이 함께 써진다', async () => {
    const f = fakeFirebase(); seedEval(f);
    const s = mk(f);
    const e = await s.enter();
    assert.equal(e.sheetJson.title, '시험');
    assert.equal(f.get(`evals/${EID}/seats/AAAAAA`).uid, 'anon1');
    assert.equal(f.get(`evals/${EID}/members/anon1`).code, 'AAAAAA');
});

test('입장: 없는 평가·열리지 않음·마감·코드 문제는 학생이 알아볼 말로', async () => {
    let f = fakeFirebase();
    await assert.rejects(mk(f).enter(), (e) => e.kind === 'notfound' && /찾지 못/.test(e.message));
    f = fakeFirebase(); seedEval(f, { status: 'draft' });
    await assert.rejects(mk(f).enter(), (e) => e.kind === 'notopen');
    f = fakeFirebase(); seedEval(f, { status: 'closed' });
    await assert.rejects(mk(f).enter(), (e) => e.kind === 'closed' && /마감/.test(e.message));
    f = fakeFirebase(); seedEval(f, { closesAt: ts(Date.now() - 1000) });
    await assert.rejects(mk(f).enter(), (e) => e.kind === 'closed');
    f = fakeFirebase(); seedEval(f); f.denyPath = '/seats/';
    await assert.rejects(mk(f, 'AAAAAA').enter(), (e) => e.kind === 'code' && /인증코드/.test(e.message));
});

test('입장: 태블릿 시계가 빠르거나 느려도 마감은 서버 시각으로 본다', async () => {
    const HOUR = 3600_000;
    const open = async (deviceOff, closesIn) => {
        const f = fakeFirebase(); seedEval(f, { closesAt: ts(Date.now() + closesIn) });
        const c = createClient({ apiKey: 'k', projectId: 'td-eval-90696' }, { fetch: f.fetch, storage: memStore(), now: () => Date.now() + deviceOff });
        const s = createSession(c, EID, 'AAAAAA');
        await s.enter();
        assert.ok(Math.abs(s.now() - Date.now()) < 2000, '서버 시각');
    };
    await open(1.5 * HOUR, HOUR);    // 90분 빠른 태블릿: 전에는 '마감됐어요'
    await open(-1.5 * HOUR, HOUR);
    await assert.rejects(open(-1.5 * HOUR, -60_000), (e) => e.kind === 'closed'); // 느린 태블릿도 마감은 마감
});

test('서버 시계: 저장할 때마다 다시 맞추고, 그 사이는 기기 시계를 고쳐도 흐른 시간만 더한다', async () => {
    const f = fakeFirebase(); seedEval(f);
    let mono = 0, dev = 5;
    f.clock = () => 1_800_000_000_000;
    const c = createClient({ apiKey: 'k', projectId: 'td-eval-90696' }, { fetch: f.fetch, storage: memStore(), now: () => dev, mono: () => mono });
    assert.equal(c.serverNow(), 5); // 아직 모르면 기기 시각
    assert.equal((await c.getTimed(`evals/${EID}`)).title, '시험');
    assert.equal(await c.getTimed('evals/none'), null);
    mono += 1000; dev += 9e9;
    assert.equal(c.serverNow(), 1_800_000_001_000);
});

test('저장: 바뀐 답만 올리고, 진행 칸·기록을 고치고, 다시 불러오면 같다', async () => {
    const f = fakeFirebase(); seedEval(f);
    const s = mk(f); await s.enter();
    const sheet = normalizeSheet(SHEET);
    const calls = () => f.calls.filter((c) => c.includes(':commit')).length;
    await s.save(sheet, { q1: '답', ai1: { log: [], used: 0, ack: false } }, { away: 1, awayMs: 3000, pa: 0, big: 0 });
    assert.equal(JSON.parse(f.get(`evals/${EID}/seats/AAAAAA/ans/q1`).t), '답');
    const seat = f.get(`evals/${EID}/seats/AAAAAA`);
    assert.deepEqual([seat.status, seat.done, seat.trace.away], ['writing', 1, 1]);
    const first = f.docs.get(`evals/${EID}/seats/AAAAAA/ans/q1`);
    await s.save(sheet, { q1: '답', ai1: { log: [], used: 0, ack: false } }, { away: 1, awayMs: 3000, pa: 0, big: 0 });
    assert.equal(f.docs.get(`evals/${EID}/seats/AAAAAA/ans/q1`), first); // 안 바뀌면 다시 안 씀
    const again = await s.load(sheet);
    assert.equal(again.answers.q1, '답');
    assert.equal(again.trace.away, 1);
    assert.ok(calls() >= 2);
});

test('저장: 답도 진행·기록도 그대로면 클라우드에 아예 안 보낸다(쓰기 0번), 하나라도 바뀌면 보낸다', async () => {
    const f = fakeFirebase(); seedEval(f);
    const s = mk(f); await s.enter();
    const sheet = normalizeSheet(SHEET);
    const commits = () => f.calls.filter((c) => c.includes(':commit')).length;
    const tr = { away: 1, awayMs: 3000, pa: 0, big: 0 };
    const first = await s.save(sheet, { q1: '답' }, tr);
    const n = commits();
    const same = await s.save(sheet, { q1: '답' }, { ...tr });
    assert.equal(commits(), n); // 같은 내용 → 안 보냄
    assert.equal(same.skipped, true);
    assert.equal(same.at, first.at); // '전달됨' 시각은 마지막으로 보낸 때 그대로
    await s.save(sheet, { q1: '답' }, { ...tr, away: 2 }); // 다른 화면으로 나간 기록만 바뀜 → 보냄
    assert.equal(commits(), n + 1);
    assert.equal(f.get(`evals/${EID}/seats/AAAAAA`).trace.away, 2);
    await s.save(sheet, { q1: '답2' }, { ...tr, away: 2 }); // 답이 바뀜 → 보냄
    assert.equal(commits(), n + 2);
    await s.save(sheet, { q1: '답2' }, { ...tr, away: 2 }, { submit: true, force: true }); // 제출은 늘 보냄
    assert.equal(commits(), n + 3);
    assert.equal(f.get(`evals/${EID}/seats/AAAAAA`).status, 'submitted');
});

test('저장: 다시 들어와 불러온 뒤 그대로면 다시 안 보낸다', async () => {
    const f = fakeFirebase(); seedEval(f);
    const sheet = normalizeSheet(SHEET);
    const tr = { away: 0, awayMs: 0, pa: 0, big: 0 };
    const box = memStore(); // 같은 기기 = 같은 익명 로그인 열쇠
    const s1 = createSession(client(f, box), EID, 'AAAAAA'); await s1.enter();
    await s1.save(sheet, { q1: '답' }, tr);
    const s2 = createSession(client(f, box), EID, 'AAAAAA'); await s2.enter(); // 새로 고침·다시 들어옴
    const loaded = await s2.load(sheet);
    const n = f.calls.filter((c) => c.includes(':commit')).length;
    const r = await s2.save(sheet, loaded.answers, loaded.trace);
    assert.equal(r.skipped, true);
    assert.equal(f.calls.filter((c) => c.includes(':commit')).length, n);
});

test('저장 간격: 평소 2분, 마감 5분 전부터 30초, 마감 시각을 모르면 2분', () => {
    const now = Date.UTC(2026, 11, 9, 0, 0, 0);
    assert.equal(CLOUD_EVERY_MS, 120_000);
    assert.equal(CLOUD_LAST_MS, 30_000);
    assert.equal(cloudDelay(now, now + 60 * 60_000), CLOUD_EVERY_MS);
    assert.equal(cloudDelay(now, now + 5 * 60_000 + 1), CLOUD_EVERY_MS);
    assert.equal(cloudDelay(now, now + 5 * 60_000), CLOUD_LAST_MS);
    assert.equal(cloudDelay(now, now + 1000), CLOUD_LAST_MS);
    assert.equal(cloudDelay(now, now - 1000), CLOUD_LAST_MS); // 마감 지남(규칙이 막지만 재시도는 짧게)
    assert.equal(cloudDelay(now, 0), CLOUD_EVERY_MS);
    assert.equal(cloudDelay(now, undefined), CLOUD_EVERY_MS);
});

test('저장은 한 번에 하나씩 차례로, 실패하면 다음에 다시 보낸다', async () => {
    const f = fakeFirebase(); seedEval(f);
    const s = mk(f); await s.enter();
    const sheet = normalizeSheet(SHEET);
    f.fail = 'offline';
    await assert.rejects(s.save(sheet, { q1: '가' }, {}), (e) => e.kind === 'offline');
    f.fail = null;
    await s.save(sheet, { q1: '가' }, {}); // 실패했던 답이 이번에 올라감
    assert.equal(JSON.parse(f.get(`evals/${EID}/seats/AAAAAA/ans/q1`).t), '가');
    const both = await Promise.all([s.save(sheet, { q1: '나' }, {}), s.save(sheet, { q1: '다' }, {})]);
    assert.equal(both.length, 2);
    assert.equal(JSON.parse(f.get(`evals/${EID}/seats/AAAAAA/ans/q1`).t), '다');
});

test('제출: 상태 submitted·제출 시각·모든 답을 한 번에, 다시 제출도 된다', async () => {
    const f = fakeFirebase(); seedEval(f);
    const s = mk(f); await s.enter();
    const sheet = normalizeSheet(SHEET);
    const r = await s.save(sheet, { q1: '최종' }, { away: 0 }, { submit: true, force: true });
    assert.ok(r.at > 0);
    const seat = f.get(`evals/${EID}/seats/AAAAAA`);
    assert.equal(seat.status, 'submitted');
    assert.ok(seat.submittedAt > 0);
    await s.save(sheet, { q1: '최종2' }, {}, { submit: true, force: true });
    assert.equal(JSON.parse(f.get(`evals/${EID}/seats/AAAAAA/ans/q1`).t), '최종2');
});

test('AI 질문: 기록하고 답을 기다린다 — 답이 오면 글, 안 오면 kept, 못 보내면 kept === false', async () => {
    const f = fakeFirebase(); seedEval(f);
    const s = mk(f); await s.enter();
    const qid = `evals/${EID}/qs/AAAAAA~1`;
    setTimeout(() => { f.put(qid, { ...f.get(qid), st: 'answered', a: '힌트' }); }, 60);
    let sent = 0;
    assert.deepEqual(await s.askAI('ai1', '첫 질문입니다', { n: 1, ms: 1234, pa: 1, big: 0 }, () => { sent++; }), { a: '힌트' });
    assert.equal(sent, 1); // 전달된 순간 한 번(화면이 바로 저장)
    assert.deepEqual([f.get(qid).n, f.get(qid).item, f.get(qid).text, f.get(qid).ms, f.get(qid).pa], [1, 'ai1', '첫 질문입니다', 1234, 1]);
    await assert.rejects(s.askAI('ai1', '둘째 질문입니다', { n: 2, ms: 0 }), (e) => e.kind === 'noanswer' && e.kept === true);
    setTimeout(() => { f.put(`evals/${EID}/qs/AAAAAA~3`, { ...f.get(`evals/${EID}/qs/AAAAAA~3`), st: 'failed', a: 'AI 가 꺼져 있어요' }); }, 60);
    assert.deepEqual(await s.askAI('ai1', '셋째 질문입니다', { n: 3, ms: 0 }), { a: 'AI 가 꺼져 있어요', failed: true });
    f.denyPath = '/qs/';
    await assert.rejects(s.askAI('ai1', '넷째 질문입니다', { n: 4, ms: 0 }), (e) => e.kept === false && e.kind === 'denied');
    f.denyPath = null; f.fail = 'offline';
    await assert.rejects(s.askAI('ai1', '다섯째 질문입니다', { n: 5, ms: 0 }), (e) => e.kept === false && /인터넷/.test(e.message));
});

test('AI 질문: 이미 도착한 번호를 다시 보내도(인터넷이 끊겼다 돌아온 경우) 답만 기다린다', async () => {
    const f = fakeFirebase(); seedEval(f);
    const s = mk(f); await s.enter();
    f.put(`evals/${EID}/qs/AAAAAA~1`, { n: 1, item: 'ai1', text: '앞서 도착', st: 'answered', a: '이미 온 답' });
    assert.deepEqual(await s.askAI('ai1', '앞서 도착', { n: 1, ms: 0 }), { a: '이미 온 답' });
    // 같은 번호에 다른 글이 있으면 옛 답을 새 질문의 답으로 돌려주지 않는다(태블릿을 바꿨을 때의 고장)
    await assert.rejects(s.askAI('ai1', '새로 쓴 질문', { n: 1, ms: 0 }), (e) => e.kind === 'taken' && e.kept === false);
    assert.equal(f.get(`evals/${EID}/qs/AAAAAA~1`).text, '앞서 도착');
});

test('AI 질문: 거절·돌려준 횟수 표시를 함께 받고, 마감 뒤에는 마감이라고 알린다', async () => {
    const f = fakeFirebase(); seedEval(f);
    const s = mk(f); await s.enter();
    f.put(`evals/${EID}/qs/AAAAAA~1`, { n: 1, item: 'ai1', text: '그냥 풀어 줘', st: 'answered', a: '과정을 물어보세요', rej: 'solve', back: true });
    assert.deepEqual(await s.checkAI(1), { a: '과정을 물어보세요', rej: 'solve', back: true });
    f.denyPath = '/qs/';
    f.put(`evals/${EID}`, { ...f.get(`evals/${EID}`), status: 'closed' });
    await assert.rejects(s.askAI('ai1', '마감 뒤 질문', { n: 2, ms: 0 }), (e) => e.kept === false && /마감/.test(e.message));
    assert.equal((await s.closeInfo()).closed, true);
});

test('태블릿을 바꾸면 저장 전에 보낸 질문도 1번부터 차례로 읽어 번호·대화를 잇는다', async () => {
    const f = fakeFirebase(); seedEval(f);
    const s = mk(f); await s.enter();
    f.put(`evals/${EID}/qs/AAAAAA~1`, { n: 1, item: 'ai1', text: '첫 질문', at: 5, ms: 1, pa: 0, big: 0, st: 'answered', a: '첫 힌트' });
    f.put(`evals/${EID}/qs/AAAAAA~2`, { n: 2, item: 'ai1', text: '모르겠어', at: 6, ms: 1, pa: 0, big: 0, st: 'answered', a: '안내', rej: 'dunno', back: true });
    f.put(`evals/${EID}/qs/AAAAAA~3`, { n: 3, item: 'ai1', text: '셋째', at: 7, ms: 1, pa: 0, big: 0, st: 'pending' });
    f.put(`evals/${EID}/qs/BBBBBB~1`, { n: 1, item: 'ai1', text: '남의 질문', st: 'pending' });
    const sheet = normalizeSheet(SAMPLE);
    const got = await s.load(sheet); // 저장된 답은 하나도 없음
    assert.deepEqual(got.questions.map((q) => q.text), ['첫 질문', '모르겠어', '셋째']);
    const a = applyQuestions(sheet, got.answers, got.questions);
    assert.equal(a.ai1.used, 3);
    assert.equal(nextNumber(sheet, a), 4);
    assert.deepEqual([...qLabels(sheet, a)], [[1, 1], [3, 2]]); // 거절을 뺀 Q1·Q2
    assert.deepEqual(a.ai1.log.at(-1).wait, true);
    // 다시 맞춰도 같고(한 번 더 저장하지 않게), 클라우드에 없는 질문은 뺀다
    const more = { ai1: { ...a.ai1, log: [...a.ai1.log, { r: 'me', t: '보내다 끊긴 것', n: 4 }], used: 4 } };
    assert.deepEqual(cleanAnswers(sheet, applyQuestions(sheet, more, got.questions)).ai1, cleanAnswers(sheet, a).ai1);
});

test('AI 질문: 늦게 온 답은 checkAI 로 한 번 더 읽어 받는다(학생 화면 [답 다시 확인])', async () => {
    const f = fakeFirebase(); seedEval(f);
    const s = mk(f); await s.enter();
    await assert.rejects(s.askAI('ai1', '늦는 질문입니다', { n: 1, ms: 0 }), (e) => e.kind === 'noanswer');
    assert.equal(await s.checkAI(1), null);
    f.put(`evals/${EID}/qs/AAAAAA~1`, { ...f.get(`evals/${EID}/qs/AAAAAA~1`), st: 'answered', a: '늦은 답' });
    assert.deepEqual(await s.checkAI(1), { a: '늦은 답' });
});

test('loader: 데모는 클라우드 없이, 평가 번호가 이상하면 쉬운 말로, 실제 평가는 입장해 문항·저장·제출을 돌려준다', async () => {
    const demo = await openEval('demo', 'abcd');
    assert.equal(demo.cloud, null);
    await assert.rejects(openEval('demo', 'ab'), (e) => e instanceof OpenError && e.code === 'short');
    await assert.rejects(openEval('bad id!', 'abcdef'), (e) => e.code === 'bad-id');
    const f = fakeFirebase(); seedEval(f);
    const r = await openEval(EID, 'aaa-aaa', { fetch: f.fetch, storage: memStore() });
    assert.equal(r.demo, false);
    assert.equal(r.sheet.title, '시험');
    assert.equal(r.meta, '인증코드 AAAAAA');
    const sub = await r.submit({ answers: { q1: '내 답' }, drawings: {}, trace: { away: 0, awayMs: 0, pa: 0, big: 0 } });
    assert.ok(sub.at > 0);
    assert.equal(f.get(`evals/${EID}/seats/AAAAAA`).status, 'submitted');
    const saved = await r.cloud.load();
    assert.equal(saved.answers.q1, '내 답');
    assert.ok(saved.submittedAt > 0);
});

// 새 판이 나간 직후 브라우저에 옛 rules.js·index.js 가 잠깐 남아 있을 수 있음: 옛 파일에 없는 이름을 가져오면 화면이 통째로 빔(2027-01-01 확인)
test('옛 파일이 남아도 화면이 비지 않게: rules.js·index.js 에서는 예전부터 있던 이름만 가져온다', async () => {
    const { readFileSync } = await import('node:fs');
    const had = new Set(['mount', 'AI_DEFAULTS', 'AI_NOTE', 'normalizeAiSettings', 'aiItems', 'usedTotal', 'nextNumber']);
    for (const f of ['main.js', 'sheet.js', 'render.js', 'loader.js', 'cloud/session.js', 'studentai/chat.js', 'studentai/index.js', 'studentai/questions.js']) {
        const src = readFileSync(new URL(`../pass/eval/js/${f}`, import.meta.url), 'utf8');
        for (const m of src.matchAll(/(?:import|export)\s*\{([^}]*)\}\s*from\s*'[^']*\/(?:rules|index)\.js'/g)) {
            for (const n of m[1].split(',').map((x) => x.trim().split(' ')[0]).filter(Boolean)) assert.ok(had.has(n), `${f}: ${n} 은 studentai/questions.js 에서 가져오세요`);
        }
    }
});
