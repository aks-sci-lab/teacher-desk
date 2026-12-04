// 0.6.126 체크한 파일 모음 (문서 창 위 가운데 아이콘·파일 목록 아이콘)
import test from 'node:test';
import assert from 'node:assert/strict';
import { togglePick, isPicked, pickedFiles, pickCount, clearPicks, setPicked, addPicks, filesToCarry, onPicks } from '../web/js/picks.js';

test('한 번 누르면 체크, 다시 누르면 풀림 · 바뀌면 알림', () => {
    clearPicks();
    let calls = 0;
    const off = onPicks(() => { calls += 1; });
    const a = { path: '평가/계획.hwpx', name: '계획.hwpx', ext: '.hwpx' };
    assert.equal(togglePick(a), true);
    assert.equal(isPicked(a.path), true);
    assert.equal(togglePick(a), false);
    assert.equal(isPicked(a.path), false);
    assert.equal(calls, 2);
    setPicked(a, false);   // 이미 풀린 것은 알림 없음
    assert.equal(calls, 2);
    off();
    togglePick(a);
    assert.equal(calls, 2);
    clearPicks();
});

test('끌 때 가져갈 파일: 체크한 파일을 끌면 체크한 것 모두, 아니면 끈 파일 하나', () => {
    clearPicks();
    const a = { path: '평가/계획.hwpx', name: '계획.hwpx' };
    const b = { path: '평가/결과.xlsx', name: '결과.xlsx' };
    const c = { path: '회의/회의록.pdf', name: '회의록.pdf' };
    addPicks([a, b, a]);
    assert.equal(pickCount(), 2);
    assert.deepEqual(filesToCarry(a).map(f => f.path), ['평가/계획.hwpx', '평가/결과.xlsx']);
    assert.deepEqual(filesToCarry(c).map(f => f.path), ['회의/회의록.pdf']);
    assert.deepEqual(filesToCarry(null), []);
    assert.deepEqual(pickedFiles().map(f => f.name), ['계획.hwpx', '결과.xlsx']);
    // 이름이 없으면 경로 끝에서
    togglePick({ path: '가/나/다.hwp' });
    assert.equal(pickedFiles().pop().name, '다.hwp');
    clearPicks();
    assert.equal(pickCount(), 0);
});
