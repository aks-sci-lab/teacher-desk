// 수행평가 작업대에서 고치기: 진짜 화면 코드(web/js/views/evalwb.js)를 가짜 화면으로 눌러 봄 (2026-12-24).
// 고침은 '진행 중인 평가를 고칠까요?'를 기다리느라 늦게 적용됨 → 부르는 쪽이 기다리지 않으면 쓴 글이 덮이거나 사라졌음.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const lv = () => [{ lv: '상', desc: '', pts: 3 }, { lv: '하', desc: '', pts: 1 }];
const make = () => ({ v: 1, title: '가짜 평가', pages: [{ per: '', acts: [
    { t: '첫 카드', d: '', items: [{ id: 'a', kind: 'lines', ask: '물음 가' }, { id: 'b', kind: 'lines', ask: '물음 나' }] },
] }], rubric: [{ n: 1, name: '내용', levels: lv() }, { n: 2, name: '표현', levels: lv() }] });
const server = {};
const dom = installDom((method, path, body) => {
    if (path === '/api/evalwb/1' && method === 'GET') return { id: 1, title: '가짜 평가', sheet: server.sheet, plan_name: '', stages: {}, cloud_eval: server.live, area_id: 1 };
    if (path === '/api/evalwb/1') { server.saved = body.sheet; return { updated_at: '2026-12-24 10:00:00', stages: {} }; }
    if (path === '/api/evalwb/ai') { server.meanwhile?.(); return { reply: '초안', sheet: server.aiSheet }; }
    return {};
});
globalThis.Option ??= class {};
const { createWorkbench } = await import('../web/js/views/evalwb.js');
const settle = () => new Promise(r => setTimeout(r, 15));

let wb;
const sheet = () => wb.cur.sheet;
const all = (root, sel, text) => root.querySelectorAll(sel).filter(b => !text || b.textContent === text);
const popups = () => dom.doc.body.querySelectorAll('.modal').filter(m => !m.closest('.toast'));
const popup = title => popups().find(m => m.textContent.includes(title));
async function press(root, text) {
    const b = all(root, 'button', text)[0];
    assert.ok(b, `단추 '${text}' 가 있어야 함`);
    b.click();
    await settle();
}
const inputWith = (root, v) => [...all(root, 'input'), ...all(root, 'textarea')].find(x => x.value === v);
const isDrop = b => /이 블록만 빼기/.test(b.title || b.getAttribute('title') || '');
async function openCard() {
    const c = wb.node.querySelector('.wb-card');
    c.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault() {} });
    await settle();
    return popup('블록 고치기');
}
async function start(step, { live = false, change } = {}) {
    dom.doc.body.replaceChildren();
    server.sheet = make();
    change?.(server.sheet);
    server.live = live ? { status: 'open', submitted: 0, entered: 2 } : null;
    server.meanwhile = null;
    wb = createWorkbench();
    await wb.openDraft(1, step);
    await settle();
}
beforeEach(() => { server.saved = null; });

test('[+ 채점 요소]는 새 요소의 창을 연다 (기존 요소를 덮지 않음)', async () => {
    await start('plan');
    await press(wb.node, '+ 채점 요소');
    assert.ok(inputWith(popup('채점 요소 ③'), '요소 3'));
    inputWith(popup('채점 요소 ③'), '요소 3').value = '새로 쓴 것';
    await press(popup('채점 요소 ③'), '저장');
    assert.deepEqual(sheet().rubric.map(r => r.name), ['내용', '표현', '새로 쓴 것']);
});

test('요소가 하나도 없어도 [+ 채점 요소] 창이 열린다', async () => {
    await start('plan', { change: s => { s.rubric = []; } });
    await press(wb.node, '+ 채점 요소');
    assert.ok(popup('채점 요소 ①'));
});

test('고치던 글이 있는 채로 [⧉ 카드 복사] → 고친 글이 두 카드에 다 있다', async () => {
    await start('build');
    const m = await openCard();
    inputWith(m, '물음 가').value = '고친 물음';
    await press(m, '⧉ 카드 복사');
    assert.deepEqual(sheet().pages[0].acts.map(a => a.items[0].ask), ['고친 물음', '고친 물음']);
    assert.notEqual(sheet().pages[0].acts[0].items[0].id, sheet().pages[0].acts[1].items[0].id);
});

test('✕ 로 뺀 블록은 [저장]해도 되살아나지 않고, 다른 칸에 쓰던 글은 남는다', async () => {
    await start('build');
    const m2 = await openCard();
    inputWith(m2, '물음 나').value = '고친 나';
    m2.querySelectorAll('button').find(isDrop).click();
    await settle();
    const m3 = popups().find(x => x !== m2 && inputWith(x, '고친 나'));
    assert.ok(m3 && !inputWith(m3, '물음 가'));
    await press(m3, '저장');
    assert.deepEqual(sheet().pages[0].acts[0].items.map(i => i.ask), ['고친 나']);
});

test('뺀 뒤 알림의 [되돌리기]로 살린 블록은 열려 있던 창에서 [저장]해도 남는다', async () => {
    await start('build');
    const m = await openCard();
    m.querySelectorAll('button').find(isDrop).click();
    await settle();
    dom.doc.body.querySelectorAll('button').concat(dom.byId('toasts').querySelectorAll('button')).filter(b => b.textContent === '되돌리기').at(-1).click();
    assert.equal(sheet().pages[0].acts[0].items.length, 2);
    const m2 = popups().at(-1);
    inputWith(m2, '물음 나').value = '고친 나';
    await press(m2, '저장');
    assert.deepEqual(sheet().pages[0].acts[0].items.map(i => i.ask), ['물음 가', '고친 나']);
});

test('학생이 푸는 중인 평가: 한 번만 묻고, 그만두면 그대로·쓴 글은 창에 남고, 고치기면 들어간다', async () => {
    await start('build', { live: true });
    const m = await openCard();
    inputWith(m, '물음 가').value = '고친 물음';
    await press(m, '⧉ 카드 복사');
    assert.ok(popup('진행 중인 평가를 고칠까요?'));
    assert.deepEqual(sheet(), make(), '묻는 동안에는 바뀌지 않음');
    await press(popup('진행 중인 평가를 고칠까요?'), '그만두기');
    assert.deepEqual(sheet(), make());
    assert.ok(inputWith(popup('블록 고치기'), '고친 물음'));
    await press(m, '⧉ 카드 복사');
    await press(popup('진행 중인 평가를 고칠까요?'), '고치기');
    assert.deepEqual(sheet().pages[0].acts.map(a => a.items[0].ask), ['고친 물음', '고친 물음']);
    assert.ok(!popup('진행 중인 평가를 고칠까요?'));
});

test('학생이 푸는 중인 평가에 첫 AI 블록 더하기: 창은 하나, 그만두면 아무것도 안 들어감', async () => {
    await start('build', { live: true });
    await press(wb.node, '+ 블록');
    all(popup('어떤 블록을 더할까요?'), 'button').find(b => b.textContent.includes('AI 대화 과제')).click();
    await settle();
    assert.equal(popups().filter(m => m.textContent.includes('진행 중인 평가를 고칠까요?')).length, 1);
    await press(popup('진행 중인 평가를 고칠까요?'), '그만두기');
    assert.deepEqual(sheet(), make());
    assert.ok(!popup('블록 고치기'));
});

const empty = s => { s.pages = [{ per: '', acts: [] }]; s.rubric = []; };
const ROW = '📋 계획서 표의 이 줄로 AI 초안';

test('AI 초안: 빈 평가면 저절로 들어가고, 기다리는 사이 선생님이 쓴 것이 있으면 [✅ 적용]을 누를 때만', async () => {
    const { store } = await import('../web/js/store.js');
    store.settings = { ai_enabled: true, ai_external_ok: true, ai_work_provider: 'claude_cli' };
    server.aiSheet = make();
    await start('plan', { change: empty });
    await press(wb.node, ROW);
    await settle();
    assert.equal(sheet().rubric.length, 2);

    await start('plan', { change: empty });
    const mine = wb;
    server.meanwhile = () => { mine.cur.sheet.rubric.push({ n: 1, name: '내가 쓴 것', levels: lv() }); };
    await press(wb.node, ROW);
    await settle();
    assert.deepEqual(sheet().rubric.map(r => r.name), ['내가 쓴 것']);
    all(dom.byId('dock'), 'button', '✅ 적용').at(-1).click();
    await settle();
    assert.deepEqual(sheet().rubric.map(r => r.name), ['내용', '표현']);
    all(dom.byId('dock'), 'button', '↩ 되돌리기').at(-1).click();
    await settle();
    assert.deepEqual(sheet().rubric.map(r => r.name), ['내가 쓴 것']);
});
