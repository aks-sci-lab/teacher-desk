// 평가 브리핑에서 반별 날짜 넣기(12-28 업무 잇기 가1): 날짜 글 → 작은 창, '날짜 빈 반' → 빈 반 목록. 저장은 진도표 평가 줄과 같은 /api/evalrun
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, Node } from './fake_dom.mjs';

const puts = [];
let loads = 0, self = [];
const row = (cls, more) => ({ cls, state: 'none', label: '날짜 없음', planned: '', done_at: '', count: null, total: null, absent: [], lost: [], ...more });
const dom = installDom((method, path, body) => {
    if (path === '/api/evalrun') { puts.push(body); return {}; }
    if (path === '/api/evaldash') {
        loads += 1;
        return { year: 2026, term: 2, now: [2026, 2], counts: { empty: 3 }, todo: [], others: [], terms: {}, trash: [], loose: [], cards: [...self,
            { kind: 'perf', area_id: 7, ws: '', subject_id: 1, subject: '통합과학1', title: '탐구 보고서', head: '', rows: [row('1-1'), row('1-2', { state: 'plan', label: '12/17', planned: '2026-12-17', from_plan: true })] },
            { kind: 'perf', area_id: 8, ws: 'w', subject_id: 1, subject: '통합과학1', title: '온도 실험', head: '', rows: [row('1-1'), row('1-2', { state: 'now', label: '채점 중', count: 1, total: 3 })] }] };
    }
    return {};
});
globalThis.Option ??= class {};
Object.defineProperty(Node.prototype, 'isConnected', { get() { for (let n = this; n; n = n.parentElement) if (n === dom.doc.body) return true; return false; } });
const make = dom.doc.createElement;
dom.doc.createElement = tag => { const n = make(tag), s = n.style; Object.defineProperty(n, 'style', { get: () => s, set() {} }); return n; };
Node.prototype.replaceWith ??= function (n) { this.before(n); this.remove(); };
const { createDash } = await import('../web/js/views/evaldash.js');
const { closePopover } = await import('../web/js/popover.js');
const settle = () => new Promise(r => setTimeout(r, 20));
const pop = () => dom.doc.body.querySelectorAll('.pop-card')[0];
const press = n => n.dispatchEvent({ type: 'click', currentTarget: n, preventDefault() {}, stopPropagation() {} });

const opened = [];
const d = createDash({ openEval() {}, openWs: (...a) => opened.push(a), openPlan: () => opened.push('plan') });
dom.doc.body.append(d.node);
await d.refresh();
await settle();

test('날짜 글을 누르면 그 평가 모든 반의 날짜 창, 고친 날짜는 바로 저장하고 화면은 창을 닫을 때 새로', async () => {
    const days = d.node.querySelectorAll('.eb-cls-day');
    assert.deepEqual(days.map(x => x.textContent), ['날짜 없음', '12/17', '날짜 없음']);   // 채점 중인 반은 진행 글이라 그대로
    press(days[1]);
    assert.deepEqual(opened, []);
    assert.match(pop().textContent, /탐구 보고서 반별 날짜.*계획서 시기 12\/17/);
    const inputs = pop().querySelectorAll('input');
    assert.deepEqual(inputs.map(x => x.value), ['', '', '', '']);   // 계획서에서 온 날짜는 정한 날짜로 넣지 않음
    const before = loads;
    inputs[2].value = '0002-12-18';
    inputs[2].dispatchEvent({ type: 'change' });
    inputs[2].value = '2026-12-18';
    inputs[2].dispatchEvent({ type: 'change' });
    await settle();
    assert.deepEqual(puts, [{ area_id: 7, cls: '1-2', planned: '2026-12-18' }]);
    assert.ok(pop());
    assert.equal(loads, before);
    closePopover();
    await settle();
    assert.equal(loads, before + 1);
});

test("'날짜 빈 반' 은 계획서로 보내지 않고 빈 반(계획서 시기만 있는 반도)만 평가마다 묶어 보인다", async () => {
    press(d.node.querySelectorAll('.eb-tile').find(x => x.textContent.includes('날짜 빈 반')));
    assert.deepEqual(opened, []);
    assert.match(pop().textContent, /통합과학1 · 탐구 보고서 \(계획서 시기 12\/17\)1-1.*1-2.*통합과학1 · 온도 실험1-1/);
    assert.equal(pop().querySelectorAll('input').length, 6);
    const before = loads;
    closePopover();
    await settle();
    assert.equal(loads, before);   // 고친 것이 없으면 다시 받지 않음
});

test('자기 평가서가 넷째 칸을 쓰면 이번 주 시행 칸에서 빈 반 목록으로', async () => {
    self = [{ kind: 'self', area_id: null, draft_id: 3, subject_id: 1, subject: '통합과학1', title: '자기 평가서', head: '', rows: [row('1-1', { state: 'open', label: '받는 중', count: 1, total: 2 })] }];
    await d.refresh();
    await settle();
    const week = d.node.querySelectorAll('.eb-tile').find(x => x.textContent.includes('이번 주 시행'));
    assert.match(week.textContent, /날짜 빈 반 3/);
    assert.equal(week.disabled, false);
    press(week);
    assert.equal(pop().querySelectorAll('input').length, 6);
    closePopover();
});
