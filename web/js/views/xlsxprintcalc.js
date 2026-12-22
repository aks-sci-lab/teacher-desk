// 📊 엑셀 인쇄 — 쪽 나누기 셈 (순수 함수, node 시험 tests/xlsxprint.test.mjs)
// 단위는 px(96dpi, 1mm = 96/25.4px). 화면 표를 찍는 것이 아니라 파일의 원래 열 너비·줄 높이로 종이 위 자리를 정함.
// 쪽 하나 = 시트 위의 네모 창. 제목 줄·열이 되풀이되면 창이 네 개까지(제목×제목, 제목×본문 …) 붙음.

const MM = 96 / 25.4;
export const PAPERS = { 9: ['A4', 210, 297], 8: ['A3', 297, 420], 11: ['A5', 148, 210], 12: ['B4', 257, 364], 13: ['B5', 182, 257], 1: ['레터', 215.9, 279.4], 5: ['리걸', 215.9, 355.6] };
const MARGINS = { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 };   // 엑셀 기본 여백(인치)
const MIN_SCALE = 10;

// 기본 글꼴의 숫자 하나 너비(px) — 엑셀은 열 너비를 이 단위로 적음 (맑은 고딕 11 = 8, Calibri 11 = 7)
export function digitWidth(font = '맑은 고딕', size = 11) {
    const em = /calibri/i.test(font) ? 0.507 : /times|바탕|궁서/i.test(font) ? 0.5 : 0.552;
    return Math.max(4, Math.round(size * 96 / 72 * em));
}

// 화면에서 너비를 안 바꾼 열은 파일의 너비, 바꾼 열은 화면 너비를 글자 수로 되돌려서
export function colPx(sh, c, dw) {
    const px = sh.colWidths?.[c], raw = Number(sh.print?.colW?.[c]);
    if (raw > 0 && (px == null || px === Math.max(56, Math.min(360, Math.round(raw * 8 + 14))))) return Math.round(raw * dw);
    if (px != null) return Math.max(4, Math.round((px - 14) / 8 * dw));
    return sh.print?.defW ? Math.round(sh.print.defW * dw) : Math.ceil((8 * dw + 5) / 8) * 8;
}

// 줄 높이: 정해 둔 높이는 그대로, 엑셀이 스스로 맞춘 높이는 글이 더 필요하면(need) 늘림
export function rowPx(sh, r, need = 0) {
    if (sh.rowHt?.[r]) return sh.rowHt[r];
    return Math.max((sh.print?.rowPt?.[r] ?? sh.print?.defH ?? 16.5) * 4 / 3, need);
}

// 처음 고를 값: 파일에 정한 대로. 배율을 정한 적 없는 파일은 넘칠 때만 폭에 맞춤
// over = 표 너비 ÷ 종이 너비. 인쇄 설정이 아예 없는데 꽤 넓으면 가로 종이로 시작 (글씨가 덜 작아지게)
export function defaults(sh, over = 0) {
    const p = sh.print || {}, s = p.setup || {};
    const o = { paper: PAPERS[s.paper] ? s.paper : 9, landscape: !!s.landscape, grid: !!p.grid, scale: s.scale || 100, fitW: 0, fitH: 0 };
    if (p.fit) { o.fitW = s.fitW ?? 1; o.fitH = s.fitH ?? 1; }
    o.size = p.fit ? (o.fitW === 1 && o.fitH === 0 ? 'width' : o.fitW === 1 && o.fitH === 1 ? 'one' : 'file')
        : o.scale !== 100 ? 'file' : over > 1 && !(p.colBreaks || []).length ? 'width' : 'real';
    if (!p.setup && o.size === 'width' && over > 1.25) o.landscape = true;
    o.fileSize = o.size === 'file';
    return o;
}

export function paperBox(sh, o) {
    const [, a, b] = PAPERS[o.paper] || PAPERS[9], m = { ...MARGINS, ...(sh.print?.margins || {}) };
    const w = (o.landscape ? b : a) * MM, h = (o.landscape ? a : b) * MM;
    const px = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v * 96]));
    return { w, h, m: px, innerW: Math.max(40, w - px.left - px.right), innerH: Math.max(40, h - px.top - px.bottom) };
}

// 한 방향(줄 또는 열)을 쪽으로 나눔. pos[i] = i번째가 시작하는 자리. 돌려주는 값: [{a, b, title}] (자리 px, title = 제목 되풀이)
export function cut(pos, from, to, room, breaks = [], title = null) {
    const out = [], brk = new Set(breaks), tLen = title ? pos[title[1] + 1] - pos[title[0]] : 0;
    const useTitle = title && tLen < room * 0.75;   // 제목이 쪽을 거의 다 차지하면 되풀이하지 않음
    let i = from;
    while (i <= to) {
        const rep = !!useTitle && i > title[1], avail = rep ? room - tLen : room, a = pos[i];
        let j = i;
        while (j <= to && pos[j + 1] - a <= avail + 0.5 && (j === i || !brk.has(j))) j++;
        if (j === i) {   // 한 칸이 한 쪽보다 큼 → 잘라 버리지 않고 이어서 다음 쪽에
            for (let y = a; y < pos[i + 1] - 0.5; y += avail) out.push({ a: y, b: Math.min(y + avail, pos[i + 1]), title: rep });
            j = i + 1;
        } else if (pos[j] > a) out.push({ a, b: pos[j], title: rep });   // 숨긴 줄만 남은 쪽은 만들지 않음
        i = j;
    }
    return out;
}

// 인쇄할 네모(areas)들 → {scale(%), pages: [{rows, cols}]}
export function paginate({ X, Y, areas, box, o, print = {} }) {
    const total = pct => {
        const s = pct / 100, fit = o.size === 'width' || o.size === 'one' || (o.size === 'file' && print.fit), pages = [];
        let maxC = 0, maxR = 0;
        for (const [r1, c1, r2, c2] of areas) {   // 쪽 수에 맞출 때는 손으로 넣은 쪽 나눔을 따르지 않음 (엑셀과 같음)
            const cols = cut(X, c1, c2, box.innerW / s, fit ? [] : print.colBreaks, print.titleCols);
            const rows = cut(Y, r1, r2, box.innerH / s, fit ? [] : print.rowBreaks, print.titleRows);
            maxC = Math.max(maxC, cols.length); maxR = Math.max(maxR, rows.length);
            if (print.setup?.across) for (const r of rows) for (const c of cols) pages.push({ rows: r, cols: c });
            else for (const c of cols) for (const r of rows) pages.push({ rows: r, cols: c });
        }
        return { scale: pct, pages, maxC, maxR };
    };
    const [fw, fh] = o.size === 'width' ? [1, 0] : o.size === 'one' ? [1, 1] : o.size === 'file' && print.fit ? [o.fitW, o.fitH] : [0, 0];
    if (!fw && !fh) return total(o.size === 'file' ? o.scale : 100);
    const ok = t => (!fw || t.maxC <= fw) && (!fh || t.maxR <= fh);
    let lo = MIN_SCALE, hi = 100, best = total(MIN_SCALE);   // 들어가는 가장 큰 배율 (키우지는 않음)
    if (ok(total(100))) return total(100);
    while (lo < hi - 1) { const mid = (lo + hi) >> 1, t = total(mid); if (ok(t)) { lo = mid; best = t; } else hi = mid; }
    return best;
}

// 엑셀 머리말·꼬리말 부호(&L &C &R, &P 쪽, &N 전체 쪽, &D 날짜, &T 시각, &A 시트, &F 파일) → 세 칸 글
export function headText(code, ctx) {
    const out = { L: '', C: '', R: '' };
    let at = 'C';
    const s = String(code || '');
    for (let i = 0; i < s.length; i++) {
        if (s[i] !== '&') { out[at] += s[i]; continue; }
        const rest = s.slice(i + 1), k = (rest[0] || '').toUpperCase();
        let m;
        if ('LCR'.includes(k) && k) { at = k; i++; }
        else if (k === '&') { out[at] += '&'; i++; }
        else if ({ P: 1, N: 1, D: 1, T: 1, A: 1, F: 1 }[k]) { out[at] += ctx[k] ?? ''; i++; }
        else if ((m = /^(?:"[^"]*"|\d+|K[0-9A-Fa-f]{6}|K\d\d[+-]\d{3})/.exec(rest))) i += m[0].length;   // 글꼴·크기·색은 기본으로
        else i++;   // 굵게·밑줄·그림·경로 같은 나머지 부호
    }
    return out;
}
