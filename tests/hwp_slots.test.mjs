// 0.6.61 표 칸 안 글상자가 있는 hwp 가 '문단 22 범위 초과' 로 안 열리던 것: 가짜 문서(엔진 없이)로 pageSlots 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import { pageSlots } from '../web/js/hwp/core.js';
import { fromHit } from '../web/js/hwp/caret.js';

const run = (o) => ({ x: 10, y: 10, w: 20, h: 12, secIdx: 0, charStart: 0, ...o });
function fakeDoc(runs) {
    const bad = () => { throw new Error('렌더링 오류: 문단 22 범위 초과'); };
    return {
        getPageTextLayout: () => JSON.stringify({ runs }),
        getPageInfo: () => JSON.stringify({ columns: [{ x: 0, width: 500 }] }),
        getTableCellBboxesAtPage: () => '[]',
        getParagraphLength: (sec, para) => (para === 0 ? 2 : bad()),
        getTextRange: () => '본문',
        getCellParagraphCountByPath: (sec, pp) => (pp === 0 ? 1 : bad()),
        getCellParagraphLengthByPath: (sec, pp) => (pp === 0 ? 1 : bad()),
        getTextInCellByPath: () => '칸',
    };
}

test('표 칸 안 글상자(칸 번호 65534)·못 읽는 칸이 있어도 문서가 열림', () => {
    const doc = fakeDoc([
        run({ paraIdx: 0 }),
        run({ paraIdx: 0, parentParaIdx: 0, controlIdx: 2, cellIdx: 1, cellPath: [{ controlIndex: 2, cellIndex: 1, cellParaIndex: 0 }] }),
        // 글상자: rhwp 가 parentParaIdx 에 칸 문단 번호(22)를 줌
        run({ paraIdx: 0, parentParaIdx: 22, controlIdx: 0, cellIdx: 65534, cellPath: [{ controlIndex: 0, cellIndex: 65534, cellParaIndex: 0 }] }),
        // 다른 까닭으로 못 읽는 칸도 문서 전체를 막지 않음
        run({ paraIdx: 0, parentParaIdx: 7, controlIdx: 0, cellIdx: 3, cellPath: [{ controlIndex: 0, cellIndex: 3, cellParaIndex: 0 }] }),
    ]);
    const slots = pageSlots(doc, 0);
    assert.deepEqual(slots.map(s => [s.kind, s.text]), [['para', '본문'], ['cell', '칸']]);
    // 글상자를 누르면 커서를 두지 않음 (고칠 수 없는 자리)
    assert.equal(fromHit({ sectionIndex: 0, paragraphIndex: 0, charOffset: 2, parentParaIndex: 22, controlIndex: 0, cellIndex: 65534, cellParaIndex: 0,
        cellPath: [{ controlIndex: 0, cellIndex: 65534, cellParaIndex: 0 }] }), null);
});
