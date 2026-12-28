// 증 쓰기 '빠지는 수업'과 결과 교시 읽기 (12-28 업무 잇기 가9). 가짜 시간표만
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const L = [[1, '국어', '08:50', '09:40'], [2, '영어', '09:50', '10:40'], [3, '수학', '10:50', '11:40'], [4, '체육', '11:50', '12:40']].map(([p, subj, start, end]) => ({ p, subj, start, end }));
let lessons = L, asked = 0;
installDom(() => { asked += 1; return { cls: '2-1', lessons }; });
const { missedLessons, missedRow, periodNumbers, periodPicks, periodText } = await import('../web/js/views/slipform.js');
const wait = () => new Promise(r => setTimeout(r, 10));
const ps = p => missedLessons(L, p).map(l => `${l.p}${l.late ? '도중' : ''}`);

test('조퇴는 나간 뒤 모두, 외출은 돌아올 때까지', () => {
    assert.deepEqual(ps({ kind: 'early', time_out: '10:00' }), ['2도중', '3', '4']);
    assert.deepEqual(ps({ kind: 'early', time_out: '10:40' }), ['3', '4']);   // 끝종에 나가면 그 수업은 들은 것
    assert.deepEqual(ps({ kind: 'out', time_out: '09:45', time_return: '10:50' }), ['2']);
    assert.deepEqual(ps({ kind: 'early', time_out: '13:00' }), []);
    assert.deepEqual(ps({ kind: 'early', time_out: '' }), []);
});

test('한 줄로 보이고 시간표가 없으면 숨김', async () => {
    const p = { kind: 'early', date: '2026-12-28', time_out: '11:00' };
    const row = missedRow(p);
    row.refresh();
    await wait();
    assert.equal(row.hidden, false);
    assert.equal(row.textContent, '빠지는 수업 3교시 수학(도중) · 4교시 체육');
    p.time_out = '15:00';
    row.refresh();
    await wait();
    assert.equal(row.textContent, '빠지는 수업 없음');
    assert.equal(asked, 1);   // 시각만 바꾸면 다시 묻지 않음
    lessons = [];
    p.date = '2026-12-26';
    row.refresh();
    await wait();
    assert.equal(row.hidden, true);
});

test('적힌 교시 읽기: 숫자만 있으면 고르기, 다른 말이 있으면 글 칸', () => {
    assert.deepEqual(periodNumbers('3,4'), [3, 4]);
    assert.deepEqual(periodNumbers('3교시 4교시'), [3, 4]);
    assert.deepEqual(periodNumbers(null), []);
    assert.equal(periodNumbers('조회'), null);
    assert.equal(periodNumbers('3~5'), null);
});

test('지각·조퇴 교시는 하나만, 결과는 여러 개', () => {
    const show = (kind, periods) => periodPicks(kind, periods, L).map(c => `${c.label}${c.on ? '*' : ''}→${c.next}`);
    assert.deepEqual(show('late', '2'), ['조회만→조회', '1 국어→1', '2 영어*→', '3 수학→3', '4 체육→4']);
    assert.deepEqual(show('late', '조회'), ['조회만*→', '1 국어→1', '2 영어→2', '3 수학→3', '4 체육→4']);
    assert.deepEqual(show('early', null), ['1 국어→1', '2 영어→2', '3 수학→3', '4 체육→4', '종례만→종례']);
    assert.deepEqual(show('result', '3'), ['1 국어→1,3', '2 영어→2,3', '3 수학*→', '4 체육→3,4']);
    // 칩으로 보여 줄 수 없으면 글 칸: 시간표 없음 · 그날 없는 교시 · 다른 말 · 지각에 여러 교시(옛 기록)
    assert.equal(periodPicks('late', '2', []), null);
    assert.equal(periodPicks('late', '7', L), null);
    assert.equal(periodPicks('late', '종례', L), null);
    assert.equal(periodPicks('result', '조회', L), null);
    assert.equal(periodPicks('early', '3,4', L), null);
});

test('교시 읽는 글: 지각은 까지, 조퇴는 부터', () => {
    assert.equal(periodText('late', '2'), '2교시까지');
    assert.equal(periodText('early', '5'), '5교시부터');
    assert.equal(periodText('late', '2교시'), '2교시까지');
    assert.equal(periodText('result', '3,4'), '3,4교시');
    assert.equal(periodText('early', '3,4'), '3,4교시');
    assert.equal(periodText('late', '조회'), '조회');
    assert.equal(periodText('late', null), '');
});
