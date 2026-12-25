// 📂 업무 폴더 창: 앱이 내용을 읽지 않는 파일의 줄 (2026-12-25 점검 54, 12개 있는 폴더가 '파일 8개' 로 보이던 것)
// .xls·.csv·그림·.zip·.pptx·.doc 은 이름만 보이고 누르면 원래 프로그램으로. 실행되는 파일(exe·bat·바로 가기 등)은
// 눌러도 열지 않고 [폴더에서 보기]만 (여는 종류는 서버 desk/otherfiles.py OPEN_EXTS 가 정함).
import { api } from '../api.js';
import { el, guarded, toast } from '../ui.js';
import { fileIcon } from '../fileicon.js';
import { showMenu } from '../ctxmenu.js';
import { dateText, sizeText } from './files-util.js';

let last = { path: '', at: 0 };   // 두 번 눌러도 한 번만 열기

export function otherFileRow(f, { tile = false, canOpen = () => false, folder = '', hideTip = () => {}, copyText } = {}) {
    const send = select => guarded(async () => {
        if (!canOpen()) { toast('원래 프로그램으로 열기는 학교 PC(윈도우)에서만 돼요.'); return; }
        await api.post('/api/filetags/open', { path: f.path, other: true, select });
        toast(select ? '윈도우 탐색기에서 그 자리를 열었어요.' : '원래 프로그램으로 열었어요. 작업 표시줄의 새 창을 확인하세요.');
    });
    const reveal = send(true), openIt = send(false);
    const press = () => {
        hideTip();
        if (last.path === f.path && Date.now() - last.at < 1500) return;
        last = { path: f.path, at: Date.now() };
        if (f.openable) { openIt(); return; }
        toast(`프로그램이거나 앱이 모르는 종류라 여기서는 열지 않아요: ${f.name}`, 'info', 5000, { action: { label: '폴더에서 보기', onClick: reveal } });
    };
    const menu = e => {
        e.preventDefault();
        hideTip();
        const win = canOpen(), title = win ? '' : '윈도우에서만 됩니다';
        showMenu(e.clientX, e.clientY, [
            ...(f.openable ? [{ label: '원래 프로그램으로 열기', disabled: !win, title, onclick: openIt }] : []),
            { label: '폴더에서 보기', disabled: !win, title, onclick: reveal },
            '-',
            { label: '파일 이름 복사', onclick: () => copyText(f.name, '파일 이름') },
            { label: '경로 복사', onclick: () => copyText(f.path, '경로') },
        ]);
    };
    const on = { onclick: press, oncontextmenu: menu, tabIndex: 0, onkeydown: e => { if (e.key === 'Enter') press(); } };
    const where = f.dir && f.dir !== folder ? (folder && f.dir.startsWith(folder + '/') ? f.dir.slice(folder.length + 1) : f.dir).replace(/\//g, ' › ') : '';
    const say = f.openable ? '누르면 원래 프로그램으로 열려요' : '여기서는 열지 않아요 (폴더에서 보기만)';
    const tip = `${f.name}${where ? `\n📁 ${where}` : ''}\n${say}`;
    if (tile) return el('div.fx-tile', { ...on, title: tip }, fileIcon(f.ext || f.name, 'xl'), el('span.fx-tile-name', f.name));
    return el('div.fl2-row', { ...on, title: tip },
        el('div.fl2-top', fileIcon(f.ext || f.name), el('span.fl-text', f.name),
            where && !folder ? el('span.fl-dir', `📁 ${where}`) : null,
            el('span.fl2-date', { title: [dateText(f.mtime), sizeText(f.size)].filter(Boolean).join(' · ') }, dateText(f.mtime))),
        el('div.fl2-sum.muted', say));
}
