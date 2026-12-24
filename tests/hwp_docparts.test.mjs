// 긴 문서 나눠 보내기 (web/js/hwp/docparts.js, 2026-12-22 고5) — 가짜 문서 지도만
import test from 'node:test';
import assert from 'node:assert/strict';
import { mapText } from '../web/js/hwp/tableplan.js';
import { splitParts, outline, settled, placeOf, joinPlans, isHeading, tooLong, follow, leftovers, wholeText } from '../web/js/hwp/docparts.js';

function docOf(spec) {   // 글 = 본문 줄, 배열 = 표(줄마다 칸 글)
    const entries = [], tables = [];
    const add = e => { entries.push({ id: entries.length + 1, ...e }); return entries.length; };
    for (const x of spec) {
        if (typeof x === 'string') { add({ kind: 'para', text: x, head: '', top: '' }); continue; }
        const t = { name: `T${tables.length + 1}`, rows: x.length, cols: x[0].length, cells: [] };
        x.forEach((row, r) => row.forEach((text, c) => t.cells.push({ row: r, col: c, rowSpan: 1, colSpan: 1, text,
            id: add({ kind: 'cell', table: t.name, row: r, col: c, text, head: c ? x[r][0] : '', top: r ? x[0][c] : '' }) })));
        tables.push(t);
    }
    return { entries, tables };
}
const long = n => '가나다라 '.repeat(n);

test('짧은 문서는 한 부분, 글은 예전 지도와 같음', () => {
    const map = docOf(['1. 목적', '내용', [['이름', '반'], ['김가온', '']]]);
    const parts = splitParts(map);
    assert.equal(parts.length, 1);
    assert.equal(parts[0].cells, mapText(map));
    assert.deepEqual(parts[0].ids, map.entries.map(e => e.id));
    assert.deepEqual(parts[0].tables, ['T1']);
});

test('제목 앞에서 나누고 모든 칸이 꼭 한 부분에', () => {
    const map = docOf(['1. 목적', long(60), '2. 방침', long(60), '3. 세부 계획', [['월', '할 일'], ['3', '']]]);
    const parts = splitParts(map, { chars: 500, blanks: 50 });
    assert.ok(parts.length > 1);
    assert.deepEqual(parts.flatMap(p => p.ids).sort((a, b) => a - b), map.entries.map(e => e.id));
    assert.deepEqual(parts.map(p => p.title), ['1. 목적', '2. 방침', '3. 세부 계획'].slice(0, parts.length));
});

test('큰 표는 줄로 나누고 머리글 줄을 다시, 줄 번호는 그대로', () => {
    const rows = [['차시', '내용'], ...Array.from({ length: 40 }, (_, i) => [`${i + 1}차시`, ''])];
    const map = docOf(['1. 차시 계획', rows]);
    const parts = splitParts(map, { chars: 12000, blanks: 15 });
    assert.equal(parts.length, 3);
    assert.match(parts[1].cells, /\[표 T1\] 41줄 × 2칸 \(이어서\)\n {2}1줄: #2 차시/);
    assert.ok(!parts[1].ids.includes(2), '다시 붙인 머리글 칸은 이 부분에서 고르지 않음');
    assert.match(parts[1].cells, /\n {2}17줄: /);
    assert.deepEqual(parts.flatMap(p => p.ids), map.entries.map(e => e.id));
    assert.equal(parts[2].title, '1. 차시 계획', '제목 없는 부분은 앞 제목을 이어 씀');
    assert.deepEqual(parts.map(p => p.label), ['1. 차시 계획', '1. 차시 계획 이어서 2', '1. 차시 계획 이어서 3']);
});

test('자리 이름은 머리글·가까운 제목으로', () => {
    const map = docOf(['동아리 계획', 'Ⅰ. 개요', '목적을 적는다', [['', '']], [['이름', '반'], ['김가온', '']]]);
    assert.equal(placeOf(map, map.entries[2]), 'Ⅰ. 개요 아래');
    assert.equal(placeOf(map, map.entries[3]), 'Ⅰ. 개요 아래 표 1줄 1칸');
    assert.equal(placeOf(map, map.entries.at(-1)), '김가온 · 반');
    assert.equal(placeOf(map, map.entries[0]), '문서 첫머리');
    assert.match(outline(map), /\[이 문서의 제목들\]\nⅠ\. 개요/);
    assert.match(settled(map, [{ id: 3, text: '탐구력 기르기' }, { id: 4, text: '(확인 필요)' }]), /^- Ⅰ\. 개요 아래: 탐구력 기르기$/);
});

test('부분 답 합치기: 표 고치기는 뒤 부분부터', () => {
    const r = joinPlans([{ items: [{ id: 1, text: '가' }], ops: [{ op: 'add_rows', after: 3 }], note: '날짜 확인' }, null,
        { items: [{ id: 1, text: '겹침' }, { id: 9, text: '나' }], ops: [{ op: 'add_rows', after: 30 }], note: '날짜 확인', cut: true }]);
    assert.deepEqual(r.items.map(i => i.text), ['가', '나']);
    assert.deepEqual(r.ops.map(o => o.after), [30, 3]);
    assert.equal(r.note, '날짜 확인');
    assert.equal(r.cut, true);
});

test('제목 알아보기·긴 칸', () => {
    for (const t of ['Ⅱ. 운영 방침', '1. 목적', '가. 대상', '□ 일정', '붙임 1']) assert.ok(isHeading(t), t);
    for (const t of ['2026. 3. 2.에 시작하여 '.repeat(4), '목적을 적는다', '']) assert.ok(!isHeading(t), t);
    assert.ok(tooLong({ text: 'ㄱ'.repeat(700) }) && !tooLong({ text: '짧음' }));
});

test('채우는 사이 고친 칸만 빠지고 나머지는 지금 자리로', () => {
    const base = ['1. 목적', '가', '나', [['이름', '반'], ['김가온', '']], '끝'];
    const old = docOf(base);
    const edited = docOf(['1. 목적', '고쳤음', '나', base[3], '끝']);   // 한 줄 고침
    const f1 = follow(old, edited);
    assert.equal(f1.ids.has(2), false);
    assert.equal(f1.ids.size, old.entries.length - 1);
    const added = docOf(['1. 목적', '가', '새 줄', '나', base[3], '끝']);   // 줄 하나 더함 → 뒤 번호가 밀림
    const f2 = follow(old, added);
    assert.equal(f2.ids.get(7), 8);
    assert.equal(f2.tables.get('T1'), 'T1');
    const wider = docOf(['1. 목적', '가', '나', [...base[3], ['이하늘', '']], '끝']);   // 표 줄 수가 달라짐
    assert.equal(follow(old, wider).tables.size, 0);
});

test('안 고른 ○○·예시 표시를 알려 줌', () => {
    const map = docOf(['○○고등학교 계획', '동아리명 (예시) 탐구반', 'BOOK 읽기', '20  .   .  .', '[작성예시] 가', '예시를 보여 준다', '이름 OO', '○학년 국어', '○ 운영 방침', '○ 대상: 전 교원 ○명', '○운영 방침']);
    assert.deepEqual(leftovers(map, [{ id: 1 }]).map(e => e.id), [2, 4, 5, 7, 8, 10]);
    assert.equal(wholeText(docOf(['가', [['이름', '반'], ['김가온', '']]])), '가\n이름 | 반\n김가온');
});
