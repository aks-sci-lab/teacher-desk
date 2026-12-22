// 엑셀 편집기: 학교 파일에 흔한 IF 수식 (12-22 선생님 "수식 계산이 안되" — 칸에 =IF(… 글자가 그대로 보임). 가짜 자료
// 기대값은 LibreOffice 로 다시 계산해 맞춰 본 것 + 엑셀 규칙이 다른 곳은 엑셀 기준
import test from 'node:test';
import assert from 'node:assert/strict';
import { evalFormula, evalCell, Book, normalizeSheet, addCachedValues } from '../web/js/views/xlsxcalc.js';
import { formatValue, asDateText } from '../web/js/views/xlsxfmt.js';

const rows = [
    ['이름', '국어', '수학', '날짜', '빈칸'],
    ['김가온', '90', '80', '2026-03-02', ''],
    ['이하늘', '', '', '', ''],
    ['박나래', '결시', '70', '2026-03-09', ''],
];
const ev = f => { const r = evalFormula(f, rows); return r.ok ? r.value : null; };

test('빈칸 비교: 빈칸은 "" 와도 0 과도 같음', () => {
    assert.equal(ev('=IF(B3="","",B3+C3)'), '');
    assert.equal(ev('=IF(B2="","",B2+C2)'), '170');
    assert.equal(ev('=IF(B3=0,"영",B3)'), '영');
    assert.equal(ev('=IF(ISBLANK(B3),"미응시",B3)'), '미응시');
    assert.equal(ev('=IF(SUM(B3,C3)=0,"",SUM(B3,C3))'), '');
    assert.equal(ev('=E3'), '0');
});

test('여러 겹 IF·글 속 괄호와 쉼표·빈 인자', () => {
    assert.equal(ev('=IF(B2>=90,"A",IF(B2>=80,"B",IF(B2>=70,"C","D")))'), 'A');
    assert.equal(ev('=IF(C4>=90,"A",IF(C4>=80,"B",IF(C4>=70,"C","D")))'), 'C');
    assert.equal(ev('=IF(B4="결시","(결시), 확인",B4)'), '(결시), 확인');
    assert.equal(ev('=IF(TRUE,,5)'), '0');
    assert.equal(ev('=IF(FALSE,1)'), 'FALSE');
    assert.equal(ev('=IF(AND(ISNUMBER(B4),ISNUMBER(C4)),B4+C4,"")'), '');
});

test('& 이어 붙이기·TEXT·날짜', () => {
    assert.equal(ev('=IF(D2="","",A2&" ("&TEXT(D2,"m월 d일")&")")'), '김가온 (3월 2일)');
    assert.equal(ev('=D2+7'), '46090');
    assert.equal(asDateText(ev('=D2+7'), 'yyyy-mm-dd'), '2026-03-09');
    assert.equal(asDateText('170', '0'), '170');
    assert.equal(ev('=CHOOSE(WEEKDAY(D2),"일","월","화","수","목","금","토")'), '월');
    assert.equal(ev('=D4-D2'), '7');
});

test('오류는 엑셀과 같은 글, 틀린 값은 내지 않음', () => {
    assert.equal(ev('=B2/B3'), '#DIV/0!');
    assert.equal(ev('=B4+1'), '#VALUE!');
    assert.equal(ev('=IFERROR(B4+1,"-")'), '-');
    assert.equal(ev('=IF(#REF!=1,#REF!,"")'), '#REF!');
    assert.equal(ev('=-2^2'), '4');
    assert.equal(ev('=ROUND(2.675,2)'), '2.68');
    assert.equal(ev('=ROUND(-2.5,0)'), '-3');
    assert.equal(ev('=VLOOKUP(75,B2:C4,2)'), '#N/A');
    assert.equal(ev('=INDIRECT("B2")'), null);
    assert.equal(ev('=IF(B2:B4>0,1,0)'), null);   // 칸 자리를 모르면 여러 칸 비교는 안 함
    assert.equal(ev('=SUMPRODUCT((B2:B4<>"")*(C2:C4>=70))'), '2');
    assert.equal(ev('=SUMPRODUCT(1/COUNTIF(A2:A4,A2:A4))'), '3');
});

const book = shs => { const s = shs.map(normalizeSheet); return [new Book(s), s]; };

test("글자 '03'·배열 수식 칸·다 못 읽은 시트·순환 참조", () => {
    const [b, s] = book([{
        name: '가', part: 'a', rows: [['03', '3', '=A1=B1', '=SUM(A1:B1)', '=A1+0', '=G1+1', '=F1', '=I1+1', '=ROW(A1)']],
        texts: { '0,0': '03' }, locked: ['0,8'],
    }, { name: '나', part: 'b', rows: [['1'], ['2'], ['3']], truncated: true }, { name: '다', part: 'c', rows: [['=SUM(나!A1:A2)', '=SUM(나!A:A)', '=COUNTIF(가!A:A,"")']] }]);
    const v = (i, c) => { const r = evalCell(b, s[i], 0, c); return r.ok ? r.value : null; };
    assert.equal(v(0, 2), 'FALSE');
    assert.equal(v(0, 3), '3');
    assert.equal(v(0, 4), '3');
    assert.equal(v(0, 5), null);   // 서로 물림
    assert.equal(v(0, 7), null);   // 배열 수식 칸을 씀 → 저장된 값
    assert.equal(v(2, 0), '3');
    assert.equal(v(2, 1), null);   // 못 읽은 줄이 있음
    assert.equal(v(2, 2), '1048575');
});

test('길게 이어진 누계와 저장할 계산값', () => {
    const long = Array.from({ length: 1500 }, (_, i) => ['1', i ? `=B${i}+A${i + 1}` : '=A1']);
    const [b, s] = book([{ name: '가', part: 'a', rows: long }]);
    for (let r = 0; r < 1500; r++) assert.equal(evalCell(b, s[0], r, 1).value, String(r + 1));

    const [, t] = book([{
        name: '가', part: 'a', rows: [['', '=IF(A1="","",A1)', '=IF(A1="","빈칸","참")', '2026-03-02', '=D1+1', '=D1']],
        cached: { '0,1': '5', '0,2': '참', '0,4': '2026-03-03', '0,5': '2026-03-01' },
    }]);
    const cv = addCachedValues(t, [{ part: 'a', r: 0, c: 0, v: '' }]).filter(d => 'cv' in d).map(d => [d.c, d.cv]);
    assert.deepEqual(cv, [[1, ''], [2, '빈칸'], [5, '46083']]);   // 같은 값(E1)은 안 보냄
});

test('표시 형식: 앞 0 채우기·전화번호·# 자리', () => {
    assert.equal(formatValue('5', '00'), '05');
    assert.equal(formatValue('0', '#,###'), '');
    assert.equal(formatValue('1012345678', '000-0000-0000'), '010-1234-5678');
    assert.equal(formatValue('1.005', '0.00'), '1.01');
    assert.equal(formatValue('-0.001', '0.0'), '0.0');
    assert.equal(formatValue('1.5', '0.##'), '1.5');
    assert.equal(formatValue('1234567', '#,##0'), '1,234,567');
});
