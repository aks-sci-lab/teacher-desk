// 📊 엑셀 편집기 — 시트 탭(더하기·지우기·이름)과 저장 안 한 고침 지키기 (12-24 점검: 묻지 않고 자료가 사라지던 고장)
// 시트를 더하고 지우고 이름을 바꾼 것도 모두 되돌리기 기록(kind 'sheets')에 남김. 기록에 빠지는 것이 하나라도 있으면
// 다른 기록이 기억한 시트 차례(sheetIdx)가 어긋나 엉뚱한 시트의 칸에 옛 값을 덮어씀.
import { el, clear, toast } from '../ui.js';
import { editDialog } from '../edkit/dialog.js';
import { normalizeSheet } from './xlsxcalc.js';

// 엑셀은 시트 이름의 대소문자를 가리지 않음
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
export const nameTaken = (sheets, name, except = -1) => sheets.some((s, i) => i !== except && sameName(s.name, name));

// 새 시트 이름: 시트 수 + 1 부터, 있는 이름은 건너뜀
export function nextSheetName(sheets) {
    let n = sheets.length + 1;
    while (nameTaken(sheets, `Sheet${n}`)) n++;
    return `Sheet${n}`;
}

// 시트를 고름. 칸 선택은 맨 앞으로 (시트마다 크기가 달라 앞 시트의 자리가 없을 수 있음)
function goSheet(ed, i) {
    ed.active = i;
    ed.sel = { r: 0, c: 0 }; ed.selEnd = { r: 0, c: 0 };
}

// 기록 하나를 되돌리고 반대 기록을 돌려줌. op: add 시트를 넣음 / del 뺌 / name 이름을 바꿈 — 적힌 op 는 '이제 할 일'
export function sheetsUndo(ed, item) {
    const { op, i } = item;
    if (op === 'name') {
        const old = ed.sheets[i].name;
        ed.sheets[i].name = item.name;
        ed.active = i;
        return { ...item, name: old };
    }
    if (op === 'add') {
        ed.sheets.splice(i, 0, item.sheet);
        goSheet(ed, i);
        return { kind: 'sheets', sheetIdx: item.sheetIdx, op: 'del', i };
    }
    const [sheet] = ed.sheets.splice(i, 1);
    // 보던 시트를 그대로 보게: 앞 시트를 지우면 차례가 하나 당겨짐
    if (i < ed.active) ed.active--;
    else if (i === ed.active) goSheet(ed, Math.min(i, ed.sheets.length - 1));
    return { kind: 'sheets', sheetIdx: item.sheetIdx, op: 'add', i, sheet };
}

function change(ed, item) {
    if (ed.editing) ed.finishEdit(true);
    ed.pushUndo(sheetsUndo(ed, { kind: 'sheets', sheetIdx: ed.active, ...item }));
    ed.renderSheets(); ed.renderGrid(); ed.syncFx(); ed.markDirty();
    ed.focusGrid();   // 지운 × 단추에 초점이 남으면 Ctrl+Z 가 안 먹음
}

export function addSheet(ed) {
    const i = ed.sheets.length;
    change(ed, { op: 'add', i, sheet: normalizeSheet({ name: nextSheetName(ed.sheets), rows: [['']] }, i) });
}

export function removeSheet(ed, i) {
    const { name } = ed.sheets[i];
    change(ed, { op: 'del', i });
    toast(`'${name}' 시트를 지웠어요. Ctrl+Z 를 누르면 돌아와요.`);
}

export function promptRenameSheet(ed, i) {
    const inp = el('input', { type: 'text', value: ed.sheets[i].name, maxLength: 31, style: 'width:100%' });
    // D3: 한글 편집기와 같은 공통 창 (아래 [취소][바꾸기], Enter 바꾸기)
    editDialog({ title: '시트 이름 바꾸기', okLabel: '바꾸기', back: () => ed.keyIn || ed.gridWrap, body: el('label.xlsx-dlg-row', el('span.xlsx-dlg-lbl', '시트 이름'), inp),
        ok: () => {
            const name = inp.value.trim().replace(/[:\\/?*[\]]/g, '_').slice(0, 31);   // 엑셀이 못 쓰는 글자는 저장할 때와 같게 _ 로
            if (!name || name === ed.sheets[i].name) return true;
            if (nameTaken(ed.sheets, name, i)) { toast(`'${name}' 시트가 이미 있어요. 다른 이름을 적어 주세요.`, 'error'); return false; }
            change(ed, { op: 'name', i, name });
            return true;
        } });
}

export function renderSheetTabs(ed) {
    const items = ed.sheets.map((sh, i) => {
        const tab = el(`button.xlsx-shtab${i === ed.active ? '.on' : ''}`, {
            type: 'button',
            onclick: () => { if (ed.editing) ed.finishEdit(true); goSheet(ed, i); ed.renderSheets(); ed.renderGrid(); ed.syncFx(); },
            ondblclick: () => { if (!ed.existing) promptRenameSheet(ed, i); },
        }, el('span', sh.name));
        if (!ed.existing && ed.sheets.length > 1) tab.append(el('span.xlsx-shtab-x', { title: '시트 지우기', onclick: e => { e.stopPropagation(); removeSheet(ed, i); } }, '×'));
        return tab;
    });
    if (!ed.existing) items.push(el('button.btn.small', { type: 'button', onclick: () => addSheet(ed) }, '+ 시트'));
    clear(ed.sheetBar, ...items);
}

// 새로 고침·창 닫기 전에 물어야 하나: 저장 안 한 고침, 또는 아직 칸에 안 넣은 글(고치는 중인 칸·수식 줄)
export function hasUnsaved(ed) {
    if (ed.dirty) return true;
    if (!ed.loaded || ed.viewing) return false;
    const at = p => ed.sheet()?.rows[p.r]?.[p.c] ?? '';
    if (ed.editing) return !!ed.editInp && ed.editInp.value !== at(ed.editPos);
    return document.activeElement === ed.fxInp && ed.fxInp.value !== at(ed.sel);
}

export function guardUnload(editors) {
    window.addEventListener('beforeunload', e => {
        if (![...editors.values()].some(hasUnsaved)) return;
        e.preventDefault();
        e.returnValue = '';
    });
}
