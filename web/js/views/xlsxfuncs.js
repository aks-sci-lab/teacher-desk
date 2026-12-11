// 📊 엑셀 편집기 X5b — 학교 파일에 많이 쓰는 함수 더하기 + 함수 도움말 목록
// xlsxcalc.js 의 계산기가 모르는 함수 이름이면 여기 EXTRA_FUNCS 를 부름. 계산 못 하면 { ok: false } (화면은 저장된 옛 값).
// h: 계산기 도우미 { evalExpr(글), range(글) → 값 배열(.w 열 수) 또는 null, toNum, cond(글) → 참/거짓/null, fmtNum }

const ok = value => ({ ok: true, value: String(value) });
const NO = { ok: false };
const isRange = a => /^(?:(?:'(?:[^']|'')+'|[A-Za-z0-9_가-힣]+)!)?\$?[A-Z]+\$?\d+:\$?[A-Z]+\$?\d+$/i.test(a.trim());
const lit = a => String(a ?? '').trim().toUpperCase();

function val(h, a) {
    const r = h.evalExpr(a);
    return r.ok ? r.value : null;
}

function rangeOrValue(h, a) {
    if (isRange(a)) return h.range(a);
    const v = val(h, a);
    return v === null ? null : Object.assign([v], { w: 1 });
}

// COUNTIF 조건: 60 · ">=60" · "<>결석" · "김*" · "?반"
export function matchCrit(v, crit, toNum) {
    const c = String(crit ?? '');
    const m = /^(>=|<=|<>|>|<|=)?(.*)$/s.exec(c);
    const op = m[1] || '=', rhs = m[2];
    const ln = toNum(v), rn = toNum(rhs);
    if (ln !== null && rn !== null) {
        return { '=': ln === rn, '<>': ln !== rn, '>': ln > rn, '<': ln < rn, '>=': ln >= rn, '<=': ln <= rn }[op];
    }
    const s = String(v ?? '');
    if (op === '=' || op === '<>') {
        const rx = new RegExp(`^${rhs.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
        const hit = rhs === '' ? s === '' : rx.test(s);
        return op === '=' ? hit : !hit;
    }
    return false;   // 글끼리 크기 비교는 엑셀과 달라질 수 있어 계산 안 함 → 결과 0개
}

const critArg = val;

function ifs(h, args, sumIdx) {
    // [합계 범위?] + (범위, 조건) 쌍
    const pairs = [];
    for (let i = sumIdx === null ? 0 : 1; i + 1 < args.length; i += 2) {
        const rg = h.range(args[i]); const cr = critArg(h, args[i + 1]);
        if (!rg || cr === null) return null;
        pairs.push([rg, cr]);
    }
    if (!pairs.length) return null;
    const n = pairs[0][0].length;
    if (pairs.some(([rg]) => rg.length !== n)) return null;
    const hits = [];
    for (let i = 0; i < n; i++) if (pairs.every(([rg, cr]) => matchCrit(rg[i], cr, h.toNum))) hits.push(i);
    return hits;
}

function lookupMatch(list, key, exact, toNum) {
    const kn = toNum(key);
    if (exact) {
        return list.findIndex(v => (kn !== null && toNum(v) !== null ? toNum(v) === kn : String(v).toLowerCase() === String(key).toLowerCase()));
    }
    // 근사 일치(정렬된 목록에서 key 보다 크지 않은 마지막) — 숫자만
    if (kn === null) return -1;
    let best = -1;
    list.forEach((v, i) => { const n = toNum(v); if (n !== null && n <= kn) best = i; });
    return best;
}

function sum(nums) { return nums.reduce((a, b) => a + b, 0); }

export const EXTRA_FUNCS = {
    COUNTIF(h, a) { if (a.length !== 2) return NO; const hits = ifs(h, a, null); return hits ? ok(hits.length) : NO; },
    COUNTIFS(h, a) { const hits = ifs(h, a, null); return hits ? ok(hits.length) : NO; },
    COUNTBLANK(h, a) { const rg = h.range(a[0] || ''); return rg ? ok(rg.filter(v => String(v) === '').length) : NO; },
    SUMIF(h, a) {
        if (a.length < 2 || a.length > 3) return NO;
        const rg = h.range(a[0]); const cr = critArg(h, a[1]); const sr = a[2] ? h.range(a[2]) : rg;
        if (!rg || !sr || cr === null || sr.length !== rg.length) return NO;
        return ok(h.fmtNum(sum(rg.map((v, i) => (matchCrit(v, cr, h.toNum) ? h.toNum(sr[i]) ?? 0 : 0)))));
    },
    SUMIFS(h, a) {
        const sr = h.range(a[0] || ''); const hits = ifs(h, a, 0);
        if (!sr || !hits) return NO;
        return ok(h.fmtNum(sum(hits.map(i => h.toNum(sr[i]) ?? 0))));
    },
    AVERAGEIF(h, a) {
        const rg = h.range(a[0] || ''); const cr = critArg(h, a[1]); const sr = a[2] ? h.range(a[2]) : rg;
        if (!rg || !sr || cr === null || sr.length !== rg.length) return NO;
        const nums = rg.map((v, i) => (matchCrit(v, cr, h.toNum) ? h.toNum(sr[i]) : null)).filter(n => n !== null);
        return nums.length ? ok(h.fmtNum(sum(nums) / nums.length)) : { ok: true, value: '#DIV/0!' };
    },
    RANK(h, a) {
        const x = h.toNum(val(h, a[0] || '')); const rg = h.range(a[1] || ''); const asc = a[2] ? h.toNum(val(h, a[2])) : 0;
        if (x === null || !rg) return NO;
        const nums = rg.map(h.toNum).filter(n => n !== null);
        if (!nums.includes(x)) return { ok: true, value: '#N/A' };
        return ok(1 + nums.filter(n => (asc ? n < x : n > x)).length);
    },
    VLOOKUP(h, a) {
        if (a.length < 3) return NO;
        const key = val(h, a[0]); const tb = h.range(a[1]); const col = h.toNum(val(h, a[2]));
        const exact = a[3] !== undefined && ['FALSE', '0'].includes(lit(a[3]));
        if (key === null || !tb || col === null || col < 1 || col > tb.w) return NO;
        const firstCol = tb.filter((_, i) => i % tb.w === 0);
        const i = lookupMatch(firstCol, key, exact, h.toNum);
        return i < 0 ? { ok: true, value: '#N/A' } : ok(tb[i * tb.w + col - 1]);
    },
    HLOOKUP(h, a) {
        if (a.length < 3) return NO;
        const key = val(h, a[0]); const tb = h.range(a[1]); const row = h.toNum(val(h, a[2]));
        const exact = a[3] !== undefined && ['FALSE', '0'].includes(lit(a[3]));
        if (key === null || !tb || row === null || row < 1 || row > tb.length / tb.w) return NO;
        const i = lookupMatch(tb.slice(0, tb.w), key, exact, h.toNum);
        return i < 0 ? { ok: true, value: '#N/A' } : ok(tb[(row - 1) * tb.w + i]);
    },
    MATCH(h, a) {
        const key = val(h, a[0] || ''); const rg = h.range(a[1] || ''); const type = a[2] !== undefined ? h.toNum(val(h, a[2])) : 1;
        if (key === null || !rg || type === null) return NO;
        if (type === -1) return NO;
        const i = lookupMatch(rg, key, type === 0, h.toNum);
        return i < 0 ? { ok: true, value: '#N/A' } : ok(i + 1);
    },
    INDEX(h, a) {
        const rg = h.range(a[0] || ''); const r = h.toNum(val(h, a[1] || '')); const c = a[2] ? h.toNum(val(h, a[2])) : 1;
        if (!rg || r === null || c === null) return NO;
        const rows = rg.length / rg.w;
        const [ri, ci] = rg.w === 1 && rows > 1 ? [r, 1] : rows === 1 && !a[2] ? [1, r] : [r, c];
        if (ri < 1 || ci < 1 || ri > rows || ci > rg.w) return { ok: true, value: '#REF!' };
        return ok(rg[(ri - 1) * rg.w + ci - 1]);
    },
    IFERROR(h, a) {
        const v = val(h, a[0] || '');
        if (v === null) return NO;   // 계산 못 함(모르는 함수 등) — 오류인지 알 수 없음
        if (!String(v).startsWith('#')) return ok(v);
        const fb = val(h, a[1] ?? '""');
        return fb === null ? NO : ok(fb);
    },
    SUMPRODUCT(h, a) {
        const lists = a.map(x => h.range(x));
        if (!lists.length || lists.some(l => !l) || lists.some(l => l.length !== lists[0].length)) return NO;
        return ok(h.fmtNum(sum(lists[0].map((_, i) => lists.reduce((p, l) => p * (h.toNum(l[i]) ?? 0), 1)))));
    },
    LARGE(h, a) { const rg = rangeOrValue(h, a[0] || ''); const k = h.toNum(val(h, a[1] || '')); if (!rg || k === null) return NO; const s = rg.map(h.toNum).filter(n => n !== null).sort((x, y) => y - x); return k >= 1 && k <= s.length ? ok(h.fmtNum(s[k - 1])) : { ok: true, value: '#NUM!' }; },
    SMALL(h, a) { const rg = rangeOrValue(h, a[0] || ''); const k = h.toNum(val(h, a[1] || '')); if (!rg || k === null) return NO; const s = rg.map(h.toNum).filter(n => n !== null).sort((x, y) => x - y); return k >= 1 && k <= s.length ? ok(h.fmtNum(s[k - 1])) : { ok: true, value: '#NUM!' }; },
    MEDIAN(h, a) {
        const all = []; for (const x of a) { const l = rangeOrValue(h, x); if (!l) return NO; all.push(...l.map(h.toNum).filter(n => n !== null)); }
        if (!all.length) return { ok: true, value: '#NUM!' };
        all.sort((x, y) => x - y); const m = all.length >> 1;
        return ok(h.fmtNum(all.length % 2 ? all[m] : (all[m - 1] + all[m]) / 2));
    },
    STDEV(h, a) {
        const all = []; for (const x of a) { const l = rangeOrValue(h, x); if (!l) return NO; all.push(...l.map(h.toNum).filter(n => n !== null)); }
        if (all.length < 2) return { ok: true, value: '#DIV/0!' };
        const mean = sum(all) / all.length;
        return ok(h.fmtNum(Math.sqrt(sum(all.map(x => (x - mean) ** 2)) / (all.length - 1))));
    },
    MOD(h, a) { const x = h.toNum(val(h, a[0] || '')); const d = h.toNum(val(h, a[1] || '')); if (x === null || d === null) return NO; return d === 0 ? { ok: true, value: '#DIV/0!' } : ok(h.fmtNum(x - d * Math.floor(x / d))); },
    SQRT(h, a) { const x = h.toNum(val(h, a[0] || '')); return x === null ? NO : x < 0 ? { ok: true, value: '#NUM!' } : ok(h.fmtNum(Math.sqrt(x))); },
    POWER(h, a) { const x = h.toNum(val(h, a[0] || '')); const y = h.toNum(val(h, a[1] || '')); return x === null || y === null ? NO : ok(h.fmtNum(x ** y)); },
    LEN(h, a) { const v = val(h, a[0] || ''); return v === null ? NO : ok([...String(v)].length); },
    LEFT(h, a) { const v = val(h, a[0] || ''); const n = a[1] ? h.toNum(val(h, a[1])) : 1; return v === null || n === null ? NO : ok([...String(v)].slice(0, n).join('')); },
    RIGHT(h, a) { const v = val(h, a[0] || ''); const n = a[1] ? h.toNum(val(h, a[1])) : 1; return v === null || n === null ? NO : ok(n ? [...String(v)].slice(-n).join('') : ''); },
    MID(h, a) { const v = val(h, a[0] || ''); const s = h.toNum(val(h, a[1] || '')); const n = h.toNum(val(h, a[2] || '')); return v === null || s === null || n === null ? NO : ok([...String(v)].slice(s - 1, s - 1 + n).join('')); },
    TRIM(h, a) { const v = val(h, a[0] || ''); return v === null ? NO : ok(String(v).trim().replace(/ +/g, ' ')); },
    AND(h, a) { const r = a.map(x => h.cond(x)); return r.some(x => x === null) ? NO : ok(r.every(Boolean) ? 'TRUE' : 'FALSE'); },
    OR(h, a) { const r = a.map(x => h.cond(x)); return r.some(x => x === null) ? NO : ok(r.some(Boolean) ? 'TRUE' : 'FALSE'); },
    NOT(h, a) { const r = h.cond(a[0] || ''); return r === null ? NO : ok(r ? 'FALSE' : 'TRUE'); },
};
EXTRA_FUNCS['RANK.EQ'] = EXTRA_FUNCS.RANK;
EXTRA_FUNCS['STDEV.S'] = EXTRA_FUNCS.STDEV;

// 자동완성·도움말 (이름, 쓰는 법, 하는 일) — 학교에서 많이 쓰는 차례
export const FUNC_HELP = [
    ['SUM', 'SUM(범위, …)', '더하기'],
    ['AVERAGE', 'AVERAGE(범위, …)', '평균'],
    ['COUNT', 'COUNT(범위, …)', '숫자 칸 개수'],
    ['COUNTA', 'COUNTA(범위, …)', '비지 않은 칸 개수'],
    ['COUNTIF', 'COUNTIF(범위, 조건)', '조건에 맞는 칸 개수 (예: ">=60", "결석")'],
    ['COUNTIFS', 'COUNTIFS(범위1, 조건1, 범위2, 조건2, …)', '여러 조건에 모두 맞는 칸 개수'],
    ['SUMIF', 'SUMIF(범위, 조건, [더할 범위])', '조건에 맞는 줄만 더하기'],
    ['SUMIFS', 'SUMIFS(더할 범위, 범위1, 조건1, …)', '여러 조건에 맞는 줄만 더하기'],
    ['AVERAGEIF', 'AVERAGEIF(범위, 조건, [평균 낼 범위])', '조건에 맞는 줄만 평균'],
    ['IF', 'IF(조건, 맞을 때, [아닐 때])', '조건에 따라 다른 값'],
    ['IFERROR', 'IFERROR(값, 오류일 때)', '오류(#N/A 등)면 다른 값'],
    ['RANK', 'RANK(값, 범위, [0=큰 순·1=작은 순])', '석차'],
    ['RANK.EQ', 'RANK.EQ(값, 범위, [순서])', '석차 (RANK 와 같음)'],
    ['ROUND', 'ROUND(값, 자릿수)', '반올림'],
    ['ROUNDUP', 'ROUNDUP(값, 자릿수)', '올림'],
    ['ROUNDDOWN', 'ROUNDDOWN(값, 자릿수)', '내림'],
    ['MAX', 'MAX(범위, …)', '가장 큰 값'],
    ['MIN', 'MIN(범위, …)', '가장 작은 값'],
    ['LARGE', 'LARGE(범위, k)', 'k번째로 큰 값'],
    ['SMALL', 'SMALL(범위, k)', 'k번째로 작은 값'],
    ['MEDIAN', 'MEDIAN(범위, …)', '가운데 값'],
    ['STDEV', 'STDEV(범위, …)', '표준 편차'],
    ['VLOOKUP', 'VLOOKUP(찾을 값, 표 범위, 열 번호, FALSE)', '표 첫 열에서 찾아 같은 줄 값 가져오기'],
    ['HLOOKUP', 'HLOOKUP(찾을 값, 표 범위, 줄 번호, FALSE)', '표 첫 줄에서 찾아 같은 열 값 가져오기'],
    ['INDEX', 'INDEX(범위, 줄 번호, [열 번호])', '범위에서 몇째 칸 값'],
    ['MATCH', 'MATCH(찾을 값, 범위, 0)', '범위에서 몇째에 있는지'],
    ['SUMPRODUCT', 'SUMPRODUCT(범위1, 범위2, …)', '같은 자리끼리 곱해 더하기 (가중 평균 등)'],
    ['COUNTBLANK', 'COUNTBLANK(범위)', '빈 칸 개수'],
    ['INT', 'INT(값)', '소수점 아래 버림'],
    ['ABS', 'ABS(값)', '절댓값'],
    ['MOD', 'MOD(값, 나눌 수)', '나머지'],
    ['SQRT', 'SQRT(값)', '제곱근'],
    ['POWER', 'POWER(값, 지수)', '거듭제곱'],
    ['LEN', 'LEN(글)', '글자 수'],
    ['LEFT', 'LEFT(글, 개수)', '왼쪽 몇 글자'],
    ['RIGHT', 'RIGHT(글, 개수)', '오른쪽 몇 글자'],
    ['MID', 'MID(글, 시작, 개수)', '가운데 몇 글자'],
    ['TRIM', 'TRIM(글)', '앞뒤 빈칸 지우기'],
    ['AND', 'AND(조건1, 조건2, …)', '모두 맞으면 TRUE'],
    ['OR', 'OR(조건1, 조건2, …)', '하나라도 맞으면 TRUE'],
    ['NOT', 'NOT(조건)', '반대'],
];
