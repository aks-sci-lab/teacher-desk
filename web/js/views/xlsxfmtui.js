// 📊 엑셀 편집기 X2 — 서식 줄(왼쪽 막대 서식 도구 상자)과 [셀 서식] 팝업(Ctrl+1). 기존 파일·새 엑셀 모두 같은 모양.
// D2(2026-12-14): 서식 줄 단추를 한글 편집기 서식 도구 상자와 같은 모양(테두리 없는 그림 단추, 켜지면 옅은 파랑)으로.
import { el } from '../ui.js';
import { barBtn } from '../edkit/bar.js';
import * as COL from '../edkit/colors.js';
import { editDialog } from '../edkit/dialog.js';
import { showMenu } from '../ctxmenu.js';
import { applyFmt, effStyle, borderProps, stepDecimals } from './xlsxfmt.js';

const SIZES = [9, 10, 11, 12, 14, 16, 18, 20, 24];
const FONTS = ['맑은 고딕', '바탕', '굴림', '돋움', '궁서', '함초롬바탕', '함초롬돋움'];
export const NUM_FMTS = [
    ['General', '일반'], ['#,##0', '숫자 1,234'], ['#,##0.0', '소수 1,234.5'], ['0%', '백분율 15%'], ['0.0%', '백분율 15.3%'],
    ['yyyy-mm-dd', '날짜 2026-03-02'], ['yyyy"년" m"월" d"일"', '날짜 2026년 3월 2일'], ['m/d(aaa)', '날짜 3/2(월)'], ['@', '글자(앞 0 지킴)'],
];
const BORDERS = [['all', '모든 테두리'], ['outer', '바깥 테두리'], ['thick', '굵은 바깥 테두리'], ['bottom', '아래 테두리'], ['none', '테두리 없음']];

export const setProp = (ed, props) => applyFmt(ed, () => props);
export const toggleProp = (ed, k) => { const on = !effStyle(ed, ed.sheet(), ed.sel.r, ed.sel.c)[k]; setProp(ed, { [k]: on }); };
export const setBorder = (ed, kind) => { const b = ed.bounds(); applyFmt(ed, (r, c) => borderProps(kind, b, r, c)); };
export function stepDec(ed, up) {
    const cur = effStyle(ed, ed.sheet(), ed.sel.r, ed.sel.c);
    const nf = stepDecimals(cur.nf, up);
    if (nf) setProp(ed, { nf });
}

// 색 판은 한글 편집기와 하나 (D3, ../edkit/colors.js). 엑셀 파일에는 대문자 #RRGGBB, 글자 '검정'은 엑셀 '자동'(색 지움)
const xlColor = v => (!v || v === '#000000' ? '' : v.toUpperCase());
const xlFill = v => (v ? v.toUpperCase() : '');
const back = ed => () => ed.keyIn || ed.gridWrap;
export function fontColorPop(ed, btn) {
    const st = effStyle(ed, ed.sheet(), ed.sel.r, ed.sel.c);
    COL.colorPop(btn, { title: '글자 색', list: COL.TEXT, other: true, current: st.color || '#000000', back: back(ed), onPick: v => setProp(ed, { color: xlColor(v) }) });
}
export function fillPop(ed, btn) {
    const st = effStyle(ed, ed.sheet(), ed.sel.r, ed.sel.c);
    COL.colorPop(btn, { title: '채우기', list: COL.FILL, none: '색 없음', current: st.fill || null, back: back(ed), onPick: v => setProp(ed, { fill: xlFill(v) }) });
}

function menuAt(btn, items) {
    const r = btn.getBoundingClientRect();
    showMenu(r.left, r.bottom + 2, items);
}

export function buildFmtBar(ed) {
    // q = 한글 서식 줄과 같은 그림 단추 · mini = 테두리 있는 작은 글 단추(.0+ 처럼)
    const q = (ico, label, keys, fn, tip) => barBtn(ico, label, keys, fn, { kind: 'q', tip });
    const mini = (text, label, fn, tip, cls = '') => barBtn(text, label, '', fn, { kind: 'mini', tip, cls });
    ed.fb = {
        b: q(el('b', '가'), '굵게', 'Ctrl+B', () => toggleProp(ed, 'b')),
        i: q(el('i', '가'), '기울임', 'Ctrl+I', () => toggleProp(ed, 'i')),
        u: q(el('u', '가'), '밑줄', 'Ctrl+U', () => toggleProp(ed, 'u')),
        size: el('select.xlsx-fsel', { title: '글자 크기', 'aria-label': '글자 크기', onchange: e => setProp(ed, { size: Number(e.target.value) }) },
            ...SIZES.map(n => el('option', { value: n }, String(n)))),
        color: q(el('span.hwp-color-a', '가'), '글자 색', '', e => fontColorPop(ed, e.currentTarget), '고른 칸의 글자 색 — 누르면 색 고르기'),
        fill: q('fill', '채우기', '', e => fillPop(ed, e.currentTarget), '고른 칸의 바탕색 — 누르면 색 고르기 (한글 편집기 칸 배경과 같은 색 판)'),
        h: Object.fromEntries([['left', '왼쪽', 'left'], ['center', '가운데', 'center'], ['right', '오른쪽', 'right']].map(([v, t, ico]) =>
            [v, q(ico, `${t} 맞춤`, '', () => setProp(ed, { h: effStyle(ed, ed.sheet(), ed.sel.r, ed.sel.c).h === v ? '' : v }))])),
        v: Object.fromEntries([['top', '위', 'vtop'], ['center', '가운데', 'vmid'], ['bottom', '아래', 'vbot']].map(([v, t, ico]) =>
            [v, q(ico, `세로 ${t} 맞춤`, '', () => setProp(ed, { v }))])),
        wrap: q('wrapText', '줄 바꿈', '', () => toggleProp(ed, 'wrap'), '칸 안에서 줄 바꿈 (자동 줄 바꿈)'),
        nf: el('select.xlsx-fsel.wide', { title: '표시 형식', 'aria-label': '표시 형식', onchange: e => setProp(ed, { nf: e.target.value }) },
            ...NUM_FMTS.map(([v, l]) => el('option', { value: v }, l)), el('option', { value: '', hidden: true }, '사용자 지정')),
    };
    const f = ed.fb;
    const borderBtn = q('border', '테두리', '', e => menuAt(e.currentTarget, BORDERS.map(([k, l]) => ({ label: l, onclick: () => { setBorder(ed, k); ed.focusGrid(); } }))), '고른 칸 테두리 — 누르면 모양 고르기');
    ed.syncFmtBar = () => {
        const st = effStyle(ed, ed.sheet(), ed.sel.r, ed.sel.c);
        for (const k of ['b', 'i', 'u', 'wrap']) f[k].classList.toggle('on', !!st[k]);
        for (const [v, b] of Object.entries(f.h)) b.classList.toggle('on', st.h === v);
        for (const [v, b] of Object.entries(f.v)) b.classList.toggle('on', (st.v || 'bottom') === v);
        f.size.value = String(Math.round(st.size || 11));
        f.color.style.setProperty('--c', /^#[0-9a-f]{6}$/i.test(st.color || '') ? st.color : '#000000');   // 한글처럼 '가' 밑 줄이 지금 글자 색
        f.fill.classList.toggle('on', !!st.fill);
        const nf = st.nf || 'General';
        f.nf.value = NUM_FMTS.some(([v]) => v === nf) ? nf : '';
    };
    // 한글 서식 도구 상자와 같은 짜임: 형식·크기 / 글자 단추·색·채우기·테두리·줄 바꿈 / 맞춤 / 셀 서식·소수 자리 (채우기는 D3 에 색 줄 → 단추+팝오버)
    const sep = () => el('span.hwp-qsep');
    return el('div.xlsx-fbar',
        el('div.hwp-qrow', f.nf, f.size),
        el('div.hwp-qrow', f.b, f.i, f.u, sep(), f.color, f.fill, borderBtn, f.wrap),
        el('div.hwp-qrow', ...Object.values(f.h), sep(), ...Object.values(f.v)),
        el('div.hwp-qrow', mini('셀 서식… (Ctrl+1)', '셀 서식', () => openFormatDialog(ed), '엑셀 [셀 서식] 창처럼 한꺼번에 고르기 (Ctrl+1)', '.grow'),
            mini('.0+', '소수 자리 늘리기', () => stepDec(ed, true)), mini('.0−', '소수 자리 줄이기', () => stepDec(ed, false))));
}

// [셀 서식] 팝업 (Ctrl+1): 표시 형식·맞춤·글꼴·테두리·채우기를 한 창에서 고르고 [확인]
export function openFormatDialog(ed) {
    if (ed.viewing) return ed.viewHint();
    const st = effStyle(ed, ed.sheet(), ed.sel.r, ed.sel.c);
    const pick = {};
    const row = (label, ...kids) => el('div.xlsx-dlg-row', el('span.xlsx-dlg-lbl', label), el('div.xlsx-dlg-val', ...kids));
    const sel = (opts, cur, key, conv = v => v) => {
        const s = el('select.xlsx-fsel.wide', { onchange: e => { pick[key] = conv(e.target.value); } }, ...opts.map(([v, l]) => el('option', { value: v }, l)));
        s.value = String(cur ?? opts[0][0]);
        return s;
    };
    const custom = el('input.xlsx-fsel.wide', { type: 'text', placeholder: '사용자 지정 (예: 0"점")', value: NUM_FMTS.some(([v]) => v === (st.nf || 'General')) ? '' : (st.nf || ''),
        oninput: e => { if (e.target.value.trim()) pick.nf = e.target.value.trim(); } });
    const chk = (label, key) => el('label.xlsx-dlg-chk', el('input', { type: 'checkbox', checked: !!st[key], onchange: e => { pick[key] = e.target.checked; } }), label);
    let border = null;
    const sec = (title, ...rows) => el('div.xlsx-dlg-sec', el('h4', title), ...rows);
    const body = el('div.xlsx-dlg',
        sec('표시 형식',
            row('형식', sel(NUM_FMTS, NUM_FMTS.some(([v]) => v === (st.nf || 'General')) ? (st.nf || 'General') : 'General', 'nf')),
            row('', custom)),
        sec('글꼴',
            row('글꼴', sel([['', '그대로'], ...FONTS.map(n => [n, n])], '', 'font'), sel(SIZES.map(n => [n, `${n}pt`]), Math.round(st.size || 11), 'size', Number)),
            row('', chk('굵게', 'b'), chk('기울임', 'i'), chk('밑줄', 'u')),
            row('글자색', COL.swatchRow(COL.TEXT, { current: st.color || '#000000', other: true, onPick: v => { pick.color = xlColor(v); } }))),
        sec('맞춤',
            row('가로', sel([['', '일반'], ['left', '왼쪽'], ['center', '가운데'], ['right', '오른쪽']], st.h || '', 'h')),
            row('세로', sel([['bottom', '아래'], ['center', '가운데'], ['top', '위']], st.v || 'bottom', 'v')),
            row('', chk('자동 줄 바꿈', 'wrap'))),
        sec('테두리·채우기',
            row('테두리', sel([['', '그대로'], ...BORDERS], '', '_border', v => { border = v || null; return v; })),
            row('채우기', COL.swatchRow(COL.FILL, { current: st.fill || null, none: '색 없음', onPick: v => { pick.fill = xlFill(v); } }))));
    // D3: 한글 편집기와 같은 공통 창 — 단추는 아래 [취소][확인], Esc 바로 취소, Enter 확인, 닫으면 표로
    editDialog({ title: '셀 서식', body, wide: true, okLabel: '확인', back: back(ed), ok: () => {
        delete pick._border;
        if (pick.font === '') delete pick.font;
        const b = ed.bounds();
        applyFmt(ed, (r, c) => {
            const p = { ...pick };
            if (border) Object.assign(p, borderProps(border, b, r, c) || {});
            return Object.keys(p).length ? p : null;
        });
    } });
}
