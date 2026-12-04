// 붙여넣기 막기 도우미 하나(서술 칸·표 칸·AI 질문 칸이 같이 씀).
//  - paste·drop·beforeinput(insertFromPaste/insertFromDrop)을 막고 시도를 센다(onPaste).
//  - 한글 조합 중이 아닌데 한 번에 BIG_INPUT 자 넘게 들어오면 '긴 입력'으로 센다(onBig). 삼성 키보드 클립보드처럼
//    paste 이벤트 없이 글이 들어오는 경우를 알아채기 위함 — 막지는 못하고 기록만 한다.
// 이 기록은 선생님이 '확인할 것'으로 보는 참고용이고 감점 근거가 아니다.
import { h } from './dom.js';
import { BIG_INPUT } from './sheet.js';

export function noticeBar() {
    let timer = 0;
    const el = h('p', { class: 'noticeline', role: 'status' });
    return {
        el,
        show(text) {
            el.textContent = text;
            clearTimeout(timer);
            timer = setTimeout(() => { el.textContent = ''; }, 3500);
        },
    };
}

const PASTE_TYPES = /^insertFrom(Paste|PasteAsQuotation|Drop)$/;

// el: textarea·input. opts: {onPaste(), onBig(길이), notice(text)} → {resync()}
export function guardPaste(el, opts = {}) {
    let prev = String(el.value || '').length;
    let composing = false;
    let busy = false; // paste 와 beforeinput 이 연달아 와도 한 번으로 센다
    const attempt = (e) => {
        e.preventDefault();
        if (busy) return;
        busy = true;
        setTimeout(() => { busy = false; }, 0);
        if (opts.onPaste) opts.onPaste();
        if (opts.notice) opts.notice('붙여넣기는 막혀 있어요. 직접 써 주세요.');
    };
    el.addEventListener('paste', attempt);
    el.addEventListener('drop', attempt);
    el.addEventListener('beforeinput', (e) => { if (PASTE_TYPES.test(e.inputType || '')) attempt(e); });
    el.addEventListener('compositionstart', () => { composing = true; });
    el.addEventListener('compositionend', () => { composing = false; prev = String(el.value || '').length; });
    el.addEventListener('input', (e) => {
        const n = String(el.value || '').length;
        const d = n - prev;
        prev = n;
        const type = (e && e.inputType) || '';
        if (!composing && !type.startsWith('insertComposition') && d > BIG_INPUT) {
            if (opts.onBig) opts.onBig(d);
            if (opts.notice) opts.notice('한꺼번에 많은 글이 들어왔어요. 직접 쓴 글이 아니면 선생님께 기록돼요.');
        }
    });
    return { resync() { prev = String(el.value || '').length; } };
}

// AI 답 선택·복사·길게 누르기 메뉴 막기(CSS user-select 와 함께)
export function guardCopy(el) {
    for (const t of ['copy', 'cut', 'contextmenu', 'selectstart', 'dragstart']) el.addEventListener(t, (e) => e.preventDefault());
    el.classList.add('nocopy');
}
