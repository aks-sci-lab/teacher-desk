// 한글 편집기 3묶음 화면 (0.6.119, 선생님 "기존 기능도 최대한 한컴 오피스와 비슷하게 구현해줘"):
// 찾기·바꾸기 창(찾기 F2·Ctrl+F, 찾아 바꾸기 Ctrl+F2·Ctrl+H, 다시 찾기 Ctrl+L — K1 에서 한컴과 같게, 끌어서 옮김), 모양 복사(Alt+C), 쪽 나누기(Ctrl+Enter), 문단 번호·글머리표, 형광펜.
// 엔진 계산은 ../hwp/textops.js, 여기는 창·단추만.
import { el, toast, guarded, makeDraggable } from '../ui.js';
import * as TX from '../hwp/textops.js';
import * as S from '../hwp/selection.js';
import { applyPara } from '../hwp/core.js';

// ---- 찾기·바꾸기 창 (한글 '찾아 바꾸기' 처럼 문서를 가리지 않는 작은 창, 띄운 채 계속 고칠 수 있음) ----
export function findPanel(ed, replace = false) {
    ed.flushTyping();
    let box = ed.wrap.querySelector('.hwp-findbox');
    if (box) {
        box.classList.toggle('rep', replace || box.classList.contains('rep'));
        const sel = ed.hasSel() ? S.selectedText(ed.doc, ed.anchor, ed.caret) : '';
        if (sel && !sel.includes('\n')) box.q.value = sel;
        (replace ? box.r : box.q).focus();
        box.q.select();
        return box;
    }
    const q = el('input', { type: 'search', placeholder: '찾을 말', 'aria-label': '찾을 말' });
    const r = el('input', { type: 'text', placeholder: '바꿀 말 (비우면 지움)', 'aria-label': '바꿀 말' });
    const cs = el('input', { type: 'checkbox' });
    const note = el('span.hwp-find-note.muted', '');
    const say = t => { note.textContent = t; };
    const head = el('div.hwp-findbox-head', el('b', '찾아 바꾸기'), el('span.muted', ' F2 · Ctrl+F2 · Ctrl+L 다시'),
        el('button.hwp-x', { type: 'button', title: '닫기 (Esc)', onclick: () => close() }, '×'));
    box = el('div.hwp-findbox', { role: 'dialog', 'aria-label': '찾아 바꾸기' }, head,
        el('div.hwp-findbox-row', q, btn('◀', '앞으로 찾기 (Shift+Enter)', () => go(false)), btn('다음 ▶', '다음 찾기 (Enter)', () => go(true), '.primary')),
        el('div.hwp-findbox-row.rep-only', r, btn('바꾸기', '고른 것을 바꾸고 다음으로', () => one()), btn('모두', '문서 전체에서 모두 바꾸기', () => all())),
        el('div.hwp-findbox-row', el('label.small', cs, ' 대·소문자 구별'),
            el('button.btn.small.ghost.hwp-rep-toggle', { type: 'button', onclick: () => { box.classList.toggle('rep'); (box.classList.contains('rep') ? r : q).focus(); } }, '바꾸기 열기/닫기'), note));
    box.q = q; box.r = r;
    if (replace) box.classList.add('rep');
    function btn(t, tip, fn, cls = '') { return el(`button.btn.small${cls}`, { type: 'button', title: tip, onclick: guarded(fn) }, t); }
    function close() { box.remove(); ed.desk.focus({ preventScroll: true }); }
    // 고른 글이 찾는 말과 같은지 (같으면 [바꾸기]가 그것을 바꿈)
    const selIs = () => {
        if (!ed.hasSel() || !q.value) return null;
        const t = S.selectedText(ed.doc, ed.anchor, ed.caret);
        return (cs.checked ? t === q.value : t.toLowerCase() === q.value.toLowerCase()) ? S.normalize(ed.anchor, ed.caret) : null;
    };
    function go(forward, quiet = false) {
        if (!q.value) { q.focus(); return say('찾을 말을 쓰세요.'); }
        ed.flushTyping();
        let from = ed.caret;
        if (ed.hasSel()) { const rng = S.normalize(ed.anchor, ed.caret); from = forward ? rng.end : rng.start; }
        const m = TX.findNext(ed.doc, q.value, from, forward, cs.checked);
        ed.lastFind = { q: q.value, cs: cs.checked };   // Ctrl+L 다시 찾기 (창을 닫아도)
        if (!m) { say('없어요.'); if (!quiet) toast(`'${q.value}' 를 찾지 못했어요.`); return false; }
        ed.setCaret(m.start);
        ed.setCaret(m.end, false, true);
        say(`${m.total}개 중 ${m.index + 1}번째${m.wrapped ? ' (처음부터 다시)' : ''}`);
        (box.classList.contains('rep') && document.activeElement === r ? r : q).focus({ preventScroll: true });
        return true;
    }
    function one() {
        const rng = selIs();
        if (!rng) return go(true);
        ed.change(() => { ed.caret = TX.replaceRange(ed.doc, rng.start, rng.end, r.value); ed.anchor = null; });
        if (!go(true, true)) say('다 바꿨어요.');
        r.focus({ preventScroll: true });
    }
    function all() {
        if (!q.value) { q.focus(); return say('찾을 말을 쓰세요.'); }
        let n = 0;
        ed.anchor = null;
        ed.change(() => { n = TX.replaceAll(ed.doc, q.value, r.value, cs.checked); if (!n) return null; });
        say(n ? `${n}개 바꿨어요.` : '없어요.');
        toast(n ? `'${q.value}' → '${r.value}' ${n}개 바꿨어요 (Ctrl+Z 로 되돌리기).` : `'${q.value}' 를 찾지 못했어요.`, n ? 'ok' : undefined);
    }
    box.addEventListener('keydown', e => {
        e.stopPropagation();   // 편집기 글쇠(Delete·방향키)가 문서를 고치지 않게
        if (e.key === 'Escape') { e.preventDefault(); close(); }
        else if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); guarded(() => (e.target === r ? one() : go(!e.shiftKey)))(); }
    });
    q.addEventListener('input', () => say(''));
    ed.wrap.append(box);
    makeDraggable(box, head);
    const sel = ed.hasSel() ? S.selectedText(ed.doc, ed.anchor, ed.caret) : '';
    if (sel && !sel.includes('\n')) q.value = sel;
    (replace && q.value ? r : q).focus();
    return box;
}

// ---- 다시 찾기 (한컴 Ctrl+L): 마지막에 찾은 말을 커서 뒤에서 한 번 더. 찾은 적 없으면 찾기 창 ----
export function findAgain(ed) {
    ed.flushTyping();
    const f = ed.lastFind;
    if (!f?.q) return findPanel(ed, false);
    let from = ed.caret;
    if (ed.hasSel()) from = S.normalize(ed.anchor, ed.caret).end;
    const m = TX.findNext(ed.doc, f.q, from, true, f.cs);
    if (!m) return toast(`'${f.q}' 를 찾지 못했어요.`);
    ed.setCaret(m.start);
    ed.setCaret(m.end, false, true);
    if (m.wrapped) toast('문서 끝까지 찾아서 처음부터 다시 찾았어요.', 'info', 2000);
}

// ---- 모양 복사 (한글 Alt+C): 고른 글이 없으면 커서 자리 모양을 기억, 고른 글이 있으면 기억한 모양을 입힘 ----
export function formatCopy(ed) {
    ed.flushTyping();
    if (!ed.caret) return toast('먼저 문서에서 모양을 가져올 글자 뒤를 누르세요.');
    if (ed.fmtClip && ed.hasSel()) {
        const clip = ed.fmtClip;
        ed.tool(s => {
            ed.applyCharTarget(s, TX.charPatch(ed.doc, clip.char));
            if (s && Object.keys(clip.para).length) applyPara(ed.doc, s, clip.para);
        });
        return toast(`모양을 입혔어요 (${TX.formatLabel(clip)}). 다시 가져오려면 고른 것 없이 Alt+C.`, 'ok');
    }
    ed.fmtClip = TX.grabFormat(ed.doc, ed.caret);
    ed.refreshTools();
    toast(`모양을 기억했어요: ${TX.formatLabel(ed.fmtClip)}. 바꿀 글을 고르고 다시 Alt+C (또는 [모양 복사]).`, 'ok');
}

// ---- 쪽 나누기 (Ctrl+Enter, 본문에서만) ----
export function pageBreak(ed) {
    if (!ed.caret) return toast('먼저 문서에서 나눌 자리를 누르세요.');
    if (ed.caret.cell) return toast('표 칸 안에서는 쪽을 나눌 수 없어요 (Ctrl+Enter 는 표에서 줄 추가).');
    const hadSel = ed.hasSel(), a = ed.anchor, b = ed.caret;
    if (hadSel) { ed.anchor = null; ed.drawSelection(); }
    ed.caretEdit(p => TX.pageBreak(ed.doc, hadSel ? (S.deleteSelection(ed.doc, a, b) || p) : p));
    toast('쪽을 나눴어요. 커서 뒤 글이 다음 쪽으로 갔어요 (Ctrl+Z 로 되돌리기).', 'ok');
}

// ---- 형광펜: 고른 글에 칠하기 / 이미 칠해져 있으면 지우기, ▾ 로 색 고르기 ----
export function highlight(ed, color) {
    ed.tool(s => {
        const now = ed.curCharProps(s);
        const c = color ?? (TX.hasMark(now) ? TX.NO_MARK : (ed.markColor || TX.MARKS[0][0]));
        return ed.applyCharTarget(s, { shadeColor: c });
    });
}

export function markMenu(ed, anchor) {
    document.querySelector('.hwp-mark-menu')?.remove();
    const r = anchor.getBoundingClientRect();
    const pick = c => guarded(() => { menu.remove(); if (c !== TX.NO_MARK) ed.markColor = c; highlight(ed, c); });
    const menu = el('div.hwp-mark-menu', { style: `left:${Math.round(Math.min(r.left, innerWidth - 180))}px;top:${Math.round(r.bottom + 4)}px` },
        el('div.small.muted', '형광펜 색'),
        el('div.hwp-swatch', ...TX.MARKS.map(([v, n]) => el('button', { type: 'button', title: n, style: `--c:${v}`, onclick: pick(v) }))),
        el('button.btn.small', { type: 'button', onclick: pick(TX.NO_MARK) }, '형광펜 지우기'));
    const off = e => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('pointerdown', off, true); } };
    document.addEventListener('pointerdown', off, true);
    document.body.append(menu);
}

// ---- 글자 색 (0.6.139 서식 도구 상자의 [가▾] 단추처럼): 색 고르기 차림 ----
export function colorMenu(ed, anchor, colors) {
    document.querySelector('.hwp-mark-menu')?.remove();
    const r = anchor.getBoundingClientRect();
    const pick = c => guarded(() => { menu.remove(); ed.tool(s => ed.applyCharTarget(s, { textColor: c })); });
    const other = el('input', { type: 'color', value: '#000000', title: '다른 색', onchange: e => pick(e.target.value)() });
    const menu = el('div.hwp-mark-menu', { style: `left:${Math.round(Math.min(r.left, innerWidth - 200))}px;top:${Math.round(r.bottom + 4)}px` },
        el('div.small.muted', '글자 색'),
        el('div.hwp-swatch', ...colors.map(([v, n]) => el('button', { type: 'button', title: n, style: `--c:${v}`, onclick: pick(v) }))),
        el('label.small.hwp-color-other', other, ' 다른 색…'));
    const off = e => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('pointerdown', off, true); } };
    document.addEventListener('pointerdown', off, true);
    document.body.append(menu);
}
