// 한글 편집기 수식 창 (2026-12-29, 선생님 "한글 문서 작성에서 수식 입력 되게 해줘"): 한컴 Ctrl+N,M · 막대 [입력] · 있는 수식 두 번 누르기.
// 틀을 누르면 빈칸(□)이 든 식이 들어가고, Tab(또는 미리 보기의 □ 누르기)으로 빈칸을 옮겨 다니며 채움 — 문법을 몰라도 되게.
// 식은 LaTeX 로 쓰고 문서에는 한컴 수식으로 들어감(../hwp/eqlatex.js). 한컴 수식 글을 바로 쓰고 싶으면 아래 [한컴 수식].
// 미리 보기는 문서를 그리는 엔진이 그대로 그림. 문서에 넣고 고치기는 ../hwp/equation.js, 수식 글 다루기는 ../hwp/eqscript.js.
import { slanted } from '../hwp/eqfont.js';
import { el, toast } from '../ui.js';
import { editDialog } from '../edkit/dialog.js';
import * as EQ from '../hwp/equation.js';
import * as T from '../hwp/eqscript.js';
import * as TEX from '../hwp/eqlatex.js';
import * as S from '../hwp/selection.js';
import { fitAt } from '../hwp/fitpages.js';

const PREVIEW = 1800;   // 미리 보기 글자 크기 (1/100pt)
const HWP = { ...T, script: s => s.trim(), advice: () => '', hint: 'F=ma' }, LATEX = { ...TEX, hint: '\\frac{1}{2}mv^2' };
const MODE_KEY = 'desk.hwp.eqmode';   // 쓰는 말 기억 (이 PC 만)
const liked = () => { try { return localStorage.getItem(MODE_KEY) === 'hwp' ? HWP : LATEX; } catch { return LATEX; } };

// 막대·단축키: 수식 하나를 골라 두었으면 고치기, 아니면 커서 자리에 넣기 (고른 짧은 글은 식으로 바꿈)
export function open(ed) {
    if (ed.viewing) return toast('미리보기에서는 수식을 넣을 수 없어요.');
    if (!ed.caret) return toast('수식을 넣을 자리를 먼저 누르세요.');
    const ref = ed.hasSel() && EQ.eqSelected(ed.doc, ed.anchor, ed.caret);
    if (ref) return edit(ed, ref);
    const text = ed.hasSel() ? S.selectedText(ed.doc, ed.anchor, ed.caret) : '';
    if (/\n/.test(text) || text.length > 200) return toast('한 줄 안의 짧은 글만 식으로 바꿀 수 있어요.');
    const cp = ed.curCharProps(ed.curSlot());
    dialog(ed, null, { script: text.trim(), size: cp.fontSize || 1000, color: EQ.colorNo(cp.textColor) });
}
export function edit(ed, ref) {
    ed.anchor = null;
    ed.setCaret(ref.end);
    dialog(ed, ref, EQ.readEq(ed.doc, ref));
}
// 문서 위 그 자리(마우스)의 수식
export function refAt(ed, e) {
    const at = ed.doc && ed.pageAtClient(e.clientX, e.clientY);
    return at ? EQ.eqAt(ed.doc, at.page, at.x, at.y) : null;
}
// 수식 두 번 누르기 = 고치기 (미리보기·댓글 다는 중이면 그대로)
export function bind(ed) {
    ed.desk.addEventListener('dblclick', e => {
        if (ed.viewing || !e.target.closest('.hwp-page') || e.target.closest('.hwp-pic-hit, .hwp-box, button, input, textarea')) return;
        const ref = refAt(ed, e);
        if (ref) { ed.stopDrag?.(); edit(ed, ref); }
    });
}

// 엔진이 만든 그림 글 → 그림 요소 (글로 끼우지 않고 SVG 로 읽음)
function draw(ed, script, size = PREVIEW) {
    const svg = new DOMParser().parseFromString(slanted(ed.doc.renderEquationPreview(script, size, 0)), 'image/svg+xml').documentElement;
    if (svg.nodeName !== 'svg' || !parseFloat(svg.getAttribute('width'))) return null;
    return document.importNode(svg, true);
}
// 미리 보기에서 누른 □ 가 수식 글의 몇 번째 □ 인지: 하나씩 ■ 로 바꿔 그려 같은 자리에 오는 것
function blankOf(ed, mode, script, node) {
    const same = n => n.getAttribute('x') === node.getAttribute('x') && n.getAttribute('y') === node.getAttribute('y');
    for (let k = 0; k < T.blanks(script); k++) {
        const i = T.blankAt(script, k), svg = draw(ed, mode.script(`${script.slice(0, i)}■${script.slice(i + 1)}`));
        if (svg && [...svg.querySelectorAll('text')].some(n => n.textContent === '■' && same(n))) return i;
    }
    return -1;
}

// 문서에 있던 수식을 LaTeX 로. 바꾼 것이 같은 모양으로 안 그려지면 null (그때는 한컴 수식 글 그대로 고침)
function asLatex(ed, script) {
    const pic = s => new XMLSerializer().serializeToString(draw(ed, s) || document.createElement('i'));
    try { const t = TEX.toLatex(script); return !script.trim() || pic(script) === pic(TEX.script(t)) ? t : null; } catch { return null; }
}

function dialog(ed, ref, was) {
    let m = null, done = false, warned = '';
    const box = el('textarea.hwp-eq-in', { rows: 2, spellcheck: false, 'aria-label': '수식', placeholder: '위의 틀을 누르거나 그냥 치세요. 예: F=ma' });
    // was.script: 문서의 한컴 수식 글(ref) 또는 고른 글, was.draft: 쓰다 만 것 { mode, text }
    let mode = was.draft?.mode || liked();
    const first = mode === LATEX && ref ? asLatex(ed, was.script) : was.script;
    if (first === null && !was.draft) mode = HWP;
    box.value = was.draft?.text ?? first ?? was.script;
    const start = box.value;
    const view = el('div.hwp-eq-view', { 'aria-label': '미리 보기' }), msg = el('div.hwp-eq-msg', { role: 'status' });
    const size = el('input', { type: 'number', min: 4, max: 100, step: 0.5, value: was.size / 100, 'aria-label': '수식 글자 크기 (pt)' });
    const say = (text, bad = false) => { msg.textContent = text; msg.classList.toggle('bad', bad); };

    const refresh = () => {
        const s = box.value, n = T.blanks(s), rows = mode.rowsAt(s, box.selectionStart);
        let svg = null;
        try { svg = s.trim() && draw(ed, mode.script(s)); } catch { /* 아직 덜 쓴 식 */ }
        for (const t of svg ? svg.querySelectorAll('text') : []) if (t.textContent === T.BLANK) t.classList.add('blank');
        view.replaceChildren(svg || el('span.muted', s.trim() ? '아직 그릴 수 없어요' : '여기에 식 모양이 보여요'));
        const bad = mode.problem(s), tip = mode.advice(s);
        addBtn.hidden = !rows;
        say(bad || tip || (n ? `빈칸 □ ${n}곳 — Tab 으로 다음 빈칸 (□ 를 눌러도 돼요)` : rows ? 'Enter 다음 줄 · Ctrl+Enter 넣기' : ''), !!bad);
    };
    // 넣은 글을 되돌릴 수 있게(Ctrl+Z) 브라우저 입력으로 바꿔 넣음
    const apply = r => {
        const old = box.value;
        let a = 0, b = 0;
        while (a < old.length && a < r.text.length && old[a] === r.text[a]) a++;
        while (b < old.length - a && b < r.text.length - a && old.at(-1 - b) === r.text.at(-1 - b)) b++;
        box.focus();
        box.setSelectionRange(a, old.length - b);
        const put = r.text.slice(a, r.text.length - b);
        if (!(put ? document.execCommand('insertText', false, put) : a === old.length - b || document.execCommand('delete')) || box.value !== r.text) box.value = r.text;
        box.setSelectionRange(r.start, r.end);
        refresh();
    };
    const sel = () => [box.value, box.selectionStart, box.selectionEnd];
    const goBlank = back => { const i = T.nextBlank(...sel(), back); if (i < 0) return false; box.focus(); box.setSelectionRange(i, i + 1); refresh(); return true; };
    const newRow = () => { const r = mode.addRow(box.value, box.selectionStart); if (r) apply(r); return !!r; };
    const addBtn = el('button.btn.small', { type: 'button', hidden: true, onclick: newRow }, '＋ 줄 더하기');

    // 틀 단추: 이름은 풍선, 모양은 엔진이 그린 그대로
    const frameBtn = ([name, frame, post]) => {
        const b = el('button.hwp-sym-ch.hwp-eq-frame', { type: 'button', title: name, 'aria-label': name, onclick: () => apply(T.putFrame(...sel(), frame, post)) });
        const pic = draw(ed, mode.script((post ? `x ${frame}` : frame).replace('@', T.BLANK)), 1000);
        b.append(pic || name);
        return b;
    };
    const wordBtn = ([ch, word]) => el('button.hwp-sym-ch', { type: 'button', title: `${ch} (${word})`, onclick: () => apply(T.putWord(...sel(), word)) }, ch);
    const unitBtn = ([ch, frame, post]) => el('button.hwp-sym-ch.hwp-eq-unit', { type: 'button', title: `단위 ${ch}`, onclick: () => apply(T.putFrame(...sel(), frame, post)) }, ch);
    const groups = [['그리스 문자', 'GREEK', wordBtn], ['기호', 'SIGNS', wordBtn], ['단위', 'UNITS', unitBtn], ['여러 줄·적분·행렬', 'MORE', frameBtn]];
    const grid = el('div.hwp-sym-grid.hwp-eq-more');
    let shown = 0;
    const show = i => { shown = i; chips.forEach((c, k) => c.classList.toggle('on', k === i)); grid.classList.toggle('big', i === 3); grid.replaceChildren(...mode[groups[i][1]].map(groups[i][2])); };
    const chips = groups.map(([name], i) => el('button.hwp-sym-tab', { type: 'button', onclick: () => show(i) }, name));
    const frames = el('div.hwp-sym-grid.hwp-eq-frames');
    // LaTeX ↔ 한컴 수식: 쓰던 식도 바꿔 줌
    const modes = [[LATEX, 'LaTeX'], [HWP, '한컴 수식']].map(([m2, name]) => el('button.hwp-sym-tab', { type: 'button', title: m2 === LATEX ? '식을 LaTeX 로 쓰기 (문서에는 한컴 수식으로 들어가요)' : '한컴 수식 편집기의 글로 쓰기', onclick: () => setMode(m2) }, name));
    const paint = () => { modes.forEach((b, k) => b.classList.toggle('on', (k === 0) === (mode === LATEX))); box.placeholder = `위의 틀을 누르거나 그냥 치세요. 예: ${mode.hint}`; frames.replaceChildren(...mode.FRAMES.map(frameBtn)); show(shown); };
    function setMode(to) {
        if (to === mode) return box.focus();
        const s = box.value, text = to === HWP ? mode.script(s) : asLatex(ed, s);
        if (text === null) { say('이 식은 LaTeX 로 그대로 옮길 수 없어서 한컴 수식으로 두었어요.', true); return box.focus(); }
        mode = to;
        try { localStorage.setItem(MODE_KEY, to === HWP ? 'hwp' : 'latex'); } catch { /* 기억 못 해도 됨 */ }
        box.focus(); box.value = text; box.setSelectionRange(text.length, text.length);
        paint(); refresh();
    }

    const ok = () => {
        const text = box.value.trim(), pt = Number(size.value);
        if (!text) { say('식을 먼저 쓰세요.', true); box.focus(); return false; }
        const bad = mode.problem(text);
        if (bad) { say(bad, true); box.focus(); return false; }
        if (!(pt >= 4 && pt <= 100)) { say('글자 크기는 4 ~ 100pt 예요.', true); size.focus(); return false; }
        if (T.blanks(text) && T.blanks(text) !== T.blanks(was.script) && warned !== text) {   // 학생이 채울 □ 를 일부러 남길 수도 있어 한 번만 알림
            goBlank(false);
            warned = text;
            say(`빈칸 □ 이 남았어요. 이대로 넣으려면 [${ref ? '고치기' : '넣기'}]를 한 번 더 누르세요.`, true);
            return false;
        }
        const script = ref && box.value === start && !was.draft ? was.script : mode.script(text);   // 안 고쳤으면 문서의 글 그대로
        if (!script) { say('식을 먼저 쓰세요.', true); return false; }
        done = true;
        save(ed, ref, { script, size: Math.round(pt * 100), color: was.color }, was);
    };
    const keys = e => {
        if (e.target !== box || e.isComposing || e.keyCode === 229) return false;
        if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && goBlank(e.shiftKey)) { e.preventDefault(); return true; }
        if (e.key !== 'Enter' || e.altKey) return false;
        e.preventDefault();
        if (e.ctrlKey || e.metaKey || !newRow()) m.run();
        return true;
    };
    view.addEventListener('click', e => {
        const t = e.target.closest('text.blank'), i = t ? blankOf(ed, mode, box.value, t) : -1;
        box.focus();
        if (i >= 0) { box.setSelectionRange(i, i + 1); refresh(); }
    });
    box.addEventListener('input', refresh);
    box.addEventListener('keyup', e => { if (/^(Arrow|Home|End)/.test(e.key)) refresh(); });
    box.addEventListener('click', refresh);
    paint();
    const body = [frames, el('div.hwp-sym-tabs', ...chips), grid, view, box,
        el('div.hwp-eq-foot', el('span.hwp-eq-modes', ...modes), msg, addBtn, el('label', '글자 크기 ', size, ' pt'))];
    m = editDialog({ title: ref ? '수식 고치기' : '수식 넣기', body, ok, okLabel: ref ? '고치기' : '넣기', note: 'Ctrl+N,M · 있는 수식은 두 번 누르면 고쳐요', keys, focus: box, wide: true, peek: true, cls: 'hwp-eq', back: () => ed.ime,
        onClose: () => {   // 바깥을 잘못 눌러 닫혀도 쓰던 식을 잃지 않게
            const left = box.value;
            if (!done && left.trim() && left !== start) toast('쓰던 수식을 넣지 않고 닫았어요.', 'info', 8000, { action: { label: '이어 쓰기', onClick: () => again(ed, ref, { ...was, draft: { mode, text: left } }, rev) } });
        } });
    const rev = ed.rev;
    box.setSelectionRange(box.value.length, box.value.length);
    refresh();
}
function again(ed, ref, was, rev) {
    if (!ed.pane.isConnected || !ed.caret) return toast('문서를 다시 연 뒤 수식을 넣어 주세요.');
    dialog(ed, ed.rev === rev ? ref : null, was);   // 그사이 문서가 바뀌었으면 옛 수식 자리를 믿지 않고 커서 자리에 새로
}

function save(ed, ref, eq, was) {
    if (ref && eq.script === was.script && eq.size === was.size) return;
    const a = ed.anchor, b = ed.caret, hadSel = !ref && ed.hasSel(), rev = ed.rev;
    if (hadSel) { ed.anchor = null; ed.drawSelection(); }
    ed.caretEdit(p => {
        if (hadSel) p = S.deleteSelection(ed.doc, a, b) || p;
        p = ref ? EQ.writeEq(ed.doc, ref, eq) : EQ.insertEq(ed.doc, p, eq);
        fitAt(ed.doc, p);   // 칸이 높아져 표가 쪽보다 길어지면 나뉘게
        return p;
    });
    if (ed.rev !== rev) toast(ref ? '수식을 고쳤어요 (Ctrl+Z 로 되돌릴 수 있어요).' : '수식을 넣었어요. 두 번 누르면 고칠 수 있어요.', 'ok');
}
