// 상태 표시줄(위쪽 오른쪽 작은 글자들)과 하단 패널 '기록' (0.6.136 shell.js 가 600줄을 넘어 따로 뺌, 동작은 그대로)
import { api } from './api.js';
import { el, whenLabel } from './ui.js';

const $ = id => document.getElementById(id);

// ---------------------------------------------------------------- 하단 패널 (기록)
let lastLog = 0;
export async function pollLogs() {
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
    } catch (e) { /* 상태 표시줄에서 연결 끊김을 보여 줌 */ }
}

// ---------------------------------------------------------------- 상태 표시줄
const status = {};
export function statusItem(id, opts = {}) {
    const node = el(opts.onclick ? 'button.sb' : 'span.sb', { title: opts.title || '', onclick: opts.onclick });
    node.dataset.id = id;
    if (opts.dev) node.classList.add('dev-only');   // 0.6.42 개발자 모드에서만 보임 (선생님 "개발자용 기능은 나만 보이게")
    $('statusbar').append(node);
    status[id] = node;
    return node;
}
export function setStatus(id, text, title) {
    const n = status[id];
    if (!n) return;
    n.textContent = text;
    if (title != null) n.title = title;
}
