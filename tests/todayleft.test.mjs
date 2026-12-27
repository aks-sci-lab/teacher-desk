// 12-28 점검 B24·B25: 수업이 끝난 뒤 넓은 '오늘 남은 것' 칸에 무엇이 보이는지 (web/js/views/today-left.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

let slot = { total: 0 };   // [수업]을 열기만 하면 생기는 빈 진도표
installDom(async (method, path) => (path === '/api/lessons/slots' ? { slots: { '물리학|2-3': slot } } : {}));
const { leftBoard } = await import('../web/js/views/today-left.js');
const { emit } = await import('../web/js/shell.js');
await import('../web/js/views/today.js');   // 위젯 등록 ('오늘까지 할 일' 이 처음 배치에 있음)

const R = { timeline: [{ type: 'lesson', past: true, lesson: { p: 1, cls: '2-3', subj: '물리학' } }],
    must: [{ type: 'todo', todo: { text: '가짜 할 일' } }], unread: { unread: 2 }, inbox: [], inboxMore: 2 };
const shown = async () => {
    emit('view', 'today');   // 진도표를 새로 읽게
    const n = leftBoard(R, () => {}, { openMust() {}, openInbox() {} });
    await new Promise(r => setTimeout(r, 30));
    return [...n.children].filter(x => !x.hidden).map(x => x.textContent).join(' / ');
};

test('차시를 안 적은 빈 진도표면 "모두 체크했어요" 라고 하지 않는다', async () => {
    assert.ok(!(await shown()).includes('체크'));
});

test('차시를 적은 진도표면 체크 칸이 보인다', async () => {
    slot = { total: 3, no: 2, step: null, done_today: 1 };
    assert.match(await shown(), /모두 체크했어요/);
});

test('옆에 "오늘까지 할 일" 위젯이 있으면 같은 목록을 또 두지 않는다', async () => {
    const t = await shown();
    assert.ok(!t.includes('가짜 할 일'), t);
    assert.match(t, /안 읽은 자료/);
});
