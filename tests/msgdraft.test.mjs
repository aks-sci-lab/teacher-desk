// 12-24 쪽지가 화면에 보이는 분이 아닌 다른 분께 가던 고장: 첫 쪽지가 뒤에서 실패해도 쓰던 다음 쪽지를 바꾸지 않음 (web/js/views/msgdraft.js·msgcompose.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const calls = [];      // 서버로 간 /api/messenger/send 요청
let answer = null;     // 다음 보내기의 답 (약속)
const { byId } = installDom(async (method, path, body) => {
    if (path !== '/api/messenger/send') return {};
    calls.push(body);
    return answer;
});
// 가짜 화면은 늘 '붙어 있음' 이라 쓰는 칸을 떠난 것을 표시로 흉내
const later = () => { let ok, no; const p = new Promise((a, b) => { ok = a; no = b; }); return { p, ok, no }; };
const settle = () => new Promise(r => setTimeout(r, 30));

const { composer } = await import('../web/js/views/msgcompose.js');
const { newDraft, holding, waitingOf, isBlank } = await import('../web/js/views/msgdraft.js');

const GA = { label: '(김가온)1', dept: '교무부', name: '김가온' };
const HA = { label: '(이하늘)2', dept: '학년부', name: '이하늘' };
const file = n => ({ id: `k/${n}`, name: n, size: 10 });
const open = (draft, opts = {}) => {
    const c = composer({ draft, people: [GA, HA], ...opts });
    let gone = false;
    Object.defineProperty(c.node, 'isConnected', { get: () => !gone });
    return { ...c, leave: () => { gone = true; }, go: () => c.node.querySelector('.mc-send'), text: () => c.node.querySelector('.mc-body'),
        title: () => c.node.querySelector('.mc-title'), chips: () => c.node.querySelectorAll('.mc-chip').map(x => x.textContent).join(' '),
        files: () => c.node.querySelector('.mc-files').textContent, waits: () => c.node.querySelectorAll('.mc-wait-row'), status: () => c.node.querySelector('.mc-status').textContent };
};
const type = (node, v) => { node.value = v; node.dispatchEvent({ type: 'input', target: node }); };
const toasts = () => byId('toasts').childNodes.map(n => n.textContent).join('\n');
function reset() { calls.length = 0; byId('toasts').replaceChildren(); }

test('첫 쪽지가 실패하는 동안 다음 쪽지를 쓰면: 다음 쪽지는 그대로, 첫 쪽지는 따로 남음', async () => {
    reset();
    const draft = newDraft();
    draft.to.push(GA);
    const first = open(draft);
    type(first.title(), 'A 제목');
    type(first.text(), 'A 내용');
    draft.files.push(file('A.hwp'));   // 화면에는 아직 안 그려진 파일
    const wait = later();
    answer = wait.p;
    first.go().click();
    assert.equal(calls.length, 0, '화면에 보이는 첨부와 다르면 보내지 않음');
    assert.match(first.status(), /다시 보여 드렸어요/);
    first.go().click();
    await settle();
    assert.deepEqual(calls[0], { people: [{ label: GA.label, dept: GA.dept }], reply_to: null, title: 'A 제목', body: 'A 내용', files: ['k/A.hwp'] });

    first.leave();
    draft.to.push(HA);
    const second = open(draft);
    type(second.text(), 'B 내용');
    wait.no(new Error('본문 칸을 찾지 못해 멈췄습니다'));
    await settle();
    assert.match(second.chips(), /이하늘/);
    assert.doesNotMatch(second.chips(), /김가온/);
    assert.equal(second.text().value, 'B 내용');
    assert.equal(second.waits().length, 1);
    assert.match(second.waits()[0].textContent, /못 보낸 쪽지 → 김가온 · A 제목 · 📎 1/);
    assert.equal(toasts(), '', '쓰는 칸에 보이면 [보내기]를 가리는 알림은 띄우지 않음');

    answer = { text: '쿨메신저로 보냈습니다.', check: { state: 'ok', text: '확인' } };
    second.go().click();
    await settle();
    assert.deepEqual(calls[1], { people: [{ label: HA.label, dept: HA.dept }], reply_to: null, title: '', body: 'B 내용', files: [] });
    assert.match(toasts(), /✅ 이하늘 선생님께 쿨메신저로 보냈습니다/);

    // [다시 쓰기]: 첫 쪽지가 통째로 돌아오고, 그대로 보내면 처음 그분께
    second.waits()[0].querySelector('.btn').click();
    assert.match(second.chips(), /김가온/);
    assert.equal(second.title().value, 'A 제목');
    assert.equal(second.text().value, 'A 내용');
    assert.match(second.files(), /A\.hwp/);
    assert.equal(second.waits().length, 0);
    second.go().click();
    await settle();
    assert.deepEqual(calls[2], calls[0]);
});

test('[다시 쓰기] 할 때 쓰던 쪽지는 버리지 않고 자리를 바꿈', async () => {
    reset();
    const draft = newDraft();
    draft.to.push(GA);
    const c = open(draft);
    type(c.text(), 'A');
    const wait = later();
    answer = wait.p;
    c.go().click();
    await settle();
    c.addPerson(HA);
    type(c.text(), 'B');
    wait.no(new Error('멈춤'));
    await settle();
    c.waits()[0].querySelector('.btn').click();
    assert.equal(c.text().value, 'A');
    assert.match(c.waits()[0].textContent, /쓰던 쪽지 → 이하늘 · B/);
    c.waits()[0].querySelector('.btn').click();
    assert.equal(c.text().value, 'B');
    assert.match(c.chips(), /이하늘/);
});

test('받는 사람만 골라 둔 다음 쪽지도 쓰는 중으로 봄 · 비어 있으면 예전처럼 그 자리에 되돌림', async () => {
    reset();
    const draft = newDraft();
    draft.to.push(GA);
    const c = open(draft);
    type(c.text(), 'A');
    let wait = later();
    answer = wait.p;
    c.go().click();
    await settle();
    wait.no(new Error('멈춤'));
    await settle();
    assert.equal(c.text().value, 'A');
    assert.match(c.chips(), /김가온/);
    assert.match(c.status(), /연결되지 않았습니다/);   // 못 보낸 까닭 (가짜 서버의 끊김은 api.js 가 이 글로 바꿈)
    assert.equal(waitingOf(draft).length, 0);

    wait = later();
    answer = wait.p;
    c.go().click();
    await settle();
    assert.equal(isBlank(draft), true);
    c.addPerson(HA);
    wait.no(new Error('멈춤'));
    await settle();
    assert.doesNotMatch(c.chips(), /김가온/);
    assert.equal(waitingOf(draft).length, 1);
});

test('답장 칸: 그 사이 쓴 답장은 그대로, 못 보낸 답장과 [새 쪽지로 보내기]는 다시 열 때', async () => {
    reset();
    const draft = newDraft();
    const c = open(draft, { reply: { id: 7, title: '회의', sender: '김가온' }, prepare: async m => { m.files.push(file('고침.hwp')); } });
    type(c.text(), '첫 답장');
    const wait = later();
    answer = wait.p;
    c.go().click();
    await settle();
    assert.equal(calls[0].reply_to, 7);
    assert.deepEqual(calls[0].files, ['k/고침.hwp']);   // 보내기 바로 전 다시 붙인 파일은 보내는 쪽지에만
    assert.equal(draft.files.length, 0);
    type(c.text(), '둘째 답장');
    wait.no(Object.assign(new Error('원래 쪽지를 찾지 못했습니다')));
    await settle();
    assert.equal(c.text().value, '둘째 답장');
    assert.match(c.waits()[0].textContent, /김가온 · 첫 답장/);
});

test('파일을 붙이는 동안에는 보내지 않음 (늦게 온 파일이 다음 쪽지에 붙지 않게)', async () => {
    reset();
    const draft = newDraft();
    draft.to.push(GA);
    const c = open(draft);
    type(c.text(), 'A');
    const up = later();
    const job = holding(draft, async () => { draft.files.push(await up.p); });
    c.go().click();
    await settle();
    assert.equal(calls.length, 0);
    assert.match(c.status(), /붙이는 중/);
    up.ok(file('늦은.pdf'));
    await job;
    assert.match(c.files(), /늦은\.pdf/);
    answer = { text: '보냈습니다.' };
    c.go().click();
    await settle();
    assert.deepEqual(calls[0].files, ['k/늦은.pdf']);
});

test('쓰는 칸을 떠난 뒤 실패하면 받는 분 이름과 [다시 쓰기]가 든 알림', async () => {
    reset();
    const draft = newDraft();
    draft.to.push(GA);
    let opened = 0;
    const c = open(draft, { open: () => { opened++; } });
    type(c.text(), 'A');
    const wait = later();
    answer = wait.p;
    c.go().click();
    await settle();
    c.leave();
    wait.no(new Error('멈춤'));
    await settle();
    assert.match(toasts(), /김가온 선생님께 쓴 쪽지를 보내지 못했습니다/);
    byId('toasts').querySelector('.toast-act').click();
    assert.equal(opened, 1);
    assert.equal(draft.body, 'A');
});

test('앞 쪽지를 보내는 중에 누른 다음 쪽지는 차례를 기다렸다 보냄 (앞 것이 실패해도, 두 번 눌러도 한 번만)', async () => {
    reset();
    const draft = newDraft();
    draft.to.push(GA);
    const c = open(draft);
    type(c.text(), 'A');
    const first = later();
    answer = first.p;
    c.go().click();
    await settle();
    c.addPerson(HA);
    type(c.text(), 'B');
    c.go().click();
    c.go().click();
    await settle();
    assert.equal(calls.length, 1, 'B 는 아직 안 감');
    assert.match(c.status(), /앞 쪽지를 보낸 뒤/);
    answer = { text: '보냈습니다.' };
    first.no(new Error('멈춤'));
    await settle();
    assert.deepEqual(calls.map(x => [x.body, x.people[0].label]), [['A', GA.label], ['B', HA.label]]);
    assert.equal(c.text().value, 'A', '못 보낸 앞 쪽지는 빈 칸으로 돌아옴');
    assert.match(c.chips(), /김가온/);
});
