// 한글 편집기 저장 알림과 '고친 것 없음' (2026-12-25)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { savedText, nothingToSave, madeCopy } from '../web/js/hwp/savetext.js';

test('열기만 하고 저장하면 사본을 만들지 않음', () => {
    const ed = (over = {}) => ({ docId: null, dirty: false, baseSha: 'ab', placeRef: () => ({ path: '가/나.hwp' }), ...over });
    assert.equal(nothingToSave(ed()), true);
    assert.equal(nothingToSave(ed({ dirty: true })), false);
    assert.equal(nothingToSave(ed({ pendingApply: () => {} })), false);
    assert.equal(nothingToSave(ed({ baseSha: '' })), false);          // [사본으로 저장]
    assert.equal(nothingToSave(ed({ placeRef: () => null })), false);   // 빈 문서·양식 복사본
});

test('앱이 만든 문서는 이어 저장했다고, 원본은 그대로 두었다고 알림', () => {
    assert.match(savedText({ own: true, name: '초안.hwpx', where: 'outputs' }), /이어 저장.*판 기록/);
    assert.match(savedText({ name: '계획_고침.hwpx', where: 'folder' }), /원본은 그대로/);
    assert.match(savedText({ name: '계획.hwpx', where: 'outputs' }, true), /서식은 그대로/);
});

test('[양식에서] 고른 만든 문서는 원본 자리를 모르는 복사본으로 열림', async () => {
    const asked = [];
    const api = { get: async u => { asked.push(u); return { arrayBuffer: async () => new Uint8Array([1, 2]).buffer }; } };
    const src = await madeCopy(api, '안내 초안.hwpx');
    assert.deepEqual(asked, [`/api/hwpedit/file?output=${encodeURIComponent('안내 초안.hwpx')}`]);
    assert.deepEqual(src, { name: '안내 초안.hwpx', bytes: new Uint8Array([1, 2]), copy: true });   // output·path 가 있으면 그 파일에 이어 저장됨
    const list = readFileSync(new URL('../web/js/views/hwpforms.js', import.meta.url), 'utf8').match(/function pickForm[\s\S]*?\n}\n/)[0];
    assert.match(list, /madeCopy\(api, o\.name\)/);
    assert.doesNotMatch(list, /open\(\{ output:/);
});
