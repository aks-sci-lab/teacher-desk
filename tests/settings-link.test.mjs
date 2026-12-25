// '설정 → ○○' 글에 저절로 붙는 [설정 열기] 와 평가 과목 칩(시간표의 반 → 학년·반 글) (2026-12-25)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { rowOf } from '../web/js/setrows.js';

const read = p => fs.readFileSync(new URL(`../web/js/${p}`, import.meta.url), 'utf8');
const cut = (src, from, to) => src.slice(src.indexOf(from), src.indexOf(to)).replace(/export /g, '');
const settingsIn = new Function(`${cut(read('ui.js'), 'const SET_IDS', 'export function toast(')}; return settingsIn;`)();
const subjectPicks = new Function(`${cut(read('views/evalplan-edit.js'), 'export function classText', 'function subjectChips')}; return subjectPicks;`)();

test('설정을 가리키는 글에서 묶음 id 를 찾음', () => {
    assert.equal(settingsIn("AI 가 꺼져 있습니다. ⚙ 설정 → AI 에서 'AI 쓰기' 를 켜세요."), 'ai');
    assert.equal(settingsIn('업무 폴더 쓰기가 꺼져 있어요. ⚙ 설정 › 📂 업무 폴더에서 켜면 쓸 수 있어요.'), 'folder');
    assert.equal(settingsIn('먼저 ⚙ 설정 → 평가 클라우드에서 선생님 계정을 연결해 주세요'), 'evalcloud');
    assert.equal(settingsIn('자료 정리가 꺼져 있어요. ⚙ 설정 → 자료 정리에서 켜세요.'), 'tidy');
});

test('다른 프로그램의 설정이나 보통 글에는 안 붙음', () => {
    assert.equal(settingsIn('쿨메신저의 받은 파일 저장 폴더를 찾지 못했습니다 (쿨메신저 설정 → 파일 받기).'), '');
    assert.equal(settingsIn('구글 캘린더 → 설정 → 가져오기에서 올리세요.'), '');
    assert.equal(settingsIn(undefined), '');
});

test('찾은 묶음 id 로 설정 창이 열림', () => {
    const ids = [...cut(read('ui.js'), 'const SET_IDS', 'export function toast(').matchAll(/: '([a-z]+)'/g)].map(m => m[1]);
    assert.ok(ids.length >= 6, ids.join());
    for (const id of ids) assert.ok(rowOf(id), id);
});

test('시간표 과목은 학년마다 한 칩, 이어진 반은 묶음', () => {
    assert.deepEqual(subjectPicks([{ subj: '물리학', classes: ['2-3', '2-1', '2-2', '2-5', '3-1'] }, { subj: '동아리', classes: [] }]), [
        { name: '물리학', grade: '2학년', classes: '1~3반, 5반' }, { name: '물리학', grade: '3학년', classes: '1반' }]);
});
