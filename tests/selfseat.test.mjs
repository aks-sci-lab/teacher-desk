// 설문 공통 QR 학생 쪽 도우미(pass/eval/js/cloud/selfseat.js, 2026-12-16). 가짜 이름만.
import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { SID_RE, normName, classKey, pickEval, nameHash, whoKey, seatCode, lastWho, rememberWho } from '../pass/eval/js/cloud/selfseat.js';

const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };

test('이름 지문은 데스크(desk/evalselfseat.py name_hash)와 같다', async () => {
    assert.equal(await nameHash('abcdefghij0123456789', '10101', '김 가온', webcrypto.subtle), 'b77833a7ac2c');   // tests/test_selfseat.py 와 같은 줄
    assert.equal(normName(' 이 하늘 '), '이하늘');
    assert.equal(await whoKey('abcdefghij0123456789', '10101', '김가온', webcrypto.subtle), '80bd8d19d1327e8b9d45566d');   // 명렬 맞춰 보기 문서 이름(who_key)
});

test('학번 모양과 반 길', () => {
    assert.ok(SID_RE.test('10305') && !SID_RE.test('40101') && !SID_RE.test('1030'));
    assert.equal(classKey('21003'), '2-10');
    const meta = { open: true, route: { '1-3': 'bbbbbbbbbbbbbbbbbbbb', '1-4': '나쁜값' } };
    assert.equal(pickEval(meta, 'aaaaaaaaaaaaaaaaaaaa', '10305'), 'bbbbbbbbbbbbbbbbbbbb');
    assert.equal(pickEval(meta, 'aaaaaaaaaaaaaaaaaaaa', '10401'), 'aaaaaaaaaaaaaaaaaaaa');   // 모양이 틀린 길은 안 씀
    assert.equal(pickEval(meta, 'aaaaaaaaaaaaaaaaaaaa', '10901'), 'aaaaaaaaaaaaaaaaaaaa');   // 길에 없는 반은 지금 평가
});

test('자리 코드: 같은 기기·학번·이름이면 같은 코드, 이름이 다르면 새 자리(돌려 쓰는 태블릿)', () => {
    const st = store();
    const a = seatCode(st, 'e1', '10101', 'aaaaaaaaaaaa');
    assert.match(a, /^[A-Z0-9]{14}$/);
    assert.equal(seatCode(st, 'e1', '10101', 'aaaaaaaaaaaa'), a);
    assert.notEqual(seatCode(st, 'e1', '10101', 'bbbbbbbbbbbb'), a);
    rememberWho(st, '10101');
    assert.deepEqual(lastWho(st), { sid: '10101' });   // 이름은 기억하지 않음
    assert.ok(![...st.m.values()].some((v) => v.includes('김')));
});
