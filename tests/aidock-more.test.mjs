// AI 채팅창: 끝까지 못 쓴 답의 [이어서 쓰기]·기다리는 동안 [그만]·날짜 줄과 시각 (2026-12-28). 서버 답은 모두 가짜.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const OLD = '(※ 답변이 길어 출력 한도에서 멈췄습니다. "이어서 써 줘"라고 입력하면 계속 작성합니다.)';
const sent = [];
let answers = [];
let saved = [];
const dom = installDom((method, path, body) => {
    if (method === 'POST') sent.push({ path, body });
    if (path === '/api/ai/chat/plan') return { match: false };
    if (path === '/api/ai/chat' || path === '/api/ai/question') return answers.shift();
    if (path === '/api/ai/chat/log' && method === 'GET') return { save: true, convs: [], conv: 'cold1', turns: saved };
    return {};
});
saved = [{ q: '옛 질문', a: `- 하나\n\n${OLD}`, at: '2025-03-04 09:12:33', screen: 0, kind: 'ai', note: '' }];
const { store } = await import('../web/js/store.js');
store.settings = { ai_enabled: true, ai_external_ok: true, ai_work_provider: 'anthropic' };
await import('../web/js/aidock.js');
const { dayLine } = await import('../web/js/aidock-time.js');
const dock = dom.byId('dock');
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async f => { for (let i = 0; i < 150 && !f(); i++) await wait(20); return f(); };
const log = () => dock.querySelector('.dock-log');
const button = (node, name) => node.querySelectorAll('button').find(b => b.textContent === name);
const chatAsks = () => sent.filter(s => s.path === '/api/ai/chat' || s.path === '/api/ai/question');

test('저장한 끊긴 답: 옛 안내 글 대신 [이어서 쓰기], 날짜 줄과 답 시각', async () => {
    assert.ok(await until(() => log().querySelectorAll('.dock-msg').length === 2));
    const [me, ai] = log().querySelectorAll('.dock-msg');
    assert.equal(log().querySelector('.dock-day').textContent, '2025년 3월 4일 화요일');
    assert.equal(ai.querySelector('.dock-time').textContent, '09:12');
    assert.equal(me.querySelector('.dock-time'), null);   // 질문한 때는 저장돼 있지 않음
    assert.doesNotMatch(ai.querySelector('.dock-text').textContent, /이어서 써 줘/);
    answers = [{ text: '- 하나\n- 둘' }];
    button(ai, '이어서 쓰기').click();
    assert.ok(await until(() => !button(ai, '이어서 쓰기')));
    assert.equal(chatAsks().at(-1).body.more, '- 하나');
    assert.match(ai.querySelector('.dock-text').textContent, /둘/);
    const fix = sent.filter(s => s.path === '/api/ai/chat/log').at(-1).body;
    assert.deepEqual([fix.fix, fix.a, fix.q], [true, '- 하나\n- 둘', '옛 질문']);
});

test('새 답이 끊겼으면 같은 말풍선에 이어 붙고, 기다리는 동안은 [그만]', async () => {
    let give;
    answers = [new Promise(r => { give = r; }), { text: '가나다라' }];
    const send = dock.querySelector('.dock-send').querySelectorAll('button').at(-1);
    dock.querySelector('.dock-input').querySelector('textarea').value = '가짜 질문';
    send.click();
    assert.ok(await until(() => send.textContent === '그만'));
    const run = chatAsks().at(-1).body.run;
    send.click();
    assert.ok(await until(() => sent.some(s => s.path === '/api/ai/chat/stop')));
    assert.equal(sent.find(s => s.path === '/api/ai/chat/stop').body.run, run);
    give({ text: '가나', cut: true });
    assert.ok(await until(() => send.textContent === '보내기' && !send.disabled));
    const ai = log().querySelectorAll('.dock-msg').at(-1), count = log().querySelectorAll('.dock-msg').length;
    assert.match(ai.querySelector('.dock-time').textContent, /^\d\d:\d\d$/);
    assert.equal(log().querySelectorAll('.dock-day').length, 2);
    button(ai, '이어서 쓰기').click();
    assert.ok(await until(() => ai.querySelector('.dock-text').textContent.includes('가나다라')));
    assert.equal(chatAsks().at(-1).body.more, '가나');
    assert.equal(log().querySelectorAll('.dock-msg').length, count);
    assert.equal(button(ai, '이어서 쓰기'), undefined);
});

test('날짜 줄 글: 올해는 해를 빼고', () => {
    const y = new Date().getFullYear();
    assert.match(dayLine(`${y}-12-28`), /^12월 28일 .요일$/);
    assert.equal(dayLine('2020-01-02'), '2020년 1월 2일 목요일');
});
