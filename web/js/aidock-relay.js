// 오른쪽 AI 채팅창 — 넘겨주기 (0.6.156, Claude 프로젝트처럼 3단계, 서버 desk/chatrelay.py)
// - 말풍선 ⠿ 를 끌면 위쪽 메뉴 단추·왼쪽 💬 메신저 띠가 놓을 곳으로 보이고, 놓으면 그 메뉴 대화로 '📨 ○○ 대화에서 보냄'.
//   (🧠 단추에 놓으면 기억 — aidock-memo.js). 끄는 말풍선이 답이면 그 앞 질문까지, 질문이면 그 뒤 답까지 같이 보냄.
// - 받은 메뉴 대화 위에 '📥 다른 메뉴에서 온 것' 줄(누르면 전체 글, ✕ 로 지움). 다음 질문부터 서버가 같이 보냄.
// - 답 아래: 다른 메뉴 이야기가 나와 그 메뉴에도 알렸으면 '🔔 ○○ 대화에도 알렸어요',
//   전체 대화에서 한 메뉴 이야기면 [↗ ○○ 대화에서 이어 가기] (그 질문·답을 들고 그 메뉴로).
import { api } from './api.js';
import { el, clear } from './ui.js';
import { plainOf } from './aidock-md.js';

const ICON = { drag: '📨', continue: '↗', auto: '🔔' };
const NO_TARGET = new Set(['settings', 'ai', 'search']);

const msgOf = (node, dir) => {
    let n = node?.[dir];
    while (n && !n.classList?.contains('dock-msg')) n = n[dir];
    return n;
};
const textOf = n => plainOf(n?.querySelector(':scope > .dock-text')) || '';

export function createRelay({ current, labelOf, go, onStatus, show }) {
    let dragging = null;     // 끄는 중인 말풍선 { q, a, from }
    let marked = null;
    let items = [];
    let shownMenu = null;
    const box = el('div.dock-relay', { hidden: true });

    // ---- 끌기: 말풍선 ⠿ (aidock-memo.js grip) 를 잡으면 짝 질문·답을 기억
    document.addEventListener('dragstart', e => {
        const node = e.target.closest?.('.dock-grip')?.closest('.dock-msg');
        if (!node) return;
        if (node.classList.contains('ai')) {
            const me = msgOf(node, 'previousElementSibling');
            dragging = { q: me?.classList.contains('me') ? textOf(me) : '', a: textOf(node) };
        } else {
            const ai = msgOf(node, 'nextElementSibling');
            dragging = { q: textOf(node), a: ai?.classList.contains('ai') ? textOf(ai) : '' };
        }
        dragging.from = current().menu || '';
    }, true);
    document.addEventListener('dragend', () => { dragging = null; mark(null); }, true);

    const targetOf = t => {
        const b = t?.closest?.('button.act[data-view], #mdock-rail');
        if (!b) return null;
        const menu = b.id === 'mdock-rail' ? 'messenger' : b.dataset.view;
        return menu && !NO_TARGET.has(menu) ? { node: b, menu } : null;
    };
    function mark(node) {
        if (marked === node) return;
        marked?.classList.remove('relay-on');
        marked = node || null;
        marked?.classList.add('relay-on');
    }
    document.addEventListener('dragover', e => {
        if (!dragging) return;
        const t = targetOf(e.target);
        mark(t?.node);
        if (!t) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
    }, true);
    // 메뉴 단추의 '순서 바꾸기' 놓기와 섞이지 않게 먼저 받아 멈춤
    document.addEventListener('drop', e => {
        if (!dragging) return;
        const t = targetOf(e.target);
        if (!t) return;
        e.preventDefault();
        e.stopPropagation();
        const d = dragging;
        dragging = null;
        mark(null);
        send(t.menu, d, 'drag');
    }, true);

    async function send(menu, d, kind) {
        if (menu === (d.from || '')) { onStatus?.('지금 이 메뉴 대화예요. 다른 메뉴에 놓아 주세요.'); return false; }
        try {
            await api.post('/api/ai/chat/relay', { to: menu, from: d.from || '', kind, q: d.q || '', a: d.a || '' });
            onStatus?.(kind === 'drag' ? `📨 ${labelOf(menu)} 대화로 보냈어요. 그 메뉴에서 물으면 같이 참고해요.` : '');
            if (menu === current().menu) load(menu);
            return true;
        } catch (err) { onStatus?.(err.message || String(err)); return false; }
    }

    // ---- 받은 쪽: 대화 위 줄
    async function load(menu) {
        shownMenu = menu || null;
        if (!menu) { items = []; render(); return; }
        try {
            const r = await api.get(`/api/ai/chat/relay?menu=${encodeURIComponent(menu)}`);
            if (shownMenu === menu) { items = r.items || []; render(); }
        } catch { items = []; render(); }
    }
    const from = it => `${ICON[it.kind] || '📨'} ${labelOf(it.from)} 대화에서 ${it.verb}`;
    const full = it => [it.q && `교사: ${it.q}`, it.a && `비서: ${it.a}`].filter(Boolean).join('\n');
    function openAll(focus) {
        show('다른 메뉴에서 온 것', '다른 메뉴 대화에서 이 메뉴로 넘겨받은 것이에요. 이 메뉴에서 물으면 같이 참고해요(7일, 저절로 온 것은 3일).',
            items.map(it => ({ kind: `relay-${it.id}`, icon: ICON[it.kind], label: `${labelOf(it.from)} 대화에서 ${it.verb}`, note: it.at.slice(5), text: full(it) })),
            focus ? `relay-${focus.id}` : null);
    }
    async function remove(it) {
        try { await api.del(`/api/ai/chat/relay?id=${it.id}`); } catch (err) { onStatus?.(err.message || String(err)); return; }
        items = items.filter(x => x.id !== it.id);
        render();
    }
    function render() {
        box.hidden = !items.length;
        if (!items.length) return;
        clear(box,
            el('div.dock-relay-head', el('b', `📥 다른 메뉴에서 온 것 ${items.length}`), el('span', ' · 물으면 같이 참고해요'),
                items.length > 2 ? el('button.dock-fold-btn', { type: 'button', onclick: () => openAll() }, '모두 보기') : null),
            el('ul.dock-relay-list', items.slice(0, 2).map(it => el('li',
                el('button.dock-relay-open', { type: 'button', title: '눌러서 전체 글 보기', onclick: () => openAll(it) },
                    el('span.dock-relay-from', from(it)), el('span.dock-relay-text', it.q || it.a)),
                el('button.icon-btn.dock-relay-x', { type: 'button', title: '지우기 (다음 질문부터 참고하지 않음)', 'aria-label': '지우기',
                    onclick: () => remove(it) }, '✕')))));
    }

    // ---- 답 아래
    function answerExtras(r, q, a) {
        const out = [];
        if (r?.notified?.length) {
            out.push(el('div.dock-note', { title: '그 메뉴 대화 위에 이 질문·답이 보이고, 그 메뉴에서 물으면 같이 참고해요' },
                `🔔 ${r.notified.map(n => labelOf(n.menu)).join(', ')} 대화에도 이 이야기를 알렸어요`));
        }
        if (r?.focus?.menu && r.focus.menu !== current().menu) {
            const b = el('button.dock-continue', { type: 'button', title: '이 질문·답을 들고 그 메뉴 대화로 가요', onclick: async () => {
                b.disabled = true;
                if (await send(r.focus.menu, { q, a, from: current().menu || '' }, 'continue')) go(r.focus.menu);
                else b.disabled = false;
            } }, `↗ ${labelOf(r.focus.menu)} 대화에서 이어 가기`);
            out.push(el('div.dock-note', b));
        }
        return out;
    }

    return { box, load, answerExtras, send };
}
