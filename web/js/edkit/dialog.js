// 두 편집기(한글·엑셀) 설정 창 한 모양 (D3, 2026-12-15 선생님 "엑셀편집기랑 이질감 생기지 않도록 둘의 디자인 잘 맞춰")
// 앱 공통 가운데 팝업(ui.js modal) + 아래 단추 줄 [취소][주 단추]. 칸은 '이름 │ 값' 한 모양(.hwp-field · .xlsx-dlg-row).
// 한컴·엑셀처럼: Esc = 바로 취소(입력 보호 끔), Enter = 주 단추(여러 줄 칸·단추 위는 빼고), 닫으면 초점은 문서 입력 칸(back)으로.
import { el, modal, guarded } from '../ui.js';

// ok: 주 단추가 하는 일 (false 를 돌려주면 창을 닫지 않음) · okLabel: 그 프로그램 말(한글 '설정', 엑셀 '확인')
// note: 아래 단추 줄 왼쪽 작은 글 · peek: 뒤를 어둡게 하지 않음(지워질 곳 미리 보기처럼 문서를 봐야 할 때)
// keys(e): 창 안 글쇠를 먼저 받음(처리하면 true) — 숫자로 고르기·방향키 같은 것
export function editDialog({ title, body, ok = null, okLabel = '확인', cancelLabel = '취소', danger = false, wide = false,
    note = '', back = null, peek = false, keys = null, focus = null, cls = '', onClose = null } = {}) {
    let m = null;
    const run = guarded(async () => { if ((await ok?.()) !== false) m.close(); });
    const form = el(`form.ed-dlg${cls ? `.${cls}` : ''}`, { onsubmit: e => { e.preventDefault(); if (ok) run(); } }, body);
    const okBtn = ok ? el(`button.btn.${danger ? 'danger-fill' : 'primary'}`, { type: 'button', onclick: run }, okLabel) : null;
    m = modal({
        title, body: form, size: wide ? 'wide' : 'small', guard: false, focusBack: back, onClose,
        foot: [note ? el('span.foot-left.hint', note) : null, el('button.btn', { type: 'button', onclick: () => m.close() }, cancelLabel), okBtn].filter(Boolean),
    });
    m.box.classList.add('ed-dlg-box');
    if (peek) m.box.parentElement?.classList.add('ed-peek');
    // 색·모양 단추를 마우스로 고른 뒤 Enter = 주 단추 (Tab·방향키로 간 단추의 Enter 는 그 단추를 누르는 것 그대로)
    let picked = null;
    form.addEventListener('click', e => { picked = e.detail > 0 ? e.target.closest('button') : null; });
    m.box.addEventListener('keydown', e => {
        if (keys?.(e)) return;
        if (e.key === 'Tab' || e.key.startsWith('Arrow')) picked = null;
        if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || e.shiftKey || e.altKey) return;
        const t = e.target;
        if (!ok || t.tagName === 'TEXTAREA' || t.tagName === 'A' || (t.tagName === 'BUTTON' && t !== picked)) return;
        e.preventDefault();
        run();
    });
    const first = focus || form.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not(:disabled), select, textarea') || okBtn;
    first?.focus({ preventScroll: true });
    if (first?.tagName === 'INPUT' && /^(text|search)$/.test(first.type)) first.select();
    return { close: m.close, box: m.box, okBtn, run };
}
