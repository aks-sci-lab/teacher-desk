// 날짜 표의 '내 수업 날' 후보(12-28 업무 잇기 나1-②): 한 번에 넣기 → 되돌리기, 하나 넣기, 없어진 수업, 못 찾은 까닭
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, Node } from './fake_dom.mjs';

const day = (date, period, note = '') => ({ date, period, note });
const cls = (days, best, more) => ({ days, best, period: '', gone: false, ...more });
let posts = [], done = null, areas = {};
const dom = installDom((method, path, body) => {
    if (path.startsWith('/api/evalrun/picks')) return { areas };
    if (path === '/api/evalrun/fill') { posts.push(body); return body.undo ? { undone: body.undo.length } : { done: done(body.items) }; }
    return {};
});
Object.defineProperty(Node.prototype, 'isConnected', { get() { for (let n = this; n; n = n.parentElement) if (n === dom.doc.body) return true; return false; } });
Node.prototype.replaceWith ??= function (n) { this.before(n); this.remove(); };
dom.doc.body.append(dom.byId('toasts'));
const { dayTable } = await import('../web/js/views/lesson-evals.js');
const settle = () => new Promise(r => setTimeout(r, 20));
const press = n => n.dispatchEvent({ type: 'click', currentTarget: n, target: n, preventDefault() {}, stopPropagation() {} });
const was = { planned: '', period: '', source: '' };
const take = items => items.map(({ area_id, cls: c, planned }) => ({ area_id, cls: c, planned, was }));
const undoBtn = () => dom.doc.body.querySelectorAll('.toast-act').at(-1);

async function show(classes, text = '', planned = {}) {
    posts = [];
    done = take;
    areas = { 7: { why: null, text, classes } };
    const rows = Object.keys(classes).map(k => ({ area: 7, key: k, label: k, name: '실험', x: { planned: planned[k] || '', done: '' } }));
    let saved = 0;
    const node = dayTable(rows, () => { saved += 1; });
    dom.doc.body.append(node);
    await settle();
    return { node, rows, saved: () => saved, chips: () => node.querySelectorAll('.lp-day').map(x => x.textContent), bar: node.querySelectorAll('.lp-pickbar')[0] };
}

test('시기에 맞는 반을 한 번에 넣고, 되돌리기 한 번에 모두 비운다', async () => {
    const t = await show({ '1-1': cls([day('2027-01-05', '1'), day('2027-01-07', '2')], 0), '1-2': cls([day('2027-01-06', '3~4')], 0),
        '1-3': cls([day('2027-01-08', '1', '기말고사')], null) });
    assert.deepEqual(t.chips(), ['1/5(화) 1교시', '1/6(수) 3~4교시', '1/8(금) 1교시기말고사']);
    assert.equal(t.bar.hidden, false);
    assert.match(t.bar.textContent, /모두 넣기 2반/);
    press(t.bar.querySelectorAll('button')[0]);
    await settle();
    assert.deepEqual(posts[0].items.map(x => [x.cls, x.planned, x.period, x.over]), [['1-1', '2027-01-05', '1', false], ['1-2', '2027-01-06', '3~4', false]]);
    assert.deepEqual(t.rows.map(r => r.x.planned), ['2027-01-05', '2027-01-06', '']);
    assert.equal(t.bar.hidden, true);
    assert.equal(t.saved(), 1);
    press(undoBtn());
    await settle();
    assert.equal(posts[1].undo.length, 2);
    assert.deepEqual(t.rows.map(r => r.x.planned), ['', '', '']);
    assert.equal(t.bar.hidden, false);
    t.node.remove();
});

test('+N 을 누르면 그 반의 다른 수업 날도 보이고, 누른 날만 들어간다', async () => {
    const t = await show({ '1-1': cls([day('2027-01-05', '1'), day('2027-01-07', '2')], 0) });
    press(t.node.querySelectorAll('.linkbtn')[0]);
    assert.equal(t.chips().length, 2);
    press(t.node.querySelectorAll('.lp-day')[1]);
    await settle();
    assert.deepEqual(posts[0].items.map(x => x.planned), ['2027-01-07']);
    t.node.remove();
});

test('넣은 뒤 없어진 수업은 알리고, 고르면 바꿔 넣는다. 못 찾은 까닭은 한 줄로', async () => {
    const t = await show({ '1-1': cls([day('2027-01-07', '2')], null, { gone: true, period: '1' }), '1-2': cls([], null) }, '시간표가 몇 학기 것인지 몰라요.', { '1-1': '2027-01-05' });
    assert.match(t.node.textContent, /이 시간 수업이 없어졌어요/);
    assert.equal(t.node.querySelectorAll('.lp-picknote')[0].textContent, '시간표가 몇 학기 것인지 몰라요.');
    press(t.node.querySelectorAll('.lp-day')[0]);
    await settle();
    assert.equal(posts[0].items[0].over, true);
    assert.equal(t.rows[0].x.planned, '2027-01-07');
    assert.doesNotMatch(t.node.textContent, /없어졌어요/);
    t.node.remove();
});

test('다른 창에서 이미 넣은 반은 화면 값도 바꾸지 않는다', async () => {
    const t = await show({ '1-1': cls([day('2027-01-05', '1')], 0) });
    done = () => [];
    press(t.node.querySelectorAll('.lp-day')[0]);
    await settle();
    assert.equal(t.rows[0].x.planned, '');
    t.node.remove();
});
