// 수행평가 작업대 블록 JSON 도우미(web/js/views/evalwb-sheet.js) 시험 (0.6.144, D3)
import test from 'node:test';
import assert from 'node:assert/strict';
import { blockCount, checkSheet, circled, isEmptySheet, keepNumbers, moveAct, removeElement, totalPoints } from '../web/js/views/evalwb-sheet.js';

const make = () => ({
    v: 1,
    pages: [
        { per: '1차시', acts: [{ t: 'A', items: [{ id: 'a', kind: 'ai', el: [1] }] }, { t: 'B', items: [{ id: 'b', kind: 'lines', el: [1, 2] }] }] },
        { per: '2차시', acts: [{ t: 'C', items: [{ id: 'c', kind: 'choice', opts: ['x'], el: [3] }] }] },
    ],
    rubric: [
        { n: 1, name: '질문', levels: [{ lv: '상', pts: 5 }, { lv: '중', pts: 3 }] },
        { n: 2, name: '정리', levels: [{ lv: '상', pts: 4 }] },
        { n: 3, name: '고르기', levels: [{ lv: '상', pts: 2 }] },
        { n: 4, name: '안 씀', levels: [{ lv: '상', pts: 1 }] },
    ],
});

test('카드 옮기기: 같은 쪽 아래로·다른 쪽으로', () => {
    const s = make();
    moveAct(s, [0, 0], [0, 1]);
    assert.deepEqual(s.pages[0].acts.map(a => a.t), ['B', 'A']);
    moveAct(s, [0, 0], [1, 0]);
    assert.deepEqual(s.pages.map(p => p.acts.map(a => a.t)), [['A'], ['B', 'C']]);
    moveAct(s, [1, 1], [0, 99]);
    assert.deepEqual(s.pages.map(p => p.acts.map(a => a.t)), [['A', 'C'], ['B']]);
});

test('제목 번호: 차례대로일 때만 옮기기·복사 뒤 다시 매김 (점검 11)', () => {
    const s = make();
    s.pages[0].acts.forEach((a, i) => { a.t = `${i + 1}. ${a.t}`; });
    moveAct(s, [0, 0], [0, 1]);
    assert.deepEqual(s.pages[0].acts.map(a => a.t), ['1. B', '2. A']);
    keepNumbers(s, () => s.pages[0].acts.splice(1, 0, { ...s.pages[0].acts[0] }));
    assert.deepEqual(s.pages[0].acts.map(a => a.t), ['1. B', '2. B', '3. A']);
    s.pages[0].acts[0].t = '7. B';   // 선생님이 붙인 번호
    moveAct(s, [0, 0], [0, 2]);
    assert.deepEqual(s.pages[0].acts.map(a => a.t), ['2. B', '3. A', '7. B']);
});

test('채점 요소 지우면 뒤 번호를 당김', () => {
    const s = removeElement(make(), 1);
    assert.deepEqual(s.rubric.map(r => [r.n, r.name]), [[1, '정리'], [2, '고르기'], [3, '안 씀']]);
    assert.equal(s.pages[0].acts[0].items[0].el, undefined);
    assert.deepEqual(s.pages[0].acts[1].items[0].el, [1]);
    assert.deepEqual(s.pages[1].acts[0].items[0].el, [2]);
});

test('점수·개수·올리기 전 확인', () => {
    const s = make();
    assert.equal(totalPoints(s), 12);
    assert.equal(blockCount(s), 3);
    assert.equal(isEmptySheet(s), false);
    assert.equal(isEmptySheet({ pages: [{ acts: [] }], rubric: [] }), true);
    const w = checkSheet(s);
    assert.ok(w.some(x => x.includes('④ 안 씀')));
    assert.ok(w.some(x => x.includes('보기가 2개보다')));
    assert.equal(circled(3), '③');
    s.pages[0].acts[0].items[0].el = [];
    assert.ok(checkSheet(s).some(x => x.includes('채점 요소가 없어요')));
});

test('풀이는 종이, 태블릿은 AI 질문만인 평가: 채점 요소 알림을 띄우지 않음', () => {
    const s = { v: 1, pages: [{ per: '', acts: [{ t: 'A', items: [{ id: 'i', kind: 'info', text: '안내' }, { id: 'a', kind: 'ai', ask: '묻기' }] }] }], rubric: [{ name: '개념', levels: [] }, { name: '질문', levels: [] }] };
    assert.deepEqual(checkSheet(s), []);
    s.pages[0].acts[0].items.push({ id: 'b', kind: 'lines', ask: '정리' });
    assert.equal(checkSheet(s).length, 4);   // 답 칸이 하나라도 있으면 예전처럼
});
