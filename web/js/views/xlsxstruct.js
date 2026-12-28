// 📊 엑셀 편집기 X6b — 줄·열 넣기/지우기 (기존 파일도). 엑셀처럼 고른 줄 수만큼 위에(열은 왼쪽에) 넣고, 고른 줄·열을 지움.
// 기존 파일은 먼저 서버에 '이 파일에서 해도 되는지'(표·피벗·메모·배열 수식·시트 보호 …) 물어본 뒤 화면 자료를 밀고,
// 저장 때 동작 목록(ed.structOps)을 보내 서버가 원본 파일에 같은 규칙으로 적용(desk/xlsxshift.py).
// 되돌리기는 동작 전 모습을 통째로 기억(kind 'struct'). 줄·열을 바꾼 채 저장하면 그 전 기록으로는 되돌릴 수 없음.
import { el, toast, modal } from '../ui.js';
import { api } from '../api.js';
import { XLSX_LIMITS } from './xlsxcalc.js';
import { shiftModel, canShift } from './xlsxstructcalc.js';
import { clearFilter } from './xlsxsort.js';
import * as CMT from './xlsxcomment.js';

const MAX_N = 500;
const deep = o => JSON.parse(JSON.stringify(o ?? null));

function cloneSheet(sh) {
    return {
        ...sh,
        rows: sh.rows.map(r => [...r]), merges: sh.merges.map(m => [...m]), freeze: [...(sh.freeze || [0, 0])],
        fills: { ...sh.fills }, styles: { ...sh.styles }, cached: { ...sh.cached }, texts: { ...sh.texts },
        xf: { ...sh.xf }, rowXf: { ...sh.rowXf }, colXf: { ...sh.colXf }, rowHt: { ...sh.rowHt }, colWidths: { ...sh.colWidths },
        fmt: deep(sh.fmt) || {}, fmtSaved: deep(sh.fmtSaved) || {}, layoutSaved: deep(sh.layoutSaved) || undefined,
        lockedSet: new Set(sh.lockedSet), hiddenRows: new Set(sh.hiddenRows), hiddenCols: new Set(sh.hiddenCols),
        filter: null, filterHidden: new Set(),
    };
}

function capture(ed) {
    return {
        sheets: ed.sheets.map(cloneSheet),
        origSnap: new Map([...ed.origSnap].map(([k, m]) => [k, new Map(m)])),
        ops: [...ed.structOps], sel: { ...ed.sel }, selEnd: { ...ed.selEnd },
    };
}

// 되돌리기·다시 하기 (xlsxkeys.js UNDO_KINDS.struct): 기억한 모습으로 통째로 돌리고 지금 모습을 반대 기록으로
export function structUndo(ed, item) {
    const cur = capture(ed), st = item.state;
    ed.sheets = st.sheets.map(cloneSheet);
    ed.origSnap = new Map([...st.origSnap].map(([k, m]) => [k, new Map(m)]));
    ed.structOps = [...st.ops];
    ed.sel = { ...st.sel }; ed.selEnd = { ...st.selEnd };
    const op = { ...item.op, n: -item.op.n };
    CMT.shift(ed, op.sheet, op.axis, op.at, op.n);
    return { ...item, state: cur, op };
}

const sourceOf = ed => ({ source: ed.source, path: ed.src.path || '', output: ed.src.output || '', tmp_id: ed.tmpId || '' });

export async function structOp(ed, axis, at, n) {
    if (ed.viewing) return ed.viewHint();
    const row = axis === 'row', word = row ? '줄' : '열';
    let sh = ed.sheet();
    if (sh.truncated) return toast('앞 2000줄만 보이는 큰 시트라 줄·열 넣기·지우기는 엑셀에서 해 주세요', 'error');
    if (Math.abs(n) > MAX_N) return toast(`한 번에 ${MAX_N}${word}까지만 넣고 지울 수 있어요`, 'error');
    const size = row ? sh.rows.length : sh.rows[0].length;
    if (n < 0 && -n >= size) return toast(`모든 ${word}을 지울 수는 없어요`, 'error');
    if (ed.editing) ed.finishEdit(true);
    const op = { part: sh.part, axis, at, n };
    if (ed.existing) {
        try { await api.post('/api/xlsxedit/shiftcheck', { ...sourceOf(ed), ops: [...ed.structOps, op] }); }
        catch (err) { return toast(err?.message || `${word}을 넣고 지울 수 없어요`, 'error'); }
    }
    if (sh.filter) clearFilter(ed);
    const before = capture(ed);
    sh = ed.sheet();
    if (!ed.existing && n > 0) {   // 새 엑셀은 칸 수를 늘림 (2000줄·60열까지)
        const max = row ? XLSX_LIMITS.MAX_ROWS : XLSX_LIMITS.MAX_COLS, grow = Math.min(n, max - size);
        if (row) for (let k = 0; k < grow; k++) sh.rows.push(Array(sh.rows[0].length).fill(''));
        else for (const r of sh.rows) for (let k = 0; k < grow; k++) r.push('');
    }
    if (!canShift(sh, axis, at, n)) {
        ed.sheets[ed.active] = before.sheets[ed.active];
        return toast(`맨 ${row ? '아래' : '오른쪽'} ${word}에 내용이 있어 더 넣을 수 없어요`, 'error');
    }
    shiftModel(ed.sheets, ed.active, axis, at, n, ed.existing ? ed.origSnap : null);
    if (ed.existing) ed.structOps.push(op);
    ed.pushUndo({ kind: 'struct', state: before, op: { sheet: sh.name, axis, at, n } });
    CMT.shift(ed, sh.name, axis, at, n);   // 댓글이 그 칸을 따라가게
    ed.valuesTouched = true;
    const keep = Math.min(at, (row ? sh.rows.length : sh.rows[0].length) - 1);
    if (row) ed.selectRange(keep, 0, keep + Math.max(n, 1) - 1, sh.rows[0].length - 1);
    else ed.selectRange(0, keep, sh.rows.length - 1, keep + Math.max(n, 1) - 1);
    ed.renderGrid(); ed.syncFx(); ed.markDirty(); ed.focusGrid();
    toast(n > 0 ? `${word} ${n}개를 넣었어요` : `${word} ${-n}개를 지웠어요`);
}

// 고른 줄(열) 수만큼: 넣기는 위(왼쪽)에, 지우기는 고른 것
export function insertSel(ed, axis) {
    const b = ed.bounds();
    return axis === 'row' ? structOp(ed, 'row', b.r1, b.r2 - b.r1 + 1) : structOp(ed, 'col', b.c1, b.c2 - b.c1 + 1);
}
export function deleteSel(ed, axis) {
    const b = ed.bounds();
    return axis === 'row' ? structOp(ed, 'row', b.r1, -(b.r2 - b.r1 + 1)) : structOp(ed, 'col', b.c1, -(b.c2 - b.c1 + 1));
}

// Ctrl++ / Ctrl+- : 줄 전체·열 전체를 골랐으면 바로, 아니면 엑셀처럼 '줄 전체 / 열 전체' 고르기 팝업
export function structKey(ed, del) {
    if (ed.viewing) return ed.viewHint();
    const sh = ed.sheet(), b = ed.bounds();
    const run = axis => (del ? deleteSel(ed, axis) : insertSel(ed, axis));
    if (b.c1 === 0 && b.c2 === sh.rows[0].length - 1) return run('row');
    if (b.r1 === 0 && b.r2 === sh.rows.length - 1) return run('col');
    const nr = b.r2 - b.r1 + 1, nc = b.c2 - b.c1 + 1;
    const pick = axis => { close(); run(axis); };
    const { close } = modal({
        title: del ? '줄·열 지우기' : '줄·열 넣기', size: 'small',
        body: el('p', { style: 'padding:12px 22px 16px;margin:0' }, del ? '고른 칸이 든 줄이나 열을 통째로 지워요.' : '고른 칸 위(왼쪽)에 새 줄이나 열을 넣어요.'),
        foot: [
            el('button.btn.small', { type: 'button', onclick: () => pick('col') }, del ? `열 ${nc}개 지우기` : `왼쪽에 열 ${nc}개 넣기`),
            el('button.btn.small.primary', { type: 'button', onclick: () => pick('row') }, del ? `줄 ${nr}개 지우기` : `위에 줄 ${nr}개 넣기`),
        ],
    });
}

export const structMenuItems = (ed, only) => [
    ...(only !== 'col' ? [
        { label: '위에 줄 넣기', keys: 'Ctrl++', onclick: () => insertSel(ed, 'row') },
        { label: '줄 지우기', keys: 'Ctrl+-', onclick: () => deleteSel(ed, 'row') }] : []),
    ...(only !== 'row' ? [
        { label: '왼쪽에 열 넣기', onclick: () => insertSel(ed, 'col') },
        { label: '열 지우기', onclick: () => deleteSel(ed, 'col') }] : []),
];
