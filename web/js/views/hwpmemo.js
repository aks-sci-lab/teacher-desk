// 한글 편집기 메모 화면 (12-15 선생님 "메모 편집 기능도 문서 편집기에 넣어", 한컴 입력 > 메모와 같은 일) — 엔진 일은 ../hwp/memo.js
// · 문서 위: 메모를 단 글은 메모 색으로 칠하고, 쪽 오른쪽 여백에 말풍선 단추(번호). 누르면 바로 옆 작은 창에서 보고·고치고·지움
// · 넣기: [입력] '메모' 단추·오른쪽 클릭 — 고른 글(한 문단 안), 고른 것 없으면 커서 자리에. 적고 [확인](Ctrl+Enter)
// · 목록: [입력] '메모 목록' — 쪽·달린 글·내용 첫 줄, 누르면 그 자리로 가서 작은 창. '문서에 메모 보이기' 끄고 켜기
// 한컴 단축키만 쓰기로 해서(12-14) 메모 글쇠는 따로 두지 않음
import { el, toast, guarded } from '../ui.js';
import { icon } from '../icons.js';
import { store } from '../store.js';
import * as M from '../hwp/memo.js';
import * as S from '../hwp/selection.js';
import * as C from '../hwp/caret.js';

const SHOW_KEY = 'desk.hwp.memo';   // 'off' 면 문서 위 메모 표시를 숨김 (메모는 그대로)
export const shown = () => { try { return localStorage.getItem(SHOW_KEY) !== 'off'; } catch { return true; } };
const author = () => String(store.settings?.teacher_name || '').trim();
const firstLine = t => (String(t || '').split('\n').find(x => x.trim()) || '(빈 메모)').slice(0, 40);
const when = d => (/^\d{4}-\d\d-\d\d/.test(d || '') ? d.slice(0, 10).replace(/-/g, '.') : '');

// 메모 목록 (문서가 바뀔 때만 다시 읽음)
export function memos(ed) {
    if (!ed.doc) return [];
    if (ed.memoCache?.rev === ed.rev && ed.memoCache.doc === ed.doc) return ed.memoCache.list;
    const list = M.list(ed.doc);
    ed.memoCache = { rev: ed.rev, doc: ed.doc, list };
    return list;
}
// 메모를 단 글의 상자 (쪽마다). 범위가 비었으면 커서 자리 한 줄
function marks(ed, m) {
    if (!m.at) return [];
    if (m.to.off > m.at.off) return S.rects(ed.doc, m.at, m.to).map(b => ({ page: b.pageIndex, x: b.x, y: b.y, w: Math.max(2, b.width), h: Math.max(10, b.height) }));
    const r = C.rect(ed.doc, m.at);
    return r ? [{ page: r.pageIndex, x: r.x - 1, y: r.y, w: 3, h: r.height || 14 }] : [];
}

// 한 쪽에 메모 그리기 (hwpedit.js fillHits 끝에서 부름)
export function drawPage(ed, p) {
    const c = ed.pageCache?.[p];
    if (!c?.inner) return;
    c.inner.querySelectorAll('.hwp-memo-hl, .hwp-memo-pin').forEach(n => n.remove());
    if (!shown()) return;
    const list = memos(ed);
    if (!list.length) return;
    const col = M.colors(ed.doc);
    const style = `--memo:${col.fill};--memo-line:${col.line}`;
    const x = c.info.width - (c.info.marginRight || 40) + 6;   // 쪽 오른쪽 여백
    let lastY = -99;
    list.forEach((m, i) => {
        const bx = marks(ed, m).filter(b => b.page === p);
        if (!bx.length) return;
        for (const b of bx) c.inner.append(el('div.hwp-memo-hl', { style: `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;${style}` }));
        const y = Math.max(bx[0].y - 2, lastY + 24);   // 같은 줄 메모는 아래로 겹치지 않게
        lastY = y;
        const pin = el('button.hwp-memo-pin', {
            type: 'button', title: `메모 ${i + 1}: ${firstLine(m.text)}`, 'aria-label': `메모 ${i + 1} 보기`,
            style: `left:${x}px;top:${y}px;${style}`, dataset: { memo: m.id },
            onclick: e => { e.stopPropagation(); open(ed, m.id); },
        }, icon('memo'), String(i + 1));
        for (const ev of ['mousedown', 'pointerdown']) pin.addEventListener(ev, e => e.stopPropagation());
        c.inner.append(pin);
    });
}
export function drawAll(ed) {
    ed.pageCache?.forEach((c, p) => { if (!c.unrendered) drawPage(ed, p); });
}

export function close(ed) {
    ed.memoPop?.done?.();
}

// 작은 창: 메모 보기·고치기(새 메모면 쓰기). near = 화면 좌표 사각형(창을 그 옆에)
function pop(ed, { title, sub, text, editable, note, replies = [], near, onDone, onDelete }) {
    close(ed);
    const ta = editable ? el('textarea.hwp-memo-text', { rows: 4, placeholder: '메모 내용 (여러 줄 가능)' }) : el('div.hwp-memo-read', text);
    if (editable) ta.value = text;
    const away = e => { if (!box.contains(e.target)) done(); };
    let closed = false;
    const done = guarded(async (save = true) => {   // 닫을 때 적은 대로 들어감 (Esc·바깥 누르기도) — 한컴 메모처럼
        if (closed) return;
        closed = true;
        box.remove();
        document.removeEventListener('pointerdown', away, true);
        ed.memoPop = null;
        if (save && editable && ta.value !== text) await onDone(ta.value);
        (ed.caret ? ed.ime : ed.desk).focus({ preventScroll: true });
    });
    const box = el('div.hwp-memo-pop', { role: 'dialog', 'aria-label': title },
        el('div.hwp-memo-head', icon('memo'), el('b', title), sub ? el('span', sub) : null),
        ta,
        replies.length ? el('div.hwp-memo-replies', ...replies.map(r => el('div', el('b', r.author || '답글'), ' ', r.text))) : null,
        note ? el('p.hwp-memo-note', note) : null,
        el('div.hwp-dlg-row',
            onDelete ? el('button.btn.small.danger.hwp-memo-del', { type: 'button', onclick: () => { done(false); onDelete(); } }, '지우기') : null,
            el('button.btn.small', { type: 'button', onclick: () => done(false) }, editable ? '취소' : '닫기'),
            editable ? el('button.btn.small.primary', { type: 'button', onclick: () => done(true) }, '확인') : null));
    box.addEventListener('keydown', e => {
        e.stopPropagation();   // 창 안 글쇠는 편집기로 안 넘김
        if (e.key === 'Escape') { e.preventDefault(); done(true); }
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); done(true); }
    });
    for (const ev of ['mousedown', 'pointerdown']) box.addEventListener(ev, e => e.stopPropagation());
    ed.wrap.append(box);
    ed.memoPop = { done: () => done(true), box };
    // 자리: 메모 자리 오른쪽(모자라면 아래) — 편집기 안으로
    if (near) {
        const wr = ed.wrap.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight;
        let left = near.right - wr.left + 8, top = near.top - wr.top - 6;
        if (left + w > wr.width - 4) { left = near.left - wr.left; top = near.bottom - wr.top + 6; }
        if (top + h > wr.height - 4) top = Math.max(4, near.top - wr.top - h - 6);
        Object.assign(box.style, { left: `${Math.max(4, Math.min(left, wr.width - w - 4))}px`, top: `${Math.max(4, top)}px` });
    }
    setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
    (editable ? ta : box.querySelector('button'))?.focus({ preventScroll: true });
    return box;
}

// 문서 위 자리 → 화면 사각형
function clientRect(ed, pos) {
    const r = pos && C.rect(ed.doc, pos);
    const inner = r && ed.pageCache?.[r.pageIndex]?.inner;
    if (!inner) return null;
    const b = inner.getBoundingClientRect(), k = ed.scale || 1;
    return { left: b.left + r.x * k, right: b.left + r.x * k + 2, top: b.top + r.y * k, bottom: b.top + (r.y + (r.height || 14)) * k };
}

// 메모 하나 열기
export function open(ed, id) {
    const list = memos(ed);
    const i = list.findIndex(m => m.id === id);
    const m = list[i];
    if (!m) return;
    const pin = ed.pane?.querySelector(`.hwp-memo-pin[data-memo="${id}"]`);
    const near = pin?.getBoundingClientRect() || clientRect(ed, m.at);
    pop(ed, {
        title: `메모 ${i + 1}`, sub: [m.author, when(m.date)].filter(Boolean).join(' · '), text: m.text, editable: m.editable,
        note: m.editable ? '' : '모양이 들어간 메모라 여기서는 읽기만 돼요 (지우기는 돼요).', replies: m.replies, near,
        onDone: v => ed.change(() => M.setText(ed.doc, m.id, v)),
        onDelete: guarded(() => {
            ed.change(() => M.remove(ed.doc, m.id));
            toast('메모를 지웠어요.', 'ok', 6000, { action: { label: '되돌리기', onClick: () => ed.undo() } });
        }),
    });
}

// 새 메모: 고른 글(없으면 커서 자리)에
export function startNew(ed) {
    if (!ed.caret || !ed.doc) return toast('메모를 달 글을 고르거나 글자 자리를 누르세요.');
    ed.flushTyping();
    const rng = M.rangeFor(ed.doc, ed.hasSel() ? ed.anchor : null, ed.caret);
    if (!rng) return;
    pop(ed, {
        title: '새 메모', sub: rng.end.off > rng.start.off ? '고른 글에 달아요' : '커서 자리에 달아요', text: '', editable: true,
        near: clientRect(ed, rng.end),
        onDone: v => {
            if (!v.trim()) return;
            ed.change(() => { M.add(ed.doc, rng.start, rng.end, v, author()); });
            if (!shown()) toast('메모를 달았어요. 문서에 메모 보이기가 꺼져 있어요 ([메모 목록]에서 켜기).');
        },
    });
}

export const removeMemo = (ed, id) => M.remove(ed.doc, id);

// 커서(또는 누른 자리)가 걸친 메모
export const memoAt = (ed, pos) => (pos && ed.doc ? M.at(ed.doc, pos, memos(ed)) : null);

// 메모 목록 창
export function listDialog(ed) {
    close(ed);
    ed.pane.querySelector('.hwp-dlg')?.remove();
    const list = memos(ed);
    const shut = () => { box.remove(); (ed.caret ? ed.ime : ed.desk).focus({ preventScroll: true }); };
    const show = el('input', { type: 'checkbox', checked: shown() });
    show.addEventListener('change', () => {
        try { localStorage.setItem(SHOW_KEY, show.checked ? 'on' : 'off'); } catch { /* 저장 못 해도 이번엔 */ }
        drawAll(ed);
    });
    const row = (m, i) => {
        const page = m.at ? (C.rect(ed.doc, m.at)?.pageIndex ?? -1) + 1 : 0;
        let anchored = '';
        try { anchored = m.at && m.to.off > m.at.off ? S.selectedText(ed.doc, m.at, m.to).slice(0, 16) : ''; } catch { anchored = ''; }
        return el('button.hwp-memo-row', {
            type: 'button', disabled: !m.at, title: m.at ? '그 자리로 가서 보기' : '머리말·글상자 같은 곳의 메모라 여기서는 목록에만 보여요',
            onclick: () => { shut(); go(ed, m); },
        }, el('b', `${i + 1}`), el('span.hwp-memo-where', page > 0 ? `${page}쪽${anchored ? ` · “${anchored}”` : ''}` : '다른 곳'), el('span', firstLine(m.text)));
    };
    const box = el('div.hwp-dlg.hwp-memo-list', { role: 'dialog', 'aria-label': '메모 목록' },
        el('h3', `메모 ${list.length}개`),
        el('label.hwp-memo-show', show, ' 문서에 메모 보이기'),
        list.length ? el('div.hwp-memo-rows', ...list.map(row)) : el('p.small.muted', '이 문서에는 메모가 없어요. 글을 고르고 [메모]를 누르면 달 수 있어요.'),
        el('div.hwp-dlg-row', el('button.btn.small', { type: 'button', onclick: shut }, '닫기')));
    box.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') shut(); });
    ed.wrap.append(box);
    (box.querySelector('.hwp-memo-row:not([disabled])') || box.querySelector('button')).focus({ preventScroll: true });
}

// 메모 자리로 가서 작은 창 열기
export function go(ed, m) {
    if (!m?.at) return;
    if (!shown()) { try { localStorage.setItem(SHOW_KEY, 'on'); } catch { /* 이번만 */ } drawAll(ed); }
    ed.setCaret(m.at);
    requestAnimationFrame(() => open(ed, m.id));
}
