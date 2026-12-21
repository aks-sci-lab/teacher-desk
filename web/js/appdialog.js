// 앱 안 글 묻기 창 (12-09 선생님 "모든 팝업은 크롬 팝업이 아니라 앱 팝업") — 브라우저 기본 prompt() 대신.
// await askText({ title, label, value, ok, multiline }) → 적은 글(앞뒤 빈칸 뺌) / 그만두면 null.
// 모양·움직임은 askConfirm 과 같은 작은 팝업(화면 가운데, 끌어 옮기기·크기 바꾸기). Enter = 확인(여러 줄 칸은 Ctrl+Enter), Esc = 그만두기
// copyOnly: 복사할 글을 보여 주기만(예전 prompt('아래 글을 복사하세요') 자리) — [복사] 단추
import { el, modal, toast } from './ui.js';

export function askText({ title = '입력', label = '', value = '', ok = '확인', cancel = '취소', multiline = false, maxLength = 1000, copyOnly = false } = {}) {
    return new Promise(resolve => {
        let answered = false;
        let m = null;
        const input = multiline || copyOnly
            ? el('textarea', { rows: copyOnly ? 8 : 4, maxLength: copyOnly ? null : maxLength, readOnly: copyOnly, 'aria-label': label || title })
            : el('input', { type: 'text', maxLength, 'aria-label': label || title });
        input.value = value;
        const done = v => {
            if (answered) return;
            answered = true;
            m?.close();
            resolve(v);
        };
        const submit = () => done(copyOnly ? null : input.value.trim());
        input.addEventListener('keydown', e => {
            if (e.key === 'Enter' && !e.isComposing && (!(multiline || copyOnly) || e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
        });
        const copy = async () => {
            try { await navigator.clipboard.writeText(input.value); toast('복사했습니다'); done(null); } catch { input.select(); toast('글을 고른 뒤 Ctrl+C 로 복사해 주세요', 'info'); }
        };
        const okBtn = copyOnly
            ? el('button.btn.primary', { type: 'button', onclick: copy }, '복사')
            : el('button.btn.primary', { type: 'button', onclick: submit }, ok);
        m = modal({
            title, size: 'small', backdropClose: true,
            body: el('div.modal-pad.ask-text', label ? el('label.field', el('span', label), input) : input),
            foot: [el('button.btn', { type: 'button', onclick: () => done(null) }, copyOnly ? '닫기' : cancel), okBtn],
            onClose: () => { if (!answered) { answered = true; resolve(null); } },
        });
        input.focus();
        if (copyOnly) input.select();
        else input.setSelectionRange?.(input.value.length, input.value.length);
    });
}
