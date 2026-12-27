// 오른쪽 AI 채팅창 — 🧠 기억 (0.6.147, 선생님 2026-12-05 "클로드가 프로젝트에서 스레드끼리 적절히 컨텍스트 분리하고
// 공유하는 것처럼 여기 ai도", 결정 카드 'AI 가 알아서 저장')
// - 모든 메뉴의 AI 가 같이 보는 짧은 사실 목록(desk/chatmem.py). 머리의 🧠 단추(개수) → 기억 창(고치기·지우기·직접 쓰기).
// - AI 가 답 끝에 남긴 기억은 답 아래 '🧠 기억했어요: …' + [되돌리기]. "기억해 줘: …"·"… 잊어 줘" 는 AI 없이 바로.
// - 말풍선 모서리 ⠿ 를 🧠 단추나 기억 창에 끌어 놓으면(또는 ⠿ 를 눌러 [🧠 기억하기]) 기억 창이 그 글을 채워 열림.
import { api } from './api.js';
import { el, clear } from './ui.js';

const DRAG_TYPE = 'application/x-desk-chat';
const day = at => (at ? `${Number(at.slice(5, 7))}/${Number(at.slice(8, 10))}` : '');
// 말풍선 작은 메뉴는 바깥을 누르면 닫힘 (말풍선마다 듣지 않고 한 곳에서)
document.addEventListener('click', e => {
    for (const m of document.querySelectorAll('.dock-grip-menu:not([hidden])')) if (!m.contains(e.target)) m.hidden = true;
});

export function createMemory({ menuOf, onStatus, headOf }) {
    let list = [];
    let auto = true;
    let lastGone = null;   // 방금 지운 기억 ([되돌리기])
    const badge = el('span.dock-mem-badge', { hidden: true });
    const button = el('button.icon-btn.dock-mem-btn', { type: 'button', title: 'AI 가 기억하는 것 (모든 메뉴가 같이 씀)', 'aria-label': 'AI 기억',
        onclick: () => (sheet.hidden ? openSheet() : closeSheet()) }, '🧠', badge);
    const title = el('b');
    const sub = el('p.dock-mem-sub');
    const undoRow = el('div.dock-mem-undo', { hidden: true });
    const listBox = el('ul.dock-mem-list');
    const input = el('textarea', { rows: 2, maxLength: 200, placeholder: '직접 쓰기 (예: 학년 협의회는 매달 둘째 주 화요일)', 'aria-label': '기억할 내용' });
    const addBtn = el('button.btn.primary.small', { type: 'button', onclick: () => addNow() }, '남기기');
    const drop = el('div.dock-mem-drop', '말풍선 모서리 ⠿ 를 여기로 끌어 놓아도 기억돼요', el('br'),
        el('span.small.muted', '이 PC 에만 저장 · AI 에 보낼 땐 학생 이름을 가려요'));
    const sheet = el('div.dock-mem', { hidden: true, role: 'dialog', 'aria-label': 'AI 가 기억하는 것' },
        el('div.dock-mem-head', title, el('button.icon-btn', { type: 'button', title: '닫기', 'aria-label': '기억 창 닫기', onclick: () => closeSheet() }, '✕')),
        sub, undoRow, listBox,
        el('div.dock-mem-add', input, addBtn), drop);
    input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); addNow(); }
        if (e.key === 'Escape') { e.stopPropagation(); closeSheet(); }
    });

    function setList(items) {
        list = Array.isArray(items) ? items : [];
        badge.hidden = !list.length;
        badge.textContent = list.length > 99 ? '99+' : String(list.length);
        if (!sheet.hidden) render();
    }
    async function refresh() {
        try { const r = await api.get('/api/ai/memory'); auto = r.auto !== false; setList(r.items); } catch { /* 못 읽어도 채팅은 그대로 */ }
    }
    async function change(body, msg) {
        try {
            const r = await api.post('/api/ai/memory', body);
            setList(r.items);
            if (msg) onStatus?.(msg);
            return r;
        } catch (e) { onStatus?.(e.message || String(e)); return null; }
    }

    function openSheet(prefill) {
        const head = headOf?.();
        sheet.style.top = head ? `${head.offsetTop + head.offsetHeight}px` : '';
        sheet.hidden = false;
        button.classList.add('on');
        render();
        input.rows = typeof prefill === 'string' ? 4 : 2;   // 끌어 놓은 글은 길어서 넓게
        if (typeof prefill === 'string') input.value = prefill.trim().slice(0, 200);
        input.focus();   // 초점이 이 창 안에 있어야 Esc 가 채팅창이 아니라 이 창을 닫음 (12-28 점검 A21)
        if (typeof prefill === 'string') input.select();
        refresh();
    }
    function closeSheet() { sheet.hidden = true; button.classList.remove('on'); }

    async function addNow() {
        const t = input.value.trim();
        if (!t) { input.focus(); return; }
        const r = await change({ action: 'add', text: t, menu: menuOf() }, null);
        if (r) { input.value = ''; onStatus?.(r.merged ? '이미 기억하고 있어요.' : '기억했어요.'); }
    }
    async function remove(item) {
        const r = await change({ action: 'delete', id: item.id }, null);
        if (r?.item) { lastGone = r.item; showUndo(); }
        input.focus();
    }
    function showUndo() {
        undoRow.hidden = !lastGone;
        if (!lastGone) return;
        clear(undoRow, el('span', `지웠어요: ${lastGone.text}`),
            el('button.dock-copy', { type: 'button', onclick: async () => {
                const it = lastGone; lastGone = null; showUndo();
                await change({ action: 'restore', item: it }, '되돌렸어요.');
            } }, '되돌리기'));
    }

    function row(item) {
        const text = el('div.dock-mem-text', item.text);
        const meta = el('div.dock-mem-meta', [item.label, day(item.at), item.source === 'ai' ? 'AI 가 남김' : ''].filter(Boolean).join(' · '));
        const li = el('li', el('div.dock-mem-body', text, meta),
            el('div.dock-mem-btns',
                el('button.icon-btn', { type: 'button', title: '고치기', 'aria-label': '기억 고치기', onclick: () => edit(li, item) }, '✏'),
                el('button.icon-btn', { type: 'button', title: '지우기', 'aria-label': '기억 지우기', onclick: () => remove(item) }, '🗑')));
        return li;
    }
    function edit(li, item) {
        const box = el('textarea', { rows: 2, maxLength: 200, 'aria-label': '기억 고치기' });
        box.value = item.text;
        const save = async () => { if (await change({ action: 'update', id: item.id, text: box.value }, '고쳤어요.')) render(); };
        box.addEventListener('keydown', e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save(); }
            if (e.key === 'Escape') { e.stopPropagation(); render(); }
        });
        clear(li, el('div.dock-mem-body', box, el('div.hwp-row',
            el('button.btn.primary.small', { type: 'button', onclick: save }, '저장'),
            el('button.btn.small', { type: 'button', onclick: () => render() }, '취소'))));
        box.focus();
    }
    function render() {
        title.textContent = `🧠 AI 가 기억하는 것 · ${list.length}개`;
        sub.textContent = auto
            ? '모든 메뉴의 AI 가 같이 봐요. 질문과 관계있는 것만 골라 보내요. AI 가 대화에서 알아서 남기고, 틀린 것은 여기서 지우면 돼요.'
            : '모든 메뉴의 AI 가 같이 봐요. 대화 저장이 꺼져 있어 AI 가 저절로 남기지는 않아요(직접 쓴 것만).';
        clear(listBox, ...(list.length ? list.map(row)
            : [el('li.dock-mem-empty', '아직 없어요. "기억해 줘: …" 라고 말하거나 아래에 직접 써 보세요.')]));
        showUndo();
    }

    // 끌어 놓기: 말풍선 ⠿ → 🧠 단추·기억 창
    const dragText = e => e.dataTransfer?.types?.includes(DRAG_TYPE);
    for (const target of [button, sheet]) {
        target.addEventListener('dragover', e => { if (dragText(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; target.classList.add('drop-on'); } });
        target.addEventListener('dragleave', () => target.classList.remove('drop-on'));
        target.addEventListener('drop', e => {
            if (!dragText(e)) return;
            e.preventDefault();
            target.classList.remove('drop-on');
            openSheet(e.dataTransfer.getData(DRAG_TYPE));
        });
    }

    // 말풍선 모서리 손잡이: 끌면 기억하기(🧠 에 놓기), 누르면 작은 메뉴
    function grip(node, textOf) {
        const menu = el('div.dock-grip-menu', { hidden: true },
            el('button', { type: 'button', onclick: () => { menu.hidden = true; openSheet(textOf()); } }, '🧠 기억하기'),
            el('button', { type: 'button', onclick: async e => {
                try { await navigator.clipboard.writeText(textOf()); e.target.textContent = '복사됨'; } catch { e.target.textContent = '복사 안 됨'; }
                setTimeout(() => { menu.hidden = true; e.target.textContent = '복사'; }, 700);
            } }, '복사'));
        const handle = el('button.dock-grip', { type: 'button', draggable: 'true', title: '끌어서 🧠 에 놓으면 기억 · 누르면 메뉴', 'aria-label': '이 말풍선 메뉴',
            onclick: e => { e.stopPropagation(); menu.hidden = !menu.hidden; } }, '⠿');
        handle.addEventListener('dragstart', e => {
            const t = textOf();
            e.dataTransfer.setData(DRAG_TYPE, t);
            e.dataTransfer.setData('text/plain', t);
            e.dataTransfer.effectAllowed = 'copy';
            const ghost = node.querySelector('.dock-text');
            if (ghost) e.dataTransfer.setDragImage(ghost, 12, 12);
            document.body.classList.add('dock-dragging');
        });
        handle.addEventListener('dragend', () => document.body.classList.remove('dock-dragging'));
        node.classList.add('has-grip');
        node.append(menu, handle);
    }

    // 답 아래: 같이 보낸 기억 수 · AI 가 남긴 기억 [되돌리기]
    function answerNotes(used, saved) {
        const out = [];
        if (used) out.push(el('div.dock-note', el('button.dock-copy', { type: 'button', title: '기억 창 열기', onclick: () => openSheet() }, `🧠 기억 ${used}개 참고`)));
        for (const it of saved || []) {
            const undo = el('button.dock-copy', { type: 'button', onclick: async () => {
                if (await change({ action: 'delete', id: it.id }, '그 기억을 지웠어요.')) { undo.disabled = true; undo.textContent = '지움'; }
            } }, '되돌리기');
            out.push(el('div.dock-note.dock-mem-note', el('span', `🧠 기억했어요: ${it.text}`), undo));
        }
        if (saved?.length) refresh();
        return out;
    }

    // "기억해 줘: …"·"… 잊어 줘" 결과 (AI 없이)
    function saidText(m) {
        if (m.action === 'forget') return `🧠 잊었어요: ${m.item.text}`;
        return `🧠 ${m.merged ? '이미 기억하고 있어요' : '기억했어요'}: ${m.item.text}\n모든 메뉴의 AI 가 이 내용을 알고 답해요.`;
    }
    function saidNote(m) {
        const btn = el('button.dock-copy', { type: 'button', onclick: async () => {
            const ok = m.action === 'forget'
                ? await change({ action: 'restore', item: m.item }, '되돌렸어요.')
                : await change({ action: 'delete', id: m.item.id }, '되돌렸어요.');
            if (ok) { btn.disabled = true; btn.textContent = '되돌림'; }
        } }, '되돌리기');
        refresh();
        return el('div.dock-note', el('span', 'AI 없이 바로 했어요 · '), m.merged ? null : btn,   // 전부터 있던 기억은 되돌려 지우지 않음
            el('button.dock-copy', { type: 'button', onclick: () => openSheet() }, '기억 창 보기'));
    }

    refresh();
    return { button, sheet, refresh, openSheet, closeSheet, grip, answerNotes, saidText, saidNote };
}
