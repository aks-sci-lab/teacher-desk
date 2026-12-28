// 브리핑 AI 일정 줄의 날짜 글 → 일정 창(12-28 업무 잇기 가4): 값이 채워지고, 넣은 뒤 AI 줄과 새 일정이 두 줄로 보이지 않게
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom, Node } from './fake_dom.mjs';

const calls = [];
const dom = installDom((method, path, body) => {
    if (path === '/api/events' || path === '/api/todos' || path === '/api/ai/hidden') calls.push([path, body]);
    return path === '/api/events' ? { id: 5, created_at: 'x', ...body } : path === '/api/todos' ? { id: 6, created_at: 'x', ...body } : {};
});
Object.defineProperty(Node.prototype, 'isConnected', { get() { for (let n = this; n; n = n.parentElement) if (n === dom.doc.body) return true; return false; } });
const make = dom.doc.createElement;
dom.doc.createElement = tag => { const n = make(tag), s = n.style; Object.defineProperty(n, 'style', { get: () => s, set() {} }); return n; };
const { aiWhen } = await import('../web/js/views/today.js');
const { mergeAi, arrange } = await import('../web/js/views/today-merge.js');
const { todayIso } = await import('../web/js/ui.js');

const plus = n => { const d = new Date(`${todayIso()}T00:00`); d.setDate(d.getDate() + n); return d; };
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const md = d => `${d.getMonth() + 1}/${d.getDate()}`;
const rows = mergeAi([{ text: `### 다가오는 행사·회의\n- ${md(plus(2))}~${md(plus(4))} · 가짜 과학 캠프 [1]\n- 매주 · 독서 모임 [2]`, ids: [31, 32] }], todayIso()).event;
const wait = () => new Promise(r => setTimeout(r, 20));
const press = n => n.dispatchEvent({ type: 'click', currentTarget: n, preventDefault() {}, stopPropagation() {} });
const open = r => {
    calls.length = 0;
    const b = aiWhen(r, 'up-when', '날짜');
    dom.doc.body.append(b);
    press(b);
    const pop = dom.doc.body.querySelectorAll('.pop-card').at(-1);
    return { pop, inputs: pop.querySelectorAll('input'), go: () => { press(pop.querySelectorAll('.btn.primary')[0]); return wait(); } };
};

test('날짜·끝 날짜·이름이 채워지고, 그대로 넣으면 AI 줄이 저절로 빠진다', async () => {
    const o = open(rows[0]);
    assert.deepEqual(o.inputs.map(x => x.value), ['가짜 과학 캠프', iso(plus(2)), '', iso(plus(4))]);
    await o.go();
    assert.deepEqual(calls.map(c => c[0]), ['/api/events']);
    const ev = { id: 5, picked: 1, ...calls[0][1] };
    assert.equal(ev.item_id, 31);
    const r = arrange({ week_events: [ev] }, [], { todo: [], event: rows, note: [] }, [], '09:00', todayIso());
    assert.deepEqual(r.later.map(u => u.type), ['ev', 'ai']);   // 남은 AI 줄은 독서 모임뿐
});

test('날짜 없던 줄에 날짜를 정해 넣으면 그 AI 줄을 숨긴다', async () => {
    const o = open(rows[1]);
    o.inputs[1].value = iso(plus(3));
    await o.go();
    assert.deepEqual(calls[1], ['/api/ai/hidden', { key: rows[1].key, hide: true }]);
});

test('할 일로 넣으면 줄 이름표를 같이 보내 서버가 숨긴다', async () => {
    const o = open(rows[0]);
    press(o.pop.querySelectorAll('[data-kind]').find?.(x => x.dataset.kind === 'todo') ?? o.pop.querySelectorAll('.evp-kinds')[0].children[2]);
    await o.go();
    assert.deepEqual(calls.map(c => [c[0], c[1].hide_key]), [['/api/todos', rows[0].key]]);
});
