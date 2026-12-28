// '🤖 맡은 일' 카드 (에이전트 AG2·AG3): 처음엔 안 고른 채, 고른 것만 넣고, 줄마다 되돌리기, 쪽지는 누르기 전에 안 열림
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const calls = [];
let run = {}, log = [], nextId = 100;
installDom((method, path, body) => {
    calls.push([method, path, body]);
    if (path === '/api/agent/start') return { id: 7 };
    if (path === '/api/agent/run') return run;
    if (path === '/api/agent/runs') return { runs: log };
    if (path === '/api/events' || path === '/api/todos') return { id: ++nextId, ...body };
    return { ok: true };
});
const { actionCard } = await import('../web/js/aidock-actions.js');
const tick = () => new Promise(r => setTimeout(r, 15));
const button = (n, re) => n.querySelectorAll('button').find(b => re.test(b.textContent) && !b.hidden);
const boxes = n => n.querySelectorAll('.agent-row').map(l => l.querySelector('input'));
const sent = (m, p) => calls.filter(c => c[0] === m && c[1] === p).map(c => c[2]);
const read = { id: 1, tool: 'today', label: '오늘 할 것 보기', args: {}, state: 'done' };
const ev = (id, over = {}) => ({ id, tool: 'event', label: '일정: 협의회', state: 'card', args: { kind: 'event', date: '2026-12-10', end_date: '', time: '15:00',
    event_kind: 'event', category: '회의', text: '협의회', item_id: null, warn: [], ...over } });
const todo = { id: 3, tool: 'todo', label: '할 일: 자료 준비', state: 'card', args: { kind: 'todo', text: '자료 준비', date: '', time: '', item_id: 5, warn: [] } };
const memo = { id: 4, tool: 'cool', label: '쪽지: 서마루', state: 'card', args: { kind: 'cool', to: '서마루', title: '안내', body: '내일 3시입니다.', reply_to: null, warn: [] } };

async function card(...steps) {
    calls.length = 0;
    run = { id: 7, state: 'done', answer: '준비했어요.', note: '', steps: [read, ...steps] };
    const said = [];
    const node = actionCard({ kind: 'agent', ask: '부탁', item_id: 5 }, { done: t => said.push(t), scroll() {} });
    await tick();
    return { node, said };
}

test('여러 장이면 아무것도 고르지 않은 채 시작하고, 고른 것만 넣고 나머지는 뺌으로 남긴다', async () => {
    const { node, said } = await card(ev(2), todo);
    assert.deepEqual(sent('POST', '/api/agent/start'), [{ ask: '부탁', item_id: 5 }]);
    assert.deepEqual(boxes(node).map(b => b.checked), [false, false]);
    assert.equal(button(node, /^고른 것 넣기 \(0\)$/).disabled, true);
    boxes(node)[1].checked = true;
    boxes(node)[1].dispatchEvent({ type: 'change' });
    button(node, /^고른 것 넣기 \(1\)$/).click();
    await tick();
    assert.equal(sent('POST', '/api/events').length, 0);
    assert.deepEqual(sent('POST', '/api/todos'), [{ text: '자료 준비', date: null, time: null, item_id: 5, origin: 'ai' }]);
    assert.deepEqual(sent('POST', '/api/agent/step'), [{ step: 3, state: 'added', made_id: nextId }, { step: 2, state: 'skipped' }]);
    assert.match(said.at(-1), /넣음: 자료 준비/);
    button(node, /^되돌리기$/).click();
    await tick();
    assert.deepEqual(sent('POST', '/api/agent/undo'), [{ step: 3 }]);
    assert.equal(button(node, /^되돌리기$/), undefined);
});

test("'한 일' 팝업에서 되돌리면 채팅 카드의 그 줄도 되돌린 모습이 된다", async () => {
    const { node, said } = await card(ev(2), todo);
    boxes(node).forEach(b => { b.checked = true; b.dispatchEvent({ type: 'change' }); });
    button(node, /^고른 것 넣기 \(2\)$/).click();
    await tick();
    const { draw } = await import('../web/js/aidock-agentlog.js');
    const body = document.createElement('div');
    log = [{ id: 7, at: '2026-12-26 09:10:00', ask: '부탁', state: 'done', note: '', steps: [{ ...ev(2), state: 'added' }] }];
    await draw(body);
    button(body, /^되돌리기$/).click();
    await tick();
    const rows = node.querySelectorAll('.agent-row');
    assert.match(rows[0].textContent, /되돌렸어요/);
    assert.equal(button(rows[0], /^되돌리기$/), undefined);
    assert.ok(button(rows[1], /^되돌리기$/));   // 다른 줄은 그대로
    assert.match(said.at(-1), /되돌림: .*협의회/);
});

test('[모두 고르기] 는 모두 고르고, 한 장이면 고르는 칸 없이 [넣기] 하나', async () => {
    const { node } = await card(ev(2), todo);
    const all = node.querySelector('.agent-all').querySelector('input');
    all.checked = true;
    all.dispatchEvent({ type: 'change' });
    assert.ok(button(node, /^고른 것 넣기 \(2\)$/));
    const one = (await card(ev(2))).node;
    assert.equal(one.querySelector('.agent-all'), null);
    assert.equal(sent('POST', '/api/events').length, 0);   // 누르기 전에는 안 넣음
    button(one, /^넣기$/).click();
    await tick();
    assert.equal(sent('POST', '/api/events')[0].text, '협의회');
});

test('날짜를 모르는 일정은 넣지 않고 그 줄에 알린다. 나머지는 넣는다', async () => {
    const { node } = await card(ev(2, { date: '' }), todo);
    const all = node.querySelector('.agent-all').querySelector('input');
    all.checked = true;
    all.dispatchEvent({ type: 'change' });
    button(node, /고른 것 넣기/).click();
    await tick();
    assert.equal(sent('POST', '/api/events').length, 0);
    assert.equal(sent('POST', '/api/todos').length, 1);
    assert.match(node.textContent, /날짜를 골라 주세요/);
    assert.match(node.textContent, /1개 넣었어요\. 1개는 못 넣었어요/);
});

test('쪽지 카드는 내용을 보여 주기만 하고 누르기 전에는 쓰기 칸을 열지 않는다', async () => {
    const { node } = await card(memo);
    assert.match(node.textContent, /받는 분: 서마루.*내일 3시입니다/s);
    assert.ok(button(node, /^쓰기 칸에 채우기$/));
    assert.ok(!calls.some(c => /messenger|people|cool/.test(c[1])));
});

test('시작을 못 하면 까닭을 보여 준다', async () => {
    calls.length = 0;
    run = { id: 7, state: 'error', answer: '', note: '로그인이 필요합니다.', steps: [read] };
    const said = [];
    const node = actionCard({ kind: 'agent', ask: '부탁' }, { done: t => said.push(t), scroll() {} });
    await tick();
    assert.match(node.textContent, /로그인이 필요합니다/);
});

test('하는 중이면 [그만] 이 보이고, 누르면 멈춘 까닭을 보여 준다', async () => {
    calls.length = 0;
    run = { id: 7, state: 'running', answer: '', note: '', steps: [{ ...read, state: 'running' }] };
    const node = actionCard({ kind: 'agent', ask: '부탁' }, { done() {}, scroll() {} });
    await tick();
    button(node, /^그만$/).click();
    await tick();
    assert.deepEqual(sent('POST', '/api/agent/stop'), [{ id: 7 }]);
    run = { ...run, state: 'stopped', note: '그만하라고 하셔서 멈췄어요.' };
    await new Promise(r => setTimeout(r, 1100));
    assert.match(node.textContent, /그만하라고 하셔서/);
    assert.equal(button(node, /^그만$/), undefined);
});

test('한 일 목록: 넣은 줄에만 [되돌리기] 가 있다', async () => {
    const { draw } = await import('../web/js/aidock-agentlog.js');
    const body = document.createElement('div');
    log = [{ id: 7, at: '2026-12-26 09:10:00', ask: '부탁', state: 'done', note: '', steps: [read, { ...ev(2), state: 'added' }, { ...todo, state: 'skipped' }] }];
    await draw(body);
    assert.match(body.textContent, /부탁 09:10.*협의회 넣음.*자료 준비 뺌/s);
    assert.equal(body.querySelectorAll('button').length, 1);
    calls.length = 0;
    button(body, /^되돌리기$/).click();
    await tick();
    assert.deepEqual(sent('POST', '/api/agent/undo'), [{ step: 2 }]);
});

test('같은 이름의 학생이 여럿이면 단추로 고르고, 학생 이름이 나오는 파일은 체크를 꺼 둔다', async () => {
    const ctx = { done() {}, scroll() {} };
    const choices = [{ number: 1, name: '김가온' }, { number: 3, name: '박가온' }];
    const absent = actionCard({ kind: 'absence', student_number: null, student_name: '', absence_type: '질병', reason: '', start_date: '2026-12-10', end_date: '2026-12-10', warn: [], choices }, ctx);
    button(absent, /^3번 박가온$/).click();
    assert.deepEqual(absent.querySelectorAll('input').slice(0, 2).map(i => String(i.value)), ['3', '박가온']);
    const pass = actionCard({ kind: 'pass', pass_kind: 'early', student_number: null, student_name: '', date: '2026-12-10', time_out: '14:00', time_return: '', warn: [], choices }, ctx);
    button(pass, /^1번 김가온$/).click();
    assert.match(pass.textContent, /1번 김가온 · /);
    const file = (path, student) => ({ path, name: path, student });
    const doc = actionCard({ kind: 'doc', task: '안내문', files: [file('가', ['김가온', true]), file('나', null), file('다', ['지원', false])], left: 0, warn: [] }, ctx);
    assert.deepEqual(doc.querySelectorAll('.rfp-row').map(l => !!l.querySelector('input').checked), [false, true, false]);
    assert.match(doc.querySelectorAll('.rfp-row')[0].textContent, /가.*학생 이름 있음: 김가온/);
    assert.match(doc.querySelectorAll('.rfp-row')[2].textContent, /다.*학생 이름일 수 있음: 지원/);
});
