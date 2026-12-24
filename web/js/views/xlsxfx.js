// 📊 엑셀 편집기 X5b — 수식 쓰는 중 돕기 (엑셀처럼)
// ① 함수 이름을 치면 아래에 목록(↑↓ 고르기, Tab 넣기, Esc 닫기) ② 함수 괄호 안이면 쓰는 법 한 줄
// ③ '=' '+' '(' ',' 같은 글자 뒤에서 칸을 누르거나 끌면(또는 화살표) 그 칸 주소를 넣음 — 엑셀의 '참조 넣기'
import { el } from '../ui.js';
import { colLetter } from './xlsxcalc.js';
import { FUNC_HELP } from './xlsxfuncs.js';

const AFTER_OP = /[=+\-*/(,:<>&^]\s*$/;
const HELP = new Map(FUNC_HELP.map(x => [x[0], x]));

const before = inp => inp.value.slice(0, inp.selectionStart ?? inp.value.length);
const isFormula = inp => !!inp && inp.value.startsWith('=');

function close(st) { st.pop.hidden = true; st.items = []; }

// 글자 커서가 들어 있는 함수 이름 (닫히지 않은 가장 안쪽 괄호)
function funcAtCaret(text) {
    let depth = 0, inStr = false;
    for (let i = text.length - 1; i >= 0; i--) {
        const ch = text[i];
        if (ch === '"') inStr = !inStr;
        if (inStr) continue;
        if (ch === ')') depth++;
        else if (ch === '(') {
            if (depth === 0) { const m = /([A-Za-z][A-Za-z0-9.]*)$/.exec(text.slice(0, i)); return m ? m[1].toUpperCase() : null; }
            depth--;
        }
    }
    return null;
}

function place(st) {
    const r = st.inp.getBoundingClientRect();
    Object.assign(st.pop.style, { left: `${Math.max(4, r.left)}px`, top: `${r.bottom + 2}px` });
}

function refresh(st) {
    const inp = st.inp;
    if (!isFormula(inp) || document.activeElement !== inp) return close(st);
    const b = before(inp);
    const tok = /(^|[=+\-*/(,:<>&^\s])([A-Za-z][A-Za-z0-9.]*)$/.exec(b);
    const name = tok && !/\d/.test(tok[2].replace(/^[A-Za-z]+/, '')) ? tok[2].toUpperCase() : '';
    st.items = name ? FUNC_HELP.filter(([n]) => n.startsWith(name) && n !== name).slice(0, 8) : [];
    st.pop.replaceChildren();
    if (st.items.length) {
        st.idx = Math.min(st.idx, st.items.length - 1);
        st.items.forEach(([n, sig, desc], i) => st.pop.append(el(`div.xlsx-fxpop-item${i === st.idx ? '.on' : ''}`, {
            onmousedown: e => { e.preventDefault(); st.idx = i; pick(st); },
        }, el('b', n), el('span', desc))));
        st.pop.append(el('div.xlsx-fxpop-hint', 'Tab 넣기 · ↑↓ 고르기 · Esc 닫기'));
    } else {
        const fn = funcAtCaret(b), h = fn && HELP.get(fn);
        if (!h) return close(st);
        st.pop.append(el('div.xlsx-fxpop-sig', el('b', h[1]), el('span', ` — ${h[2]}`)));
    }
    st.pop.hidden = false;
    place(st);
}

function pick(st) {
    const it = st.items[st.idx];
    if (!it) return;
    const inp = st.inp, b = before(inp), m = /([A-Za-z][A-Za-z0-9.]*)$/.exec(b);
    const start = b.length - (m ? m[1].length : 0);
    inp.setRangeText(`${it[0]}(`, start, b.length, 'end');
    inp.dispatchEvent(new Event('input'));
}

export function attachFormulaHelp(ed, inp) {
    const st = { inp, pop: el('div.xlsx-fxpop', { hidden: true }), items: [], idx: 0 };
    document.body.append(st.pop);
    inp._fx = st;
    const update = () => refresh(st);
    inp.addEventListener('input', () => { if (!st.pointing) ed.pointRef = null; st.idx = 0; update(); });
    inp.addEventListener('keyup', e => { if (/^(Arrow|Home|End)/.test(e.key) && !st.items.length) update(); });
    inp.addEventListener('click', update);
    inp.addEventListener('focus', update);
    inp.addEventListener('blur', () => close(st));
    const gone = new MutationObserver(() => { if (!inp.isConnected) { st.pop.remove(); gone.disconnect(); } });
    gone.observe(document.body, { childList: true, subtree: true });
}

// 지금 쓰고 있는 칸: 표 안 입력칸이나 위 수식 줄
const typing = ed => (ed.editing ? ed.editInp : document.activeElement === ed.fxInp && !ed.fxInp.readOnly ? ed.fxInp : null);

// 지금 칸을 눌러 주소를 넣을 수 있나 (칸이나 수식 줄에서 수식을 쓰는 중, 연산자·괄호·쉼표 뒤)
export function canPoint(ed) {
    const inp = typing(ed);
    return !!(isFormula(inp) && (ed.pointRef || AFTER_OP.test(before(inp))));
}

const refText = (r, c) => `${colLetter(c)}${r + 1}`;

// 주소 넣기: anchor 부터 (r, c) 까지. 이미 넣어 둔 주소가 있으면 그것을 바꿈
export function pointAt(ed, r, c, extend = false) {
    const inp = typing(ed), p = ed.pointRef;
    if (!inp) return;
    const anchor = extend && p ? p.anchor : { r, c };
    const r1 = Math.min(anchor.r, r), r2 = Math.max(anchor.r, r), c1 = Math.min(anchor.c, c), c2 = Math.max(anchor.c, c);
    const text = r1 === r2 && c1 === c2 ? refText(r1, c1) : `${refText(r1, c1)}:${refText(r2, c2)}`;
    const start = p ? p.start : (inp.selectionStart ?? inp.value.length);
    const end = p ? p.end : (inp.selectionEnd ?? start);
    if (inp._fx) inp._fx.pointing = true;
    inp.setRangeText(text, start, end, 'end');
    inp.dispatchEvent(new Event('input'));
    if (inp._fx) inp._fx.pointing = false;
    ed.pointRef = { start, end: start + text.length, anchor, r, c };
    clearRefMarks(ed);
    for (let rr = r1; rr <= r2; rr++) for (let cc = c1; cc <= c2; cc++) ed.cellMap.get(`${rr},${cc}`)?.classList.add('ref-pick');
    inp.focus();
}

export function clearRefMarks(ed) {
    ed.tbl?.querySelectorAll('.ref-pick').forEach(td => td.classList.remove('ref-pick'));
}

// 수식 쓰는 중 키 — 처리했으면 true (editKeys 앞에서 부름)
export function formulaKeys(ed, e) {
    const inp = e.target, st = inp?._fx;
    if (!st || e.isComposing) return false;
    if (st.items.length && !st.pop.hidden) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault(); e.stopPropagation();
            st.idx = (st.idx + (e.key === 'ArrowDown' ? 1 : -1) + st.items.length) % st.items.length;
            refresh(st); return true;
        }
        if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); pick(st); return true; }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(st); return true; }
    }
    // 엑셀처럼: 입력 모드에서 연산자 뒤 화살표 = 옆 칸 주소 넣기 (Shift 면 범위)
    const arrows = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const d = arrows[e.key];
    if (d && inp === ed.editInp && ed.enterMode && !e.ctrlKey && !e.altKey && canPoint(ed)) {
        e.preventDefault(); e.stopPropagation();
        const base = ed.pointRef || { r: ed.editPos.r, c: ed.editPos.c, anchor: ed.editPos };
        const r = Math.max(0, base.r + d[0]), c = Math.max(0, base.c + d[1]);
        pointAt(ed, r, c, e.shiftKey);
        return true;
    }
    return false;
}
