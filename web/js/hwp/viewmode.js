// 미리보기(보기 상태) — 선생님 12-09 "미리보기에서는 편집창 안띄우기".
// 업무 폴더·찾기·쪽지 첨부에서 [열기]로 띄운 한글 문서 창은 문서만 넓게 보여 줌: 왼쪽 편집 칸·눈금자·칸 너비 손잡이·커서 없음,
// 글자 넣기·지우기·붙여 넣기·그림 옮기기는 막고 고르기·복사·찾기·쪽 넘기기만. 고치려면 창 머리 [✎ 고치기] 또는 문서를 두 번 누름.
import { el, toast } from '../ui.js';

// 보기 상태에서도 되는 글쇠: 방향·쪽 넘기기(Shift 로 고르기)·Ctrl+C·Ctrl+A·찾기(F2·Ctrl+F)·조판 부호(Ctrl+G,C)·다시 찾기(Ctrl+L)·블록(F3)·Esc
const MOVE = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Escape']);
export function viewKeyOk(e) {
    const ctrl = e.ctrlKey || e.metaKey;
    if (MOVE.has(e.key)) return !e.altKey;
    if ((e.code === 'F2' || e.code === 'F3') && !ctrl && !e.altKey && !e.shiftKey) return true;
    return ctrl && !e.altKey && !e.shiftKey && ['KeyC', 'KeyA', 'KeyF', 'KeyL', 'KeyG'].includes(e.code);
}

// 막은 글쇠를 누르면 한 번씩만 알려 줌 (5초 안 되풀이는 말 없이)
let hintAt = 0;
export function viewHint(e) {
    const edit = e.key?.length === 1 || ['Backspace', 'Delete', 'Enter', 'Tab'].includes(e.key) || e.ctrlKey || e.metaKey || e.altKey;
    if (!edit || ['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
    e.preventDefault();
    if (Date.now() - hintAt < 5000) return;
    hintAt = Date.now();
    toast('미리보기예요. 고치려면 위 [✎ 고치기]를 누르거나 문서를 두 번 누르세요.', '', 4000);
}

// 창 머리 단추 (docwin.js 의 o.tool). 누를 때마다 보기 ↔ 고치기
export function viewButton(getEditor) {
    return el('button.dw-send.dw-view', { type: 'button', onclick: () => { const ed = getEditor(); ed?.setViewing(!ed.viewing); } }, '✎ 고치기');
}

// failed = 파일을 못 엶: 고칠 글이 없으니 누를 수 없게 (12-28, 빈 편집 칸으로 바뀌던 것)
export function drawViewButton(b, viewing, failed = false) {
    if (!b) return;
    b.disabled = failed;
    b.textContent = viewing ? '✎ 고치기' : '👁 보기만';
    b.title = failed ? '파일을 열지 못해 고칠 수 없어요' : viewing ? '왼쪽 편집 칸을 열고 문서를 고칩니다 (문서를 두 번 눌러도 돼요)' : '편집 칸을 닫고 문서만 넓게 봅니다 (고친 내용은 그대로)';
    b.classList.toggle('on', !viewing);
}
