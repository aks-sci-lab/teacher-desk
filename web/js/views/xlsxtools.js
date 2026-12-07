// 📊 엑셀 편집기 도구 막대·서식(굵게·맞춤·배경색·병합·자동합계)·오른쪽 클릭 메뉴
import { el, guarded, toast, modal } from '../ui.js';
import { showMenu } from '../ctxmenu.js';
import { colLetter, isNumericText } from './xlsxcalc.js';

const FILL_PALETTE = [
    ['', '색 없음'], ['#FFF2CC', '연노랑'], ['#DCE6F7', '연파랑'],
    ['#E2F0D9', '연초록'], ['#FCE4D6', '연주황'], ['#F2F2F2', '연회색'],
];

export function buildToolbar(ed) {
    ed.titleInp = el('input.xlsx-title', {
        type: 'text', value: ed.name.replace(/\.xlsx$/i, ''), readOnly: ed.existing,
        title: ed.existing ? '기존 파일은 원본 옆에 _고침 파일로 저장됩니다' : '파일 이름',
        oninput: () => { if (!ed.existing) { ed.name = (ed.titleInp.value.trim() || '새 엑셀') + '.xlsx'; ed.markDirty(); } },
    });
    ed.stateEl = el('span.xlsx-state', '불러오는 중…');
    ed.undoBtn = el('button.btn.small', { type: 'button', title: '되돌리기 (Ctrl+Z)', disabled: true, onclick: () => ed.undo() }, '↶');
    ed.saveBtn = el('button.btn.small.primary', { type: 'button', title: '저장 (Ctrl+S)', onclick: guarded(() => ed.save()) }, '💾 저장');
    ed.exportBtn = el('button.btn.small', { type: 'button', title: '내 PC 로 내려받기', onclick: guarded(() => ed.exportFile()) }, '⬇ 받기');

    const items = [
        el('span.xlsx-badge', '📊 엑셀'), ed.titleInp, ed.stateEl, el('span.xlsx-sep'),
        ed.undoBtn,
        el('button.btn.small', { type: 'button', title: '선택 칸 복사 (Ctrl+C)', onclick: () => ed.copyRange() }, '복사'),
        el('button.btn.small', { type: 'button', title: '선택 범위 합계(=SUM) 자동 넣기', onclick: () => autoSum(ed) }, 'Σ 합계'),
    ];
    if (ed.existing) {
        items.push(el('span.xlsx-sep'), el('span.xlsx-note', '원본 서식 그대로 · 칸 내용만 고쳐요'));
    } else {
        ed.boldBtn = el('button.btn.small.xlsx-tbtn', { type: 'button', title: '굵게 (Ctrl+B)', onclick: () => toggleBold(ed) }, 'B');
        ed.alLeftBtn = el('button.btn.small.xlsx-tbtn', { type: 'button', title: '왼쪽 맞춤', onclick: () => setAlign(ed, 'left') }, '좌');
        ed.alCenterBtn = el('button.btn.small.xlsx-tbtn', { type: 'button', title: '가운데 맞춤', onclick: () => setAlign(ed, 'center') }, '중');
        ed.alRightBtn = el('button.btn.small.xlsx-tbtn', { type: 'button', title: '오른쪽 맞춤', onclick: () => setAlign(ed, 'right') }, '우');
        items.push(
            el('span.xlsx-sep'),
            ed.boldBtn, ed.alLeftBtn, ed.alCenterBtn, ed.alRightBtn,
            el('button.btn.small', { type: 'button', title: '칸 배경색', onclick: e => openColorPalette(ed, e.currentTarget) }, '🎨 색'),
            el('button.btn.small', { type: 'button', title: '선택한 여러 칸 병합 / 풀기', onclick: () => toggleMerge(ed) }, '⊞ 병합'),
            el('span.xlsx-sep'),
            el('button.btn.small', { type: 'button', title: '아래에 줄 넣기', onclick: () => ed.addRow() }, '+줄'),
            el('button.btn.small', { type: 'button', title: '선택한 줄 지우기', onclick: () => ed.delRow() }, '-줄'),
            el('button.btn.small', { type: 'button', title: '오른쪽에 열 넣기', onclick: () => ed.addCol() }, '+열'),
            el('button.btn.small', { type: 'button', title: '선택한 열 지우기', onclick: () => ed.delCol() }, '-열'),
        );
    }
    items.push(el('span.xlsx-grow'), ed.saveBtn, ed.exportBtn);
    return el('div.xlsx-bar', ...items);
}

export function closeColorPalette(ed) {
    if (ed.palEl) { ed.palEl.remove(); ed.palEl = null; }
}

export function openColorPalette(ed, anchor) {
    if (ed.existing) return;
    if (ed.palEl) { closeColorPalette(ed); return; }
    const rect = anchor.getBoundingClientRect();
    const pal = el('div.xlsx-pal', { style: `top:${Math.round(rect.bottom + 4)}px;left:${Math.round(rect.left)}px` },
        ...FILL_PALETTE.map(([hex, label]) => el('button.xlsx-sw', {
            type: 'button', title: label, style: hex ? `background:${hex}` : '',
            onclick: () => { setFill(ed, hex); closeColorPalette(ed); },
        }, hex ? '' : '×')));
    document.body.append(pal);
    ed.palEl = pal;
}

export function toggleBold(ed) {
    if (ed.existing) return;
    const sh = ed.sheet(), b = ed.bounds();
    const next = !sh.styles[`${ed.sel.r},${ed.sel.c}`]?.b;
    for (let r = b.r1; r <= b.r2; r++) {
        for (let c = b.c1; c <= b.c2; c++) {
            const k = `${r},${c}`;
            sh.styles[k] = { ...(sh.styles[k] || {}), b: next };
            ed.refreshCell(r, c);
        }
    }
    ed.highlightSel(); ed.markDirty();
}

export function setAlign(ed, a) {
    if (ed.existing) return;
    const sh = ed.sheet(), b = ed.bounds();
    for (let r = b.r1; r <= b.r2; r++) {
        for (let c = b.c1; c <= b.c2; c++) {
            const k = `${r},${c}`;
            sh.styles[k] = { ...(sh.styles[k] || {}), a };
            ed.refreshCell(r, c);
        }
    }
    ed.highlightSel(); ed.markDirty();
}

export function setFill(ed, hex) {
    const sh = ed.sheet(), b = ed.bounds();
    for (let r = b.r1; r <= b.r2; r++) {
        for (let c = b.c1; c <= b.c2; c++) {
            const k = `${r},${c}`;
            if (hex) sh.fills[k] = hex; else delete sh.fills[k];
            ed.refreshCell(r, c);
        }
    }
    ed.highlightSel(); ed.markDirty();
}

export function toggleMerge(ed) {
    if (ed.existing) return;
    const sh = ed.sheet(), b = ed.bounds();
    const hitIdx = (sh.merges || []).findIndex(([r1, c1, r2, c2]) => !(r2 < b.r1 || r1 > b.r2 || c2 < b.c1 || c1 > b.c2));
    if (hitIdx >= 0) {
        sh.merges.splice(hitIdx, 1);
        ed.renderGrid(); ed.markDirty();
        toast('칸 병합을 풀었습니다');
        return;
    }
    if (b.r1 === b.r2 && b.c1 === b.c2) return toast('병합할 여러 칸을 드래그로 선택해 주세요');
    sh.merges.push([b.r1, b.c1, b.r2, b.c2]);
    ed.select(b.r1, b.c1); ed.renderGrid(); ed.markDirty();
}

export function autoSum(ed) {
    const sh = ed.sheet(), b = ed.bounds();
    if (b.r1 === b.r2 && b.c1 === b.c2) {
        let top = b.r1 - 1;
        while (top >= 0 && isNumericText(ed.displayValue(sh, top, b.c1))) top--;
        if (top + 1 < b.r1) ed.setCell(b.r1, b.c1, `=SUM(${colLetter(b.c1)}${top + 2}:${colLetter(b.c1)}${b.r1})`);
        else toast('합계를 낼 숫자 칸들을 드래그로 먼저 선택해 주세요');
        return;
    }
    if (b.r2 + 1 < sh.rows.length && b.c1 === b.c2) {
        const ref = `${colLetter(b.c1)}${b.r1 + 1}:${colLetter(b.c2)}${b.r2 + 1}`;
        ed.setCell(b.r2 + 1, b.c1, `=SUM(${ref})`);
        ed.select(b.r2 + 1, b.c1);
    } else if (b.c2 + 1 < sh.rows[0].length && b.r1 === b.r2) {
        const ref = `${colLetter(b.c1)}${b.r1 + 1}:${colLetter(b.c2)}${b.r2 + 1}`;
        ed.setCell(b.r1, b.c2 + 1, `=SUM(${ref})`);
        ed.select(b.r1, b.c2 + 1);
    } else if (b.r2 + 1 < sh.rows.length) {
        const entries = [];
        for (let c = b.c1; c <= b.c2; c++) {
            if (ed.isLocked(b.r2 + 1, c)) continue;
            const f = `=SUM(${colLetter(c)}${b.r1 + 1}:${colLetter(c)}${b.r2 + 1})`;
            entries.push({ r: b.r2 + 1, c, prev: sh.rows[b.r2 + 1][c] });
            sh.rows[b.r2 + 1][c] = f;
            ed.refreshCell(b.r2 + 1, c);
        }
        if (entries.length) { ed.pushUndo(entries); ed.refreshFormulaCells(); ed.selectRange(b.r2 + 1, b.c1, b.r2 + 1, b.c2); ed.markDirty(); }
    }
}

export function showCellMenu(ed, e, r, c) {
    e.preventDefault();
    const b = ed.bounds();
    if (r < b.r1 || r > b.r2 || c < b.c1 || c > b.c2) ed.select(r, c);
    const items = [
        { label: '복사 (Ctrl+C)', onclick: () => ed.copyRange() },
        { label: '잘라내기 (Ctrl+X)', onclick: () => { ed.copyRange(); ed.clearRange(); } },
        { label: '내용 지우기 (Delete)', onclick: () => ed.clearRange() },
        { label: 'Σ 선택 범위 합계 넣기', onclick: () => autoSum(ed) },
    ];
    if (!ed.existing) {
        items.push('-',
            { label: '굵게 (Ctrl+B)', onclick: () => toggleBold(ed) },
            { label: '⊞ 칸 병합 / 풀기', onclick: () => toggleMerge(ed) },
            '-',
            { label: '+ 아래에 줄 넣기', onclick: () => ed.addRow() },
            { label: '- 이 줄 지우기', onclick: () => ed.delRow() },
            { label: '+ 오른쪽에 열 넣기', onclick: () => ed.addCol() },
            { label: '- 이 열 지우기', onclick: () => ed.delCol() },
        );
    }
    showMenu(e.clientX, e.clientY, items);
}

export function promptRenameSheet(ed, idx) {
    const inp = el('input', { type: 'text', value: ed.sheets[idx].name, style: 'width:100%' });
    const close = modal({
        title: '시트 이름 바꾸기', body: el('div', inp),
        actions: [
            el('button.btn.small', { type: 'button', onclick: () => close() }, '취소'),
            el('button.btn.small.primary', { type: 'button', onclick: () => { const v = inp.value.trim(); if (v) { ed.sheets[idx].name = v.slice(0, 31); ed.renderSheets(); ed.markDirty(); } close(); } }, '바꾸기'),
        ],
    });
    inp.focus(); inp.select();
}
