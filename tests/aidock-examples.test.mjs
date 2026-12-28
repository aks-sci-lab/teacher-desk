// AI 채팅창 예시 문장을 진짜 채팅창 코드(web/js/aidock.js)에 하나씩 보내 봄 (2026-12-22).
// "협의회 회의록 양식 찾아줘"가 정의 안 된 이름 하나 때문에 아무 반응 없이 멈췄는데, 문법 시험(node --check)은 못 잡았음.
// 서버 답은 예시의 to 대로 흉내 냄 — 서버가 정말 그렇게 알아듣는지는 tests/test_aidock_examples.py
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';
import { EXAMPLES } from '../web/js/aidock-examples.js';

const PLANS = {
    event: { kind: 'event', date: '2026-12-23', time: '15:00', event_kind: 'event', category: '회의', text: '학년 협의회', warn: [] },
    cool: { kind: 'cool', to: '김가온', title: '회의', body: '회의 자료 보냈습니다', reply_to: null, warn: [] },
    absence: { kind: 'absence', student_number: 7, student_name: '이하늘', absence_type: '질병', reason: '질병(병결)', start_date: '2026-12-01', end_date: '2026-12-01', days: 1, warn: [] },
    doc: { kind: 'doc', task: '현장체험학습 가정통신문', request: '현장체험학습 가정통신문 써 줘', from: '', where: 'new', go: true, files: [], left: 0, warn: [] },
    open: { kind: 'open', view: 'tidy', label: '🧹 정리' },
};
const FOUND = { match: true, form: true, year: null, indexed: 1, can_open: true,
    files: [{ path: '협의회/회의록 양식.hwpx', name: '회의록 양식.hwpx', dir: '협의회', year: 2026, summary: '회의록' }] };

let to = 'ai';          // 지금 보내는 문장을 서버가 어떻게 알아들었다고 할지
let found = FOUND;
let reply = null;         // 일정을 넣을 때 서버가 다르게 답하게 (되풀이·이미 있음)
const posts = [];       // 일정에 넣은·고친·지운 요청
const writes = [];      // 문서 쓰기 요청
let made = { file: '현장체험학습 안내.hwpx', title: '현장체험학습 안내', text: '초안 첫 줄\n초안 둘째 줄', refs: [], said: [], model: 'fake', left: 0 };
const errors = [];      // 사용 기록으로 간 화면 오류
const dom = installDom((method, path, body, search) => {
    if (path === '/api/ai/chat/plan') return PLANS[to] ? { match: true, plan: PLANS[to] } : { match: false };
    if (path === '/api/filetags/find') return to === 'find' ? found : { match: false };
    if (path === '/api/ai/chat' || path === '/api/ai/question') return { text: '가짜 AI 답', model: 'fake', sources: [] };
    if (path.startsWith('/api/events') && method !== 'GET') { posts.push({ method, path, body, search }); return { id: 31, ...body, ...(method === 'POST' ? reply : null) }; }
    if (path === '/api/docmake/write') { writes.push(body); return made; }
    if (path === '/api/log/client') errors.push(...body.events.filter(e => e.kind === 'error'));
    return {};
});
const { store } = await import('../web/js/store.js');
store.settings = { ai_enabled: true, ai_external_ok: true, ai_work_provider: 'claude_cli' };
await import('../web/js/aidock.js');
const dock = dom.byId('dock');
const wait = ms => new Promise(r => setTimeout(r, ms));

async function sendText(text) {
    const box = dock.querySelector('.dock-input').querySelector('textarea');
    box.value = text;
    const log = dock.querySelector('.dock-log');
    const before = new Set(log.querySelectorAll('.dock-msg'));   // 문서가 열리면 그 문서의 대화로 바뀌므로 수가 아니라 새 말풍선인지로 봄
    errors.length = 0;
    dock.querySelector('.dock-send').querySelectorAll('button').find(b => b.textContent === '보내기').click();
    let msgs = [];
    for (let i = 0; i < 150; i++) {   // 답(또는 카드)이 나올 때까지, 길어도 3초
        await wait(20);
        msgs = log.querySelectorAll('.dock-msg');
        if (msgs.length && !before.has(msgs.at(-1)) && msgs.at(-1).classList.contains('ai') && !msgs.at(-1).classList.contains('wait')) break;
    }
    return { added: msgs.filter(m => !before.has(m)).length, last: msgs.at(-1), box };
}

test('빈 채팅창에 예시 문장이 모두 단추로 보인다', () => {
    const shown = dock.querySelector('.dock-examples').querySelectorAll('button').map(b => b.textContent);
    assert.deepEqual(shown, EXAMPLES.map(e => e.text));
});

for (const ex of EXAMPLES) {
    test(`예시 "${ex.text}" 를 보내면 답이 나온다`, async () => {
        to = ex.to;
        const { added, last } = await sendText(ex.text);
        assert.ok(added > 0, '채팅창에 아무것도 안 나옴');
        assert.deepEqual(errors, []);
        assert.ok(!last.classList.contains('err'), last.textContent);
        if (ex.to === 'ai') assert.match(last.textContent, /가짜 AI 답/);
        else if (ex.to === 'find') assert.equal(last.querySelectorAll('.dock-file').length, 1);
        else if (ex.to === 'doc') {
            assert.match(last.textContent, /현장체험학습 안내\.hwpx.*열었어요/);
            assert.doesNotMatch(last.textContent, /초안 첫 줄/, '시안을 말풍선에 늘어놓음');
            assert.equal(writes.at(-1).request, ex.text);
            const { activeTabInfo } = await import('../web/js/shell.js');
            assert.match(activeTabInfo()?.doc?.key || '', /현장체험학습 안내\.hwpx/, '문서가 안 열림');
        } else if (ex.to === 'open') assert.match(last.textContent, /열었습니다/);
        else assert.ok(last.querySelector('.dock-card'), '카드가 없음');
    });
}

test('날짜와 내용이 분명한 일정은 바로 넣고 [되돌리기]·[고치기], 주말이면 카드로 먼저 (12-25 업무 흐름 규칙 9)', async () => {
    const card = m => m.querySelector('.dock-card');
    const btn = (m, t) => m.querySelectorAll('button').find(b => b.textContent === t);
    const until = async ok => { for (let i = 0; i < 100 && !ok(); i++) await wait(10); assert.ok(ok()); };
    to = 'event';
    posts.length = 0;
    const sure = (await sendText('내일 3시 학년 협의회 일정 넣어 줘')).last;
    await until(() => btn(sure, '되돌리기'));
    assert.deepEqual(posts.map(p => [p.method, p.path, p.body.date, p.body.time]), [['POST', '/api/events', '2026-12-23', '15:00']]);
    assert.ok(card(sure).querySelector('.dock-card-form').hidden);
    btn(sure, '고치기').click();
    assert.ok(!card(sure).querySelector('.dock-card-form').hidden);
    btn(sure, '고친 대로 저장').click();
    await until(() => posts.length === 2);
    assert.deepEqual([posts[1].method, posts[1].path], ['PATCH', '/api/events/31']);   // 하나 더 넣지 않고 넣은 것을 고침
    assert.deepEqual(posts[1].body.from, { date: posts[0].body.date, text: posts[0].body.text });
    await until(() => btn(sure, '되돌리기'));
    btn(sure, '되돌리기').click();
    await until(() => posts.length === 3);
    assert.deepEqual([posts[2].method, posts[2].path + posts[2].search], ['DELETE', `/api/events/31?date=2026-12-23&text=${encodeURIComponent(posts[1].body.text)}`]);
    PLANS.event.warn = ['토요일입니다.'];
    const unsure = (await sendText('토요일 3시 학년 협의회 일정 넣어 줘')).last;
    await wait(60);
    PLANS.event.warn = [];
    assert.equal(posts.length, 3);
    assert.ok(!card(unsure).querySelector('.dock-card-form').hidden);
    assert.ok(btn(unsure, '넣기'));
});

test('이미 있는 일정은 알려 주기만, 매주는 묻고 되돌리면 넣은 날 모두 지움 (12-28 점검 A31·A32)', async () => {
    const btn = (m, t) => m.querySelectorAll('button').find(b => b.textContent === t);
    const until = async ok => { for (let i = 0; i < 100 && !ok(); i++) await wait(10); assert.ok(ok()); };
    to = 'event';
    posts.length = 0;
    reply = { id: 7, already: true };
    const twice = (await sendText('내일 3시 학년 협의회 일정 넣어 줘')).last;
    await until(() => /이미 달력에 있어요/.test(twice.textContent));
    assert.equal(posts[0].body.same_ok, false);
    assert.ok(!btn(twice, '되돌리기') && btn(twice, '달력 열기'));
    assert.ok(twice.querySelector('.dock-card-form').hidden);

    posts.length = 0;
    PLANS.event.repeat = { days: 7, name: '매주', until: '2027-01-06' };
    reply = { ids: [31, 32, 33], dates: ['2026-12-23', '2026-12-30', '2027-01-06'], last: '2027-01-06', skipped: 0 };
    const weekly = (await sendText('매주 수요일 3시 학년 협의회 일정 넣어 줘')).last;
    await wait(60);
    assert.equal(posts.length, 0);   // 바로 넣지 않고 여쭘
    assert.match(weekly.textContent, /매주 · 언제까지 되풀이/);
    btn(weekly, '넣기').click();
    await until(() => btn(weekly, '되돌리기'));
    assert.deepEqual(posts[0].body.repeat, { days: 7, until: '2027-01-06' });
    assert.match(weekly.textContent, /3번\(1\/6\(수\)까지\) 일정에 넣었습니다/);
    btn(weekly, '되돌리기').click();
    await until(() => posts.length === 4);
    assert.deepEqual(posts.slice(1).map(p => (p.path + p.search).split('&')[0]), ['/api/events/31?date=2026-12-23', '/api/events/32?date=2026-12-30', '/api/events/33?date=2027-01-06']);
    delete PLANS.event.repeat;
    reply = null;
});

test('"찾아줘" 는 맞는 파일이 없거나 업무 폴더를 안 읽었어도 까닭을 말한다', async () => {
    to = 'find';
    found = { ...FOUND, files: [] };
    assert.match((await sendText('없는 문서 찾아줘')).last.textContent, /못 찾았습니다/);
    found = { ...FOUND, files: [], indexed: 0 };
    assert.match((await sendText('없는 문서 찾아줘')).last.textContent, /아직 읽지 않았습니다/);
    found = FOUND;
});

test('처리하다 오류가 나면 우리말로 알리고, 쓴 글을 돌려놓고, 기록에 남긴다', async () => {
    to = 'find';
    found = { match: true };   // files 가 없는 답 → 화면 코드 안에서 오류
    const { last, box } = await sendText('회의록 양식 찾아줘');
    found = FOUND;
    assert.ok(last.classList.contains('err'));
    assert.match(last.textContent, /멈췄어요/);
    assert.doesNotMatch(last.textContent, /undefined/);
    assert.equal(box.value, '회의록 양식 찾아줘');
    assert.equal(errors.length, 1);
    to = 'ai';
    assert.match((await sendText('다시 물어봄')).last.textContent, /가짜 AI 답/);   // 그 뒤에도 채팅은 됨
});
