// 전자칠판 수업 화면 계산(pass/board/js/board.js, 수업 진도표 R3) 시험 — 학생 정보 없는 가짜 진도표
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHash, pickNow, slotKey, nextStep, applyMark, undoOps, wire, notYet, courseOf, savedLink, saveLink, cleanCode, newScanCode, scanUrl } from '../pass/board/js/board.js';

const snap = () => ({
    periods: { 1: { start: '08:50', end: '09:40' }, 2: { start: '09:50', end: '10:40' }, 3: { start: '10:50', end: '11:40' } },
    slots: [{ d: 2, p: 1, subj: '과학', cls: '2-1' }, { d: 2, p: 3, subj: '과학', cls: '2-3' }, { d: 3, p: 2, subj: '과학', cls: '2-2' }],
    courses: [{ id: 7, subj: '과학', title: '과학', classes: ['2-1', '2-3'],
        steps: [{ id: 11, no: 1, title: '가', links: [] }, { id: 12, no: 2, title: '나', links: [] }, { id: 13, no: 3, title: '다', links: [] }],
        done: { '2-1': { 11: '2026-12-01' }, '2-3': {} } }],
});

test('주소 # 읽기: 칠판 열쇠는 24글자 소문자·숫자만', () => {
    const k = 'a'.repeat(24);
    assert.deepEqual(parseHash(`#p=td-eval-90696&k=AIzaKEY_123&b=${k}`), { p: 'td-eval-90696', k: 'AIzaKEY_123', b: k });
    assert.equal(parseHash('#b=short').b, '');
    assert.equal(parseHash(`#b=${'A'.repeat(24)}`).b, '');
});

test('지금 수업: 쉬는 시간엔 다음 교시, 수업이 다 끝나면 마지막', () => {
    const wed = (h, m) => new Date(2026, 11, 9, h, m);   // 2026-12-09 수요일 = d 2
    assert.equal(pickNow(snap(), wed(9, 0)).cur.cls, '2-1');
    assert.equal(pickNow(snap(), wed(9, 45)).cur.cls, '2-3');
    assert.equal(pickNow(snap(), wed(15, 0)).cur.cls, '2-3');
    assert.equal(pickNow(snap(), wed(9, 0)).today.length, 2);
    assert.equal(pickNow(snap(), new Date(2026, 11, 13, 9, 0)).cur, null);   // 일요일
});

test('고른 반은 교시가 바뀌면 풀림: 같은 교시 안에서는 값이 그대로', () => {
    const at = (d, h, m) => slotKey(snap(), new Date(2026, 11, d, h, m));
    assert.equal(at(9, 8, 55), at(9, 9, 40));        // 1교시 내내
    assert.notEqual(at(9, 9, 40), at(9, 9, 41));     // 1교시가 끝나면 3교시 반
    assert.equal(at(9, 9, 41), at(9, 11, 30));
    assert.notEqual(at(9, 15, 0), at(16, 15, 0));    // 다음 주 같은 요일
    assert.notEqual(at(12, 9, 0), at(13, 9, 0));     // 수업 없는 날끼리도 날이 바뀌면 풀림
});

test('다음 차시·체크 규칙은 PC(desk/lessons.py)와 같음', () => {
    const s = snap();
    const c = courseOf(s, '과학');
    assert.equal(nextStep(c, '2-1').no, 2);
    applyMark(c, '2-3', 12, 'upto', 'D');
    assert.deepEqual(Object.keys(c.done['2-3']).sort(), ['11', '12']);
    assert.equal(nextStep(c, '2-3').no, 3);
    applyMark(c, '2-3', 12, 'upto', 'D2');                // 같은 체크가 또 와도 그대로(예전엔 도로 풀렸음)
    assert.deepEqual(c.done['2-3'], { 11: 'D', 12: 'D' });
    applyMark(c, '2-3', 13, 'on', 'D');
    assert.equal(nextStep(c, '2-3'), null);
    applyMark(c, '2-3', 11, 'upto', 'D2');                // 앞 줄을 눌러도 뒤 ✓ 는 안 지워짐
    assert.deepEqual(Object.keys(c.done['2-3']), ['11', '12', '13']);
    applyMark(c, '2-3', 12, 'off');
    assert.equal(nextStep(c, '2-3').no, 2);               // 건너뛴 차시가 다음(PC 와 같음)
});

test('칠판 되돌리기: 켠 줄은 빼고 뺀 줄은 예전 날짜로, 클라우드에는 규칙이 받는 낱말로', () => {
    const before = { 11: 'A' }, c = courseOf(snap(), '과학');
    c.done['2-1'] = { ...before };
    applyMark(c, '2-1', 13, 'upto', 'D');
    for (const op of undoOps(before, c.done['2-1'])) applyMark(c, '2-1', op.s, op.m, op.d);
    assert.deepEqual(c.done['2-1'], before);
    assert.deepEqual(undoOps(before, {}), [{ s: 11, m: 'on', d: 'A' }]);
    assert.deepEqual([wire({ s: 11, m: 'upto' }), wire({ s: 11, m: 'on' }), wire({ s: 11, m: 'off' })],
        [{ s: 11, m: 'upto' }, { s: 11, m: 'toggle' }, { s: -11, m: 'toggle' }]);
});

test('다시 읽을 때: PC 가 이미 받은 체크는 빼고, 아직인 것만 덧그림(서버 시각끼리 견줌)', () => {
    assert.deepEqual(notYet([{ t: 1000 }, { t: 200000 }], 100000).map(m => m.t), [200000]);
    assert.equal(notYet([{ t: 5 }], 0).length, 1);
});

test('칠판 기억·번호 다듬기: 한 번 연결하면 이 기기에 남고, 지우면 다시 번호', () => {
    const m = new Map();
    const st = { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) };
    assert.equal(savedLink(st), null);
    const h = { p: 'td-eval-90696', k: 'AIzaKEY_123', b: 'c'.repeat(24) };
    saveLink(st, h);
    assert.deepEqual(savedLink(st), h);
    saveLink(st, null);
    assert.equal(savedLink(st), null);
    assert.equal(cleanCode('482 913'), '482913');
    assert.equal(cleanCode('12-34-5678'), '123456');
});

test('휴대폰 QR 번호: 16글자 영문·숫자, 매번 다르고, 텔레그램 시작 주소에 bd 를 붙임', () => {
    const a = newScanCode(), b = newScanCode();
    assert.match(a, /^[A-Za-z0-9]{16}$/);
    assert.notEqual(a, b);
    let i = 0;
    assert.equal(newScanCode(n => Uint8Array.from({ length: n }, () => (i++ % 2 ? 0 : 255))), 'A'.repeat(16));   // 248 이상은 버림
    assert.equal(scanUrl('td_test_bot', a), `https://t.me/td_test_bot?start=bd${a}`);
});
