// 학기 자기 평가서 웹앱(pass/self) 화면 없는 부분 시험: 붙여넣기 검사(단어 단위), 마지막 글 고르기, 명렬 읽기, 내려받기 표, 규칙과 칸 이름 맞춤.
// 가짜 이름(김가온·이하늘)만 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inserted, wordCount, newMeter, meterInput, suspicious, latest, parseRoster, rows, toCsv, CSV_HEAD, STEPS, stepKey, ITEMS, FEEL_KEY, AREAS, areaChoices, parseHash, randomId, studentHash, seatsToMake, parseHakbun, cleanName, studentId, cleanSecret, secretProblem } from '../pass/self/js/core.js';

test('넣은 글 찾기·단어 수', () => {
    assert.equal(inserted('abc', 'abXYc'), 'XY');
    assert.equal(inserted('나는 ', '나는 과학을 '), '과학을 ');
    assert.equal(wordCount(' 과학을 '), 1);
    assert.equal(wordCount('과학을 좋아 한다'), 3);
});

test('한 단어씩 치면 걸리지 않음(한글 조합·자동 완성·띄어쓰기)', () => {
    const m = newMeter();
    let s = '';
    for (const ch of '에너지 보존 법칙을 배웠다') {
        const b = s; s += ch;
        assert.equal(meterInput(m, 0, b, s, ch === ' ' ? 'insertText' : 'insertCompositionText'), false);
    }
    assert.equal(meterInput(m, 0, s, s + ' 그래프를 ', 'insertReplacementText'), false);   // 자동 완성: 한 단어 + 띄어쓰기
    assert.equal(suspicious(m), '');
});

test('여러 단어가 한꺼번에 들어오면 의심·붙여넣기 종류도', () => {
    const m = newMeter();
    assert.equal(meterInput(m, 0, '나는 ', '나는 위치 에너지가 운동 에너지로', 'insertText'), true);
    assert.match(suspicious(m), /여러 단어/);
    const m2 = newMeter();
    assert.equal(meterInput(m2, 0, '', '한단어', 'insertFromPaste'), true);
    assert.notEqual(suspicious(m2), '');
});

test('공통 QR: 학번 읽기·이름 다듬기·문서 이름(같은 학번·이름이면 같음)', async () => {
    assert.deepEqual(parseHakbun('10315'), { cls: '1-3', no: 15 });
    assert.deepEqual(parseHakbun(' 2 11 02 '), { cls: '2-11', no: 2 });
    assert.equal(parseHakbun('1031'), null);
    assert.equal(parseHakbun('40315'), null);
    assert.equal(cleanName(' 김 가온 '), '김가온');
    const a = await studentId('FormAAAAbbbbCCCC1234', '10315', '김가온', 'Moon77sky');
    assert.match(a, /^[a-f0-9]{24}$/);
    assert.equal(a, await studentId('FormAAAAbbbbCCCC1234', '10315', '김 가온', ' moon77 SKY'));   // 띄어쓰기·대소문자는 봐줌
    assert.notEqual(a, await studentId('FormAAAAbbbbCCCC1234', '10315', '이하늘', 'Moon77sky'));
    // 학번·이름만으로는 문서 이름을 알 수 없음(보안 점검 12-11): 비밀 낱말이 다르면 다른 문서, 옛 방식(셋만)과도 다름
    assert.notEqual(a, await studentId('FormAAAAbbbbCCCC1234', '10315', '김가온', 'moon77skz'));
    assert.notEqual(a, await studentId('FormAAAAbbbbCCCC1234', '10315', '김가온', ''));
});

test('비밀 낱말 검사: 짧거나 쉽거나 학번·이름이면 다시', () => {
    assert.equal(cleanSecret(' Ab C '), 'abc');
    assert.match(secretProblem('ab12', '10315', '김가온'), /6글자/);
    assert.match(secretProblem('111111', '10315', '김가온'), /같은 글자/);
    assert.match(secretProblem('x10315x', '10315', '김가온'), /학번이나 이름/);
    assert.match(secretProblem('김가온바보', '10315', '김 가온'), /6글자|학번이나 이름/);
    assert.match(secretProblem('123456', '10315', '김가온'), /쉬운/);
    assert.equal(secretProblem('푸른바다77', '10315', '김가온'), '');
});

test('같은 학생 문서가 여럿이면 더 많이 쓴 것을 보여 줌', () => {
    const l = latest([{ cls: '1-3', no: 2, name: '김가온', at: 1, st: 9 }, { cls: '1-3', no: 2, name: '김가온', at: 5, st: 1 }]);
    assert.deepEqual(l.map((s) => [s.st, s.n]), [[9, 2]]);
});

test('같은 반·번호에 다른 이름이면 둘 다 남기고 dup 표시', () => {
    const l = latest([{ cls: '1-3', no: 2, name: '김가온', at: 1 }, { cls: '1-3', no: 2, name: '이하늘', at: 2 }, { cls: '1-3', no: 2, name: '김가온', at: 3 }]);
    assert.equal(l.length, 2);
    assert.deepEqual(l.map((s) => [s.name, s.n, s.dup]), [['김가온', 2, 2], ['이하늘', 1, 2]]);
});

test('같은 반·번호는 마지막 것만, 횟수 셈', () => {
    const l = latest([
        { cls: '1-3', no: 2, at: 5, a: { a12: '새' } },
        { cls: '1-3', no: 2, at: 1, a: { a12: '옛' } },
        { cls: '1-3', no: 1, at: 3 },
    ]);
    assert.deepEqual(l.map((s) => [s.no, s.n]), [[1, 1], [2, 2]]);
    assert.equal(l[1].a.a12, '새');
});

test('명렬: 학번·반 번호·탭 모두', () => {
    const r = parseRoster('10301 김가온\n1-3\t15\t이하늘\n1 4 2 박나래\n머리줄 학번 이름\n');
    assert.deepEqual(r, { '1-3|1': '김가온', '1-3|15': '이하늘', '1-4|2': '박나래' });
});

test('내려받기 표: 영역 하나가 한 줄, 소감은 두 줄에, 영역 거르기', () => {
    const s = { cls: '1-3', no: 1, ar1: '물리', ar2: '생명', a: { a12: '에너지, "보존"', a22: '세포', a0: '재밌었다' }, fin: true, at: Date.UTC(2026, 11, 9), n: 1, pc: 0 };
    const all = rows([s], { '1-3|1': '김가온' });
    assert.equal(all.length, 2);
    assert.deepEqual(all[0].slice(0, 5), ['1-3', 1, '김가온', '물리', '에너지, "보존"']);
    assert.equal(all[1][3], '생명');
    assert.equal(all[0][4 + ITEMS.length], '재밌었다');
    assert.equal(rows([s], {}, '생명').length, 1);
    const csv = toCsv(CSV_HEAD, all);
    assert.ok(csv.startsWith('﻿반,번호,이름,영역,새로 알게 된 내용'));
    assert.ok(csv.includes('"에너지, ""보존"""'));
});

test('차례: 영역 → 네 칸 → 영역 → 네 칸 → 소감(11단계), 두 번째 영역은 첫 영역 빼고', () => {
    assert.deepEqual(STEPS.map(stepKey), ['ar1', 'a12', 'a13', 'a14', 'a15', 'ar2', 'a22', 'a23', 'a24', 'a25', 'a0']);
    assert.deepEqual(areaChoices({ ar1: '물리' }, 2), ['화학', '생명', '지구']);
});

test('칸 이름·영역이 규칙(desk/evalcloud.rules)과 같음', () => {
    const rules = readFileSync(new URL('../desk/evalcloud.rules', import.meta.url), 'utf8');
    const ks = STEPS.filter((s) => s.t !== 'area').map(stepKey);
    assert.ok(ks.includes(FEEL_KEY));
    const m = /let ks = \[([^\]]+)\]/.exec(rules);
    assert.deepEqual(m[1].split(',').map((x) => x.trim().replace(/'/g, '')).sort(), [...ks].sort());
    for (const a of AREAS) assert.ok(rules.includes(`'${a}'`));
});

test('주소·무작위 이름', () => {
    assert.deepEqual(parseHash(studentHash('FormAAAAbbbbCCCC1234', 'KeyAAAAbbbbCCCC12345678')), { f: 'FormAAAAbbbbCCCC1234', k: 'KeyAAAAbbbbCCCC12345678' });
    assert.deepEqual(parseHash('#f=짧음&k=x'), { f: '', k: '' });
    assert.match(randomId(24), /^[A-Za-z0-9]{24}$/);
});

test('개인 QR 자리: 명렬 중 이 서식 반이고 아직 없는 학생만', () => {
    const roster = { '1-3|2': '김가온', '1-3|1': '이하늘', '2-1|1': '박나래' };
    assert.deepEqual(seatsToMake(roster, ['1-3'], new Set(['1-3|2'])), [{ cls: '1-3', no: 1 }]);
});
