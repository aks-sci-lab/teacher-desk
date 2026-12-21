// 붙여넣기 막기 도우미 하나(서술 칸·표 칸·AI 질문 칸이 같이 씀).
//  - paste·drop·beforeinput(insertFromPaste/insertFromDrop)을 막고 시도를 센다(onPaste).
//  - 삼성 키보드·Gboard 클립보드처럼 paste 이벤트 없이 들어오는 글: 한 번에 단어 2개 이상(띄어쓰기)이면 막고 되돌려 '붙여넣기 시도'로,
//    한글 조합이 아닌데 BIG_INPUT 자 넘게 한꺼번에 들어오면 막고 되돌려 '긴 입력'(onBig)으로 센다(2026-12-16).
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

const PASTE_TYPES = /^insertFrom(Paste|PasteAsQuotation|Drop|YankRing)$/;
const TYPED = /^insert(Text|ReplacementText)$/;

// 이번 입력으로 새로 들어온 글(앞뒤 같은 부분을 뺀 가운데) — pass/self/js/core.js inserted 와 같은 방식
export function inserted(before, after) {
    const a = String(before || ''), b = String(after || '');
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    let j = 0;
    while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    return { text: b.slice(i, b.length - j), at: i };
}
export const wordCount = (t) => String(t || '').split(/\s+/).filter(Boolean).length;

// 키보드 클립보드(삼성 키보드·Gboard 클립보드 칩)는 paste 이벤트 없이 글 입력처럼 들어옴 →
// 한 번에 띄어 쓴 단어가 2개 이상, 또는 한글 조합이 아닌데 BIG_INPUT 자 넘게 들어오면 막고 되돌림
// (선생님 2026-12-16 "붙여넣기는 막혀있는데 클립보드에 있는건 그대로 입력이 가능해"). 자판·한글 조합·자동 완성 한 단어는 한 번에 한 단어라 안 걸림.
// el: textarea·input. opts: {onPaste(), onBig(길이), notice(text)} → {resync()}
export function guardPaste(el, opts = {}) {
    let prev = String(el.value || '');
    let composing = false;
    let busy = false; // paste 와 beforeinput 이 연달아 와도 한 번으로 센다
    let reverting = false;
    const count = (big) => {
        if (busy) return;
        busy = true;
        setTimeout(() => { busy = false; }, 0);
        if (big && opts.onBig) opts.onBig(big);
        else if (opts.onPaste) opts.onPaste();
        if (opts.notice) opts.notice('붙여넣기는 막혀 있어요. 직접 한 단어씩 써 주세요.');
    };
    const attempt = (e) => { e.preventDefault(); count(0); };
    const tooMuch = (t, composingNow) => wordCount(t) >= 2 || (!composingNow && t.length > BIG_INPUT);
    el.addEventListener('paste', attempt);
    el.addEventListener('drop', attempt);
    el.addEventListener('focus', () => { prev = String(el.value || ''); });   // 저장된 답을 화면이 채워 넣은 뒤에도 기준을 맞춤
    el.addEventListener('beforeinput', (e) => {
        prev = String(el.value || '');   // 바로 이 입력 직전 글(프로그램이 바꾼 값도 반영)
        const type = e.inputType || '';
        if (PASTE_TYPES.test(type)) { attempt(e); return; }
        // 클립보드 칩이 글자 입력으로 들어올 때(글이 함께 오면 미리 막음)
        if (TYPED.test(type) && !e.isComposing && typeof e.data === 'string' && tooMuch(e.data, false)) {
            e.preventDefault();
            count(wordCount(e.data) >= 2 ? 0 : e.data.length);
        }
    });
    el.addEventListener('compositionstart', () => { composing = true; });
    el.addEventListener('compositionend', () => { composing = false; });
    el.addEventListener('input', (e) => {
        if (reverting) return;
        const now = String(el.value || '');
        const type = (e && e.inputType) || '';
        const { text, at } = inserted(prev, now);
        const comp = composing || type.startsWith('insertComposition');
        if (text && !type.startsWith('history') && tooMuch(text, comp)) {
            // 이미 들어온 것 → 앞 글로 되돌리고, 칸을 저장하는 다른 처리기도 되돌린 글을 보게 input 을 한 번 더 알림
            if (e && e.stopImmediatePropagation) e.stopImmediatePropagation();
            el.value = prev;
            try { el.setSelectionRange(at, at); } catch (x) { /* 없는 환경 */ }
            count(wordCount(text) >= 2 ? 0 : text.length);
            if (typeof el.dispatchEvent === 'function' && typeof Event === 'function') {
                reverting = true;
                try { el.dispatchEvent(new Event('input', { bubbles: true })); } finally { reverting = false; }
            }
            return;
        }
        prev = now;
    }, true);   // 다른 처리기(칸 저장)보다 먼저
    return { resync() { prev = String(el.value || ''); } };
}

// AI 답 선택·복사·길게 누르기 메뉴 막기(CSS user-select 와 함께)
export function guardCopy(el) {
    for (const t of ['copy', 'cut', 'contextmenu', 'selectstart', 'dragstart']) el.addEventListener(t, (e) => e.preventDefault());
    el.classList.add('nocopy');
}
