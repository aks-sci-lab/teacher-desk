// 상태 표시줄(12-08 디자인 D1: 화면 맨 아래 파란 한 줄, 왼쪽 상태·오른쪽 AI·버전)과 하단 패널 '기록' (0.6.136 shell.js 가 600줄을 넘어 따로 뺌, 동작은 그대로)
import { api } from './api.js';
import { el, whenLabel } from './ui.js';

const $ = id => document.getElementById(id);

// ---------------------------------------------------------------- 하단 패널 (기록)
let lastLog = 0, logBusy = false;
export async function pollLogs() {
    if (logBusy) return;   // 겹쳐 부르면 같은 줄이 두 번 붙음
    logBusy = true;
    try {
        const rows = await api.get(`/api/logs?after=${lastLog}`);
        const box = $('log');
        const stick = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
        for (const r of rows) {
            lastLog = Math.max(lastLog, r.id);
            box.append(el('div', { className: `l ${r.level}` }, el('time', whenLabel(r.at)), r.message));
        }
        while (box.children.length > 300) box.firstChild.remove();
        if (stick) box.scrollTop = box.scrollHeight;
    } catch (e) { /* 상태 표시줄에서 연결 끊김을 보여 줌 */ } finally { logBusy = false; }
}

// ---------------------------------------------------------------- 상태 표시줄
const status = {};
let rightBox = null;   // 오른쪽 끝 묶음 (AI 이름·버전)
export function statusItem(id, opts = {}) {
    const node = el(opts.onclick ? 'button.sb' : 'span.sb', { title: opts.title || '', onclick: opts.onclick });
    if (opts.onclick) node.type = 'button';
    node.dataset.id = id;
    if (opts.dev) node.classList.add('dev-only');   // 0.6.42 개발자 모드에서만 보임 (선생님 "개발자용 기능은 나만 보이게")
    if (opts.right) {
        if (!rightBox) { rightBox = el('span.sb-right'); $('statusbar').append(rightBox); }
        rightBox.append(node);
    } else if (rightBox) rightBox.before(node);
    else $('statusbar').append(node);
    status[id] = node;
    return node;
}
export function setStatus(id, text, title) {
    const n = status[id];
    if (!n) return;
    if (n.textContent !== text) n.textContent = text;   // 15초마다 같은 글이면 건드리지 않음 (다시 그리기·깜빡임 없게)
    if (title != null && n.title !== title) n.title = title;
}
