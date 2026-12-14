// 📊 엑셀 편집기 X2 — 서식 막대(왼쪽 '서식' 칸)와 [셀 서식] 팝업(Ctrl+1). 기존 파일·새 엑셀 모두 같은 모양.
import { el, modal } from '../ui.js';
import { icon } from '../icons.js';
import { showMenu } from '../ctxmenu.js';
import { applyFmt, effStyle, borderProps, stepDecimals } from './xlsxfmt.js';

export const FILLS = [['', '색 없음'], ['#FFF2CC', '연노랑'], ['#DCE6F7', '연파랑'], ['#E2F0D9', '연초록'], ['#FCE4D6', '연주황'], ['#F2F2F2', '연회색']];
const FONT_COLORS = [['', '자동(검정)'], ['#C00000', '빨강'], ['#0070C0', '파랑'], ['#00B050', '초록'], ['#7F7F7F', '회색']];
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

const swatches = (list, onPick) => {
    const box = el('div.hwp-swatch');
    for (const [hex, label] of list) {
        box.append(el(`button${hex ? '' : '.xlsx-sw-none'}`, { type: 'button', title: label, style: hex ? `--c:${hex}` : '',
            onclick: e => { box.querySelectorAll('.on').forEach(x => x.classList.remove('on')); e.currentTarget.classList.add('on'); onPick(hex); } }, hex ? '' : '×'));
    }
    return box;
};

function menuAt(btn, items) {
    const r = btn.getBoundingClientRect();
    showMenu(r.left, r.bottom + 2, items);
}

export function buildFmtBar(ed) {
    const mini = (label, title, fn, cls = '') => el(`button.hwp-mini${cls}`, { type: 'button', title, onclick: fn }, label);
    ed.fb = {
        b: mini(el('b', '가'), '굵게 (Ctrl+B)', () => toggleProp(ed, 'b')),
        i: mini(el('i', '가'), '기울임 (Ctrl+I)', () => toggleProp(ed, 'i')),
        u: mini(el('u', '가'), '밑줄 (Ctrl+U)', () => toggleProp(ed, 'u')),
        size: el('select.xlsx-fsel', { title: '글자 크기', onchange: e => setProp(ed, { size: Number(e.target.value) }) },
            ...SIZES.map(n => el('option', { value: n }, String(n)))),
        color: mini('글자색 ▾', '글자색', e => menuAt(e.currentTarget, FONT_COLORS.map(([hex, l]) => ({ label: `${hex ? '■' : '□'} ${l}`, onclick: () => setProp(ed, { color: hex }) })))),
        h: Object.fromEntries([['left', '왼쪽', 'left'], ['center', '가운데', 'center'], ['right', '오른쪽', 'right']].map(([v, t, ico]) => [v, el('button', { type: 'button', title: `${t} 맞춤`, onclick: () => setProp(ed, { h: effStyle(ed, ed.sheet(), ed.sel.r, ed.sel.c).h === v ? '' : v }) }, icon(ico))])),   // D1: 선 아이콘 (한글 막대와 같은 그림)
        v: Object.fromEntries([['top', '위', 'vtop'], ['center', '가운데', 'vmid'], ['bottom', '아래', 'vbot']].map(([v, t, ico]) => [v, el('button', { type: 'button', title: `세로 ${t} 맞춤`, onclick: () => setProp(ed, { v }) }, icon(ico))])),
        wrap: mini('줄 바꿈', '칸 안에서 줄 바꿈 (자동 줄 바꿈)', () => toggleProp(ed, 'wrap')),
        nf: el('select.xlsx-fsel.wide', { title: '표시 형식', onchange: e => setProp(ed, { nf: e.target.value }) },
            ...NUM_FMTS.map(([v, l]) => el('option', { value: v }, l)), el('option', { value: '', hidden: true }, '사용자 지정')),
    };
    const f = ed.fb;
    const borderBtn = mini('테두리 ▾', '테두리', e => menuAt(e.currentTarget, BORDERS.map(([k, l]) => ({ label: l, onclick: () => setBorder(ed, k) }))));
    ed.syncFmtBar = () => {
        const st = effStyle(ed, ed.sheet(), ed.sel.r, ed.sel.c);
        for (const k of ['b', 'i', 'u', 'wrap']) f[k].classList.toggle('on', !!st[k]);
        for (const [v, b] of Object.entries(f.h)) b.classList.toggle('on', st.h === v);
        for (const [v, b] of Object.entries(f.v)) b.classList.toggle('on', (st.v || 'bottom') === v);
        f.size.value = String(Math.round(st.size || 11));
        const nf = st.nf || 'General';
        f.nf.value = NUM_FMTS.some(([v]) => v === nf) ? nf : '';
    };
    return el('div.xlsx-fbar',
        el('div.xlsx-frow', f.b, f.i, f.u, f.size, f.color),
        el('div.xlsx-frow', el('div.hwp-seg', ...Object.values(f.h)), el('div.hwp-seg', ...Object.values(f.v)), f.wrap),
        el('div.xlsx-frow', swatches(FILLS, hex => setProp(ed, { fill: hex })), borderBtn),
        el('div.xlsx-frow', f.nf, mini('.0+', '소수 자리 늘리기', () => stepDec(ed, true)), mini('.0−', '소수 자리 줄이기', () => stepDec(ed, false))),
        el('div.xlsx-frow', mini('셀 서식… (Ctrl+1)', '엑셀 [셀 서식] 창처럼 한꺼번에 고르기', () => openFormatDialog(ed), '.grow')));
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
            row('글자색', swatches(FONT_COLORS, hex => { pick.color = hex; }))),
        sec('맞춤',
            row('가로', sel([['', '일반'], ['left', '왼쪽'], ['center', '가운데'], ['right', '오른쪽']], st.h || '', 'h')),
            row('세로', sel([['bottom', '아래'], ['center', '가운데'], ['top', '위']], st.v || 'bottom', 'v')),
            row('', chk('자동 줄 바꿈', 'wrap'))),
        sec('테두리·채우기',
            row('테두리', sel([['', '그대로'], ...BORDERS], '', '_border', v => { border = v || null; return v; })),
            row('채우기', swatches(FILLS, hex => { pick.fill = hex; }))));
    const { close } = modal({
        title: '셀 서식', body, wide: true,
        actions: [
            el('button.btn.small', { type: 'button', onclick: () => close() }, '취소'),
            el('button.btn.small.primary', { type: 'button', onclick: () => {
                delete pick._border;
                if (pick.font === '') delete pick.font;
                const b = ed.bounds();
                close();
                applyFmt(ed, (r, c) => {
                    const p = { ...pick };
                    if (border) Object.assign(p, borderProps(border, b, r, c) || {});
                    return Object.keys(p).length ? p : null;
                });
            } }, '확인'),
        ],
    });
}
