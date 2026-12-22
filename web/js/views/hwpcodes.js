// 조판 부호 보이기 (한컴 Ctrl+G,C, 선생님 2026-12-22 "ctrl gc 버튼으로 조판부호 보게 하는것도 추가")
// 줄 끝 ↵ · 띄어쓰기 ∨ · [표]·[머리말] 같은 표시를 엔진이 쪽 그림(SVG)에만 그림 — 글자 자리·쪽 나눔·저장 파일은 그대로(엔진에서 잼).
import { toast } from '../ui.js';

// 문서를 새로 읽었을 때(판 되돌리기) 켜 둔 상태를 다시 알려 줌
export function apply(ed) {
    if (ed.codes) ed.doc.setShowControlCodes(true);
}

export function toggle(ed) {
    if (!ed.doc) return;
    ed.flushTyping();
    ed.codes = !ed.codes;
    ed.doc.setShowControlCodes(ed.codes);
    for (const c of ed.pageCache || []) if (!c.unrendered) c.stale = true;
    ed.ensureVisiblePages();   // 보이는 쪽은 바로, 나머지는 천천히
    ed.laterPages();
    ed.refreshTools();
    toast(ed.codes ? '조판 부호를 보여 줘요 (화면에만, 저장 파일은 그대로). Ctrl+G, C 를 다시 누르면 숨겨요.' : '조판 부호를 숨겼어요.', 'info', 2500);
}
