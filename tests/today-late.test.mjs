// 브리핑 자료가 늦게 와도 그사이 연 다른 메뉴를 덮지 않음 (12-28 점검 N15)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

let answer;
const late = new Promise(done => { answer = done; });
installDom(async (method, path) => {
    if (path.startsWith('/api/today')) { await late; return { lessons: [], events: [], todos: [], passes: [], inbox: [] }; }
    return {};
});
const { openToday } = await import('../web/js/views/today.js');
const { openTab } = await import('../web/js/shell.js');
const later = ms => new Promise(done => setTimeout(done, ms));

test('브리핑이 뜨는 동안 다른 메뉴로 가면 그 화면을 그대로 둠', async () => {
    openToday();
    let pane;
    openTab({ id: 'lessons', title: '수업', menu: true, render: p => { pane = p; p.replaceChildren('수업 화면'); } });
    answer();
    await later(50);
    assert.equal(pane.textContent, '수업 화면');
});
