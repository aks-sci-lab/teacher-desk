// 📄 파일 줄 한 부품 (업무 흐름 검토 2026-12-09 공통 규칙 7·낱말표, 선생님 "업무 흐름도를 반영해 편의성을 높이는 방향으로"):
// Ctrl+K 찾기 · AI 채팅 '찾은 파일' · 쪽지 창 '자료' 칸이 같은 단추 이름·같은 오른쪽 클릭 메뉴를 씀.
// - 낱말: [열기] [쪽지로] [AI 채팅에] (앞 그림은 선 아이콘 send·clip) [폴더에서 보기] [경로 복사]  (옛 이름 '폴더 열기'·'탐색기'·'📎 AI' 는 안 씀)
// - [열기] = 앱 안 떠 있는 문서 창(한글·엑셀은 편집기). 원래 프로그램은 오른쪽 클릭 메뉴에.
// - [폴더에서 보기] = 윈도우 탐색기에서 그 파일을 골라 보여 줌
// - 폴더 칩(📁 a › b) = 앱 안 📂 업무 폴더 창을 그 폴더로 (창이 조각나지 않게 앱 안에서)
import { api } from './api.js';
import { el, guarded, toast } from './ui.js';
import { icon } from './icons.js';
import { showMenu } from './ctxmenu.js';
import { sendToPopup } from './sendto.js';

export const FILE_WORDS = { open: '열기', memo: '쪽지로', ai: 'AI 채팅에', inFolder: '폴더에서 보기', copy: '경로 복사' };

const baseName = p => String(p || '').split(/[\\/]/).pop();

// f: { path, name?, ext? } · o.open: 열기를 바꿀 때 · o.canOpen: 윈도우에서 탐색기·원래 프로그램을 쓸 수 있는지(모르면 true)
export function fileActs(f, o = {}) {
    const name = o.name || f.name || baseName(f.path);
    const file = { path: f.path, name, ext: f.ext };
    const canOpen = o.canOpen !== false;
    const open = o.open || guarded(async () => (await import('./views/fileview.js')).openDocument(file));
    const original = guarded(async () => (await import('./views/fileview.js')).openOriginal(f.path));
    const inFolder = guarded(async () => {
        await api.post('/api/filetags/open', { path: f.path, select: true });
        toast('윈도우 탐색기에서 이 파일을 골라 두었어요');
    });
    const toAi = async () => (await import('./aidock.js')).attachDeskFile(file);
    const toMemo = anchor => sendToPopup(anchor, [file]);
    const copyPath = guarded(async () => { await navigator.clipboard.writeText(f.path); toast('파일 경로를 복사했습니다'); });
    const menu = e => {
        e.preventDefault();
        e.stopPropagation();
        const at = e.currentTarget;
        showMenu(e.clientX, e.clientY, [
            { label: FILE_WORDS.open, onclick: open },
            canOpen && { label: '원래 프로그램으로 열기', onclick: original },
            '-',
            { label: FILE_WORDS.memo, onclick: () => toMemo(at) },
            o.noAi ? null : { label: FILE_WORDS.ai, onclick: toAi },
            ...(o.more || []),
            '-',
            canOpen && { label: FILE_WORDS.inFolder, onclick: inFolder },
            { label: FILE_WORDS.copy, onclick: copyPath },
        ].filter(Boolean));
    };
    return { file, name, canOpen, open, original, inFolder, toAi, toMemo, copyPath, menu };
}

// 단추 묶음 (줄을 누르는 것과 겹치지 않게 누른 일만 함)
export function fileButtons(a, { noAi = false, noOpen = false, inFolder = true } = {}) {
    const stop = fn => e => { e.stopPropagation(); fn(e); };
    return [
        noOpen ? null : el('button.btn.small.primary', { type: 'button', title: '앱 안 떠 있는 창으로 열기 (한글·엑셀은 편집기)', onclick: stop(a.open) }, FILE_WORDS.open),
        el('button.btn.small', { type: 'button', title: '이 파일을 붙여 💬 메신저 새 쪽지 쓰기', onclick: stop(e => a.toMemo(e.currentTarget)) }, icon('send'), FILE_WORDS.memo),
        noAi ? null : el('button.btn.small', { type: 'button', title: '오른쪽 AI 채팅창에 이 파일을 붙여 물어보기', onclick: stop(a.toAi) }, icon('clip'), FILE_WORDS.ai),
        a.canOpen && inFolder ? el('button.btn.small', { type: 'button', title: '윈도우 탐색기에서 이 파일을 골라 보여 줌', onclick: stop(a.inFolder) }, FILE_WORDS.inFolder) : null,
        el('button.btn.small', { type: 'button', title: '파일 경로를 클립보드에 복사', onclick: stop(a.copyPath) }, FILE_WORDS.copy),
    ].filter(Boolean);
}

// 📁 폴더 칩: 누르면 앱 안 📂 업무 폴더 창이 그 폴더로
export function openFolderAt(dir) {
    return import('./views/files.js').then(m => m.openFolderWin({ folder: dir || '' }));
}
// wrap: 찾기 창처럼 누르면 먼저 닫아야 할 때 (fn => () => { 닫기; fn(); })
export function folderChip(dir, cls = 'sr-dir', wrap = fn => fn) {
    if (!dir) return null;
    const go = wrap(() => openFolderAt(dir));
    return el(`button.${cls}`, {
        type: 'button', title: `누르면 📂 업무 폴더 창에서 '${dir}' 폴더를 엽니다`,
        ondblclick: e => e.stopPropagation(),
        onclick: e => { e.stopPropagation(); go(e); },
    }, `📁 ${dir.replace(/\//g, ' › ')}`);
}

const TAIL = 12;   // 가운데를 줄일 때 늘 보이게 둘 뒤쪽 글자 수 (예: '(10.12).xlsx', '결과보고서.hwpx')

// 이름을 앞·뒤 두 칸으로: 앞 칸만 '…'로 줄고 뒤 칸은 그대로 (선생님 2026-12-08 "정작 보여야 할 파일 이름이 안보여")
export function middleName(name, words, hl) {
    if (name.length <= TAIL + 6) return el('span.ttl.sr-name', el('span.sr-name-head', hl(name, words)));
    return el('span.ttl.sr-name', { title: name },
        el('span.sr-name-head', hl(name.slice(0, -TAIL), words)),
        el('span.sr-name-tail', hl(name.slice(-TAIL), words)));
}

// 🔎 찾기 결과 한 줄: 이름이 한 줄을 거의 다 쓰고, 단추는 마우스를 올리면 이름 위에 겹쳐 뜸(📂 업무 폴더 창 줄과 같은 방식).
// 이름을 덜 가리게 [폴더에서 보기]는 오른쪽 클릭 메뉴에만 (폴더 칩은 아래 줄 앞)
export function fileRow(f, { name, dir, words, hl, open, nav }) {
    const a = fileActs(f, { name, open });
    const sum = (f.summary || f.snippet || '').trim();
    return el('li.sr-row.sr-file-row', { title: f.path, onclick: a.open, oncontextmenu: a.menu },
        el('div.sr-row-top', middleName(name, words, hl), el('div.sr-row-acts', fileButtons(a, { inFolder: false }))),
        (dir || sum) && el('div.sr-row-sum', folderChip(dir, 'sr-dir', nav), sum && el('span', hl(sum, words))));
}
