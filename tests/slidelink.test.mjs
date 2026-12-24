// AI 원고 창의 '이어지는 평가·성취기준' 줄(web/js/slides/link.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

installDom(() => ({}));
const { linkRow, linkOf } = await import('../web/js/slides/link.js');
const LINK = () => ({ areas: [{ id: 3, name: '수행 A 탐구 보고서', ratio: 20, method: '보고서' }], area: 3, stds: [{ code: '12고물01-01', text: '힘을 안다.' }, { code: '12고물01-02', text: '' }], std: [], goal: '', file: '가짜.hwp', picked: {} });

test('보일 것이 없으면 줄도 없음', () => {
    assert.equal(linkRow({ areas: [], stds: [], goal: '' }, () => {}), null);
    assert.equal(linkRow(undefined, () => {}), null);
});

test('손대지 않은 것은 저장하지 않고, 뺀 것만 저장함', () => {
    const link = LINK();
    let saved = 0;
    const row = linkRow(link, () => { saved += 1; });
    assert.match(row.textContent, /수행 A 탐구 보고서 \(20%\).*성취기준 고르기/);
    assert.deepEqual(linkOf(link), {});
    row.all().find(n => n.getAttribute('aria-label') === '이어지는 평가 빼기').click();
    assert.equal(saved, 1);
    assert.deepEqual(linkOf(link), { area: null });
    assert.match(row.textContent, /이어지는 평가 고르기/);
});
