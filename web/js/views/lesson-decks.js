// 밖에서 만든 HTML 슬라이드 묶음 (전자칠판 슬라이드 '가', 12-30, 개발 중 — 개발자 모드에서만). 서버 desk/decks.py
// [수업] 머리 줄 [슬라이드 묶음] → 작은 창 하나: ZIP 을 끌어 놓고, 줄을 누르면 큰 창에서 미리 봄. 넣기·빼기는 묻지 않고 [되돌리기]
// 여기서 여는 것은 수업 준비용이라 수업 기록에 남기지 않는다. 칠판으로 보내기·발표는 다음 단계
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, toast, guarded, oneAtATime, loadingState, errorState } from '../ui.js';
import { openPopup } from '../shell.js';
import { openPopover, closePopover, replacePopover } from '../popover.js';
import { undoToast } from '../undo.js';
import { deckFrame } from '../slides/deckframe.js';

const mb = n => `${Math.max(0.1, n / 1048576).toFixed(1)}MB`;

export function openDecks(anchor) {
    const list = el('div.dk-list', el('p.muted.small', '불러오는 중…'));
    const file = el('input', { type: 'file', accept: '.zip', hidden: true, 'data-autosave': '',
        onchange: () => { const f = file.files[0]; file.value = ''; if (f) add(f); } });
    const drop = el('button.dk-drop', { type: 'button', onclick: () => file.click() }, icon('slides'), el('span', el('b', '슬라이드 묶음(ZIP)을 여기에 놓기'), el('small', '눌러서 파일을 골라도 돼요')));
    const box = el('div.dk-box', drop, file, list, el('p.muted.small', '이 PC 에만 들어 있어요. 다른 PC 에서는 보이지 않아요.'));
    const over = on => drop.classList.toggle('over', on);
    box.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); over(true); } });
    box.addEventListener('dragleave', e => { if (!box.contains(e.relatedTarget)) over(false); });
    box.addEventListener('drop', e => { e.preventDefault(); over(false); const f = e.dataTransfer.files[0]; if (f) add(f); });

    const load = guarded(async () => {
        const { decks } = await api.get('/api/lesson-decks');
        clear(list, decks.length ? decks.map(row) : el('p.muted.small', '아직 넣은 슬라이드가 없어요'));
        replacePopover();
    });
    const busy = oneAtATime(fn => fn());
    const add = guarded(f => busy(async () => {
        const r = await api.postBytes('/api/lesson-decks', {}, new Uint8Array(await f.arrayBuffer()));
        undoToast(`'${r.deck.title}' ${r.deck.n}장을 넣었어요`, r.undo, load);
        if (r.said.length) toast(r.said.join('. '), 'info', 9000);
        await load();
    }));
    const drop1 = guarded(async d => {
        const r = await api.del(`/api/lesson-decks/${d.id}`);
        undoToast(`뺐어요: ${d.title}`, r.undo, load);
        await load();
    });
    const row = d => el('div.dk-row',
        el('button.dk-open', { type: 'button', title: '미리 보기', onclick: () => { closePopover(); openDeck(d); } },
            el('b', d.title), el('span.muted.small', [d.subj, `${d.n}장`, d.edition, mb(d.size)].filter(Boolean).join(' · '))),
        el('button.icon-btn', { type: 'button', title: '빼기', 'aria-label': `${d.title} 빼기`, onclick: () => drop1(d) }, icon('x')));
    openPopover(anchor, { title: '슬라이드 묶음', width: 420, body: box });
    load();
}

export function openDeck(d) {
    let off = null;
    openPopup({ id: `lesson-deck-${d.id}`, size: 'big', title: d.title, render(pane) { off = preview(pane, d.id); }, onClose() { off?.(); } });
}

function preview(pane, id) {
    pane.classList.add('sl');
    let play = null, closed = false;
    const sizer = new ResizeObserver(() => play?.fit());
    const onKey = e => {
        if (!play || e.ctrlKey || e.altKey || e.metaKey || e.target.closest?.('input, textarea')) return;
        const run = { ArrowRight: play.next, PageDown: play.next, ' ': play.next, ArrowLeft: play.prev, PageUp: play.prev }[e.key];
        if (!run) return;
        e.preventDefault();
        run();
    };
    const load = async () => {
        clear(pane, loadingState('슬라이드를 불러오는 중…'));
        try {
            const deck = await api.get(`/api/lesson-decks/${id}`);
            if (closed) return;
            const items = deck.slides.map((s, i) => el('button.sl-item', { type: 'button', onclick: () => play?.show(i) },
                el('span.dk-cap', el('b', i + 1), el('span', { title: s.title }, s.title)), s.skip && el('small.muted', '진도로 안 셈')));
            const stage = el('div.dk-stage'), cover = el('button.dk-cover', { type: 'button', 'aria-label': '다음', onclick: () => play?.next() });
            const no = el('span.dk-no'), notes = el('p');
            const memo = el('div.sl-note', el('b', '메모'), notes);
            clear(pane, el('div.sl-body',
                el('div.sl-side', el('div.sl-count', el('b', `${deck.n}장`), el('span', deck.edition)), el('div.sl-list', items)),
                el('div.sl-main', stage, el('div.dk-nav',
                    el('button.btn.small', { type: 'button', onclick: () => play?.prev() }, icon('chev-left'), '앞으로'), no,
                    el('button.btn.small', { type: 'button', onclick: () => play?.next() }, '다음', icon('chev-right')),
                    el('span.muted.small', '미리 보기라 수업 기록에 남지 않아요')), el('div.sl-under', memo))));
            sizer.observe(stage);
            play = await deckFrame(stage, deck, { onMove(p, s, n) {
                items.forEach((x, i) => x.classList.toggle('on', i === p));
                items[p].scrollIntoView({ block: 'nearest' });
                no.textContent = `${p + 1} / ${deck.n}${n ? ` · ${s}/${n}줄` : ''}`;
                notes.textContent = deck.slides[p].notes;
                memo.hidden = !deck.slides[p].notes;
            } });
            stage.append(cover);   // 누르기는 틀 위의 투명한 판이 받음
            play.show(0);
        } catch (e) {
            if (!closed) clear(pane, errorState(e.message || String(e), load));
        }
    };
    pane.closest('.modal, .modal-back')?.addEventListener('keydown', onKey);
    load();
    return () => { closed = true; sizer.disconnect(); };
}
