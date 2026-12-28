// '새로 바뀐 것' 창: 처음에는 다섯 줄, [더 보기]로 나머지 (12-28 점검 N4)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const items = Array.from({ length: 8 }, (_, i) => ({ v: i < 6 ? '0.6.334' : '0.6.333', text: `고침 ${i + 1}` }));
const dom = installDom((method, path) => (path === '/api/whatsnew' ? { version: '0.6.334', items } : { ok: true }));
const { maybeShowWhatsNew } = await import('../web/js/whatsnew.js');

test('다섯 줄만 보이고 [3가지 더 보기] 를 누르면 모두, 버전은 그 판 첫 줄에만', async () => {
    await maybeShowWhatsNew();
    const rows = () => dom.doc.body.querySelectorAll('.whatsnew-list')[0].querySelectorAll('li').map(n => n.textContent);
    assert.deepEqual(rows(), ['0.6.334고침 1', '고침 2', '고침 3', '고침 4', '고침 5']);
    const more = dom.doc.body.querySelectorAll('button').find(b => b.textContent === '3가지 더 보기');
    more.click();
    assert.deepEqual(rows().slice(5), ['고침 6', '0.6.333고침 7', '고침 8']);
});
