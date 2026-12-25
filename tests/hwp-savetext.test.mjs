// 한글 편집기 저장 알림과 '고친 것 없음' (2026-12-25)
import test from 'node:test';
import assert from 'node:assert/strict';
import { savedText, nothingToSave } from '../web/js/hwp/savetext.js';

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
