// 📊 엑셀 편집기 왼쪽 막대·서식·수식·오른쪽 클릭 메뉴. 막대는 한글 편집기와 같은 틀(web/js/edkit/bar.js — D2 2026-12-14):
// 파일 머리(+ 접기) → 서식 도구 상자(저장·되돌리기·다시 실행·찾기 + 서식 줄) → 편집 → 정렬·필터 → 수식 → 줄·열 → 파일 → 단축키
import { el, guarded, toast, modal, askConfirm } from '../ui.js';
import { barBtn, row, group, fileHead, quickBox, keysList, setFold, panel, placeLine } from '../edkit/bar.js';
import { api } from '../api.js';
import { showMenu } from '../ctxmenu.js';
import { colLetter, isNumericText } from './xlsxcalc.js';
import { buildFmtBar, openFormatDialog, toggleProp, setProp } from './xlsxfmtui.js';
import { openFind } from './xlsxfind.js';
import { saveAsXlsx } from './saveas.js';
import { openXlsxPrint } from './xlsxprint.js';
import { quickSort, openSort, openFilter } from './xlsxsort.js';
import { toggleMerge, toggleFreeze, hideSel, unhideSel, sizeDialog, headMenuItems } from './xlsxlayout.js';
import { toGrid } from './xlsxkeys.js';
import { insertSel, deleteSel, structMenuItems } from './xlsxstruct.js';
import * as CMT from './xlsxcomment.js';

// 단추 하나: 그림(앱 아이콘 한 벌) + 이름·단축키 풍선. kind 는 edkit/bar.js (big 빠른 줄 · sm 작은 단추)
const toolBtn = (ico, label, keys, fn, opt = {}) => barBtn(ico, label, keys, guarded(fn), opt);

// 단축키 목록 (한글 편집기처럼 묶음별)
const XLSX_KEYS = [
    ['칸 옮기기·고르기', [['Shift+화살표', '여러 칸 선택'], ['Ctrl+화살표', '자료 끝으로 (Shift 같이 누르면 선택)'],
        ['F2', '칸 고치기 (Enter 는 아래 칸으로)'], ['입력 중 화살표', '입력 끝내고 그 칸으로 (F2 로 고칠 땐 글자 커서)']]],
    ['고치기', [['Ctrl+C / V', '복사 · 붙여넣기'], ['Ctrl+Z / Y', '되돌리기 · 다시 실행'], ['Ctrl+D / R', '아래 · 오른쪽으로 채우기'],
        ['Ctrl+Enter', '선택 칸 모두에 같은 값'], ['Ctrl+; / Ctrl+Shift+;', '오늘 날짜 · 지금 시각'], ['Delete', '선택 칸 지우기'],
        ['오른쪽 아래 네모', '끌어서 채우기 (1·2·3, 1반·2반, 날짜, 요일)']]],
    ['서식', [['Ctrl+B / I / U', '굵게 · 기울임 · 밑줄'], ['Ctrl+1', '셀 서식 창'], ['Ctrl+Shift+1 / 3 / 5', '숫자 1,234.00 · 날짜 · 백분율']]],
    ['파일', [['Ctrl+S', '저장'], ['F12', '다른 이름으로 저장 (폴더·이름 고르기, 원래 파일은 그대로)'], ['Ctrl+P', '인쇄']]],
    ['수식·찾기', [['Alt+=', '자동 합계'], ['Ctrl+F / Ctrl+H', '찾기 · 바꾸기']]],
    ['줄·열', [['Ctrl+9 / Ctrl+0', '줄 · 열 숨기기 (Shift 같이 누르면 취소)'], ['Ctrl++ / Ctrl+-', '줄 · 열 넣기 · 지우기']]],
];

export function buildPanel(ed) {
    ed.titleInp = el('input.xlsx-title', {
        type: 'text', value: ed.name.replace(/\.xlsx$/i, ''), readOnly: ed.existing,
        title: ed.existing ? (ed.source === 'local' ? '저장하면 만든 문서에 새 파일로 저장돼요' : inPlace(ed) ? '저장하면 이 파일에 바로 저장돼요 (옛 판은 [판 기록])' : '기존 파일은 원본 옆에 _고침 파일로 저장됩니다') : '파일 이름',
        oninput: () => { if (!ed.existing) { ed.name = (ed.titleInp.value.trim() || '새 엑셀') + '.xlsx'; ed.renamed = !!ed.targetOutput; ed.markDirty({ other: true }); } },
    });
    const whereText = ed.source === 'folder' ? (inPlace(ed) ? '업무 폴더 · 이 파일에 바로 저장' : '서식 폴더 · 저장하면 _고침 파일')
        : ed.source === 'output' ? '만든 문서 · 이 파일에 바로 저장'
        : ed.source === 'local' ? '내 PC 파일 · 저장하면 만든 문서에'
        : '새 문서 — 저장하면 만든 문서에';
    ed.whereEl = el('span.hwp-file-where', whereText);
    ed.stateEl = el('span.hwp-state', '불러오는 중…');
    const head = fileHead(el('div.hwp-file-ico.xlsx-ico', 'XLSX'), [ed.titleInp, ed.whereEl, ed.stateEl], () => setFold(ed.wrap, true));

    // 빠른 줄: 한글 편집기와 같은 차례·이름 (단축키는 엑셀 그대로 — 다시 실행 Ctrl+Y)
    ed.saveBtn = toolBtn('save', '저장', 'Ctrl+S', () => ed.save(), { kind: 'big', cls: '.main' });
    ed.undoBtn = toolBtn('undo', '되돌리기', 'Ctrl+Z', () => ed.undo(), { kind: 'big' });
    ed.undoBtn.disabled = true;
    ed.redoBtn = toolBtn('redo', '다시 실행', 'Ctrl+Y', () => ed.redo(), { kind: 'big' });
    ed.redoBtn.disabled = true;
    const quick = quickBox([ed.saveBtn, ed.undoBtn, ed.redoBtn, toolBtn('search', '찾기', 'Ctrl+F', () => openFind(ed, false), { kind: 'big', tip: '시트에서 글자 찾기 (Ctrl+H 바꾸기)' }),
        ed.cmtBtn = toolBtn('comment', '댓글', '', () => CMT.toggle(ed), { kind: 'big', tip: '댓글로 고치기 — 고칠 칸을 누르고 어떻게 고칠지 적으면 AI 가 그 칸만 고쳐 보여 줘요' })],
        buildFmtBar(ed));

    // 파일 묶음은 파일 이름 바로 아래 맨 위 (한글 편집기와 같은 자리, 선생님 12-15 "파일도 제일 위로 올려줘")
    // 12-21 "화면이 이원화되어있어": 한글 편집기와 같은 차례(받기 · 불러오기 · 판 기록) + 같은 '막대 자리' 줄
    const localIn = el('input', { type: 'file', accept: '.xlsx', hidden: true, onchange: guarded(async e => {
        const f = e.target.files[0]; e.target.value = '';
        if (f) await (await import('./xlsxedit.js')).openLocalXlsxFile(f);
    }) });
    const fileGrp = group('파일', null, row(
        ed.saveAsBtn = toolBtn('saveAs', '다른 폴더에', 'F12', () => saveAsXlsx(ed), { tip: '다른 폴더에 저장 — 폴더와 이름을 골라 새 파일로. 원래 파일은 그대로 둬요' }),
        toolBtn('print', '인쇄', 'Ctrl+P', () => openXlsxPrint(ed), { tip: '용지·방향·크기를 보고 인쇄 — 저장하지 않은 고침도 나와요' }),
        ed.exportBtn = toolBtn('download', '받기', '', () => ed.exportFile(), { tip: '지금 모양 그대로 내 PC 로 받기' }),
        toolBtn('folder', '불러오기', '', () => localIn.click(), { tip: '내 PC 의 다른 엑셀 파일 열기' }), localIn,
        ed.verBtn = Object.assign(toolBtn('history', '판 기록', '', () => openVersions(ed),   // 옛 판은 이 파일에 바로 저장하는 것만 남음 → 다른 파일은 흐리게(까닭 풍선)
            { tip: inPlace(ed) ? VER_TIP : '판 기록은 업무 폴더나 만든 문서에서 연 엑셀 파일에만 남아요' }), { disabled: !inPlace(ed) })),
        placeLine(ed));
    // 묶음: 탭 없이 모두 펼쳐 둠 (선생님 12-11 "카드 형태로 하지 말고 다 풀어놔") — 묶음마다 작은 단추 줄
    const groups = [
        group('편집', null, row(
            toolBtn('cut', '잘라내기', 'Ctrl+X', () => ed.cutRange(), { tip: '선택 범위 잘라내기' }),
            toolBtn('copy', '복사', 'Ctrl+C', () => ed.copyRange(), { tip: '선택 칸 복사' }),
            toolBtn('erase', '지우기', 'Delete', () => ed.clearRange(), { tip: '선택 범위 비우기' }),
            toolBtn('selectAll', '전체', 'Ctrl+A', () => { const sh = ed.sheet(); ed.selectRange(0, 0, sh.rows.length - 1, sh.rows[0].length - 1); }, { tip: '시트 전체 선택' }),
            toolBtn('merge', '병합', '', () => toggleMerge(ed), { tip: '선택한 여러 칸 병합 / 풀기' }),
            toolBtn('replace', '찾아 바꾸기', 'Ctrl+H', () => openFind(ed, true), { tip: '찾기 · 바꾸기 (같은 글자를 한꺼번에)' }))),
        group('정렬·필터', null, row(
            toolBtn('sortAsc', '오름차순', '', () => quickSort(ed, false), { tip: '고른 칸의 열을 기준으로 이어진 자료를 가나다·작은 수부터 (줄째로)' }),
            toolBtn('sortDesc', '내림차순', '', () => quickSort(ed, true), { tip: '고른 칸의 열을 기준으로 큰 수·가나다 거꾸로 (줄째로)' }),
            toolBtn('sort', '정렬…', '', () => openSort(ed), { tip: '기준 열·차례·머리글을 골라 정렬' }),
            toolBtn('filter', '필터', '', () => openFilter(ed), { tip: '고른 칸의 열 값으로 줄 거르기 (보기만, 저장 안 함) / 풀기' }))),
        group('수식', 'Alt+=', row(
            toolBtn('sum', '합계', 'Alt+=', () => autoFunc(ed, 'SUM'), { tip: '선택 범위 아래/오른쪽에 =SUM(...) 넣기' }),
            toolBtn('average', '평균', '', () => autoFunc(ed, 'AVERAGE'), { tip: '선택 범위 아래/오른쪽에 =AVERAGE(...) 넣기' }),
            toolBtn('max', '최댓값', '', () => autoFunc(ed, 'MAX'), { tip: '선택 범위 아래/오른쪽에 =MAX(...) 넣기' }),
            toolBtn('min', '최솟값', '', () => autoFunc(ed, 'MIN'), { tip: '선택 범위 아래/오른쪽에 =MIN(...) 넣기' }))),
        group('줄·열', null, row(
            toolBtn('rowAdd', '줄 넣기', 'Ctrl++', () => insertSel(ed, 'row'), { tip: '고른 줄 위에 고른 줄 수만큼 새 줄 넣기' }),
            toolBtn('rowDel', '줄 지우기', 'Ctrl+-', () => deleteSel(ed, 'row'), { tip: '고른 줄 지우기 — 수식·병합·인쇄 영역도 엑셀처럼 따라감' }),
            toolBtn('colAdd', '열 넣기', '', () => insertSel(ed, 'col'), { tip: '고른 열 왼쪽에 고른 열 수만큼 새 열 넣기' }),
            toolBtn('colDel', '열 지우기', '', () => deleteSel(ed, 'col'), { tip: '고른 열 지우기' }),
            toolBtn('rowHeight', '줄 높이', '', () => sizeDialog(ed, 'row'), { tip: '고른 줄의 높이 정하기 (줄 번호 아래 끝을 끌어도 돼요)' }),
            toolBtn('colWidth', '열 너비', '', () => sizeDialog(ed, 'col'), { tip: '고른 열의 너비 정하기 (열 머리 오른쪽 끝을 끌어도 돼요)' }),
            toolBtn('hideRow', '줄 숨김', 'Ctrl+9', () => hideSel(ed, 'row', true), { tip: '고른 줄 숨기기 (취소는 Ctrl+Shift+9)' }),
            toolBtn('hideCol', '열 숨김', 'Ctrl+0', () => hideSel(ed, 'col', true), { tip: '고른 열 숨기기 (취소는 Ctrl+Shift+0)' }),
            toolBtn('unhide', '숨김 취소', '', () => unhideSel(ed), { tip: '고른 범위 안 숨긴 줄·열 다시 보이기 (가는 띠를 두 번 눌러도 돼요)' }),
            toolBtn('freeze', '틀 고정', '', () => toggleFreeze(ed), { tip: '고른 칸의 위 줄·왼쪽 열을 고정 / 풀기 (A1 이면 첫 줄만)' }))),
    ];
    return panel('.xlsx-panel', () => setFold(ed.wrap, false), head, fileGrp, quick, ...groups, keysList('⌨ 엑셀 단축키', XLSX_KEYS));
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

// 오른쪽 클릭 메뉴에서 고른 뒤에도 바로 칠 수 있게 표로
const thenGrid = (ed, items) => items.map(it => (it?.onclick ? { ...it, onclick: () => { toGrid(ed); return it.onclick(); } } : it));

export function showCellMenu(ed, e, r, c) {
    e.preventDefault();
    const b = ed.bounds();
    if (r < b.r1 || r > b.r2 || c < b.c1 || c > b.c2) ed.select(r, c);
    const items = [
        // D1: 한글 편집기 빠른 메뉴와 같은 모양 — 단축키는 오른쪽 칸(keys), 그림 문자 없음
        { label: '복사', keys: 'Ctrl+C', onclick: () => ed.copyRange() },
        { label: '잘라내기', keys: 'Ctrl+X', onclick: () => ed.cutRange() },
        { label: '내용 지우기', keys: 'Delete', onclick: () => ed.clearRange() },
        { label: '선택 범위 합계 넣기', keys: 'Alt+=', onclick: () => autoFunc(ed, 'SUM') },
        { label: '댓글로 고치기…', onclick: () => CMT.here(ed) },
        '-',
        { label: '셀 서식…', keys: 'Ctrl+1', onclick: () => openFormatDialog(ed) },
        { label: '칸 병합 / 풀기', onclick: () => toggleMerge(ed) },
        { label: '오름차순 정렬', onclick: () => quickSort(ed, false) },
        { label: '내림차순 정렬', onclick: () => quickSort(ed, true) },
        { label: ed.sheet().filter ? '필터 풀기' : '이 열 값으로 필터', on: !!ed.sheet().filter, onclick: () => openFilter(ed) },
        { label: (ed.sheet().freeze || [0, 0]).some(Boolean) ? '틀 고정 풀기' : '여기서 틀 고정', on: (ed.sheet().freeze || [0, 0]).some(Boolean), onclick: () => toggleFreeze(ed) },
    ];
    items.push('-', ...structMenuItems(ed));
    showMenu(e.clientX, e.clientY, thenGrid(ed, items));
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
    showMenu(e.clientX, e.clientY, thenGrid(ed, [...structMenuItems(ed, axis), '-', ...headMenuItems(ed, axis)]));
}

// 12-10 점검 부장 어-7·정할 것 라: 업무 폴더 엑셀은 그 파일에 바로 저장('양식'·'서식' 폴더만 _고침 사본), 옛 판은 판 기록에서 되돌리기
// 12-25: 앱이 만든 문서('만든 문서')도 그 파일에 바로 저장
const VER_TIP = '저장하기 전 옛 판 보기·되돌리기';
export function inPlace(ed) {
    return ed.source === 'output' || ed.source === 'folder' && !String(ed.src.path || '').split('/').slice(0, -1).some(d => d === '양식' || d === '서식');
}

// 저장해서 '만든 문서' 것이 된 뒤 (내 PC 파일·새 엑셀)
export function syncOutput(ed, name) {
    ed.verBtn.disabled = false;
    ed.verBtn.title = ed.verBtn.dataset.tip = VER_TIP;
    if (ed.source !== 'output') return;   // 새 엑셀은 이름 칸을 계속 고칠 수 있게 그대로
    ed.titleInp.readOnly = true;
    ed.titleInp.value = name.replace(/\.xlsx$/i, '');
    ed.titleInp.title = '저장하면 이 파일에 바로 저장돼요 (옛 판은 [판 기록])';
    ed.whereEl.textContent = '만든 문서 · 이 파일에 바로 저장';
}

// '다른 폴더에 저장' 한 뒤 막대 머리·판 기록을 새 파일 것으로
export function syncHead(ed, path) {
    const dir = path.split('/').slice(0, -1);
    const form = dir.some(d => d === '양식' || d === '서식');
    ed.titleInp.value = path.split('/').pop().replace(/\.xlsx$/i, '');
    ed.titleInp.readOnly = true;   // 이름은 이제 그 파일 이름 (바꾸려면 다시 [다른 폴더에])
    ed.titleInp.title = '저장하면 이 파일에 바로 저장돼요';
    ed.whereEl.textContent = `업무 폴더${dir.length ? ` › ${dir.join(' › ')}` : ''} · 이 파일에 바로 저장`;
    ed.verBtn.disabled = form;
    if (!form) ed.verBtn.title = ed.verBtn.dataset.tip = VER_TIP;
}

async function openVersions(ed) {
    const at = ed.source === 'output' ? { output: ed.src.output } : ed.source === 'blank' && ed.targetOutput ? { output: ed.targetOutput } : { path: ed.src.path };
    const { versions } = await api.get(`/api/xlsxedit/versions?${new URLSearchParams(at)}`);
    const restore = async (v, m) => {
        if (ed.dirty && !(await askConfirm({ title: '저장 안 한 고침이 있어요', message: '되돌리면 지금 화면에서 저장하지 않은 고침은 사라져요.', ok: '되돌리기', cancel: '그만두기' }))) return;
        await api.post('/api/xlsxedit/restore', { ...at, id: v.id });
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
