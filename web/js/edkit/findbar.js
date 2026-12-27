// 두 편집기(한글·엑셀) 찾기 창 한 모양 (D3): 문서·표를 가리지 않는 떠 있는 작은 창, 머리를 끌어 옮기고 띄운 채 계속 고침.
// 껍데기만 여기, 찾고 바꾸는 일은 각 편집기(hwptext.js findPanel · xlsxfind.js openFind).
// 글쇠: Enter 다음 찾기 · Shift+Enter 앞으로 · 바꿀 말 칸에서 Enter 바꾸기 · Esc 닫기. 창 안 글쇠는 편집기로 넘기지 않음.
import { el, guarded, makeDraggable } from '../ui.js';

// host: 창을 붙일 편집기 상자(position 있는 것) · opts: [{ key, label }] 고르기 칸 · next(forward) · one() · all() · onClose()
export function findBar(host, { title = '찾아 바꾸기', hint = '', opts = [], replace = false, value = '', next, one, all, onClose } = {}) {
    const q = el('input', { type: 'search', placeholder: '찾을 말', 'aria-label': '찾을 말', value });
    const r = el('input', { type: 'text', placeholder: '바꿀 말 (비우면 지움)', 'aria-label': '바꿀 말' });
    const checks = Object.fromEntries(opts.map(o => [o.key, el('input', { type: 'checkbox' })]));
    const note = el('p.ed-find-note', { 'aria-live': 'polite' });
    const btn = (t, tip, fn, cls = '') => el(`button.btn.small${cls}`, { type: 'button', title: tip, onclick: guarded(fn) }, t);
    let drag = null;
    const api = {
        q, r, note,
        on: key => !!checks[key]?.checked,
        say: t => { note.textContent = t || ''; },
        isRep: () => box.classList.contains('rep'),
        setRep(on) { box.classList.toggle('rep', !!on); (on ? r : q).focus({ preventScroll: true }); },
        focus(rep) { if (rep) box.classList.add('rep'); const t = rep && q.value ? r : q; t.focus({ preventScroll: true }); t.select(); },
        close() { drag?.destroy?.(); box.remove(); onClose?.(); },
    };
    const head = el('div.ed-find-head', el('b', title), hint ? el('span.ed-find-hint', hint) : null,
        el('button.ed-find-x', { type: 'button', title: '닫기 (Esc)', 'aria-label': '닫기', onclick: () => api.close() }, '×'));
    const box = el(`div.ed-findbox${replace ? '.rep' : ''}`, { role: 'dialog', 'aria-label': title }, head,
        el('div.ed-find-row', q, btn('◀', '앞으로 찾기 (Shift+Enter)', () => next(false)), btn('다음 ▶', '다음 찾기 (Enter)', () => next(true), '.primary')),
        el('div.ed-find-row.rep-only', r, btn('바꾸기', '찾은 것을 바꾸고 다음으로 (바꿀 말 칸에서 Enter)', () => one()), btn('모두 바꾸기', '모두 한꺼번에 바꾸기 (Ctrl+Z 로 한 번에 되돌리기)', () => all())),
        el('div.ed-find-row.ed-find-opts', ...opts.map(o => el('label', checks[o.key], ` ${o.label}`)),
            el('button.btn.small.ghost.ed-find-rep', { type: 'button', onclick: () => api.setRep(!api.isRep()) }, '바꾸기 열기/닫기')),
        note);
    box.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyS') return;   // 저장은 찾기 칸에서도 (12-28)
        e.stopPropagation();   // 편집기 글쇠(Delete·방향키·칸 고치기)가 문서를 고치지 않게
        if (e.key === 'Escape') { e.preventDefault(); api.close(); }
        else if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') {
            e.preventDefault();
            guarded(() => (e.target === r ? one() : next(!e.shiftKey)))();
        }
    });
    q.addEventListener('input', () => api.say(''));
    host.append(box);
    drag = makeDraggable(box, head);
    api.box = box;
    return api;
}
