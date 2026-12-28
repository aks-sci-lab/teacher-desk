// 태블릿 답 → 채점으로 넘기기(web/js/views/evalwb-take.js, M4-3): 진짜 작업대를 가짜 화면으로 눌러 봄. 개발자 모드에서만 보임.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const make = () => ({ v: 1, mode: 'tablet', title: '가짜 평가', pages: [{ per: '', acts: [{ t: '카드', d: '', items: [{ id: 'a', kind: 'lines', ask: '물음', el: [1] }] }] }],
    rubric: [{ n: 1, name: '내용', levels: [{ lv: '상', desc: '', pts: 3 }] }] });
const brief = more => ({ taken: '', ws: '', other: '', ready: true, why: '', msg: '', ok: 2, none: 1, absent: 1, nosub: 1, fresh: 4,
    classes: [{ name: '1-3', state: 'closed' }, { name: '1-4', state: 'open' }], ...more });
const server = {};
const calls = [];
const dom = installDom((method, path, body) => {
    calls.push(`${method} ${path}`);
    if (path === '/api/evalwb/1' && method === 'GET') return { id: 1, title: '가짜 평가', sheet: make(), plan_name: '', stages: {}, area_id: 7, ws: server.info.ws };
    if (path === '/api/evalwb/1/take') return { ...server.info, failed: server.failed };
    if (path === '/api/evaldash/link') { server.link = body; return { ok: true }; }
    return { updated_at: '2026-12-25 10:00:00', stages: {} };
});
globalThis.Option ??= class {};
const find = dom.doc.querySelector;   // PC 화면으로 봄(웹 화면은 새 창을 열기 전에 한 번 더 물음)
dom.doc.querySelector = sel => (sel.startsWith('meta') ? { content: 'tok' } : find?.call(dom.doc, sel));
const { createWorkbench } = await import('../web/js/views/evalwb.js');
const { blocked, countLine } = await import('../web/js/views/evalwb-take.js');
const settle = () => new Promise(r => setTimeout(r, 15));
const button = (root, text) => root.querySelectorAll('button').find(b => b.textContent.includes(text));

let wb, side, did;
async function start(info, step = 'grade') {
    server.info = brief(info);
    did = [];
    let slot = null;
    const box = dom.doc.createElement('div');
    side = { box, load: ws => did.push(`load:${ws}`), take: d => did.push(`take:${d}`), setTake: n => { slot = n; }, get slot() { return slot; } };
    wb = createWorkbench({ side });
    dom.doc.body.replaceChildren(wb.node);
    await wb.openDraft(1, step);
    await settle();
}
beforeEach(() => { calls.length = 0; server.failed = []; server.link = null; dom.doc.body.classList.add('dev'); });

test('넘긴 적 없으면 안내 칸 → [채점으로 넘기기] → 답을 새로 받고 채점 앱에 넘김', async () => {
    await start();
    assert.ok(side.box.hidden);
    assert.match(wb.node.textContent, /답 낸 학생 2명\(제출 안 누름 1명\) · 들어왔지만 답 없음 1명 · 결시 후보 1명/);
    assert.match(wb.node.textContent, /1-4 은\(는\) 아직 열려 있어 빠져요/);
    button(wb.node, '채점으로 넘기기').click();
    await settle();
    assert.ok(calls.includes('POST /api/evalwb/1/take'));
    assert.deepEqual(did, ['take:1']);   // 넘긴 뒤 다른 평가를 다시 열어 끊지 않음
    assert.equal(side.box.hidden, false);
});

test('넘긴 평가는 바로 열고 새 답이 있으면 몇 명인지 단추로 알림', async () => {
    await start({ ws: 'tk1', taken: 'tk1', fresh: 3 });
    assert.deepEqual(did, ['load:tk1']);
    assert.match(side.slot.textContent, /새 답 3명 넘기기/);
    await start({ ws: 'tk1', taken: 'tk1', fresh: 0 });
    assert.match(side.slot.textContent, /다시 넘기기/);
});

test('기준표가 비었거나 모두 열려 있으면 까닭과 갈 곳을 보여 주고 넘기지 않음', async () => {
    await start({ why: 'norubric' });
    assert.equal(button(wb.node, '채점으로 넘기기'), undefined);
    button(wb.node, '① 준비에서 채우기').click();
    await settle();
    assert.equal(wb.cur.id, 1);
    assert.match(wb.node.textContent, /채점 기준표/);
    assert.match(blocked(brief({ classes: [{ name: '1-3', state: 'open' }] })).msg, /아직 쓰고 있어요/);
    assert.equal(blocked(brief()), null);
    assert.equal(countLine(brief({ nosub: 0, none: 0, absent: 0 })), '답 낸 학생 2명');
});

test('다른 채점 평가가 이어져 있으면 묻고, 그만두면 아무것도 안 함', async () => {
    await start({ ws: 'scan1', other: '종이 채점' });
    did.length = 0;
    dom.doc.body.append(side.slot);
    side.slot.click();
    await settle();
    const pop = dom.doc.body.querySelectorAll('.modal').find(m => m.textContent.includes('종이 채점'));
    button(pop, '취소').click();
    await settle();
    assert.deepEqual([did, server.link], [[], null]);
});

test('개발자 모드가 아니면 지금처럼 채점 앱만 열림', async () => {
    dom.doc.body.classList.remove('dev');
    await start();
    assert.deepEqual(did, ['load:']);
    assert.ok(!calls.some(c => c.includes('/take')));
});

test('채점 앱만 꽉 차게 보는 동안 앞 평가의 AI 초안이 늦게 와도 화면이 비지 않는다', async () => {
    await start({}, 'plan');
    wb.solo(true);
    did = [];
    for (const step of ['build', 'grade', 'plan']) {
        wb.show(step);   // 초안이 도착하면 작업대가 스스로 부르는 길
        assert.deepEqual([step, side.box.hidden, did], [step, false, []]);
    }
    assert.match(wb.node.textContent, /블록|계획서/);
    wb.solo(false);
    await wb.openDraft(1, 'build');
    await settle();
    assert.equal(side.box.hidden, true);
});

test('채점 앱만 꽉 차게 볼 때도 채점 칸은 옮겨 붙이지 않는다(옮기면 하던 채점이 끊김)', async () => {
    await wb.openDraft(7, 'build');
    await settle();
    const spot = side.box.parentNode;
    wb.solo(true);
    assert.deepEqual([side.box.parentNode === spot, side.box.hidden, wb.node.classList.contains('wb-solo')], [true, false, true]);
    wb.solo(false);
    await wb.openDraft(7, 'run');
    await settle();
    assert.deepEqual([side.box.parentNode === spot, side.box.hidden, wb.node.classList.contains('wb-solo')], [true, true, false]);
    const src = (await import('node:fs')).readFileSync(new URL('../web/js/views/exam.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /append\(ai\.box\)/);
});
