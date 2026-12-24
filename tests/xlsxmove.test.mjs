// 엑셀 편집기: 잘라내서 붙이기 = 옮기기 (web/js/views/xlsxmove.js) — 수식 주소가 밀려 합계가 틀리던 것 (12-24 기능 검증)
import test from 'node:test';
import assert from 'node:assert/strict';
import { moveRefs, followMoved, cutActive } from '../web/js/views/xlsxmove.js';

const mv = (o = {}) => ({ src: '표', dst: '표', r1: 0, c1: 0, r2: 0, c2: 0, dr: 0, dc: 0, ...o });

test('합계 칸만 옮기면 주소는 그대로', () => {
    const m = mv({ r1: 5, r2: 5, c1: 1, c2: 1, dr: 3, dc: 2 });   // B6 → D9
    assert.equal(moveRefs('=SUM(B1:B5)+$C$1', m, '표'), '=SUM(B1:B5)+$C$1');
});

test('옮긴 칸을 가리키던 주소는 따라감: 낱칸·$·범위 전체·글 안은 그대로', () => {
    const m = mv({ r1: 0, r2: 4, c1: 1, c2: 1, dr: 10, dc: 1 });   // B1:B5 → C11:C15
    assert.equal(moveRefs('=SUM(B1:B5)*$B$2&"B1"', m, '표'), '=SUM(C11:C15)*$C$12&"B1"');
    assert.equal(moveRefs('=SUM(A1:B5)', m, '표'), '=SUM(A1:B5)');   // 일부만 걸친 범위는 그대로
    assert.equal(moveRefs('=B1', m, '다른'), '=B1');
    assert.equal(moveRefs('=표!B1+SUM(표!B1:B5)', m, '다른'), '=표!C11+SUM(표!C11:C15)');
    assert.equal(moveRefs('글 B1', m, '표'), '글 B1');
});

test('범위의 끝 줄만 옮기면 범위가 늘거나 줆', () => {
    assert.equal(moveRefs('=SUM(A1:A5)', mv({ r1: 4, r2: 4, dr: 2 }), '표'), '=SUM(A1:A7)');
    assert.equal(moveRefs('=SUM(A2:A5)', mv({ r1: 1, r2: 1, dr: -1 }), '표'), '=SUM(A1:A5)');
    assert.equal(moveRefs('=SUM(A1:A5)', mv({ r1: 2, r2: 2, dr: 6 }), '표'), '=SUM(A1:A5)');   // 가운데 칸
});

test('다른 시트로 옮기면 시트 이름이 붙음', () => {
    const m = mv({ dst: '6월 합계', r1: 0, r2: 1, c1: 0, c2: 1, dr: 0, dc: 0 });
    assert.equal(moveRefs('=A1+C9', m, '표', '6월 합계'), '=A1+표!C9');       // 옮긴 수식
    assert.equal(moveRefs('=A1+C9', m, '표'), "='6월 합계'!A1+C9");           // 남은 수식
    assert.equal(moveRefs('=표!A1', m, '6월 합계'), '=A1');
});

test('다른 수식 따라가기: 붙인 칸·잠긴 칸은 안 건드리고 되돌릴 기록을 줌', () => {
    const sheets = [
        { name: '표', rows: [['', '=A1'], ['5', '=A1']], lockedSet: new Set(['1,1']) },
        { name: '둘째', rows: [['=표!A1', '=A1']] },
    ];
    const m = mv({ dr: 1 });   // A1 → A2
    const out = followMoved(sheets, m, (si, r, c) => si === 0 && r === 1 && c === 0);
    assert.deepEqual(sheets[0].rows, [['', '=A2'], ['5', '=A1']]);
    assert.deepEqual(sheets[1].rows, [['=표!A2', '=A1']]);
    assert.deepEqual(out, [{ si: 0, entries: [{ r: 0, c: 1, prev: '=A1' }] }, { si: 1, entries: [{ r: 0, c: 0, prev: '=표!A1' }] }]);
});

test('잘라내기를 되돌렸거나 이미 붙였거나 줄을 넣었으면 옮기기가 아님', () => {
    const ed = { sheets: [{ name: '표' }], clip: { cut: { no: 3, si: 0, name: '표' } }, undoStack: [{ no: 3 }, { no: 4 }] };
    assert.equal(cutActive(ed), true);
    ed.clip.cut.done = 4; assert.equal(cutActive(ed), false);
    ed.undoStack.pop(); assert.equal(cutActive(ed), true);    // 붙이기를 되돌림
    ed.undoStack.push({ no: 5, kind: 'struct' }); assert.equal(cutActive(ed), false);
    ed.undoStack = []; assert.equal(cutActive(ed), false);
});
