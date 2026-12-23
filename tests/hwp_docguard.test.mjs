// AI 가 양식을 채운 계획 살피기 (web/js/hwp/docguard.js, 2026-12-24 점검 4·5·7번) — 가짜 문서 지도만
import test from 'node:test';
import assert from 'node:assert/strict';
import { lostLines, restore, risky, doubtful, deletedText, nameOf, groupsOf, plainNote } from '../web/js/hwp/docguard.js';

function docOf(spec) {   // 글 = 본문 줄, 배열 = 표
    const entries = [], tables = [];
    const add = e => { entries.push({ id: entries.length + 1, ...e }); return entries.length; };
    for (const x of spec) {
        if (typeof x === 'string') { add({ kind: 'para', text: x }); continue; }
        const name = `T${tables.length + 1}`;
        x.forEach((row, r) => row.forEach((text, c) => add({ kind: 'cell', table: name, row: r, col: c, rowSpan: 1, colSpan: 1, text })));
        tables.push({ name, rows: x.length, cols: x[0].length });
    }
    return { entries, tables };
}

test('기본점수·미제출 줄이 없어지면 찾아서 원래 자리에 되살림', () => {
    const old = '사료 분석이 정확함 10\n일부 정확함 8\n기본점수 6\n미제출 0';
    const { lines } = lostLines(old, '실험 설계가 정확함 10\n일부 정확함 8');
    assert.deepEqual(lines.map(l => l.text), ['기본점수 6', '미제출 0']);
    assert.equal(restore(old, '실험 설계가 정확함 10\n일부 정확함 8', lines), '실험 설계가 정확함 10\n일부 정확함 8\n기본점수 6\n미제출 0');
    assert.equal(restore('배점 20점\n가\n나', '다\n라', [{ i: 0, text: '배점 20점' }]), '배점 20점\n다\n라');
    assert.equal(restore('기본점수', '가산점', [{ i: 0, text: '기본점수' }]), '기본점수');
    assert.equal(lostLines(old, '설계 10\n기본 점수 4\n미제출 0').lines.length, 0, '띄어쓰기가 달라도 있으면 됨');
    assert.equal(lostLines('사료를 읽는다', '실험을 한다').lines.length, 0);
});

test('성취기준 수가 줄면 알림', () => {
    assert.deepEqual(lostLines('[12역01-01] 가\n[12역01-02] 나\n[12역01-03] 다', '[12물01-01] 가').codes, [3, 1]);
    assert.equal(lostLines('[12역01-01] 가\n[12역01-02] 나', '[12물01-01] 가\n[12물01-02] 나').codes, null);
});

test('예시 표시가 없는 글을 통째로 지우는 것은 위험', () => {
    assert.equal(risky('remove', '', '실험 과정이 타당하며 결과를 해석함'), true);
    assert.equal(risky('remove', '', '※ 작성 요령: 학교 상황에 맞게 적는다'), false);
    assert.equal(risky('remove', '', '(예시) 기본점수 10점'), true, '중요한 줄은 예시 표시가 있어도');
    assert.equal(risky('sample', '새 글', '실험 과정'), false);
});

const map = docOf(['1. 평가 계획', [['영역', '배점'], ['사료 탐구', '사료 해석의 정확성'], ['역사 신문', '신문 구성의 충실성']], '2. 유의 사항', '정정 기간을 둔다']);

test('자리 이름: 예시 글은 이름으로 안 쓰고 줄·칸으로', () => {
    assert.equal(nameOf(map, map.entries[4]), '사료 탐구 · 배점');
    assert.equal(nameOf(map, map.entries[4], new Set([4])), '배점 · 2줄');
    assert.equal(nameOf(map, map.entries[8]), '본문 「정정 기간을 둔다」');
    assert.equal(plainNote(map, '#5 와 #7번 확인, #999', new Set([4])), '「배점 · 2줄」 와 「역사 신문 · 배점」 확인, #999');
});

test('제목별 묶음과, 예시 표에서 안 고른 칸', () => {
    const rows = [4, 5, 9].map(id => ({ id, kind: 'sample', cell: map.entries[id - 1] }));
    assert.deepEqual(groupsOf(map, rows).map(g => [g.title, g.rows.length]), [['1. 평가 계획', 2], ['2. 유의 사항', 1]]);
    const t = docOf([[['요소', '기준'], ['사료 하나', '가나'], ['사료 둘', '다라'], ['사료 셋', '마바'], ['미제출', '안 낸 경우']]]);
    const some = [3, 5].map(id => ({ id, kind: 'sample', cell: t.entries[id - 1] }));
    assert.deepEqual(doubtful(t, some).map(e => e.text), ['사료 셋'], '같은 열에서 하나만 안 바꿈, 미제출 줄은 뺌');
    assert.deepEqual(doubtful(t, some.slice(1)), [], '예시 칸이 하나뿐이면 짐작하지 않음');
});

test('줄 지우기: 글이 든 줄이면 그 글을 알려 줌', () => {
    assert.equal(deletedText(map, { table: 'T1', op: 'delete_rows', from: 3, to: 3 }), '역사 신문 / 신문 구성의 충실성');
    assert.equal(deletedText(map, { table: 'T1', op: 'add_rows', after: 3 }), '');
});
