// 📊 엑셀 편집기 X2 — 칸 서식(굵게·색·테두리·맞춤·표시 형식) 모델·그리기·입력 해석 (화면 없는 계산은 node 시험 가능)
// 칸 서식 = 서버가 읽은 서식 표(xfs)의 바탕 번호 + 화면에서 바꾼 것(sh.fmt). 저장은 바꾼 것만 보내고 번호는 서버가 정함.

import { serialToDateTime, dateToSerial, clockText } from './xlsxeval.js';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d{1,3})?))?)?$/;
const NUM_RE = /^-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?$/;
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

// 형식에서 날짜·시각 글자만 남김 ([h] 는 '지난 시간' 이라 남기고 [Red]·[$-412] 는 뺌)
const bareCode = nf => String(nf || '').split(';')[0].replace(/"[^"]*"|\\.|\[(?!(?:h+|m+|s+)\])[^\]]*\]/gi, '').toLowerCase();
export function isDateCode(nf) {
    const s = bareCode(nf);
    return /[yd]|aaa/.test(s) || (/m/.test(s) && !/[hs0#]/.test(s));
}
// 시각만 있는 형식 (h:mm · [h]:mm · mm:ss)
export function isTimeCode(nf) {
    const s = bareCode(nf);
    return !isDateCode(nf) && /h|s/.test(s) && !/[#?]/.test(s);
}

// 날짜·시각 그리기. 날짜 { y, mo, d } 와 하루 안의 시각 ms, 지난 시간([h])은 일련번호 전체로 셈
function drawDate({ y, mo, d, ms, total }, nf) {
    const p2 = n => String(n).padStart(2, '0'), wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
    const ko = /\[\$-(?:0*412|ko)/i.test(nf), s = String(nf).split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/)[0].replace(/\[(?!(?:h+|m+|s+)\])[^\]]*\]/gi, '');
    const half = /am\/pm|a\/p/i.test(s), H = Math.floor(ms / 3600000), h = half ? H % 12 || 12 : H, mi = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60;
    const toks = s.match(/"[^"]*"|\\.|\[h+\]|\[m+\]|\[s+\]|am\/pm|a\/p|y+|m+|d+|a{3,}|h+|s+|\.0+|[\s\S]/gi) || [];
    const kind = t => (/^\[?[hms]/i.test(t) ? t.replace(/[[\]]/g, '')[0].toLowerCase() : /^[yd]/i.test(t) ? 'd' : '');
    return toks.map((t, i) => {
        if (t[0] === '"') return t.slice(1, -1);
        if (t[0] === '\\') return t.slice(1);
        if (t === '_' || t === '*' || /[_*]/.test(toks[i - 1] || '')) return '';
        const low = t.toLowerCase(), pad = n => (low.length > 1 ? p2(n) : String(n));
        if (low[0] === '[') { const n = Math.floor(total / { h: 3600000, m: 60000, s: 1000 }[low[1]]); return String(n).padStart(low.length - 2, '0'); }
        if (low === 'am/pm') return ko ? (H < 12 ? '오전' : '오후') : H < 12 ? 'AM' : 'PM';
        if (low === 'a/p') return H < 12 ? 'A' : 'P';
        if (/^y/.test(low)) return low.length > 2 ? String(y) : p2(y % 100);
        if (/^aaa/.test(low)) return low.length > 3 ? `${WEEK[wd]}요일` : WEEK[wd];
        if (/^d/.test(low)) return pad(d);
        if (/^h/.test(low)) return pad(h);
        if (/^s/.test(low)) return pad(sec);
        if (/^\.0/.test(low) && kind(toks[i - 1] || '') === 's') return `.${String(ms % 1000).padStart(3, '0').slice(0, low.length - 1)}`;
        if (/^m/.test(low)) {   // m 은 h 뒤나 s 앞이면 분, 아니면 달
            const before = toks.slice(0, i).map(kind).findLast(Boolean), after = toks.slice(i + 1).map(kind).find(Boolean);
            return low.length < 3 && (before === 'h' || after === 's') ? pad(mi) : pad(mo);
        }
        return t;
    }).join('');
}

function fmtDate(raw, nf) {
    const m = DATE_RE.exec(raw);
    if (!m) return raw;
    const ms = Math.round(((+m[4] || 0) * 3600 + (+m[5] || 0) * 60 + (+m[6] || 0)) * 1000);
    return drawDate({ y: +m[1], mo: +m[2], d: +m[3], ms, total: (dateToSerial(raw) || 0) * 86400000 }, nf);
}

// 서식이 '일반' 인 칸에 날짜를 붙이거나 채울 때 같이 줄 형식 — 없으면 글자로 저장돼 엑셀이 날짜로 못 셈
export const dateNf = v => { const m = DATE_RE.exec(v); return m && dateToSerial(v) !== null ? (m[4] ? 'yyyy-mm-dd h:mm' : 'yyyy-mm-dd') : ''; };

// 숫자로 든 시각(0.354… = 8:30)
function fmtTime(n, nf) {
    const total = Math.round(n * 86400000);
    return total < 0 ? null : drawDate({ y: 1900, mo: 1, d: 0, ms: total % 86400000, total }, nf);
}

// 시각 칸의 값을 고칠 때 보일 글 '8:30' ↔ 칸에 넣을 숫자. 시각 칸이 아니거나 시각 글이 아니면 null
export function timeText(raw, nf) {
    if (!isTimeCode(nf) || !NUM_RE.test(raw) || Number(raw) < 0) return null;
    return clockText(Math.round(Number(raw) * 86400000)).replace(/^0/, '');
}
export function timeInput(text, nf) {
    const m = isTimeCode(nf) && /^(\d+):([0-5]?\d)(?::([0-5]?\d(?:\.\d{1,3})?))?$/.exec(String(text).trim());
    return m ? String(Math.round((+m[1] * 3600 + +m[2] * 60 + +(m[3] || 0)) / 86400 * 1e10) / 1e10) : null;
}

// 전화번호(000-0000-0000)처럼 숫자 자리 사이에 글이 낀 형식: 오른쪽부터 채움
function fillMask(body, n) {
    const digits = [...String(Math.round(n))];
    let out = '', first = body.search(/[0#?]/);
    for (let i = body.length - 1; i >= first; i--) {
        if (!/[0#?]/.test(body[i])) { out = body[i] + out; continue; }
        out = (digits.pop() ?? (body[i] === '0' ? '0' : '')) + out;
    }
    return body.slice(0, first) + digits.join('') + out;
}

function fmtNumber(n, nf) {
    const sections = String(nf).split(';');
    let sec = sections[0];
    if (/\[[<>=]/.test(nf) || /General/i.test(nf)) return null;   // 조건 붙은 형식은 값 그대로
    if (n < 0 && sections[1]) { sec = sections[1]; n = -n; }
    else if (n === 0 && sections[2]) sec = sections[2];
    const lits = [];
    const body = sec.replace(/\[[^\]]*\]/g, '').replace(/"([^"]*)"|\\(.)/g, (m, a, b) => { lits.push(a ?? b); return `\u0001${String.fromCharCode(0xE000 + lits.length - 1)}\u0001`; });
    const back = s => s.replace(/\u0001([\uE000-\uF8FF])\u0001/g, (m, k) => lits[k.charCodeAt(0) - 0xE000]);
    const numPart = /[0#?][0#?,]*(?:\.[0#?]+)?%?|\.[0#?]+%?/.exec(body);
    if (!numPart) return null;
    const pat = numPart[0], after = body.slice(numPart.index + pat.length);
    if (/[eE][-+]|\//.test(after)) return null;   // 지수·분수
    if (/[0#?]/.test(after)) return pat.includes('.') || /[.,%]/.test(after) || n < 0 ? null : back(fillMask(body, n));
    const pct = pat.includes('%') || body.includes('%');
    const [intPat, decPat = ''] = pat.replace('%', '').split('.');
    const comma = /,[0#?]/.test(intPat);
    if (/,$/.test(intPat)) return null;   // 천 단위로 줄여 보이기
    const v = pct ? n * 100 : n, dec = decPat.length, abs = Math.abs(v);
    // 0.5 는 0 에서 먼 쪽으로 (1.005 → 1.01, 엑셀과 같게)
    const rounded = abs < 1e12 ? Math.floor(Number((abs * 10 ** dec).toPrecision(15)) + 0.5) / 10 ** dec : abs;
    let [a, b = ''] = rounded.toFixed(dec).split('.');
    const must = (intPat.match(/0/g) || []).length, keep = decPat.lastIndexOf('0') + 1;
    while (b.length > keep && b.endsWith('0')) b = b.slice(0, -1);
    if (!must && a === '0') a = '';
    a = a.padStart(must, '0');
    if (comma) a = a.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const txt = (v < 0 && rounded ? '-' : '') + a + (dec ? (b || decPat ? `.${b}` : '') : '');
    const head = body.slice(0, numPart.index);
    const out = head + txt + (pat.endsWith('%') ? '%' : '') + after;
    return back(out.replace(/[_*]./g, ''));
}

// 저장된 값(raw) → 화면 글자. 모르는 형식이면 값 그대로 (strict 면 null — TEXT 함수가 씀).
export function formatValue(raw, nf, strict = false) {
    const s = String(raw ?? '');
    if (!nf || nf === 'General' || nf === '@' || s === '' || s.startsWith('=')) return s;
    try {
        if (DATE_RE.test(s)) return isDateCode(nf) || isTimeCode(nf) ? fmtDate(s, nf) : s;
        if (!NUM_RE.test(s) || isDateCode(nf)) return s;
        if (isTimeCode(nf)) return fmtTime(Number(s), nf) ?? s;
        return fmtNumber(Number(s), nf) ?? (strict ? null : s);
    } catch { return strict ? null : s; }
}

// 수식이 낸 날짜 일련번호를 날짜 형식 칸에서는 '2026-03-02' 글로 (서버가 저장된 값을 주는 모양과 같게)
export function asDateText(val, nf) {
    return nf && isDateCode(nf) && isNumeric(val) ? serialToDateTime(Number(val)) ?? val : val;
}
const isNumeric = s => /^\d+(?:\.\d+)?$/.test(s);

// 입력을 엑셀처럼 읽기: 15% → 0.15(0%), 1,000 → 1000(#,##0), 2026.3.2·2026/3/2·3/2·3월 2일 → 날짜.
// 돌려주는 nf 는 그 칸이 아직 '일반' 형식일 때만 같이 붙임.
export function parseInput(text, today = new Date()) {
    const t = String(text ?? '').trim();
    if (!t || t.startsWith('=') || t !== String(text)) return { v: String(text ?? '') };
    let m;
    if ((m = /^(-?\d+(?:\.\d+)?)%$/.exec(t))) {
        const v = String(Math.round(Number(m[1]) / 100 * 1e12) / 1e12), dec = (m[1].split('.')[1] || '').length;
        return { v, nf: dec ? `0.${'0'.repeat(dec)}%` : '0%' };
    }
    if ((m = /^-?\d{1,3}(?:,\d{3})+(?:\.(\d+))?$/.exec(t))) return { v: t.replace(/,/g, ''), nf: m[1] ? `#,##0.${'0'.repeat(m[1].length)}` : '#,##0' };
    const ymd = (y, mo, d) => {
        const dt = new Date(Date.UTC(y, mo - 1, d));
        if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
        return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    };
    let date = null;
    if ((m = /^(\d{4})[.\-/]\s?(\d{1,2})[.\-/]\s?(\d{1,2})\.?$/.exec(t))) date = ymd(+m[1], +m[2], +m[3]);
    else if ((m = /^(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일$/.exec(t))) date = ymd(+m[1], +m[2], +m[3]);
    else if ((m = /^(\d{1,2})월\s*(\d{1,2})일$/.exec(t)) || (m = /^(\d{1,2})\/(\d{1,2})$/.exec(t))) date = ymd(today.getFullYear(), +m[1], +m[2]);
    if (date) return { v: date, nf: 'yyyy-mm-dd' };
    if ((m = /^(\S.*\d[.일]?)\s+(\d{1,2}):([0-5]\d)(?::([0-5]\d(?:\.\d{1,3})?))?$/.exec(t)) && +m[2] < 24) {   // 날짜와 시각
        const day = parseInput(m[1], today);
        if (day.nf === 'yyyy-mm-dd') return { v: `${day.v} ${m[2].padStart(2, '0')}:${m[3]}${m[4] ? `:${m[4]}` : ''}`, nf: 'yyyy-mm-dd h:mm' };
    }
    return { v: String(text) };
}

// 다른 프로그램에서 복사해 붙인 글: 쉼표 금액·백분율만 숫자로 (12-28: '1,200'이 글로 들어가 합계에서 말없이 빠졌음).
// 앞이 0 인 학번·전화번호·날짜 모양은 손대지 않음. 엑셀 회계 서식은 앞뒤에 빈칸을 붙여 복사하므로 숫자면 빈칸을 뗌
export function parsePasted(text) {
    const raw = String(text ?? ''), t = raw.trim();
    if (t.replace(/\D/g, '').length > 15) return { v: raw };   // 카드·계좌처럼 긴 번호
    if (/^-?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(t) || /^-?(?:0|[1-9]\d*)(?:\.\d+)?%$/.test(t)) return parseInput(t);
    return { v: /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(t) ? t : raw };
}

// ── 칸 서식 모델 ──
export function baseXf(sh, r, c) {
    const k = `${r},${c}`;
    // X4 정렬로 다른 칸 서식을 옮겨 오면 바꾼 서식(fmt)에 바탕 번호 xf 가 같이 있음
    return sh.fmt?.[k]?.xf ?? sh.xf?.[k] ?? sh.rowXf?.[r] ?? sh.colXf?.[c] ?? 0;
}

export function effStyle(ed, sh, r, c) {
    const base = ed.xfs?.[baseXf(sh, r, c)] || {};
    const over = sh.fmt?.[`${r},${c}`];
    if (!over) return base;
    const st = { ...base, ...over };
    if (over.bd) st.bd = { ...(base.bd || {}), ...over.bd };
    return st;
}

const BD = { thin: '1px solid', hair: '1px solid', dotted: '1px dotted', dashed: '1px dashed', medium: '2px solid', thick: '3px solid', double: '3px double' };

function cssOf(st) {
    const out = [];
    if (st.b) out.push('font-weight:700');
    if (st.i) out.push('font-style:italic');
    if (st.u || st.s) out.push(`text-decoration:${[st.u && 'underline', st.s && 'line-through'].filter(Boolean).join(' ')}`);
    if (st.color) out.push(`color:${st.color}`);
    if (st.size && Math.abs(st.size - 11) > 0.1) out.push(`font-size:${Math.max(10, Math.min(32, Math.round(st.size * 1.2)))}px`);
    if (st.font) out.push(`font-family:"${String(st.font).replace(/["\\]/g, '')}", inherit`);
    if (st.fill) out.push(`background:${st.fill}`);
    if (st.h) out.push(`text-align:${st.h}`);
    if (st.v) out.push(`vertical-align:${st.v === 'center' ? 'middle' : st.v}`);
    if (st.wrap) out.push('white-space:pre-wrap', 'overflow-wrap:anywhere');
    const bd = st.bd || {};
    if (BD[bd.r]) out.push(`border-right:${BD[bd.r]} var(--ink)`);
    if (BD[bd.b]) out.push(`border-bottom:${BD[bd.b]} var(--ink)`);
    return out.join(';');
}

// 왼쪽·위 테두리는 칸 바깥(왼쪽·위 칸의 오른쪽·아래 선 자리)에 겹쳐 그림 — 칸 안에 그리면
// 맞닿은 두 선이 나란히 놓여 안쪽만 두 배로 두꺼워 보임. 엑셀처럼 한 선.
function edgeOf(st) {
    const bd = st.bd || {}, l = BD[bd.l], t = BD[bd.t];
    if (!l && !t) return '';
    const out = [`top:${t ? -parseInt(t, 10) : 0}px`, `left:${l ? -parseInt(l, 10) : 0}px`];
    if (l) out.push(`border-left:${l} var(--ink)`);
    if (t) out.push(`border-top:${t} var(--ink)`);
    return out.join(';');
}

// 같은 모양은 같은 CSS 클래스 하나 (칸마다 style 을 쓰지 않음 — 검토 3)
export function styleClass(ed, st) {
    const css = cssOf(st), edge = edgeOf(st);
    if (!css && !edge) return '';
    ed.fmtCss = ed.fmtCss || new Map();
    const key = `${css}|${edge}`;
    let cls = ed.fmtCss.get(key);
    if (!cls) {
        cls = `xs${ed.id.replace(/\W/g, '')}-${ed.fmtCss.size}`;
        ed.fmtCss.set(key, cls);
        if (!ed.fmtStyleEl) { ed.fmtStyleEl = document.createElement('style'); document.head.append(ed.fmtStyleEl); }
        const add = (sel, body) => ed.fmtStyleEl.sheet.insertRule(`${sel}{${body}}`, ed.fmtStyleEl.sheet.cssRules.length);
        const td = `.xlsx-tbl td.${cls}`;
        add(td, css);
        if (edge) {
            add(`${td}::before`, `content:'';position:absolute;right:0;bottom:0;pointer-events:none;${edge}`);
            // 첫 열·첫 줄은 바깥이 줄 번호·열 머리에 가려지므로 칸 안에
            add(`${td}[data-c="0"]::before`, 'left:0');
            add(`${td}[data-r="0"]::before`, 'top:0');
        }
    }
    return cls;
}

// 선택 범위에 서식 적용. fn(r, c, cur) → 바꿀 것({b:true}…) 또는 null. 되돌리기 한 번.
export function applyFmt(ed, fn, { quiet = false } = {}) {
    if (ed.viewing) { ed.viewHint(); return; }
    const sh = ed.sheet(), b = ed.bounds(), prev = [];
    sh.fmt = sh.fmt || {};
    for (let r = b.r1; r <= b.r2; r++) for (let c = b.c1; c <= b.c2; c++) {
        const props = fn(r, c, effStyle(ed, sh, r, c));
        if (!props) continue;
        const k = `${r},${c}`;
        prev.push({ k, f: sh.fmt[k] });
        const next = { ...(sh.fmt[k] || {}), ...props };
        if (props.bd) next.bd = { ...(sh.fmt[k]?.bd || {}), ...props.bd };
        sh.fmt[k] = next;
        ed.refreshCell(r, c);
    }
    if (!prev.length) return;
    ed.pushUndo({ kind: 'fmt', prev });
    ed.highlightSel(); ed.markDirty();
    if (!quiet) ed.onFmtChange?.();
}

export const fmtUndo = (ed, item) => {
    const sh = ed.sheet(), back = [];
    for (const { k, f } of item.prev) {
        back.push({ k, f: sh.fmt?.[k] });
        if (f) sh.fmt[k] = f; else delete sh.fmt[k];
    }
    return { ...item, prev: back };
};

// 테두리 묶음: all 모든 칸 / outer 바깥 / bottom 아래 / thick 굵은 바깥 / none 없음
export function borderProps(kind, b, r, c) {
    const st = kind === 'thick' ? 'medium' : 'thin';
    if (kind === 'none') return { bd: { l: '', r: '', t: '', b: '' } };
    if (kind === 'all') return { bd: { l: st, r: st, t: st, b: st } };
    if (kind === 'bottom') return r === b.r2 ? { bd: { b: st } } : null;
    const bd = {};
    if (r === b.r1) bd.t = st;
    if (r === b.r2) bd.b = st;
    if (c === b.c1) bd.l = st;
    if (c === b.c2) bd.r = st;
    return Object.keys(bd).length ? { bd } : null;
}

// 저장할 서식 차이 (마지막 저장 뒤 바뀐 칸만)
export function fmtDiffs(sheets, partOf) {
    const out = [];
    sheets.forEach((sh, i) => {
        const saved = sh.fmtSaved || {};
        for (const [k, f] of Object.entries(sh.fmt || {})) {
            if (JSON.stringify(f) === JSON.stringify(saved[k])) continue;
            const [r, c] = k.split(',').map(Number);
            out.push({ part: partOf(sh, i), r, c, fmt: f });
        }
    });
    return out;
}

export function snapshotFmt(sheets) {
    for (const sh of sheets) sh.fmtSaved = JSON.parse(JSON.stringify(sh.fmt || {}));
}

// 소수 자리 늘리기·줄이기 (엑셀 [자릿수 늘림/줄임])
export function stepDecimals(nf, up) {
    const code = !nf || nf === 'General' ? '0' : nf;
    if (isDateCode(code) || isTimeCode(code)) return null;
    const m = /0(?:\.(0+))?/.exec(code);
    if (!m) return null;
    const n = (m[1] || '').length + (up ? 1 : -1);
    if (n < 0) return null;
    return code.replace(m[0], n ? `0.${'0'.repeat(n)}` : '0');
}
