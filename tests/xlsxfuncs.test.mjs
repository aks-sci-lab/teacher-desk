// 엑셀 편집기 X5b 함수 더하기 시험 (가짜 자료)
import test from 'node:test';
import assert from 'node:assert/strict';
import { evalFormula } from '../web/js/views/xlsxcalc.js';
import { matchCrit, FUNC_HELP, EXTRA_FUNCS } from '../web/js/views/xlsxfuncs.js';

const rows = [['이름', '점수', '반'], ['김가온', '90', '1반'], ['이하늘', '55', '2반'], ['박나래', '75', '1반'], ['', '', '']];
const ev = f => evalFormula(f, rows);

test('조건 함수 COUNTIF·SUMIF·AVERAGEIF·COUNTIFS·SUMIFS', () => {
    assert.deepEqual(ev('=COUNTIF(B2:B4,">=60")'), { ok: true, value: '2' });
    assert.deepEqual(ev('=SUMIF(C2:C4,"1반",B2:B4)'), { ok: true, value: '165' });
    assert.deepEqual(ev('=AVERAGEIF(C2:C4,"1*",B2:B4)'), { ok: true, value: '82.5' });
    assert.deepEqual(ev('=COUNTIFS(C2:C4,"1반",B2:B4,">80")'), { ok: true, value: '1' });
    assert.deepEqual(ev('=SUMIFS(B2:B4,C2:C4,"<>2반")'), { ok: true, value: '165' });
    assert.deepEqual(ev('=COUNTBLANK(A2:A5)'), { ok: true, value: '1' });
});

test('찾기 함수 VLOOKUP·INDEX/MATCH·IFERROR·RANK', () => {
    assert.deepEqual(ev('=VLOOKUP("이하늘",A2:C4,2,FALSE)'), { ok: true, value: '55' });
    assert.deepEqual(ev('=VLOOKUP("없음",A2:C4,2,FALSE)'), { ok: true, value: '#N/A' });
    assert.deepEqual(ev('=IFERROR(VLOOKUP("없음",A2:C4,2,FALSE),"-")'), { ok: true, value: '-' });
    assert.deepEqual(ev('=INDEX(A2:A4,MATCH(90,B2:B4,0))'), { ok: true, value: '김가온' });
    assert.deepEqual(ev('=RANK(B3,B2:B4)'), { ok: true, value: '3' });
    assert.deepEqual(ev('=RANK.EQ(B3,B2:B4,1)'), { ok: true, value: '1' });
});

test('그 밖의 함수와 AND·OR·NOT 이 IF 안에서', () => {
    assert.deepEqual(ev('=SUMPRODUCT(B2:B4,B2:B4)'), { ok: true, value: '16750' });
    assert.deepEqual(ev('=IF(AND(B2>60,C2="1반"),"합격","불합격")'), { ok: true, value: '합격' });
    assert.deepEqual(ev('=IF(OR(B3>60,C3="1반"),"합격","불합격")'), { ok: true, value: '불합격' });
    assert.deepEqual(ev('=LEFT(A2,1)&"*"'), { ok: false });   // & 는 아직 계산 안 함 → 옛 값
    assert.deepEqual(ev('=MEDIAN(B2:B4)'), { ok: true, value: '75' });
    assert.deepEqual(ev('=MOD(7,3)'), { ok: true, value: '1' });
    assert.deepEqual(ev('=SPARKLE(1)'), { ok: false });      // 모르는 함수
});

test('조건 맞추기와 도움말 목록', () => {
    const toNum = v => (String(v).trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
    assert.equal(matchCrit('김가온', '김*', toNum), true);
    assert.equal(matchCrit('3반', '?반', toNum), true);
    assert.equal(matchCrit('', '', toNum), true);
    assert.equal(matchCrit('60', '<>60', toNum), false);
    for (const [name] of FUNC_HELP) assert.ok(EXTRA_FUNCS[name] || ['SUM', 'AVERAGE', 'COUNT', 'COUNTA', 'IF', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'MAX', 'MIN', 'INT', 'ABS'].includes(name), name);
});
