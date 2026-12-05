// 문서 작성 '새로 시작' 칸(0.6.148) 시험: 24인치는 펼쳐 두고, 노트북 150%·접기는 작은 단추로
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shelfDocked } from '../web/js/hwp/shelfmode.js';

test('24인치(FHD)는 쪽 옆에 칸을 펼쳐 둠', () => {
    assert.equal(shelfDocked(1876, 272, false), true);
});

test('노트북 150%(1280 폭)는 자리가 모자라 작은 단추로', () => {
    assert.equal(shelfDocked(1236, 272, false), false);
});

test('접기를 눌렀거나 아직 화면에 없으면 펼치지 않음', () => {
    assert.equal(shelfDocked(2400, 272, true), false);
    assert.equal(shelfDocked(0, 272, false), false);
});

test('위쪽 막대면 막대 너비를 빼지 않음', () => {
    assert.equal(shelfDocked(1100, 0, false), true);
    assert.equal(shelfDocked(1100, 272, false), false);
});

test('문서 작성 메뉴는 첫 화면 카드 대신 새 문서로 열고, 편집기에 칸을 붙임', () => {
    const docs = readFileSync(new URL('../web/js/views/documents.js', import.meta.url), 'utf8');
    const ed = readFileSync(new URL('../web/js/views/hwpedit.js', import.meta.url), 'utf8');
    const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
    assert.match(docs, /openDocHome\(\)/);
    assert.doesNotMatch(docs, /직접 쓰기 — 한글 편집기/);
    assert.match(ed, /export function openDocHome/);
    assert.match(ed, /mountShelf\(this\)/);
    assert.match(ed, /this\.shelf\?\.dispose\(\)/);
    assert.match(html, /\/css\/hwpstart\.css/);
});
