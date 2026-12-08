// 🔎 찾기 결과 '업무 폴더 파일' 한 줄 (선생님 2026-12-08 학교 PC "이것도 정작 보여야 할 파일 이름이 안보여").
// - 파일 이름이 한 줄을 거의 다 씀. 길면 끝이 아니라 가운데를 줄여 뒤쪽(날짜·판·확장자)을 살림: '2025학년도 1학기 … 협의록(4/28).hwpx'
// - 폴더는 이름 줄에서 빼고 아래 회색 줄 앞에 작게(누르면 윈도우 탐색기에서 그 폴더).
// - 줄을 누르면 열기. [열기]·[✉ 쪽지로]·[📎 AI]·[경로 복사]는 마우스를 올리면 이름 위에 겹쳐 뜨고, 오른쪽 클릭 메뉴에도 같은 것.
//   (📂 업무 폴더 창 줄과 같은 방식, 가상 교사 점검 어-1)
import { el, guarded, toast } from '../ui.js';
import { showMenu } from '../ctxmenu.js';
import { openFolderOnce } from './files-preview.js';
import { attachDeskFile } from '../aidock.js';
import { sendToPopup } from '../sendto.js';

const TAIL = 12;   // 가운데를 줄일 때 늘 보이게 둘 뒤쪽 글자 수 (예: '(10.12).xlsx', '결과보고서.hwpx')

// 이름을 앞·뒤 두 칸으로: 앞 칸만 '…'로 줄고 뒤 칸은 그대로
export function middleName(name, words, hl) {
    if (name.length <= TAIL + 6) return el('span.ttl.sr-name', el('span.sr-name-head', hl(name, words)));
    return el('span.ttl.sr-name', { title: name },
        el('span.sr-name-head', hl(name.slice(0, -TAIL), words)),
        el('span.sr-name-tail', hl(name.slice(-TAIL), words)));
}

export function fileRow(f, { name, dir, words, hl, open }) {
    const sum = (f.summary || f.snippet || '').trim();
    const isHwp = /\.hwpx?$/i.test(f.path);
    const copyPath = guarded(async () => { await navigator.clipboard.writeText(f.path); toast('파일 경로를 복사했습니다'); });
    const toMemo = anchor => sendToPopup(anchor, [{ path: f.path, name }]);
    const toAi = () => attachDeskFile({ path: f.path, name });
    const openDir = guarded(() => openFolderOnce(dir));
    const stop = fn => e => { e.stopPropagation(); fn(e); };
    return el('li.sr-row.sr-file-row', {
        title: f.path,
        onclick: open,
        oncontextmenu: e => {
            e.preventDefault();
            const at = e.currentTarget;
            showMenu(e.clientX, e.clientY, [
                { label: isHwp ? '편집기로 열기' : '열기', onclick: open },
                { label: '✉ 쪽지로 보내기', onclick: () => toMemo(at) },
                { label: '📎 AI 채팅에 첨부', onclick: toAi },
                '-',
                { label: '경로 복사', onclick: copyPath },
                dir && { label: '📁 폴더 열기 (윈도우 탐색기)', onclick: openDir },
            ].filter(Boolean));
        },
    },
        el('div.sr-row-top',
            middleName(name, words, hl),
            el('div.sr-row-acts',
                el('button.btn.small.primary', { type: 'button', onclick: stop(open) }, isHwp ? '편집기' : '열기'),
                el('button.btn.small', { type: 'button', title: '이 파일을 붙여 💬 메신저 새 쪽지 쓰기', onclick: stop(e => toMemo(e.currentTarget)) }, '✉ 쪽지로'),
                el('button.btn.small', { type: 'button', title: '오른쪽 AI 채팅창에 첨부', onclick: stop(toAi) }, '📎 AI'),
                el('button.btn.small', { type: 'button', title: '파일 경로를 클립보드에 복사', onclick: stop(copyPath) }, '경로 복사'))),
        (dir || sum) && el('div.sr-row-sum',
            dir && el('button.sr-dir', { type: 'button', title: `클릭하면 윈도우 탐색기에서 '${dir}' 폴더 열기`, onclick: stop(openDir) },
                `📁 ${dir.replace(/\//g, ' › ')}`),
            sum && hl(sum, words)));
}
