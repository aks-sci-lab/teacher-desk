// 📊 엑셀 편집기 X4 — 정렬·찾기 계산 (화면 없음, node 시험: tests/xlsxsort.test.mjs)
import { isNumericText } from './xlsxcalc.js';
import { shiftFormula } from './xlsxref.js';

// ── 정렬 계산 (화면 없이 시험) ──────────────────────────────────────────
export function compareCells(a, b, desc = false) {
    const ea = a === '' || a == null, eb = b === '' || b == null;
    if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;            // 빈칸은 오름·내림 모두 맨 뒤
    const na = isNumericText(a), nb = isNumericText(b);
    let d;
    if (na && nb) d = Number(a) - Number(b);
    else if (na !== nb) d = na ? -1 : 1;                          // 숫자 < 글 (엑셀 오름차순)
    else d = String(a).localeCompare(String(b), 'ko', { numeric: true, sensitivity: 'base' });
    return desc ? -d : d;
}

// 줄 번호 목록을 key(줄) 값으로 정렬한 새 차례 (같으면 원래 차례 유지)
export function sortOrder(rowIdx, key, desc = false) {
    return rowIdx.map((r, i) => ({ r, i, v: key(r) }))
        .sort((x, y) => compareCells(x.v, y.v, desc) || x.i - y.i)
        .map(x => x.r);
}

// 고른 칸에서 위·아래·옆으로 이어진 자료 덩어리 (엑셀의 '현재 영역')
// 숨긴 줄·필터로 가린 줄에서는 넓히지 않음
export function currentRegion(sh, r, c) {
    const off = rr => sh.hiddenRows?.has(rr) || sh.filterHidden?.has(rr);
    const has = (rr, cc) => !off(rr) && (sh.rows[rr]?.[cc] ?? '') !== '';
    let r1 = r, r2 = r, c1 = c, c2 = c, grew = true;
    const nr = sh.rows.length, nc = sh.rows[0].length;
    while (grew) {
        grew = false;
        const rowHas = rr => { for (let cc = c1; cc <= c2; cc++) if (has(rr, cc)) return true; return false; };
        const colHas = cc => { for (let rr = r1; rr <= r2; rr++) if (has(rr, cc)) return true; return false; };
        if (r1 > 0 && rowHas(r1 - 1)) { r1--; grew = true; }
        if (r2 < nr - 1 && rowHas(r2 + 1)) { r2++; grew = true; }
        if (c1 > 0 && colHas(c1 - 1)) { c1--; grew = true; }
        if (c2 < nc - 1 && colHas(c2 + 1)) { c2++; grew = true; }
    }
    return { r1, c1, r2, c2 };
}

// 맨 아래 '평균'·'합계' 줄은 정렬에서 뺌 (12-25 기능 검증: 평균 줄이 학생 사이로 섞이고 수식이 #REF! 로 깨짐). 엑셀은 이어진 줄이면 섞지만 여기서는 지킴
// 끝줄로 보는 것: ① 이름이 합계·평균·최고점·인원 같은 말(12-28 '학급평균'처럼 붙여 쓴 것, '평균:' 도) ② 이름이 무엇이든 위 줄들을 묶어 셈하는 수식이 있는 줄
const TAIL = /^(?:(?:[가-힣\d]+\s+)?계|[가-힣\d\s]*?(?:합\s*계|총\s*계|소\s*계|누\s*계|총\s*합|평\s*균(?:\s*점수?)?|총\s*점|최\s*[고저]\s*(?:점수?)?|최댓값|최솟값|표준\s*편차|중앙값)|(?:(?:총|전체|응시|결시|학생|재적)\s*)?(?:인원|(?:학생|응시자|결시자)\s*수)(?:\s*수)?)\s*(?:\(.*\))?\s*[:：]?$/;
const AGG = /\b(?:SUM|AVERAGE|MAX|MIN|COUNT|MEDIAN|STDEV|VAR|SUBTOTAL|AGGREGATE)[A-Z.]*\(/i;

// 이 줄보다 위에 있는 표 안의 줄 여럿을 묶어 셈하는 수식인지 (제 줄이 든 누계·석차, 다른 시트는 아님)
function sumsAbove(v, r, b) {
    if (!v.startsWith('=') || !AGG.test(v)) return false;
    return [...v.matchAll(/(^|[^!A-Za-z가-힣'])\$?[A-Z]{1,3}\$?(\d+):\$?[A-Z]{1,3}\$?(\d+)/gi)]
        .some(([, , from, to]) => from - 1 >= b.r1 && to - 1 < r && to - from >= 1);
}

// 첫 자료 줄부터 한 모양으로 끌어 채운 수식(번호 =MAX(A$1:A1)+1, 앞까지 합 =SUM(C$1:C2))은 끝줄이 아니라 자료 (12-28).
// 모든 줄이 같은 모양이면 줄을 옮겨도 그 열의 수식은 그대로라 값이 틀어지지 않음. 첫 줄만 다르면(0 이나 1 을 직접 적음) 그 값이 가운데로 섞여 틀리므로 자료로 보지 않음
function filledDown(sh, r, c, b) {
    const v = String(sh.rows[r][c] ?? ''), same = rr => String(sh.rows[rr][c] ?? '') === shiftFormula(v, rr - r, 0);
    const top = same(b.r1) ? b.r1 : looksLikeHeader(sh, b) ? b.r1 + 1 : r;
    if (top >= r) return false;
    for (let rr = top; rr < r; rr++) if (!same(rr)) return false;
    return true;
}

function isTail(sh, r, b) {
    const cells = (sh.rows[r] || []).slice(b.c1, b.c2 + 1).map(v => String(v ?? '').trim()), first = cells.findIndex(Boolean);
    if (first < 0 || isNumericText(cells[first])) return false;   // 번호로 시작하면 자료 줄
    if (cells.some((v, i) => sumsAbove(v, r, b) && !filledDown(sh, r, b.c1 + i, b))) return true;
    return TAIL.test(cells[first]) && cells.slice(first + 1).some(v => v.startsWith('=') || isNumericText(v));
}

export function dropTail(sh, b) {
    let r2 = b.r2;
    while (r2 > b.r1 && isTail(sh, r2, b)) r2--;
    return r2 > b.r1 ? { ...b, r2 } : b;   // 모든 줄이 그렇게 보이면('국어평균'·'수학평균' 목록) 끝줄이 아니라 자료
}

// 첫 줄이 머리글처럼 보이는지: 첫 줄은 모두 글, 둘째 줄에 숫자가 하나라도 있으면
export function looksLikeHeader(sh, b) {
    if (b.r2 <= b.r1) return false;
    let firstAllText = true, secondHasNum = false;
    for (let c = b.c1; c <= b.c2; c++) {
        const v = sh.rows[b.r1][c] ?? '', w = sh.rows[b.r1 + 1][c] ?? '';
        if (v === '' || isNumericText(v)) firstAllText = false;
        if (w !== '' && isNumericText(w)) secondHasNum = true;
    }
    return firstAllText && (secondHasNum || b.r2 - b.r1 >= 2);
}

// 정렬하면 안 되는 까닭 (없으면 '')
export function sortBlocker(sh, b, isLocked = () => false) {
    if (sh.truncated) return '시트가 커서 일부만 열렸어요. 정렬은 엑셀에서 해 주세요';
    if ((sh.merges || []).some(([r1, c1, r2, c2]) => !(r2 < b.r1 || r1 > b.r2 || c2 < b.c1 || c1 > b.c2))) return '범위 안에 병합된 칸이 있어 정렬할 수 없어요 (엑셀도 같아요)';
    for (let r = b.r1; r <= b.r2; r++) {
        if (sh.hiddenRows?.has(r) || sh.filterHidden?.has(r)) return '숨긴 줄이 있어요. 숨기기·필터를 푼 뒤 정렬해 주세요';
        for (let c = b.c1; c <= b.c2; c++) {
            if (isLocked(r, c)) return '잠긴 칸이 있어 정렬할 수 없어요';
        }
    }
    return '';
}

// ── 찾기·바꾸기 계산 ────────────────────────────────────────────────────
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// 찾을 글 → 칸 글을 고르는 함수와 맞는지 보는 정규식 (대소문자 가리지 않음)
export function makeMatcher(query, { whole = false } = {}) {
    const q = String(query || '');
    if (!q) return null;
    return new RegExp(whole ? `^${esc(q)}$` : esc(q), 'gi');
}

// 칸 하나에서 찾을 글: 수식 칸은 '수식 안 글도' 를 고르면 수식 글, 아니면 계산된 값
export function cellText(raw, shown, formulas) {
    return raw.startsWith('=') && !formulas ? String(shown ?? '') : raw;
}

// 바꾼 글 (못 바꾸면 null): 수식 칸은 '수식 안 글도' 를 고를 때만
export function replaceIn(raw, rx, rep, formulas) {
    if (raw.startsWith('=') && !formulas) return null;
    rx.lastIndex = 0;
    if (!rx.test(raw)) return null;
    rx.lastIndex = 0;
    return raw.replace(rx, () => rep);
}
