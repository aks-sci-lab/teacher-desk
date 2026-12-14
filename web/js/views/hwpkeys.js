// ⌨ 한글 편집기 단축키 — 한글(한컴) 기본 단축키를 e.code 로 봄(한글 입력 상태여도 같은 글쇠로 알아듣게).
// K0(2026-12-14): hwpedit.js 의 key()·KEYS 를 동작 그대로 옮김. 편집기(ed)는 hwpedit.js 의 Editor.
import { guarded, toast } from '../ui.js';
import * as BL from './hwpblock.js';
import * as MN from './hwpmenu.js';
import * as TT from './hwptext.js';
import * as TX from '../hwp/textops.js';
import { applyPara, indentProps, TABLE, PIC } from '../hwp/core.js';
import { viewKeyOk, viewHint } from '../hwp/viewmode.js';
import { rowColDialog } from './hwpdlg.js';
import { pickLocal } from './hwpedit.js';

// 막대 아래 '⌨ 한글 단축키' 목록
export const KEYS = [
    ['파일', [['Alt+S · Ctrl+S', '저장 (원본은 그대로, _고침 새 파일)'], ['Alt+V', '다른 이름으로 저장 (내 PC 로 받기)'], ['Alt+O', '내 PC 에서 불러오기']]],
    ['편집', [['드래그 · Shift+방향키', '글자 범위 고르기 (두 번 누르면 낱말, 세 번 누르면 문단)'], ['Ctrl+C · X · V', '고른 글 복사 · 잘라내기 · 붙여넣기'], ['Ctrl+A', '칸(또는 본문) 전체 고르기'], ['Ctrl+Z', '되돌리기'], ['Ctrl+Shift+Z', '다시 실행'], ['Enter · F2', '고른 칸 고치기'], ['Tab · Shift+Tab', '다음 칸 · 앞 칸'], ['Ctrl+F · Ctrl+F2', '찾기 (작은 창, Enter = 다음)'], ['Ctrl+H', '찾아 바꾸기'], ['Alt+C', '모양 복사 (고른 것 없으면 기억, 고르면 입힘)'], ['Esc', '닫기·고르기 풀기']]],
    ['글자', [['Alt+L', '글자 모양'], ['Ctrl+B', '진하게'], ['Ctrl+I', '기울임'], ['Ctrl+U', '밑줄'], ['Alt+Shift+E · Ctrl+]', '글자 크게'], ['Alt+Shift+R · Ctrl+[', '글자 작게'], ['Alt+Shift+N', '형광펜 (다시 누르면 지움)']]],
    ['문단', [['Alt+T', '문단 모양'], ['Ctrl+Shift+M', '양쪽 정렬'], ['Ctrl+Shift+L', '왼쪽 정렬'], ['Ctrl+Shift+C', '가운데 정렬'], ['Ctrl+Shift+R', '오른쪽 정렬'],
        ['Ctrl+F6', '첫 줄 들여쓰기'], ['Ctrl+F5', '첫 줄 내어쓰기'], ['Ctrl+Alt+F6', '왼쪽 여백 늘리기'], ['Ctrl+Alt+F5', '왼쪽 여백 줄이기'], ['Ctrl+Enter (본문)', '쪽 나누기'], ['Ctrl+Shift+Insert', '문단 번호'], ['Ctrl+Shift+Delete', '글머리표']]],
    ['표', [['Ctrl+M', '표 만들기'], ['Alt+Insert', '줄·칸 추가'], ['Alt+Delete', '줄·칸 지우기'], ['Ctrl+Enter (표 칸)', '아래에 줄 추가'],
        ['F5', '칸 블록 (두 번: 방향키로 넓히기, 세 번: 표 전체) · 칸을 끌어도 블록'], ['블록 → M · S', '셀 합치기 · 셀 나누기'], ['블록 → W · H', '셀 너비 · 높이를 같게'],
        ['블록 → C', '칸 배경색'], ['블록 → Delete', '지우기 창 (줄·칸·글만·표)'], ['블록 → Backspace', '고른 칸 글 지우기'], ['블록 → Ctrl+방향키', '칸 크기 (표도 커짐)'], ['블록 → Alt+방향키', '칸 크기 (표 크기 그대로)']]],
    ['빠른 메뉴', [['마우스 오른쪽', '누른 곳(글·표 칸·칸 블록·사진)에 맞는 메뉴']]],
    ['사진 (누른 뒤)', [['두 번 누르기 · Enter', '개체 속성 (크기·배치·자리·여백)'], ['사진 파일 끌어 놓기', '놓은 자리에 넣기'], ['끌기', '놓은 자리로 (다른 쪽으로도)'], ['방향키 · Shift+방향키', '조금씩 옮기기'], ['PageDown · PageUp', '다음·앞 쪽 같은 자리로'], ['Delete', '지우기'], ['Esc', '끄는 중 취소 · 고르기 풀기']]],
];

// 편집기 칸(pane) 의 keydown 하나로 모든 단축키를 받음
export function editorKey(ed, e) {
    const c = e.code, ctrl = e.ctrlKey || e.metaKey, alt = e.altKey, shift = e.shiftKey;
    const ime = e.target === ed.ime;
    const typing = !ime && e.target.closest('textarea, input, select');
    const go = (fn) => { e.preventDefault(); e.stopPropagation(); guarded(fn)(); };
    if (ed.viewing && !typing && !viewKeyOk(e)) return viewHint(e);   // 미리보기: 고르기·복사·찾기·쪽 넘기기만
    if (ime && (e.isComposing || e.keyCode === 229)) return;   // 한글 조합 중인 글쇠는 입력기에 맡김
    if (ed.pendingText && !(e.key?.length === 1 && !ctrl && !alt)) ed.flushText();   // 지우기·방향키·단축키 전에 모아 둔 글자 먼저
    if (ime && ed.caret && !ctrl && !alt && ed.caretKey(e, go)) return;
    // 어디서든 (글 고치는 칸 안에서도)
    if ((ctrl && !alt && c === 'KeyS') || (alt && !ctrl && !shift && c === 'KeyS')) return go(() => ed.save());
    if (typing) return;
    if (ed.cellBlock && BL.key(ed, e, go)) return;   // 0.6.117 칸 블록 글쇠 (M·S·W·H·C·Delete 지우기 창·Backspace 글 지우기·방향키·Ctrl/Alt+방향키·F5·Esc)
    if (ed.chord && Date.now() - ed.chord < 1500 && c === 'KeyT') { ed.chord = 0; return go(() => ed.tableDialog()); }
    ed.chord = 0;
    if (alt && !ctrl && !shift) {
        const m = { KeyV: () => ed.downloadCopy(), KeyO: () => pickLocal(), KeyL: () => ed.charDialog(), KeyT: () => ed.paraDialog(), KeyC: () => TT.formatCopy(ed),
            Insert: () => rowColDialog(ed, true), Delete: () => rowColDialog(ed, false) }[c];
        if (m) return go(m);
    }
    if (alt && shift && !ctrl && c === 'KeyN') return go(() => TT.highlight(ed));
    if (alt && shift && !ctrl && (c === 'KeyE' || c === 'KeyR')) return go(() => ed.tool(s => ed.bump(s, c === 'KeyE' ? 1 : -1)));
    if (ctrl && !shift && (c === 'F6' || c === 'F5')) {   // 한글: Ctrl+F6/F5 첫 줄 들여·내어쓰기, Ctrl+Alt+F6/F5 왼쪽 여백 늘리기·줄이기
        const what = alt ? (c === 'F6' ? 'more' : 'less') : (c === 'F6' ? 'in' : 'out');
        return go(() => ed.tool(s => applyPara(ed.doc, s, indentProps(ed.doc, s, what))));
    }
    if (ctrl && !alt) {
        if (c === 'KeyA' && !shift && ed.caret) return go(() => ed.selectAll());
        if (c === 'KeyC' && !shift && ed.hasSel()) return go(() => ed.copySelection(false));
        if (c === 'KeyX' && !shift && ed.hasSel()) return go(() => ed.copySelection(true));
        if (c === 'KeyZ') return go(() => (shift ? ed.redo() : ed.undo()));
        if (c === 'KeyN' && !shift) { e.preventDefault(); ed.chord = Date.now(); return; }
        if (c === 'KeyM' && !shift) return go(() => ed.tableDialog());   // 선생님 한글: 표 만들기 = Ctrl+M
        if ((c === 'KeyF' || c === 'F2') && !shift) return go(() => TT.findPanel(ed, false));   // 0.6.119 한글: Ctrl+F2·Ctrl+F 찾기, Ctrl+H 찾아 바꾸기
        if (c === 'KeyH' && !shift) return go(() => TT.findPanel(ed, true));
        if (shift && (c === 'Insert' || c === 'Delete')) return go(() => ed.tool(s => TX.setHead(ed.doc, s, c === 'Insert' ? 'Number' : 'Bullet')));
        if (!shift) {
            const k = { KeyB: 'bold', KeyI: 'italic', KeyU: 'underline' }[c];
            if (k) return go(() => ed.tool(s => ed.applyCharTarget(s, { [k]: !ed.curCharProps(s)[k] })));
            if (c === 'BracketRight' || c === 'BracketLeft') return go(() => ed.tool(s => ed.bump(s, c === 'BracketRight' ? 1 : -1)));
            if (c === 'Enter' && ed.curSlot()?.table != null) return go(() => ed.tool(s => TABLE.rowBelow(ed.doc, s)));
            if ((c === 'Enter' || c === 'NumpadEnter') && ed.caret && !ed.caret.cell) return go(() => TT.pageBreak(ed));   // 0.6.119 한글: 본문 Ctrl+Enter = 쪽 나누기
        } else {
            const a = { KeyM: 'justify', KeyL: 'left', KeyC: 'center', KeyR: 'right' }[c];
            if (a) return go(() => ed.tool(s => applyPara(ed.doc, s, { alignment: a })));
        }
    }
    if (ctrl || alt) return;
    if (ed.selPic && ed.curPic()) {
        if (c === 'Escape') { ed.selectPic(null); return; }
        if (c === 'Enter' || c === 'NumpadEnter') return go(() => MN.picDialog(ed));   // 한글: 개체 고르고 Enter = 개체 속성
        if (c === 'Delete' || c === 'Backspace') {
            return go(() => { ed.picEdit(p => PIC.remove(ed.doc, p), false); toast('사진을 지웠어요 (Ctrl+Z 로 되돌릴 수 있어요).', 'ok'); });
        }
        const step = shift ? 28 : 6;
        const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[c];
        if (mv) return go(() => ed.movePic(mv[0], mv[1]));
        // 0.6.104: PageDown·PageUp = 그림을 다음·앞 쪽의 같은 자리로
        if (c === 'PageDown' || c === 'PageUp') {
            return go(() => {
                const p = ed.curPic(), to = p.page + (c === 'PageDown' ? 1 : -1);
                if (to < 0 || to >= ed.pageCache.length) return toast(to < 0 ? '첫 쪽이에요.' : '마지막 쪽이에요.');
                const r = ed.movePicToPage(to, p.x, p.y);
                if (r?.picKey) ed.pane.querySelector(`.hwp-pic-hit[data-pic="${CSS.escape(r.picKey)}"]`)?.scrollIntoView({ block: 'center' });
            });
        }
    }
    if (c === 'F5') return go(() => BL.start(ed, 1));
    if (c === 'Escape') { ed.closeBox(); ed.mark(); return; }
    if (c === 'Enter' || c === 'F2' || c === 'NumpadEnter') { if (ed.cur) return go(() => ed.caretToSlot(ed.curSlot())); return; }
    if (c === 'Tab') {
        const vis = ed.slots.filter(x => x.kind !== 'frame' && !x.isLabel);
        const i = vis.findIndex(x => x.key === ed.cur);
        const n = vis[(i + (shift ? -1 : 1) + vis.length) % vis.length];
        if (n) return go(() => ed.select(n.key, true));
    }
    const dir = { ArrowDown: 'down', ArrowUp: 'up', ArrowLeft: 'left', ArrowRight: 'right' }[c];
    if (dir) { const n = ed.nearest(dir); if (n) go(() => ed.select(n.key, true)); }
}
