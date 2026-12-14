// 📊 엑셀 편집기 왼쪽 막대(한글 편집기와 같은 .hwp-panel·.hwp-file·.hwp-tool 구조, 탭 없이 모두 펼침)·서식·수식·오른쪽 클릭 메뉴
import { el, guarded, toast, modal, askConfirm } from '../ui.js';
import { icon } from '../icons.js';
import { api } from '../api.js';
import { showMenu } from '../ctxmenu.js';
import { colLetter, isNumericText } from './xlsxcalc.js';
import { scrollToCell } from './xlsxgrid.js';
import { buildFmtBar, openFormatDialog, toggleProp, setProp } from './xlsxfmtui.js';
import { openFind } from './xlsxfind.js';
import { quickSort, openSort, openFilter } from './xlsxsort.js';
import { toggleMerge, toggleFreeze, hideSel, unhideSel, sizeDialog, headMenuItems } from './xlsxlayout.js';
import { insertSel, deleteSel, structMenuItems } from './xlsxstruct.js';

// 단추 그림은 앱 한 벌(web/js/icons.js — D1 2026-12-14, 한글 편집기 막대와 같은 선 아이콘)
const toolBtn = (ico, label, title, fn, cls = '') => el(`button.hwp-tool${cls}`, { type: 'button', title, onclick: fn },
    el('span.hwp-ico', icon(ico)), el('small', label));

export function buildPanel(ed) {
    ed.titleInp = el('input.xlsx-title', {
        type: 'text', value: ed.name.replace(/\.xlsx$/i, ''), readOnly: ed.existing,
        title: ed.existing ? (inPlace(ed) ? '저장하면 이 파일에 바로 저장돼요 (옛 판은 [판 기록])' : '기존 파일은 원본 옆에 _고침 파일로 저장됩니다') : '파일 이름',
        oninput: () => { if (!ed.existing) { ed.name = (ed.titleInp.value.trim() || '새 엑셀') + '.xlsx'; ed.markDirty(); } },
    });
    const whereText = ed.source === 'folder' ? (inPlace(ed) ? '업무 폴더 · 이 파일에 바로 저장' : '서식 폴더 · 저장하면 _고침 파일')
        : ed.source === 'output' ? '만든 문서'
        : ed.source === 'local' ? '내 PC 파일 · 저장하면 만든 문서에'
        : '새 문서 — 저장하면 만든 문서에';
    ed.stateEl = el('span.hwp-state', '불러오는 중…');

    const fileHead = el('div.hwp-file',
        el('div.hwp-file-ico.xlsx-ico', 'XLSX'),
        el('div.hwp-file-text', ed.titleInp, el('span.hwp-file-where', whereText), ed.stateEl));

    ed.saveBtn = toolBtn('save', '저장', '저장 (Ctrl+S)', guarded(() => ed.save()), '.main');
    ed.undoBtn = toolBtn('undo', '되돌리기', '되돌리기 (Ctrl+Z)', () => ed.undo());
    ed.undoBtn.disabled = true;
    ed.redoBtn = toolBtn('redo', '다시', '다시 하기 (Ctrl+Y)', () => ed.redo());
    ed.redoBtn.disabled = true;
    const copyBtn = toolBtn('copy', '복사', '선택 칸 복사 (Ctrl+C)', () => ed.copyRange());
    ed.exportBtn = toolBtn('download', '받기', '내 PC 로 내려받기', guarded(() => ed.exportFile()));
    const versBtn = inPlace(ed) ? toolBtn('history', '판 기록', '저장하기 전 옛 판 보기·되돌리기', guarded(() => openVersions(ed))) : null;
    const quickTools = el('div.hwp-tools', { style: `grid-template-columns: repeat(${versBtn ? 6 : 5}, minmax(0, 1fr)); padding: 6px 0; border-bottom: 1px solid var(--line);` },
        ed.saveBtn, ed.undoBtn, ed.redoBtn, copyBtn, ed.exportBtn, versBtn);

    // 탭 없이 모두 펼쳐 둠 (선생님 12-11 "카드 형태로 하지 말고 다 풀어놔"): 서식 → 편집 → 수식 → 줄·열
    const findInp = el('input.hwp-find', {
        type: 'search', placeholder: '칸 글자 찾기 (Enter)', style: 'flex:1;min-width:0;margin-bottom:0',
        onkeydown: e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); findNextCell(ed, findInp.value); } },
    });
    const grp = (title, key, ...kids) => el('div.hwp-grp', el('h4', title, key ? el('kbd', key) : null), ...kids);
    const tools = el('div.xlsx-tools-all',
        grp('서식', 'Ctrl+1', buildFmtBar(ed)),
        grp('편집', null,
            el('div.hwp-tools',
                toolBtn('cut', '잘라내기', '선택 범위 잘라내기 (Ctrl+X)', () => { ed.copyRange(); ed.clearRange(); }),
                toolBtn('erase', '지우기', '선택 범위 비우기 (Delete)', () => ed.clearRange()),
                toolBtn('selectAll', '전체', '시트 전체 선택 (Ctrl+A)', () => { const sh = ed.sheet(); ed.selectRange(0, 0, sh.rows.length - 1, sh.rows[0].length - 1); }),
                toolBtn('merge', '병합', '선택한 여러 칸 병합 / 풀기', guarded(() => toggleMerge(ed)))),
            el('div', { style: 'display:flex;gap:6px;align-items:center' }, findInp,
                el('button.btn.small', { type: 'button', title: '찾기 · 바꾸기 팝업 (Ctrl+F · Ctrl+H)', onclick: () => openFind(ed, true) }, '바꾸기…'))),
        grp('정렬·필터', null,
            el('div.hwp-tools',
                toolBtn('sortAsc', '오름차순', '고른 칸의 열을 기준으로 이어진 자료를 가나다·작은 수부터 (줄째로)', () => quickSort(ed, false)),
                toolBtn('sortDesc', '내림차순', '고른 칸의 열을 기준으로 큰 수·가나다 거꾸로 (줄째로)', () => quickSort(ed, true)),
                toolBtn('sort', '정렬…', '기준 열·차례·머리글을 골라 정렬', () => openSort(ed)),
                toolBtn('filter', '필터', '고른 칸의 열 값으로 줄 거르기 (보기만, 저장 안 함) / 풀기', () => openFilter(ed)))),
        grp('수식', 'Alt+=',
            el('div.hwp-tools',
                toolBtn('sum', '합계', '선택 범위 아래/오른쪽에 =SUM(...) 넣기', () => autoFunc(ed, 'SUM')),
                toolBtn('average', '평균', '선택 범위 아래/오른쪽에 =AVERAGE(...) 넣기', () => autoFunc(ed, 'AVERAGE')),
                toolBtn('max', '최댓값', '선택 범위 아래/오른쪽에 =MAX(...) 넣기', () => autoFunc(ed, 'MAX')),
                toolBtn('min', '최솟값', '선택 범위 아래/오른쪽에 =MIN(...) 넣기', () => autoFunc(ed, 'MIN')))),
        grp('줄·열', null,
            el('div.hwp-tools',
                toolBtn('freeze', '틀 고정', '고른 칸의 위 줄·왼쪽 열을 고정 / 풀기 (A1 이면 첫 줄만)', () => toggleFreeze(ed)),
                toolBtn('rowHeight', '줄 높이', '고른 줄의 높이 정하기 (줄 번호 아래 끝을 끌어도 돼요)', () => sizeDialog(ed, 'row')),
                toolBtn('colWidth', '열 너비', '고른 열의 너비 정하기 (열 머리 오른쪽 끝을 끌어도 돼요)', () => sizeDialog(ed, 'col')),
                toolBtn('hideRow', '줄 숨김', '고른 줄 숨기기 (Ctrl+9, 취소는 Ctrl+Shift+9)', () => hideSel(ed, 'row', true)),
                toolBtn('hideCol', '열 숨김', '고른 열 숨기기 (Ctrl+0, 취소는 Ctrl+Shift+0)', () => hideSel(ed, 'col', true)),
                toolBtn('unhide', '숨김 취소', '고른 범위 안 숨긴 줄·열 다시 보이기 (가는 띠를 두 번 눌러도 돼요)', () => unhideSel(ed)),
                toolBtn('rowAdd', '줄 넣기', '고른 줄 위에 고른 줄 수만큼 새 줄 넣기 (Ctrl++)', () => insertSel(ed, 'row')),
                toolBtn('rowDel', '줄 지우기', '고른 줄 지우기 — 수식·병합·인쇄 영역도 엑셀처럼 따라감 (Ctrl+-)', () => deleteSel(ed, 'row')),
                toolBtn('colAdd', '열 넣기', '고른 열 왼쪽에 고른 열 수만큼 새 열 넣기', () => insertSel(ed, 'col')),
                toolBtn('colDel', '열 지우기', '고른 열 지우기', () => deleteSel(ed, 'col')))));

    const keys = el('details.hwp-keys',
        el('summary', '엑셀 단축키'),
        el('dl',
            el('dt', el('kbd', 'Shift+화살표')), el('dd', '여러 칸 선택'),
            el('dt', el('kbd', 'Ctrl+C / V')), el('dd', '복사 · 붙여넣기'),
            el('dt', el('kbd', 'Ctrl+Z / Y')), el('dd', '되돌리기 · 다시 하기'),
            el('dt', el('kbd', 'F2')), el('dd', '칸 고치기 (Enter 는 아래 칸으로)'),
            el('dt', el('kbd', '입력 중 화살표')), el('dd', '입력 끝내고 그 칸으로 (F2 로 고칠 땐 글자 커서)'),
            el('dt', el('kbd', 'Ctrl+화살표')), el('dd', '자료 끝으로 (Shift 같이 누르면 선택)'),
            el('dt', el('kbd', 'Ctrl+D / R')), el('dd', '아래 · 오른쪽으로 채우기'),
            el('dt', el('kbd', 'Ctrl+Enter')), el('dd', '선택 칸 모두에 같은 값'),
            el('dt', el('kbd', 'Ctrl+; / Ctrl+Shift+;')), el('dd', '오늘 날짜 · 지금 시각'),
            el('dt', el('kbd', 'Alt+=')), el('dd', '자동 합계'),
            el('dt', el('kbd', 'Ctrl+B / I / U')), el('dd', '굵게 · 기울임 · 밑줄'),
            el('dt', el('kbd', 'Ctrl+1')), el('dd', '셀 서식 창'),
            el('dt', el('kbd', 'Ctrl+Shift+1 / 3 / 5')), el('dd', '숫자 1,234.00 · 날짜 · 백분율'),
            el('dt', el('kbd', 'Ctrl+F / Ctrl+H')), el('dd', '찾기 · 바꾸기'),
            el('dt', el('kbd', 'Ctrl+9 / Ctrl+0')), el('dd', '줄 · 열 숨기기 (Shift 같이 누르면 취소)'),
            el('dt', el('kbd', 'Ctrl++ / Ctrl+-')), el('dd', '줄 · 열 넣기 · 지우기'),
            el('dt', el('kbd', '오른쪽 아래 네모')), el('dd', '끌어서 채우기 (1·2·3, 1반·2반, 날짜, 요일)'),
            el('dt', el('kbd', 'Delete')), el('dd', '선택 칸 지우기')));

    return el('aside.hwp-panel.xlsx-panel', fileHead, quickTools, tools, keys);
}

export function findNextCell(ed, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return;
    const sh = ed.sheet(), nrows = sh.rows.length, ncols = sh.rows[0]?.length || 0;
    const total = nrows * ncols;
    const start = ed.sel.r * ncols + ed.sel.c + 1;
    for (let step = 0; step < total; step++) {
        const idx = (start + step) % total;
        const r = Math.floor(idx / ncols), c = idx % ncols;
        if (String(ed.displayValue(sh, r, c)).toLowerCase().includes(q)) {
            ed.select(r, c);
            scrollToCell(ed, r, c, 'center');
            return;
        }
    }
    toast(`'${query}' 를 찾지 못했습니다`);
}

export function toggleBold(ed) { toggleProp(ed, 'b'); }
export function setAlign(ed, a) { setProp(ed, { h: a }); }
export function setFill(ed, hex) { setProp(ed, { fill: hex }); }

export function autoFunc(ed, fnName = 'SUM') {
    const sh = ed.sheet(), b = ed.bounds();
    if (b.r1 === b.r2 && b.c1 === b.c2) {
        let top = b.r1 - 1;
        while (top >= 0 && isNumericText(ed.displayValue(sh, top, b.c1))) top--;
        if (top + 1 < b.r1) ed.setCell(b.r1, b.c1, `=${fnName}(${colLetter(b.c1)}${top + 2}:${colLetter(b.c1)}${b.r1})`);
        else toast('계산할 숫자 칸들을 드래그로 먼저 선택해 주세요');
        return;
    }
    if (b.r2 + 1 < sh.rows.length && b.c1 === b.c2) {
        const ref = `${colLetter(b.c1)}${b.r1 + 1}:${colLetter(b.c2)}${b.r2 + 1}`;
        ed.setCell(b.r2 + 1, b.c1, `=${fnName}(${ref})`);
        ed.select(b.r2 + 1, b.c1);
    } else if (b.c2 + 1 < sh.rows[0].length && b.r1 === b.r2) {
        const ref = `${colLetter(b.c1)}${b.r1 + 1}:${colLetter(b.c2)}${b.r2 + 1}`;
        ed.setCell(b.r1, b.c2 + 1, `=${fnName}(${ref})`);
        ed.select(b.r1, b.c2 + 1);
    } else if (b.r2 + 1 < sh.rows.length) {
        const entries = [];
        for (let c = b.c1; c <= b.c2; c++) {
            if (ed.isLocked(b.r2 + 1, c)) continue;
            const f = `=${fnName}(${colLetter(c)}${b.r1 + 1}:${colLetter(c)}${b.r2 + 1})`;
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
        // D1: 한글 편집기 빠른 메뉴와 같은 모양 — 단축키는 오른쪽 칸(keys), 그림 문자 없음
        { label: '복사', keys: 'Ctrl+C', onclick: () => ed.copyRange() },
        { label: '잘라내기', keys: 'Ctrl+X', onclick: () => { ed.copyRange(); ed.clearRange(); } },
        { label: '내용 지우기', keys: 'Delete', onclick: () => ed.clearRange() },
        { label: '선택 범위 합계 넣기', keys: 'Alt+=', onclick: () => autoFunc(ed, 'SUM') },
        '-',
        { label: '셀 서식…', keys: 'Ctrl+1', onclick: () => openFormatDialog(ed) },
        { label: '칸 병합 / 풀기', onclick: () => toggleMerge(ed) },
        { label: '오름차순 정렬', onclick: () => quickSort(ed, false) },
        { label: '내림차순 정렬', onclick: () => quickSort(ed, true) },
        { label: ed.sheet().filter ? '필터 풀기' : '이 열 값으로 필터', on: !!ed.sheet().filter, onclick: () => openFilter(ed) },
        { label: (ed.sheet().freeze || [0, 0]).some(Boolean) ? '틀 고정 풀기' : '여기서 틀 고정', on: (ed.sheet().freeze || [0, 0]).some(Boolean), onclick: () => toggleFreeze(ed) },
    ];
    items.push('-', ...structMenuItems(ed));
    showMenu(e.clientX, e.clientY, items);
}

// 줄 번호·열 머리 오른쪽 클릭: 숨기기·너비·틀 고정 (X3)
export function showHeadMenu(ed, e, axis, idx) {
    e.preventDefault();
    const b = ed.bounds(), sh = ed.sheet();
    const inSel = axis === 'row' ? idx >= b.r1 && idx <= b.r2 && b.c1 === 0 && b.c2 === sh.rows[0].length - 1
        : idx >= b.c1 && idx <= b.c2 && b.r1 === 0 && b.r2 === sh.rows.length - 1;
    if (!inSel) {
        if (axis === 'row') ed.selectRange(idx, 0, idx, sh.rows[0].length - 1);
        else ed.selectRange(0, idx, sh.rows.length - 1, idx);
    }
    showMenu(e.clientX, e.clientY, [...structMenuItems(ed, axis), '-', ...headMenuItems(ed, axis)]);
}

export function promptRenameSheet(ed, idx) {
    const inp = el('input', { type: 'text', value: ed.sheets[idx].name, style: 'width:100%' });
    const { close } = modal({
        title: '시트 이름 바꾸기', body: el('div', inp),
        actions: [
            el('button.btn.small', { type: 'button', onclick: () => close() }, '취소'),
            el('button.btn.small.primary', { type: 'button', onclick: () => { const v = inp.value.trim(); if (v) { ed.sheets[idx].name = v.slice(0, 31); ed.renderSheets(); ed.markDirty(); } close(); } }, '바꾸기'),
        ],
    });
    inp.focus(); inp.select();
}


// 12-10 점검 부장 어-7·정할 것 라: 업무 폴더 엑셀은 그 파일에 바로 저장('양식'·'서식' 폴더만 _고침 사본), 옛 판은 판 기록에서 되돌리기
export function inPlace(ed) {
    return ed.source === 'folder' && !String(ed.src.path || '').split('/').slice(0, -1).some(d => d === '양식' || d === '서식');
}

async function openVersions(ed) {
    const { versions } = await api.get(`/api/xlsxedit/versions?path=${encodeURIComponent(ed.src.path)}`);
    const restore = async (v, m) => {
        if (ed.dirty && !(await askConfirm({ title: '저장 안 한 고침이 있어요', message: '되돌리면 지금 화면에서 저장하지 않은 고침은 사라져요.', ok: '되돌리기', cancel: '그만두기' }))) return;
        await api.post('/api/xlsxedit/restore', { path: ed.src.path, id: v.id });
        m.close();
        ed.undoStack.length = 0;
        await ed.load();
        toast(`${v.at} 판으로 되돌렸어요. 되돌리기 전 내용도 판 기록에 남아 있어요.`, 'ok');
    };
    const rows = versions.map(v => el('div.xlsx-ver', el('span', v.at), el('span.small.muted', `${Math.max(1, Math.round(v.size / 1024))}KB`),
        el('button.btn.small', { type: 'button', onclick: guarded(() => restore(v, m)) }, '이 판으로 되돌리기')));
    const m = modal({ title: '판 기록', body: el('div.xlsx-vers',
        el('p.small.muted', versions.length ? '저장하기 바로 전 내용이에요 (새것 먼저). 되돌려도 지금 내용은 판 기록에 남아요.'
            : '아직 남은 옛 판이 없어요. 이 편집기로 저장하면 그 전 내용이 여기에 생겨요.'), ...rows) });
}
