// 📊 엑셀 편집기 왼쪽 막대(한글 편집기와 같은 .hwp-panel·.hwp-file·.hwp-tabs·.hwp-tool 구조)·서식·수식·오른쪽 클릭 메뉴
import { el, guarded, toast, modal, askConfirm } from '../ui.js';
import { api } from '../api.js';
import { showMenu } from '../ctxmenu.js';
import { colLetter, isNumericText } from './xlsxcalc.js';

const FILL_SWATCHES = [
    ['', '색 없음'], ['#FFF2CC', '연노랑'], ['#DCE6F7', '연파랑'],
    ['#E2F0D9', '연초록'], ['#FCE4D6', '연주황'], ['#F2F2F2', '연회색'],
];

const toolBtn = (ico, label, title, fn, cls = '') => el(`button.hwp-tool${cls}`, { type: 'button', title, onclick: fn },
    el('span.hwp-ico.txt', ico), el('small', label));

function makeTabs(defs, defaultKey) {
    const strip = el('div.hwp-tabs', { role: 'tablist', 'aria-label': '엑셀 메뉴' });
    const box = el('div.hwp-tabbox', strip);
    const btns = new Map(), bodies = new Map();
    const show = k => {
        for (const [kk, b] of btns) { b.classList.toggle('on', kk === k); b.setAttribute('aria-selected', String(kk === k)); }
        for (const [kk, body] of bodies) body.hidden = kk !== k;
    };
    for (const [k, label, body] of defs) {
        const b = el('button.hwp-tab', { type: 'button', role: 'tab', onclick: () => show(k) }, label);
        body.classList.add('hwp-tabbody');
        body.setAttribute('role', 'tabpanel');
        btns.set(k, b); bodies.set(k, body);
        strip.append(b); box.append(body);
    }
    show(defaultKey);
    return box;
}

function makeSwatches(ed) {
    return el('div.hwp-swatch', ...FILL_SWATCHES.map(([hex, label]) => el(
        `button${hex ? '' : '.xlsx-sw-none'}`,
        { type: 'button', title: label, style: hex ? `--c:${hex}` : '', onclick: () => setFill(ed, hex) },
        hex ? '' : '×',
    )));
}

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

    ed.saveBtn = toolBtn('💾', '저장', '저장 (Ctrl+S)', guarded(() => ed.save()), '.main');
    ed.undoBtn = toolBtn('↶', '되돌리기', '되돌리기 (Ctrl+Z)', () => ed.undo());
    ed.undoBtn.disabled = true;
    ed.redoBtn = toolBtn('↷', '다시', '다시 하기 (Ctrl+Y)', () => ed.redo());
    ed.redoBtn.disabled = true;
    const copyBtn = toolBtn('📋', '복사', '선택 칸 복사 (Ctrl+C)', () => ed.copyRange());
    ed.exportBtn = toolBtn('⬇', '받기', '내 PC 로 내려받기', guarded(() => ed.exportFile()));
    const versBtn = inPlace(ed) ? toolBtn('🕘', '판 기록', '저장하기 전 옛 판 보기·되돌리기', guarded(() => openVersions(ed))) : null;
    const quickTools = el('div.hwp-tools', { style: `grid-template-columns: repeat(${versBtn ? 6 : 5}, minmax(0, 1fr)); padding: 6px 0; border-bottom: 1px solid var(--line);` },
        ed.saveBtn, ed.undoBtn, ed.redoBtn, copyBtn, ed.exportBtn, versBtn);

    // 늘 보이는 빠른 서식 줄 (새 엑셀)
    let quickFmt = null;
    if (!ed.existing) {
        ed.boldBtn = el('button.hwp-mini', { type: 'button', title: '굵게 (Ctrl+B)', onclick: () => toggleBold(ed) }, el('b', 'B'));
        ed.alLeftBtn = el('button', { type: 'button', title: '왼쪽 맞춤', onclick: () => setAlign(ed, 'left') }, '좌');
        ed.alCenterBtn = el('button', { type: 'button', title: '가운데 맞춤', onclick: () => setAlign(ed, 'center') }, '중');
        ed.alRightBtn = el('button', { type: 'button', title: '오른쪽 맞춤', onclick: () => setAlign(ed, 'right') }, '우');
        quickFmt = el('div.xlsx-qfmt',
            el('div.xlsx-qfmt-row', ed.boldBtn, el('div.hwp-seg', ed.alLeftBtn, ed.alCenterBtn, ed.alRightBtn)),
            makeSwatches(ed));
    }

    // 탭 ① 편집
    const findInp = el('input.hwp-find', {
        type: 'search', placeholder: '칸 글자 찾기 (Enter)',
        onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); findNextCell(ed, findInp.value); } },
    });
    const editTab = el('div',
        el('div.hwp-grp', el('h4', '선택 칸', el('kbd', 'Ctrl+C/X')),
            el('div.hwp-tools',
                toolBtn('📋', '복사', '선택 범위 복사 (Ctrl+C)', () => ed.copyRange()),
                toolBtn('✂', '잘라내기', '선택 범위 잘라내기 (Ctrl+X)', () => { ed.copyRange(); ed.clearRange(); }),
                toolBtn('⌫', '지우기', '선택 범위 비우기 (Delete)', () => ed.clearRange()),
                toolBtn('▣', '전체', '시트 전체 선택 (Ctrl+A)', () => { const sh = ed.sheet(); ed.selectRange(0, 0, sh.rows.length - 1, sh.rows[0].length - 1); }))),
        el('div.hwp-grp', el('h4', '칸 찾기'), findInp));

    // 탭 ② 서식
    const fmtTab = ed.existing
        ? el('div', el('p.hwp-note', '원본 서식 그대로 · 칸 내용만 고쳐요. 글꼴·테두리·배경색·병합은 저장할 때 그대로 지켜집니다.'))
        : el('div',
            el('div.hwp-grp', el('h4', '글자·칸', el('kbd', 'Ctrl+B')),
                el('div.hwp-tools',
                    toolBtn('B', '굵게', '굵게 (Ctrl+B)', () => toggleBold(ed)),
                    toolBtn('⊞', '병합', '선택한 여러 칸 병합 / 풀기', () => toggleMerge(ed)))),
            el('div.hwp-grp', el('h4', '칸 배경색'), makeSwatches(ed)));

    // 탭 ③ 표
    const tableTab = ed.existing
        ? el('div', el('p.hwp-note', '기존 엑셀 파일은 수식·병합이 어긋나지 않게 줄·열·시트 편집을 잠가 두었어요.'))
        : el('div',
            el('div.hwp-grp', el('h4', '줄·열·시트'),
                el('div.hwp-tools',
                    toolBtn('+줄', '줄 넣기', '아래에 줄 넣기', () => ed.addRow()),
                    toolBtn('-줄', '줄 지우기', '선택한 줄 지우기', () => ed.delRow()),
                    toolBtn('+열', '열 넣기', '오른쪽에 열 넣기', () => ed.addCol()),
                    toolBtn('-열', '열 지우기', '선택한 열 지우기', () => ed.delCol()))));

    // 탭 ④ 수식 (기존·새 엑셀 모두 동작)
    const fnTab = el('div',
        el('div.hwp-grp', el('h4', '선택 범위 자동 수식'),
            el('div.hwp-tools',
                toolBtn('Σ', '합계', '선택 범위 아래/오른쪽에 =SUM(...) 넣기', () => autoFunc(ed, 'SUM')),
                toolBtn('x̄', '평균', '선택 범위 아래/오른쪽에 =AVERAGE(...) 넣기', () => autoFunc(ed, 'AVERAGE')),
                toolBtn('↑', '최댓값', '선택 범위 아래/오른쪽에 =MAX(...) 넣기', () => autoFunc(ed, 'MAX')),
                toolBtn('↓', '최솟값', '선택 범위 아래/오른쪽에 =MIN(...) 넣기', () => autoFunc(ed, 'MIN')))));

    const tabs = makeTabs([['format', '서식', fmtTab], ['edit', '편집', editTab], ['table', '표', tableTab], ['func', '수식', fnTab]],
        ed.existing ? 'func' : 'format');

    const keys = el('details.hwp-keys',
        el('summary', '엑셀 단축키'),
        el('dl',
            el('dt', el('kbd', 'Shift+화살표')), el('dd', '여러 칸 선택'),
            el('dt', el('kbd', 'Ctrl+C / V')), el('dd', '복사 · 붙여넣기'),
            el('dt', el('kbd', 'Ctrl+Z / Y')), el('dd', '되돌리기 · 다시 하기'),
            el('dt', el('kbd', 'F2')), el('dd', '칸 고치기 (Enter 는 아래 칸으로)'),
            el('dt', el('kbd', 'Ctrl+화살표')), el('dd', '자료 끝으로 (Shift 같이 누르면 선택)'),
            el('dt', el('kbd', 'Ctrl+D / R')), el('dd', '아래 · 오른쪽으로 채우기'),
            el('dt', el('kbd', 'Ctrl+Enter')), el('dd', '선택 칸 모두에 같은 값'),
            el('dt', el('kbd', 'Ctrl+; / Ctrl+Shift+;')), el('dd', '오늘 날짜 · 지금 시각'),
            el('dt', el('kbd', 'Alt+=')), el('dd', '자동 합계'),
            el('dt', el('kbd', '오른쪽 아래 네모')), el('dd', '끌어서 채우기 (1·2·3, 1반·2반, 날짜, 요일)'),
            el('dt', el('kbd', 'Delete')), el('dd', '선택 칸 지우기')));

    return el('aside.hwp-panel.xlsx-panel', fileHead, quickTools, quickFmt, tabs, keys);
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
            ed.cellMap.get(`${r},${c}`)?.scrollIntoView({ block: 'center', inline: 'center' });
            return;
        }
    }
    toast(`'${query}' 를 찾지 못했습니다`);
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
        { label: '복사 (Ctrl+C)', onclick: () => ed.copyRange() },
        { label: '잘라내기 (Ctrl+X)', onclick: () => { ed.copyRange(); ed.clearRange(); } },
        { label: '내용 지우기 (Delete)', onclick: () => ed.clearRange() },
        { label: 'Σ 선택 범위 합계 넣기', onclick: () => autoFunc(ed, 'SUM') },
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
    const m = modal({ title: '🕘 판 기록', body: el('div.xlsx-vers',
        el('p.small.muted', versions.length ? '저장하기 바로 전 내용이에요 (새것 먼저). 되돌려도 지금 내용은 판 기록에 남아요.'
            : '아직 남은 옛 판이 없어요. 이 편집기로 저장하면 그 전 내용이 여기에 생겨요.'), ...rows) });
}
