// 한글 편집기 복사·붙이기 화면 (K2): Ctrl+C·X·V, 골라 붙이기 Ctrl+Alt+V, 오른쪽 클릭 [붙이기], 표 칸에 표 붙이기 물음.
// 엔진 일은 hwp/clip.js. 같은 문서면 엔진 안 복사(표·그림·서식 그대로), 다른 문서·한컴·엑셀은 HTML.
import { el, toast, guarded } from '../ui.js';
import * as K from '../hwp/clip.js';
import * as S from '../hwp/selection.js';
import * as CB from '../hwp/cellblock.js';
import * as BL from './hwpblock.js';

let lastCopy = null;   // 마지막으로 이 앱에서 복사한 것 { doc, text } — 같은 문서에 붙이면 엔진 안 복사로
const norm = t => String(t ?? '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');

// 고른 범위(또는 칸 블록) → { text, html }. 범위면 엔진 안 복사도 해 둠
function grab(ed) {
    if (ed.cellBlock) {
        const r = K.blockCopy(ed.doc, ed.cellBlock.b);
        lastCopy = { doc: null, text: norm(r.text) };
        return r;
    }
    const a = ed.anchor, b = ed.caret, text = S.selectedText(ed.doc, a, b);
    try { K.copyInternal(ed.doc, a, b); lastCopy = { doc: ed.doc, text: norm(text) }; } catch { lastCopy = { doc: null, text: norm(text) }; }
    let html = '';
    try { html = K.selectionHtml(ed.doc, a, b); } catch { html = ''; }
    return { text, html };
}

async function put(text, html) {
    try {
        if (!html || typeof ClipboardItem === 'undefined') throw new Error('글만');
        await navigator.clipboard.write([new ClipboardItem({
            'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
        return true;
    } catch {
        try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
    }
}

// Ctrl+C·Ctrl+X·오른쪽 클릭 복사·잘라내기
export async function copy(ed, cut = false) {
    if (!ed.doc || (!ed.hasSel() && !ed.cellBlock)) return;
    const { text, html } = grab(ed);
    const done = await put(text, html);
    if (!done) return toast('클립보드에 넣지 못했어요. 한 번 더 눌러 주세요.', 'error');
    toast(cut ? '고른 것을 잘라냈어요.' : '고른 것을 복사했어요.', 'ok', 1800);
    if (cut && !ed.viewing) {
        if (ed.cellBlock) BL.act(ed, (d, b) => CB.clearText(d, b));
        else ed.deleteSel();
    }
}

// 브라우저 복사·잘라내기 사건 (브라우저 메뉴 등 다른 길로 왔을 때)
export function onCopyEvent(ed, e, cut) {
    if (!ed.doc || !ed.hasSel()) return;
    const { text, html } = grab(ed);
    e.preventDefault();
    e.clipboardData?.setData('text/plain', text);
    if (html) e.clipboardData?.setData('text/html', html);
    if (cut && !ed.viewing) ed.deleteSel();
}

export function onPaste(ed, e) {
    e.preventDefault();
    if (ed.viewing) return;
    const dt = e.clipboardData;
    paste(ed, { text: dt?.getData('text/plain') || '', html: dt?.getData('text/html') || '',
        img: [...(dt?.files || [])].find(f => /^image\//.test(f.type)) || null });
}

// 표 칸 붙이기 자리: 칸 블록이면 그 왼쪽 위, 커서가 칸 안이면 그 칸
function cellTarget(ed) {
    const b = ed.cellBlock?.b || (ed.caret?.cell ? BL.blockAt(ed) : null);
    return b ? { table: b.table, r0: b.r1, c0: b.c1 } : null;
}

// 어떻게 붙일지: table(칸에 표 — 물음) · internal(같은 문서) · hwpjson(한컴) · html · text · img
function kindOf(ed, d) {
    const text = norm(d.text);
    return K.pasteKind(d, { cell: !!cellTarget(ed), body: !!ed.caret && !ed.caret.cell,
        same: !!(lastCopy?.doc && lastCopy.doc === ed.doc && text && text === lastCopy.text && ed.caret && ed.doc.hasInternalClipboard?.()) });
}

// mode: auto(Ctrl+V) · format(서식 그대로) · text(글만) · fill(칸에 나눠 채우기)
export function paste(ed, d, mode = 'auto') {
    if (ed.viewing || !ed.doc) return;
    let kind = kindOf(ed, d);
    if (mode === 'text') kind = d.text || d.html ? 'text' : kind;
    else if (mode === 'fill') kind = 'fill';
    else if (mode === 'format' && kind === 'table') kind = 'html';
    if (!kind) return toast('붙일 것이 없어요. 먼저 복사해 주세요.');
    if (kind === 'table') return askTable(ed, d);
    if (kind === 'fill') return fill(ed, d);
    if (!ed.caret) return toast('붙일 자리(글자나 칸 하나)를 먼저 누르세요.');
    if (kind === 'img') return guarded(() => ed.pastePicture(d.img))();
    if (kind === 'text') return ed.typeText(d.text || K.textOf(d.html));
    const a = ed.anchor, b = ed.caret, hadSel = ed.hasSel();
    if (hadSel) { ed.anchor = null; ed.drawSelection(); }
    const at = ed.rev;
    ed.caretEdit(p => {
        if (hadSel) p = S.deleteSelection(ed.doc, a, b) || p;
        if (kind === 'internal') return K.pasteInternal(ed.doc, p);
        if (kind === 'hwpjson') return K.pasteHwpJson(ed.doc, p, K.hwpJson(d.html)) || K.pasteHtml(ed.doc, p, d.html);
        return K.pasteHtml(ed.doc, p, d.html);
    });
    if (kind === 'html' && d.text && ed.rev !== at && norm(d.text) !== lastCopy?.text) {   // 웹·다른 프로그램에서 온 서식은 되돌리기 쉽게
        toast('서식 그대로 붙였어요.', 'ok', 4000, { action: { label: '글만으로', onClick: () => { ed.undo(); ed.typeText(d.text); } } });
    }
}

// 표 칸 하나 또는 칸 블록 → 표 글을 그 칸부터 오른쪽·아래로 (한컴 '표 붙이기'의 내용만 덮어쓰기)
function fill(ed, d) {
    const t = cellTarget(ed), rows = K.htmlRows(d.html) || (d.text ? norm(d.text).split('\n').map(l => l.split('\t')) : null);
    if (!t || !rows?.length) return paste(ed, d, 'text');
    let r = null;
    try { ed.change(() => { r = K.fillCells(ed.doc, t.table, t.r0, t.c0, rows); return r.filled ? undefined : null; }); } catch (e) { return toast(e.message || String(e), 'error', 6000); }
    if (!r?.filled) return toast('채울 칸이 없어요.');
    if (r.pos) { if (ed.cellBlock) BL.set(ed, null); ed.setCaret(r.pos); }
    toast(`칸 ${r.filled}개를 채웠어요.${r.skipped ? ` 표 밖으로 넘친 ${r.skipped}칸은 뺐어요.` : ''}`, 'ok', 5000, { action: { label: '되돌리기', onClick: () => ed.undo() } });
}

// 작은 창 (골라 붙이기·표 붙이기 물음 같은 틀): choices = [{ label, note, run }]
function choose(ed, title, choices) {
    ed.wrap.querySelector('.hwp-clip-pick')?.remove();
    const shut = () => { box.remove(); (ed.caret ? ed.ime : ed.desk).focus({ preventScroll: true }); };
    const box = el('div.hwp-dlg.hwp-clip-pick', { role: 'dialog', 'aria-label': title },
        el('h3', title),
        el('div.hwp-clip-list', ...choices.map((c, i) => el('button.hwp-clip-opt', {
            type: 'button', onclick: () => { shut(); c.run(); } }, el('b', `${i + 1}. ${c.label}`), c.note ? el('span', c.note) : ''))),
        el('div.hwp-dlg-row', el('button.btn.small', { type: 'button', onclick: shut }, '취소')));
    box.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Escape') shut();
        const n = +e.key;
        if (n >= 1 && n <= choices.length) { e.preventDefault(); shut(); choices[n - 1].run(); }
    });
    ed.wrap.append(box);
    box.querySelector('.hwp-clip-opt')?.focus({ preventScroll: true });
}

function askTable(ed, d) {
    choose(ed, '표 붙이기', [
        { label: '칸에 나눠 채우기', note: '지금 칸부터 오른쪽·아래로 한 칸씩 글만 덮어써요', run: () => fill(ed, d) },
        { label: '이 칸에 글로 붙이기', note: '표 모양 없이 글만 이 칸에', run: () => paste(ed, d, 'text') },
    ]);
}

// 클립보드 읽기 (붙이기 사건 밖: 오른쪽 클릭·Ctrl+Alt+V). 크롬이 처음 한 번 허락을 물음
async function readClip() {
    const out = { text: '', html: '', img: null };
    try {
        let items;
        try { items = await navigator.clipboard.read({ unsanitized: ['text/html'] }); } catch { items = await navigator.clipboard.read(); }
        for (const it of items) for (const t of it.types) {
            if (t === 'text/plain' && !out.text) out.text = await (await it.getType(t)).text();
            else if (t === 'text/html' && !out.html) out.html = await (await it.getType(t)).text();
            else if (/^image\//.test(t) && !out.img) out.img = new File([await it.getType(t)], '붙여넣은 사진.png', { type: t });
        }
        return out;
    } catch {
        try { out.text = await navigator.clipboard.readText(); return out; } catch { return null; }
    }
}
const noRead = () => toast('클립보드를 읽지 못했어요. 주소창 왼쪽 자물쇠에서 클립보드를 허용하거나 Ctrl+V 로 붙여 주세요.', 'error', 6000);

// 오른쪽 클릭 [붙이기]
export async function menuPaste(ed) {
    const d = await readClip();
    return d ? paste(ed, d) : noRead();
}

// 골라 붙이기 Ctrl+Alt+V
export async function pickPaste(ed) {
    if (ed.viewing || !ed.doc) return;
    const d = await readClip();
    if (!d) return noRead();
    const list = [];
    if (d.html && (K.richHtml(d.html) || K.hasTable(d.html))) list.push({ label: '서식 그대로', note: '글자 모양·표를 그대로', run: () => paste(ed, d, 'format') });
    if (d.text || d.html) list.push({ label: '글만', note: '지금 자리의 글자 모양으로', run: () => paste(ed, d, 'text') });
    if (cellTarget(ed) && (K.hasTable(d.html) || /\t/.test(d.text))) list.push({ label: '칸에 나눠 채우기', note: '지금 칸부터 오른쪽·아래로 한 칸씩', run: () => fill(ed, d) });
    if (d.img) list.push({ label: '그림', note: '복사한 그림을 커서 자리에', run: () => paste(ed, { img: d.img }) });
    if (!list.length) return toast('붙일 것이 없어요. 먼저 복사해 주세요.');
    choose(ed, '골라 붙이기', list);
}
