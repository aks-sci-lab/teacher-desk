// 엑셀 편집기 X4: 정렬 차례·자료 덩어리·머리글·막을 곳, 찾기·바꾸기 계산
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareCells, sortOrder, currentRegion, looksLikeHeader, sortBlocker, dropTail, makeMatcher, cellText, replaceIn } from '../web/js/views/xlsxsortcalc.js';
import { shiftFormula } from '../web/js/views/xlsxref.js';

test('숫자 < 글, 한글 가나다, 빈칸은 늘 맨 뒤', () => {
    const vals = ['이하늘', '', '10', '김가온', '9', '2반', '10반'];
    const asc = [...vals].sort((a, b) => compareCells(a, b));
    assert.deepEqual(asc, ['9', '10', '2반', '10반', '김가온', '이하늘', '']);   // 글 속 숫자도 크기대로
    const desc = [...vals].sort((a, b) => compareCells(a, b, true));
    assert.equal(desc[0], '이하늘');
    assert.equal(desc.at(-1), '');
});

test('같은 값은 원래 차례 그대로 (안정 정렬)', () => {
    const v = { 1: '90', 2: '80', 3: '90', 4: '80' };
    assert.deepEqual(sortOrder([1, 2, 3, 4], r => v[r]), [2, 4, 1, 3]);
    assert.deepEqual(sortOrder([1, 2, 3, 4], r => v[r], true), [1, 3, 2, 4]);
});

const sheet = rows => ({ rows, merges: [] });

test('이어진 자료 덩어리와 머리글 알아보기', () => {
    const sh = sheet([
        ['', '', '', ''],
        ['', '이름', '점수', ''],
        ['', '김가온', '90', ''],
        ['', '이하늘', '85', ''],
        ['', '', '', ''],
        ['', '', '메모', ''],
    ]);
    const b = currentRegion(sh, 2, 2);
    assert.deepEqual(b, { r1: 1, c1: 1, r2: 3, c2: 2 });
    assert.equal(looksLikeHeader(sh, b), true);
    assert.equal(looksLikeHeader(sh, { r1: 2, c1: 1, r2: 3, c2: 2 }), false);
});

test('병합·숨긴 줄·잘린 시트·잠긴 칸은 정렬 막음', () => {
    const b = { r1: 0, c1: 0, r2: 2, c2: 1 };
    assert.equal(sortBlocker(sheet([['a', '1'], ['b', '2'], ['c', '3']]), b), '');
    assert.equal(sortBlocker(sheet([['a', '1'], ['b', '=B1+1'], ['c', '3']]), b), '');   // 수식은 주소를 옮겨 정렬
    assert.match(sortBlocker({ ...sheet([['a'], ['b'], ['c']]), merges: [[1, 0, 1, 1]] }, b), /병합/);
    assert.match(sortBlocker({ ...sheet([['a'], ['b'], ['c']]), hiddenRows: new Set([2]) }, b), /숨긴/);
    assert.match(sortBlocker({ ...sheet([['a'], ['b'], ['c']]), truncated: true }, b), /엑셀/);
    assert.match(sortBlocker(sheet([['a', '1'], ['b', '2'], ['c', '3']]), b, (r, c) => r === 1 && c === 1), /잠긴/);
});

test('찾기·바꾸기: 대소문자 무시, 칸 전체, 수식은 고를 때만', () => {
    const rx = makeMatcher('a.b');
    assert.equal(replaceIn('xA.Bx a.b', rx, '-', false), 'x-x -');
    assert.equal(replaceIn('axb', makeMatcher('a.b'), '-', false), null);   // 점은 글자 그대로
    assert.equal(replaceIn('김가온', makeMatcher('김가온', { whole: true }), '김온', false), '김온');
    assert.equal(replaceIn('김가온 학생', makeMatcher('김가온', { whole: true }), '김온', false), null);
    assert.equal(replaceIn('=SUM(A1:A2)', makeMatcher('A1'), 'B1', false), null);
    assert.equal(replaceIn('=SUM(A1:A2)', makeMatcher('A1'), 'B1', true), '=SUM(B1:A2)');
    assert.equal(cellText('=1+1', '2', false), '2');
    assert.equal(cellText('=1+1', '2', true), '=1+1');
    assert.equal(makeMatcher(''), null);
    assert.equal(replaceIn('$1 값', makeMatcher('값'), '$&$&', false), '$1 $&$&');   // 바꿀 글의 $ 는 글자 그대로
});

test('숨긴 줄에서는 자료 덩어리를 넓히지 않음', () => {
    const sh = { rows: [['이름'], ['김가온'], ['메모'], ['이하늘']], merges: [], hiddenRows: new Set([2]) };
    assert.deepEqual(currentRegion(sh, 1, 0), { r1: 0, c1: 0, r2: 1, c2: 0 });
});

test('맨 아래 합계·평균 줄은 정렬에서 빼고, 이름이 비슷한 자료 줄은 그대로', () => {
    const cut = (...tail) => { const rows = [['번호', '이름', '점수'], ['1', '이하늘', '90'], ['2', '김가온', '80'], ...tail]; return rows.length - 1 - dropTail(sheet(rows), { r1: 0, c1: 0, r2: rows.length - 1, c2: 2 }).r2; };
    assert.equal(cut(), 0);
    assert.equal(cut(['', '평균', '=AVERAGE(C2:C3)']), 1);
    assert.equal(cut(['합 계', '', '170'], ['학급 평균', '', '85']), 2);
    assert.equal(cut(['표준편차(학급)', '', '5']), 1);
    assert.equal(cut(['3', '평균', '70']), 0);          // 번호가 있으면 자료 줄
    assert.equal(cut(['회계', '', '70']), 0);
    assert.equal(cut(['평균', '', '']), 0);             // 값이 없으면 그냥 글
    assert.equal(cut(['평균', '', '85'], ['4', '박나무', '70']), 0);   // 가운데 있는 것은 안 건드림
});

test("붙여 쓴 '학급평균'·'최고점수'와 위 줄을 셈하는 수식 줄도 정렬에서 뺌 (12-28)", () => {
    const head = ['번호', '이름', '점수'], kids = [['1', '이하늘', '90'], ['2', '김가온', '80'], ['3', '박나무', '70']];
    const cut = (tail, body = kids) => { const rows = [head, ...body, ...tail]; return rows.length - 1 - dropTail(sheet(rows), { r1: 0, c1: 0, r2: rows.length - 1, c2: 2 }).r2; };
    for (const name of ['학급평균', '반평균', '과목평균', '전체평균', '2학년평균', '2학년 3반 평균', '학급 평균', '최고점수', '최고점', '최저', '응시자수', '응시 인원', '인원', '학생 수', '평균:', '합계 :', '계', '총합계', '총평균'])
        assert.equal(cut([[name, '', '80']]), 1, name);
    for (const name of ['회계', '통계', '시계', '김가온', '인원이', '평균대', '최고은', '최저은', '한계'])
        assert.equal(cut([[name, '', '80']]), 0, name);
    assert.equal(cut([['가나 다라마 '.repeat(200) + '끝말', '', '80']]), 0);   // 긴 글에서도 오래 걸리지 않음
    assert.equal(cut([['우리 반 어림', '', '=ROUND(AVERAGE(C2:C4),1)']]), 1);     // 이름을 몰라도 수식으로
    assert.equal(cut([['', '', '=SUM($C$2:$C$4)'], ['', '', '=MAX(C2:C4)']]), 2);
    assert.equal(cut([], [['1', '이하늘', '90'], ['2', '김가온', '=SUM(C$2:C3)'], ['3', '박나무', '=SUM(C$2:C4)']]), 0);   // 제 줄이 든 누계
    assert.equal(cut([['박나무', '', '=RANK(C2,C2:C4)']]), 0);
    assert.equal(cut([['박나무', '', "=SUM(명단!C2:C4)"]]), 0);
    assert.equal(cut([], [['국어평균', '', '80'], ['수학평균', '', '70'], ['영어평균', '', '90']]), 0);   // 모두 그런 이름이면 자료
});

test('번호·앞까지 합을 끌어 채운 수식 열은 자료, 첫 줄만 다르면 그대로 막음 (12-28)', () => {
    const cut = rows => rows.length - 1 - dropTail(sheet(rows), { r1: 0, c1: 0, r2: rows.length - 1, c2: rows[0].length - 1 }).r2;
    const kids = ['이하늘', '김가온', '박나무', '최바다'], head = ['번호', '이름', '점수', '앞까지 합'];
    const made = first => [head, ...kids.map((n, i) => [`=MAX(A$1:A${i + 1})+1`, n, `${90 - i}`, i || first === undefined ? `=SUM(C$1:C${i + 1})` : first])];
    assert.equal(cut(made()), 0);
    assert.equal(cut([...made(), ['', '우리 반', '=SUM(C2:C5)', '']]), 1);          // 그 아래 합계 줄은 그대로 뺌
    assert.equal(cut([...made(), ['', '합계', '350', '=SUM(C$1:C5)']]), 1);         // 합계 줄까지 끌어 채웠어도 이름으로
    // 모든 줄이 같은 모양이면 어느 줄로 옮겨도 그 자리의 수식과 같음 → 정렬해도 값이 틀어지지 않음
    const rows = made();
    for (let a = 1; a < rows.length; a++) for (let b = 1; b < rows.length; b++) for (const c of [0, 3]) assert.equal(shiftFormula(rows[a][c], b - a, 0), rows[b][c]);
    // 첫 줄에 0 을 직접 적은 장부는 0 이 가운데로 섞여 틀리므로 아직 정렬하지 않음
    assert.ok(cut(made('0')) > 0);
});
