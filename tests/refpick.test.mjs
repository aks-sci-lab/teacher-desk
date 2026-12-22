// AI 참고 파일 고르기 (web/js/refpick.js, 선생님 2026-12-22 공통 규칙) — 진짜 채팅창 코드에 질문을 보내 봄
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const f = (name, mtime, more = {}) => ({ path: `교육과정/${name}`, name, dir: '교육과정', mtime, year: 2026, why: ["이름에 '편제표'"], preset: false, ...more });
const FILES = [f('가 편제표.xlsx', 100, { preset: true }), f('나 편제표.xlsx', 300), f('다 편제표.xlsx', 900, { empty: true }), f('라 편제표.xlsx', 200)];
let files = FILES, broken = false, plain = 0;
const chats = [];
const dom = installDom((method, path, body) => {
    if (path === '/api/ai/chat/plan' || path === '/api/filetags/find') return { match: false };
    if (path === '/api/ai/refs') { return { need: /분석|검토/.test(body.question), asks: true, files: files.map(x => ({ ...x })) }; }
    if (path === '/api/ai/question') { plain++; return { text: '답' }; }
    if (path === '/api/ai/chat/extract-path') return broken ? null : { name: body.path.split('/').pop(), kind: '엑셀', chars: 5000, text: '표', truncated: false };
    if (path === '/api/ai/chat') { chats.push(body); return { text: '답', model: 'fake', sources: [], attached: (body.attachments || []).map(a => ({ name: a.name, chars: 5000, sent: 1200 })) }; }
    return {};
});
const { store } = await import('../web/js/store.js');
store.settings = { ai_enabled: true, ai_external_ok: true, ai_work_provider: 'claude_cli', folderdoc_folder: '/w' };
const { sortFiles } = await import('../web/js/recsort.js');
await import('../web/js/aidock.js');
const dock = dom.byId('dock');
const log = () => dock.querySelector('.dock-log');
const wait = async ok => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 20)); };
const press = (root, re) => root.querySelectorAll('button').find(b => re.test(b.textContent)).click();
const card = () => log().querySelector('.rfp-card');
async function send(text) {
    dock.querySelector('.dock-input').querySelector('textarea').value = text;
    press(dock.querySelector('.dock-send'), /^보내기$/);
}

test('최신 순은 받은 목록 안에서 날짜순, 내용 없는 파일은 늘 맨 뒤', () => {
    assert.deepEqual(sortFiles(FILES, 'new').map(x => x.name[0]), ['나', '라', '가', '다']);
    assert.deepEqual(sortFiles(FILES, 'rel').map(x => x.name[0]), ['가', '나', '라', '다']);
});

test('분석 질문이면 카드가 먼저 뜨고, 탭을 바꿔도 고른 것이 남고, 고른 파일로만 묻는다', async () => {
    await send('편제표 분석해줘');
    await wait(card);
    assert.equal(chats.length, 0);
    press(card(), /최신 순/);
    const rows = card().querySelectorAll('.rfp-row');
    assert.match(rows[0].textContent, /나 편제표/);
    assert.equal(rows.find(r => /가 편제표/.test(r.textContent)).querySelector('input').checked, true);
    press(card(), /고른 파일 1개로 답 받기/);
    await wait(() => chats.length);
    assert.deepEqual(chats[0].attachments.map(a => a.name), ['가 편제표.xlsx']);
    assert.equal(chats[0].folder, false);
    await wait(() => log().querySelector('.rfp-used'));
    assert.match(log().querySelector('.rfp-used').textContent, /가 편제표\.xlsx \(5,000자 중 관련된 1,200자\)/);
    assert.equal(card(), null);
});

test('이어지는 질문은 고른 파일로 바로 답하고, 다른 자료 이야기면 다시 묻는다', async () => {
    await send('편제표 다시 검토해줘');
    await wait(() => chats.length === 2);
    assert.deepEqual(chats[1].attachments.map(a => a.name), ['가 편제표.xlsx']);
    files = [f('계획서.hwp', 5, { preset: true })];
    await send('계획서 검토해줘');
    await wait(card);
    press(card(), /고른 파일 1개로/);
    await wait(() => chats.length === 3);
    assert.deepEqual(chats[2].attachments.map(a => a.name), ['계획서.hwp']);
});

test('파일 없이 물으면 답에 그렇게 적고, 같은 추천은 다시 묻지 않는다', async () => {
    press(dock.querySelector('.dock-actions'), /⟲/);
    files = FILES;
    await send('편제표 분석해줘');
    await wait(card);
    press(card(), /파일 없이 묻기/);
    await wait(() => log().querySelector('.rfp-used'));
    assert.equal(chats.length, 3);
    assert.equal(plain, 1);   // 화면·파일을 안 보내면 일반 질문 길
    assert.match(log().querySelector('.rfp-used').textContent, /참고한 파일 없이/);
    await send('편제표 한 번 더 분석해줘');
    await wait(() => plain === 2);
    assert.equal(plain, 2);
});

test('고른 파일을 하나도 못 읽으면 카드가 남아 알려 준다', async () => {
    press(dock.querySelector('.dock-actions'), /⟲/);
    broken = true;
    await send('편제표 분석해줘');
    await wait(card);
    press(card(), /고른 파일 1개로/);
    await wait(() => /읽지 못했어요/.test(card()?.textContent || ''));
    assert.match(card().textContent, /읽지 못했어요/);
    assert.equal(chats.length, 3);
});
