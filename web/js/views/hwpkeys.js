// ⌨ 한글 편집기 단축키 — 한글(한컴) 기본 단축키를 e.code 로 봄(한글 입력 상태여도 같은 글쇠로 알아듣게).
// K0(2026-12-14): hwpedit.js 의 key()·KEYS 를 옮김. 편집기(ed)는 hwpedit.js 의 Editor.
// K1(2026-12-14, 선생님 "한컴 단축키만 써"): 한컴 기본 단축키만. 앱에만 있던 Ctrl+M 표 만들기는 빼고(한컴 Ctrl+M 은 글자 색) Ctrl+N,T 로,
// F2 = 찾기·Ctrl+F2 = 찾아 바꾸기(한컴과 같게), Alt+Shift+N 은 형광펜이 아니라 자간 좁게. 계산은 ../hwp/hanops.js.
import { guarded, toast } from '../ui.js';
import * as BL from './hwpblock.js';
import * as MN from './hwpmenu.js';
import * as TT from './hwptext.js';
import * as RCV from './hwprowcol.js';
import * as CLIP from './hwpclip.js';
import * as SYM from './hwpsymbol.js';
import * as EQV from './hwpeq.js';
import * as PG from './hwppage.js';
import * as TV from './hwptable.js';
import { saveAsHwp } from './saveas.js';
import { printHwp, isPrintKey } from './docprint.js';
import * as MV from './hwpmove.js';
import * as CODES from './hwpcodes.js';
import * as TX from '../hwp/textops.js';
import * as HO from '../hwp/hanops.js';
import * as S from '../hwp/selection.js';
import * as C from '../hwp/caret.js';
import { applyPara, paraProps, indentProps, PIC } from '../hwp/core.js';
import { viewKeyOk, viewHint } from '../hwp/viewmode.js';
import { rowColDialog } from './hwpdlg.js';
import { pickLocal } from './hwpedit.js';

// 막대 아래 '⌨ 한글 단축키' 목록 (한컴 기본 단축키 표와 한 줄씩 맞춤)
const APP = '(앱 전용 창에서)';   // 크롬 보통 탭에서는 브라우저가 먼저 가져가는 글쇠
export const KEYS = [
    ['파일', [['Alt+S · Ctrl+S', '저장 (원본은 그대로 새 파일로, 앱이 만든 문서는 이어서)'], ['Alt+V', '다른 이름으로 저장 (폴더·이름 고르기, 원래 파일은 그대로)'], ['Alt+O', '내 PC 에서 불러오기'], ['Ctrl+P', '인쇄']]],
    ['편집', [['드래그 · Shift+방향키', '글자 범위 고르기 (두 번 누르면 낱말, 세 번 누르면 문단)'], ['PageUp · PageDown', '한 화면 위 · 아래로'], ['Ctrl+Home · End', '문서 처음 · 끝으로 (Ctrl+PageUp · PageDown 도)'], ['Ctrl+← · →', '앞 · 다음 낱말로'], ['F3', '블록 설정 — 방향키로 넓히기 (두 번 낱말, 세 번 문단, 네 번 전체)'],
        ['Ctrl+C · X · V', '고른 글 복사 · 잘라내기 · 붙여넣기'], ['Ctrl+A', '칸(또는 본문) 전체 고르기'], ['Ctrl+Z', '되돌리기'], ['Ctrl+Shift+Z', '다시 실행'],
        ['Ctrl+Y', '한 줄 지우기'], ['Alt+Y', '줄 뒤 지우기'], ['Ctrl+Delete · Ctrl+T', `낱말 지우기 · Ctrl+T 는 ${APP}`], ['Ctrl+Backspace', '앞 낱말 지우기 (표 칸에서는 줄 지우기)'],
        ['Enter', '고른 칸 고치기'], ['Tab · Shift+Tab', '다음 칸 · 앞 칸'], ['F2 · Ctrl+F', '찾기 (작은 창, Enter = 다음)'], ['Ctrl+L', '다시 찾기'], ['Ctrl+F2 · Ctrl+H', '찾아 바꾸기'],
        ['Alt+C', '모양 복사 (고른 것 없으면 기억, 고르면 입힘)'], ['Esc', '닫기·고르기 풀기']]],
    ['글자', [['Alt+L', '글자 모양'], ['Ctrl+B · Alt+Shift+B', '진하게'], ['Ctrl+I · Alt+Shift+I', '기울임'], ['Ctrl+U · Alt+Shift+U', '밑줄'],
        ['Alt+Shift+E · Ctrl+]', '글자 크게'], ['Alt+Shift+R · Ctrl+[', '글자 작게'], ['Alt+Shift+N · W', '자간 좁게 · 넓게 (1%씩, -50~50%)'], ['Alt+Shift+J · K', '장평 좁게 · 넓게 (1%씩, 50~200%)'],
        ['Alt+Shift+P · S', '위 첨자 · 아래 첨자 (다시 누르면 보통)'], ['Ctrl+M → K·R·B·D·G·Y·C·W', '글자 색 (검정·빨강·파랑·자주·초록·노랑·청록·흰색)']]],
    ['문단', [['Alt+T', '문단 모양'], ['Ctrl+Shift+M', '양쪽 정렬'], ['Ctrl+Shift+L', '왼쪽 정렬'], ['Ctrl+Shift+C', '가운데 정렬'], ['Ctrl+Shift+R', '오른쪽 정렬'], ['Ctrl+Shift+T', `배분 정렬 ${APP}`],
        ['Alt+Shift+A · Z', '줄 간격 좁게 · 넓게 (10%씩)'], ['Ctrl+F6', '첫 줄 들여쓰기'], ['Ctrl+F5', '첫 줄 내어쓰기'], ['Ctrl+Alt+F6', '왼쪽 여백 늘리기'], ['Ctrl+Alt+F5', '왼쪽 여백 줄이기'],
        ['Ctrl+Enter (본문)', '쪽 나누기'], ['Ctrl+Shift+Insert', '문단 번호'], ['Ctrl+Shift+Delete', '글머리표']]],
    ['입력', [['Ctrl+N → T', `표 만들기 ${APP}`], ['Ctrl+N → I', `그림 넣기 ${APP}`], ['Ctrl+N → M', `수식 넣기 ${APP}`], ['수식 두 번 누르기', '수식 고치기']]],
    ['쪽', [['F7', '편집 용지 (용지 종류·가로/세로·여백)'], ['Ctrl+N → P', `쪽 번호 매기기 ${APP}`], ['Ctrl+N → H', `머리말·꼬리말 ${APP}`]]],
    ['표', [['Alt+Insert', '줄/칸 추가하기 (위·아래·왼·오른, 개수)'], ['Alt+Delete', '줄·칸 지우기'], ['Ctrl+Enter (표 칸)', '아래에 줄 추가'], ['Ctrl+Backspace (표 칸)', '지금 줄 지우기'],
        ['Ctrl+N → A', `표 나누기 (지금 줄부터 아래를 새 표로) ${APP}`], ['Ctrl+N → Z', `표 붙이기 (바로 아래 표와 하나로) ${APP}`], ['Ctrl+N → K (표 칸)', `표/셀 속성 ${APP}`],
        ['F5', '칸 블록 (두 번: 방향키로 넓히기, 세 번: 표 전체) · 칸을 끌어도 블록'], ['블록 → M · S', '셀 합치기 · 셀 나누기'], ['블록 → W · H', '셀 너비 · 높이를 같게'],
        ['블록 → C', '칸 배경색'], ['블록 → L · P', '셀 테두리/배경 · 표/셀 속성 (창 하나 — 선을 눌러 고르기, 제목 줄 반복, 쪽 경계)'],
        ['블록 → Ctrl+Shift+S · A · P', '블록 합계 · 평균 · 곱 (블록 맨 아래 빈 줄·맨 오른쪽 빈 칸에, 숫자를 고치면 다시 계산)'], ['블록 → Delete', '지우기 창 (줄·칸·글만·표)'], ['블록 → Backspace', '고른 칸 글 지우기'], ['블록 → Ctrl+방향키', '칸 크기 (표도 커짐)'], ['블록 → Alt+방향키', '칸 크기 (표 크기 그대로)']]],
    ['보기', [['Ctrl+G → C', '조판 부호 보이기·숨기기 (화면에만)']]],
    ['빠른 메뉴', [['마우스 오른쪽', '누른 곳(글·표 칸·칸 블록·사진)에 맞는 메뉴 — 형광펜·표 만들기도 여기와 왼쪽 단추에']]],
    ['사진 (누른 뒤)', [['두 번 누르기 · Enter', '개체 속성 (크기·배치·자리·여백)'], ['사진 파일 끌어 놓기', '놓은 자리에 넣기'], ['끌기', '놓은 자리로 (다른 쪽으로도)'], ['방향키 · Shift+방향키', '조금씩 옮기기'], ['PageDown · PageUp', '다음·앞 쪽 같은 자리로'], ['Delete', '지우기'], ['Esc', '끄는 중 취소 · 고르기 풀기']]],
];

// 두 글쇠 단축키 (한컴: Ctrl+N 다음 글쇠 = 입력, Ctrl+M 다음 글쇠 = 글자 색, Ctrl+G 다음 글쇠 = 보기). 기다리는 동안 알림으로 다음 글쇠를 보여 줌
const CHORD_MS = 2000;
const LATER = { KeyN: '각주' };
const CHORDS = {
    KeyN: {
        hint: 'Ctrl+N 다음 글쇠 — T 표 만들기 · I 그림 넣기 · M 수식 · P 쪽 번호 · H 머리말·꼬리말 · A 표 나누기 · Z 표 붙이기 · K 표/셀 속성',
        run(ed, c) {
            if (c === 'KeyT') return ed.tableDialog();
            if (c === 'KeyI') return ed.pictureDialog();
            if (c === 'KeyM') return EQV.open(ed);
            if (c === 'KeyP' || c === 'KeyH') return PG.open(ed, c === 'KeyP' ? 'num' : 'head');   // K3 쪽 모양 창
            if (c === 'KeyK') return ed.selPic && ed.curPic() ? MN.picDialog(ed) : TV.open(ed, 'table');   // 한컴 개체 속성 · 표 고치기 (K4b)
            if (c === 'KeyA' || c === 'KeyZ') return (c === 'KeyA' ? RCV.splitTable : RCV.joinTable)(ed);   // K4 한컴 표 나누기·붙이기
            if (LATER[c]) return toast(`${LATER[c]}(Ctrl+N,${c.slice(3)})는 아직 없어요. 곧 넣을게요.`);
            return toast('Ctrl+N 다음에는 T(표)·I(그림)·M(수식)·P(쪽 번호)·H(머리말)·A(표 나누기)·Z(표 붙이기)·K(표/셀 속성)를 누르세요.');
        },
    },
    KeyG: {
        hint: 'Ctrl+G 다음 글쇠 — C 조판 부호 보이기·숨기기',
        run(ed, c) {
            if (c === 'KeyC') return CODES.toggle(ed);
            toast('Ctrl+G 다음에는 C(조판 부호)를 누르세요.');
        },
    },
    KeyM: {
        hint: 'Ctrl+M 다음 글쇠 — 글자 색 K 검정 · R 빨강 · B 파랑 · D 자주 · G 초록 · Y 노랑 · C 청록 · W 흰색',
        run(ed, c) {
            const col = HO.COLOR_KEYS[c];
            if (!col) return toast('Ctrl+M 다음에는 K·R·B·D·G·Y·C·W 로 글자 색을 고르세요.');
            ed.tool(s => ed.applyCharTarget(s, { textColor: col[0] }));
        },
    },
};
// 다음 글쇠를 기다리는 동안 초점을 입력 칸에서 문서로 옮김: 한글 입력 상태면 다음 글쇠(C 등)를 입력기가 먼저 가져가 'ㅊ' 이 쳐지고 단축키가 안 됨
function startChord(ed, kind) {
    const at = Date.now(), back = document.activeElement === ed.ime;
    ed.chord = { kind, at, back };
    if (back) ed.desk.focus({ preventScroll: true });
    setTimeout(() => { if (ed.chord?.at === at) endChord(ed); }, CHORD_MS);
    toast(CHORDS[kind].hint, 'info', CHORD_MS);
}
function endChord(ed) {
    const ch = ed.chord;
    ed.chord = null;
    if (ch?.back && document.activeElement === ed.desk) ed.ime.focus({ preventScroll: true });
    return ch;
}
const MOD = /^(Shift|Control|Alt|Meta|OS)/;

// 한글 조합 중에 누른 단축키는 조합이 끝난 뒤 한 번 다시 (hwpedit.js compositionend 가 부름)
function fakeKey(ed, e) {
    return { code: e.code, key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey, target: ed.ime,
        isComposing: false, keyCode: 0, replayed: true, preventDefault() {}, stopPropagation() {} };
}
export function replayKey(ed) {
    const k = ed.afterCompose;
    ed.afterCompose = null;
    if (k && Date.now() - k.at < 1000) setTimeout(() => editorKey(ed, k.ev), 0);
}

// 글자 한 걸음 (자간·장평) — 끝에 닿으면 알림
function charStep(ed, what, d, group) {
    let stuck = false;
    ed.tool(s => { const p = HO.charStep(ed.curCharProps(s), what, d); if (!p) { stuck = true; return null; } return ed.applyCharTarget(s, p); }, { group });
    if (stuck) toast(what === 'spacing' ? '자간은 -50% ~ 50% 까지예요.' : '장평은 50% ~ 200% 까지예요.');
}

// 커서 자리 지우기 (한 줄·줄 뒤·낱말). 고른 글이 있으면 그것을 지움
function cut(ed, how) {
    if (!ed.caret) return toast('먼저 문서에서 글자를 누르세요.');
    if (ed.hasSel()) return ed.deleteSel();
    const d = ed.doc;
    ed.caretEdit(p => {
        let r;
        if (how === 'line' || how === 'rest') {
            r = HO.lineRange(d, p);
            if (how === 'rest') r = { ...r, start: { ...p }, whole: false };
        } else r = HO.wordRange(d, p, how === 'wordNext');
        if (!r) return how === 'wordNext' ? C.del(d, p) : C.backspace(d, p);   // 문단 끝·처음: 보통 Delete·Backspace 처럼
        const some = !!S.normalize(r.start, r.end);   // 글 없이 수식·그림만 있는 줄도 지울 것이 있음
        const at = some ? S.deleteSelection(d, r.start, r.end) : r.start;
        // 한 줄짜리 문단을 통째로 지웠으면 그 빈 줄도 없앰 (다음 문단이 제 모양 그대로 올라옴)
        if (how === 'line' && r.whole) return HO.dropEmptyPara(d, at) || (some ? at : null);
        return some ? at : null;
    });
}

// F3 블록 설정: 한 번 = 여기서 시작(방향키로 넓힘), 두 번 = 낱말, 세 번 = 문단, 네 번 = 전체
function blockKey(ed) {
    if (!ed.caret) return toast('먼저 문서에서 글자를 누르세요.');
    const b = ed.blockMode && ed.anchor === ed.blockMode.anchor ? ed.blockMode : null;
    const n = b ? Math.min(b.n + 1, 4) : 1;
    let r = null;
    if (n === 1) r = { anchor: { ...ed.caret }, caret: ed.caret };
    else if (n === 2) r = S.wordRange(ed.doc, ed.caret);
    else if (n === 3) r = S.paraRange(ed.doc, ed.caret);
    else r = S.allRange(ed.doc, ed.caret);
    ed.anchor = r.anchor;
    ed.setCaret(r.caret, false, true);
    ed.blockMode = { n, anchor: ed.anchor };
    if (n === 1) toast('블록 설정: 방향키로 넓혀요 (F3 한 번 더 = 낱말 · 문단 · 전체, Esc = 풀기)', 'info', 2500);
}

// 보기 상태로 둔 채 채팅으로 고친 문서도 Ctrl+S 로 저장
const ctrlS = e => (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyS';

// 편집기 칸(pane) 의 keydown 하나로 모든 단축키를 받음
export function editorKey(ed, e) {
    const c = e.code, ctrl = e.ctrlKey || e.metaKey, alt = e.altKey, shift = e.shiftKey;
    const ime = e.target === ed.ime;
    const typing = !ime && e.target.closest('textarea, input, select');
    const go = (fn) => { e.preventDefault(); e.stopPropagation(); guarded(fn)(); };
    if (ed.viewing && !typing && ed.chord?.kind === 'KeyG' && !MOD.test(c || '')) return go(() => { endChord(ed); CHORDS.KeyG.run(ed, c); });   // 미리보기에서도 조판 부호
    if (ed.viewing && !typing && !viewKeyOk(e) && !(ed.dirty && ctrlS(e))) return viewHint(e);   // 미리보기: 고르기·복사·찾기·쪽 넘기기만
    if (ime && (e.isComposing || e.keyCode === 229)) {   // 한글 조합 중인 글쇠는 입력기에 맡김 — 단축키는 조합이 끝난 뒤 한 번
        if ((ctrl || alt) && !MOD.test(c || '')) ed.afterCompose = { at: Date.now(), ev: fakeKey(ed, e) };
        return;
    }
    if (e.replayed && isPrintKey(e)) return go(() => printHwp(ed));   // 조합 중에 누른 Ctrl+P (그 밖에는 docprint.js printKeyAnywhere)
    if (MOD.test(c || '')) return;   // Ctrl·Alt·Shift 만 누른 것 (두 글쇠 단축키를 기다리는 중에도 그대로)
    if (ed.pendingText && !(e.key?.length === 1 && !ctrl && !alt)) ed.flushText();   // 지우기·방향키·단축키 전에 모아 둔 글자 먼저
    // F3 블록: 블록 중 방향키·Home·End 는 Shift 를 누른 것처럼 넓힘
    const blk = ed.blockMode && ed.anchor === ed.blockMode.anchor && ed.caret;
    if (blk && !ctrl && !alt && /^(Arrow|Home|End|Page)/.test(c)) { ed.caretKey({ key: e.key, shiftKey: true }, go); ed.blockMode.anchor = ed.anchor; return; }
    const far = ime && ed.caret && ctrl && !alt && MV.ctrlMove(ed, c, shift || !!blk);   // 문서 처음·끝·낱말로
    if (far) { go(far); if (blk) ed.blockMode.anchor = ed.anchor; return; }
    if (c !== 'F3') ed.blockMode = null;
    if (ime && ed.caret && !ctrl && !alt && c !== 'F3' && c !== 'F2' && ed.caretKey(e, go)) return;
    // 어디서든 (글 고치는 칸 안에서도)
    if ((ctrl && !alt && c === 'KeyS' && !(shift && ed.cellBlock)) || (alt && !ctrl && !shift && c === 'KeyS')) return go(() => ed.save());   // 칸 블록 Ctrl+Shift+S = 블록 합계
    if (typing) return;
    if (ed.cellBlock && BL.key(ed, e, go)) return;   // 0.6.117 칸 블록 글쇠 (M·S·W·H·C·Delete 지우기 창·Backspace 글 지우기·방향키·Ctrl/Alt+방향키·F5·Esc)
    const ch = endChord(ed);
    if (ch && Date.now() - ch.at < CHORD_MS && !alt) return go(() => CHORDS[ch.kind].run(ed, c));
    if (alt && !ctrl && !shift) {
        const m = { KeyV: () => saveAsHwp(ed), KeyO: () => pickLocal(), KeyL: () => ed.charDialog(), KeyT: () => ed.paraDialog(), KeyC: () => TT.formatCopy(ed),
            KeyY: () => cut(ed, 'rest'), Insert: () => rowColDialog(ed, true), Delete: () => rowColDialog(ed, false) }[c];
        if (m) return go(m);
    }
    if (alt && shift && !ctrl) {
        const g = `Alt+Shift+${c}`;   // 같은 글쇠를 잇달아 누르면 되돌리기 한 번
        if (c === 'KeyE' || c === 'KeyR') return go(() => ed.tool(s => ed.bump(s, c === 'KeyE' ? 1 : -1), { group: g }));
        if (c === 'KeyN' || c === 'KeyW') return go(() => charStep(ed, 'spacing', c === 'KeyW' ? 1 : -1, g));
        if (c === 'KeyJ' || c === 'KeyK') return go(() => charStep(ed, 'ratio', c === 'KeyK' ? 1 : -1, g));
        if (c === 'KeyP' || c === 'KeyS') return go(() => ed.tool(s => ed.applyCharTarget(s, HO.scriptToggle(ed.curCharProps(s), c === 'KeyP' ? 'superscript' : 'subscript'))));
        if (c === 'KeyA' || c === 'KeyZ') return go(() => ed.tool(s => { const p = HO.lineStep(paraProps(ed.doc, s), c === 'KeyZ' ? 1 : -1); return p ? applyPara(ed.doc, s, p) : null; }, { group: g }));
        const k = { KeyB: 'bold', KeyI: 'italic', KeyU: 'underline' }[c];
        if (k) return go(() => ed.tool(s => ed.applyCharTarget(s, { [k]: !ed.curCharProps(s)[k] })));
    }
    if (ctrl && alt && !shift && c === 'KeyV') return go(() => CLIP.pickPaste(ed));   // 한컴: Ctrl+Alt+V 골라 붙이기
    if (ctrl && !shift && (c === 'F6' || c === 'F5')) {   // 한글: Ctrl+F6/F5 첫 줄 들여·내어쓰기, Ctrl+Alt+F6/F5 왼쪽 여백 늘리기·줄이기
        const what = alt ? (c === 'F6' ? 'more' : 'less') : (c === 'F6' ? 'in' : 'out');
        return go(() => ed.tool(s => applyPara(ed.doc, s, indentProps(ed.doc, s, what))));
    }
    if (ctrl && !alt) {
        if (c === 'KeyA' && !shift && ed.caret) return go(() => ed.selectAll());
        if ((c === 'KeyC' || c === 'KeyX') && !shift && (ed.hasSel() || ed.cellBlock)) return go(() => CLIP.copy(ed, c === 'KeyX'));   // K2: 글+HTML(표 그대로)
        if (c === 'F10' && !shift) return go(() => SYM.open(ed));   // 한컴: Ctrl+F10 문자표
        if (c === 'KeyZ') return go(() => (shift ? ed.redo() : ed.undo()));
        if (CHORDS[c] && !shift) { e.preventDefault(); e.stopPropagation(); return startChord(ed, c); }
        if ((c === 'KeyF' || c === 'KeyH' || c === 'F2') && !shift) return go(() => TT.findPanel(ed, c !== 'KeyF'));   // 한컴: Ctrl+F 찾기, Ctrl+F2·Ctrl+H 찾아 바꾸기
        if (c === 'KeyL' && !shift) return go(() => TT.findAgain(ed));
        if (c === 'KeyY' && !shift) return go(() => cut(ed, 'line'));
        if ((c === 'KeyT' || c === 'Delete') && !shift) return go(() => cut(ed, 'wordNext'));
        if (c === 'Backspace' && !shift) return go(() => (ed.caret?.cell ? RCV.run(ed, 'row') : cut(ed, 'wordPrev')));   // 한컴: 표 칸에서는 줄 지우기
        if (shift && (c === 'Insert' || c === 'Delete')) return go(() => ed.tool(s => TX.setHead(ed.doc, s, c === 'Insert' ? 'Number' : 'Bullet')));
        if (!shift) {
            const k = { KeyB: 'bold', KeyI: 'italic', KeyU: 'underline' }[c];
            if (k) return go(() => ed.tool(s => ed.applyCharTarget(s, { [k]: !ed.curCharProps(s)[k] })));
            if (c === 'BracketRight' || c === 'BracketLeft') return go(() => ed.tool(s => ed.bump(s, c === 'BracketRight' ? 1 : -1), { group: `Ctrl+${c}` }));
            if (c === 'Enter' && (ed.caret?.cell || ed.curSlot()?.table != null)) return go(() => RCV.insert(ed, 'below'));   // K4: 합친 칸 표·표 속 표도
            if ((c === 'Enter' || c === 'NumpadEnter') && ed.caret && !ed.caret.cell) return go(() => TT.pageBreak(ed));   // 0.6.119 한글: 본문 Ctrl+Enter = 쪽 나누기
        } else {
            const k = ed.cellBlock && { KeyS: 'SUM', KeyA: 'AVG', KeyP: 'PRODUCT' }[c];   // K4b 한컴 블록 합계·평균·곱
            if (k) return go(() => TV.calc(ed, k));
            const a = { KeyM: 'justify', KeyL: 'left', KeyC: 'center', KeyR: 'right', KeyT: 'distribute' }[c];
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
    if (c === 'F3' && !shift) return go(() => blockKey(ed));
    if (c === 'F2' && !shift) return go(() => TT.findPanel(ed, false));   // 한컴: F2 = 찾기
    if (c === 'F7' && !shift) return go(() => PG.open(ed, 'paper'));   // 한컴: F7 = 편집 용지 (K3, 크롬 캐럿 브라우징보다 먼저)
    if (c === 'Escape') { ed.closeBox(); ed.mark(); return; }
    if (c === 'Enter' || c === 'NumpadEnter') { if (ed.cur) return go(() => ed.caretToSlot(ed.curSlot())); return; }
    if (c === 'Tab') {
        const vis = ed.slots.filter(x => x.kind !== 'frame' && !x.isLabel);
        const i = vis.findIndex(x => x.key === ed.cur);
        const n = vis[(i + (shift ? -1 : 1) + vis.length) % vis.length];
        if (n) return go(() => ed.select(n.key, true));
    }
    const dir = { ArrowDown: 'down', ArrowUp: 'up', ArrowLeft: 'left', ArrowRight: 'right' }[c];
    if (dir) { const n = ed.nearest(dir); if (n) go(() => ed.select(n.key, true)); }
}

// 12-15 전체 점검 고-8: 초점이 편집 칸 밖(오른쪽 '새로 시작' 칸·왼쪽 막대 등)에 있으면 Ctrl+S 가 아무 일도 안 하고
// 크롬은 '페이지를 다른 이름으로 저장' 창을 띄웠음 → 이 편집기가 화면에 보이면 브라우저 창 대신 이 문서를 저장(고친 것이 있을 때만).
// 편집 칸 안의 Ctrl+S 는 editorKey 가 먼저 받아 멈추므로 여기까지 오지 않음. 팝업 안·미리보기(읽기 전용)는 그대로.
export function saveKeyAnywhere(ed) {
    const onKey = e => {
        if (!ed.pane.isConnected) return document.removeEventListener('keydown', onKey);
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.code !== 'KeyS' || e.defaultPrevented) return;
        if (!ed.pane.offsetParent || (ed.viewing && !ed.dirty) || !ed.doc || e.target.closest?.('.modal')) return;
        e.preventDefault();
        if (ed.dirty) guarded(() => ed.save())();
    };
    document.addEventListener('keydown', onKey);
}
