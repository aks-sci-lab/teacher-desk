// 한글 편집기 빠른 메뉴·개체 속성 (0.6.118, 선생님 "기존 기능도 최대한 한컴 오피스와 비슷하게" → 2묶음)
// - 오른쪽 클릭 빠른 메뉴: 누른 곳(글·표 칸·칸 블록·사진)에 맞는 일만 (한글 빠른 메뉴처럼)
// - 사진 개체 속성 창: 사진을 두 번 누르거나 고른 뒤 Enter (한글 [개체 속성]) — 크기·비율·배치·자리·바깥 여백·설명
// - 사진 파일을 문서 위로 끌어 놓으면 놓은 자리에 넣음
import { el, toast, guarded } from '../ui.js';
import * as C from '../hwp/caret.js';
import * as CB from '../hwp/cellblock.js';
import * as BL from './hwpblock.js';
import * as TT from './hwptext.js';
import * as TX from '../hwp/textops.js';
import { TABLE, PIC } from '../hwp/core.js';

const PX_PER_MM = 96 / 25.4;           // 화면 px ↔ mm (96dpi)
const HU_PER_MM = 7200 / 25.4;         // HWPUNIT ↔ mm
const mm = px => Math.round(px / PX_PER_MM * 10) / 10;
const WRAP = [['char', '글자처럼 취급'], ['Square', '어울림'], ['TopAndBottom', '자리 차지'], ['BehindText', '글 뒤로'], ['InFrontOfText', '글 앞으로']];

// ---- 빠른 메뉴 ----
let openMenu = null;
export function closeMenu() { openMenu?.(); openMenu = null; }

function popup(x, y, items) {
    closeMenu();
    const menu = el('div.hwp-ctx', { role: 'menu' });
    for (const it of items) {
        if (it === '-') { if (menu.lastChild && !menu.lastChild.classList.contains('sep')) menu.append(el('div.sep')); continue; }
        if (!it) continue;
        const why = it.need ? it.need() : true;
        menu.append(el(`button${it.on ? '.on' : ''}`, {
            type: 'button', role: 'menuitem', disabled: why !== true, title: why === true ? (it.tip || '') : why,
            onclick: e => { e.stopPropagation(); closeMenu(); guarded(it.fn)(); },
        }, el('span', it.label), it.keys ? el('kbd', it.keys) : null));
    }
    if (menu.lastChild?.classList.contains('sep')) menu.lastChild.remove();
    document.body.append(menu);
    // 화면 밖으로 나가지 않게
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 6))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 6))}px`;
    const away = e => { if (!menu.contains(e.target)) closeMenu(); };
    const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); } };
    setTimeout(() => { document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', esc, true); window.addEventListener('blur', closeMenu); }, 0);
    openMenu = () => {
        menu.remove();
        document.removeEventListener('pointerdown', away, true);
        document.removeEventListener('keydown', esc, true);
        window.removeEventListener('blur', closeMenu);
    };
    menu.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
}

async function pasteText(ed) {
    try {
        const t = await navigator.clipboard.readText();
        if (t) return ed.typeText(t);
        toast('붙여 넣을 글이 없어요.');
    } catch { toast('브라우저가 막았어요. Ctrl+V 를 눌러 붙여 넣으세요.'); }
}

// 오른쪽 클릭: e 는 contextmenu 사건
export function contextMenu(ed, e) {
    if (!ed.doc) return;
    const picBox = e.target.closest('.hwp-pic-hit');
    e.preventDefault();
    if (picBox) {
        ed.selectPic(picBox.dataset.pic, true);
        const pic = ed.curPic();
        if (!pic) return;
        const cur = PIC.wrapOf(ed.doc, pic), can = PIC.wrapChoices(pic);
        return popup(e.clientX, e.clientY, [
            { label: '개체 속성…', keys: 'Enter', fn: () => picDialog(ed, pic), tip: '크기·배치·자리·여백 (사진 두 번 누르기)' },
            '-',
            ...WRAP.filter(([v]) => can.includes(v)).map(([v, n]) => ({ label: n, on: v === cur, fn: () => ed.picEdit(p => PIC.setWrap(ed.doc, p, v), true) })),
            '-',
            { label: '지우기', keys: 'Delete', fn: () => { ed.picEdit(p => PIC.remove(ed.doc, p), false); toast('사진을 지웠어요 (Ctrl+Z 로 되돌릴 수 있어요).', 'ok'); } },
        ]);
    }
    // 블록 안을 누르면 블록 그대로, 그 밖이면 누른 자리에 커서 (고른 글 위면 고른 것 그대로)
    const hit = ed.pageAtClient(e.clientX, e.clientY);
    const pos = hit && C.hit(ed.doc, hit.page, hit.x, hit.y);
    const inBlock = ed.cellBlock && pos?.cell && CB.cellsIn(ed.doc, ed.cellBlock.b).some(k => k.cellIdx === pos.cell.path[0].cellIndex)
        && `${pos.sec}|${pos.cell.pp}|${pos.cell.path[0].controlIndex}` === ed.cellBlock.b.table;
    if (!inBlock) {
        if (ed.cellBlock) BL.clear(ed);
        if (pos && !(ed.hasSel() && insideSel(ed, pos))) { ed.selectPic(null); ed.anchor = null; ed.setCaret(pos); ed.drawSelection(); }
    }
    const s = ed.curSlot();
    const inCell = !!ed.cellBlock || s?.table != null;
    const sel = () => ed.hasSel() || '글을 먼저 고르세요';
    const merged = s?.table != null && ed.merged(s);
    const plain = () => (!s || s.table == null ? '표 칸을 누르세요' : merged ? '칸이 합쳐진 표라 막아 두었어요 (한글에서 해 주세요)' : true);
    const blockDo = fn => () => { if (!ed.cellBlock) { const b = s?.table != null && Number.isInteger(s.cellBox?.cellIdx) ? CB.blockOf(ed.doc, s.table, s.cellBox.cellIdx) : null; if (!b) return toast('표 칸을 먼저 누르세요.'); BL.set(ed, b, 1); } fn(); };
    const va = ed.cellBlock ? CB.props(ed.doc, ed.cellBlock.b).verticalAlign : s ? TABLE.cellVAlign(ed.doc, s) : null;
    const n = ed.cellBlock ? CB.count(ed.doc, ed.cellBlock.b) : 0;
    popup(e.clientX, e.clientY, [
        !ed.cellBlock && { label: '잘라내기', keys: 'Ctrl+X', need: sel, fn: () => ed.copySelection(true) },
        !ed.cellBlock && { label: '복사하기', keys: 'Ctrl+C', need: sel, fn: () => ed.copySelection(false) },
        !ed.cellBlock && { label: '붙이기', keys: 'Ctrl+V', need: () => !!ed.caret || '붙일 자리를 누르세요', fn: () => pasteText(ed) },
        '-',
        { label: '글자 모양…', keys: 'Alt+L', fn: () => ed.charDialog() },
        { label: '문단 모양…', keys: 'Alt+T', fn: () => ed.paraDialog() },
        !ed.cellBlock && { label: ed.fmtClip && ed.hasSel() ? '모양 복사 — 기억한 모양 입히기' : '모양 복사 — 이 자리 모양 기억', keys: 'Alt+C', fn: () => TT.formatCopy(ed) },
        !ed.cellBlock && { label: '형광펜', need: sel, fn: () => TT.highlight(ed) },
        !ed.cellBlock && s && { label: '문단 번호 (1. 2. 3.)', on: TX.headOf(ed.doc, s) === 'Number', fn: () => ed.tool(x => TX.setHead(ed.doc, x, 'Number')) },
        !ed.cellBlock && s && { label: '글머리표 (●)', on: TX.headOf(ed.doc, s) === 'Bullet', fn: () => ed.tool(x => TX.setHead(ed.doc, x, 'Bullet')) },
        !inCell && { label: '쪽 나누기', keys: 'Ctrl+Enter', need: () => !!ed.caret || '나눌 자리를 누르세요', fn: () => TT.pageBreak(ed) },
        { label: '찾아 바꾸기…', keys: 'Ctrl+H', fn: () => TT.findPanel(ed, true) },
        '-',
        inCell && !ed.cellBlock && { label: '칸 블록', keys: 'F5', fn: () => BL.start(ed, 1), tip: '여러 칸을 골라 한꺼번에 (방향키·끌기로 넓히기)' },
        ed.cellBlock && n > 1 && { label: '셀 합치기', keys: 'M', fn: () => BL.act(ed, (d, b) => CB.merge(d, b)) },
        inCell && { label: '셀 나누기…', keys: 'S', fn: blockDo(() => BL.splitDialog(ed)) },
        ed.cellBlock && n > 1 && { label: '셀 너비를 같게', keys: 'W', need: () => ed.cellBlock.b.c1 !== ed.cellBlock.b.c2 || '가로로 두 칸 넘게 고르세요', fn: () => BL.act(ed, (d, b) => CB.equalize(d, b, 'width')) },
        ed.cellBlock && n > 1 && { label: '셀 높이를 같게', keys: 'H', need: () => ed.cellBlock.b.r1 !== ed.cellBlock.b.r2 || '세로로 두 줄 넘게 고르세요', fn: () => BL.act(ed, (d, b) => CB.equalize(d, b, 'height')) },
        inCell && { label: '칸 배경색…', keys: 'C', fn: blockDo(() => BL.fillMenu(ed)) },
        ...(inCell ? [[0, '위'], [1, '가운데'], [2, '아래']].map(([v, nm]) => ({ label: `세로 ${nm} 정렬`, on: va === v,
            fn: () => (ed.cellBlock ? BL.act(ed, (d, b) => CB.vAlign(d, b, v)) : ed.tool(x => TABLE.setVAlign(ed.doc, x, v))) })) : []),
        '-',
        inCell && !ed.cellBlock && { label: '아래에 줄 추가', keys: 'Ctrl+Enter', need: plain, fn: () => ed.tool(x => TABLE.rowBelow(ed.doc, x)) },
        inCell && !ed.cellBlock && { label: '오른쪽에 칸 추가', need: plain, fn: () => ed.tool(x => TABLE.colRight(ed.doc, x)) },
        inCell && !ed.cellBlock && { label: '줄 지우기', need: plain, fn: () => ed.tool(x => TABLE.deleteRow(ed.doc, x)) },
        inCell && !ed.cellBlock && { label: '칸 지우기', need: plain, fn: () => ed.tool(x => TABLE.deleteCol(ed.doc, x)) },
        ed.cellBlock && { label: '고른 칸 글 지우기', keys: 'Delete', fn: () => BL.act(ed, (d, b) => CB.clearText(d, b)) },
        !inCell && s?.kind === 'para' && { label: '표 만들기…', keys: 'Ctrl+M', fn: () => ed.tableDialog() },
        !ed.cellBlock && { label: '사진 넣기…', fn: () => ed.pictureDialog() },
    ]);
}

// 고른 글 안을 눌렀는지 (같은 칸·본문 안이고 앞뒤 사이)
function insideSel(ed, pos) {
    const a = ed.anchor, b = ed.caret;
    if (!a || !b || !pos) return false;
    const same = (x, y) => x.sec === y.sec && x.para === y.para && JSON.stringify(x.cell?.path ?? null) === JSON.stringify(y.cell?.path ?? null);
    const key = x => [x.para, x.cell?.path?.at(-1)?.cellParaIndex ?? 0, x.off];
    const cmp = (x, y) => { const p = key(x), q = key(y); for (let i = 0; i < 3; i++) if (p[i] !== q[i]) return p[i] - q[i]; return 0; };
    const [lo, hi] = cmp(a, b) <= 0 ? [a, b] : [b, a];
    const cellOf = x => JSON.stringify(x.cell?.path?.map(c => [c.controlIndex, c.cellIndex]) ?? null);
    if (cellOf(pos) !== cellOf(lo) || pos.sec !== lo.sec || (pos.cell && pos.cell.pp !== lo.cell?.pp)) return false;
    return cmp(lo, pos) <= 0 && cmp(pos, hi) <= 0 || same(pos, lo) && pos.off === lo.off;
}

// ---- 개체 속성 (사진) ----
export function picDialog(ed, pic = ed.curPic()) {
    if (!pic) return toast('사진을 먼저 누르세요.');
    let p;
    try { p = PIC.props(ed.doc, pic); } catch { return toast('이 사진의 속성을 읽지 못했어요.'); }
    const cur = PIC.wrapOf(ed.doc, pic);
    const num = (v, o = {}) => el('input', { type: 'number', step: 'any', min: 0, value: v, ...o });
    const w = num(mm(pic.w), { min: 5 }), h = num(mm(pic.h), { min: 3 });
    const keep = el('input', { type: 'checkbox', checked: true });
    const ratio = pic.h / Math.max(1, pic.w);
    w.addEventListener('input', () => { if (keep.checked) h.value = Math.round(+w.value * ratio * 10) / 10; });
    h.addEventListener('input', () => { if (keep.checked) w.value = Math.round(+h.value / ratio * 10) / 10; });
    const wrap = el('select', ...WRAP.filter(([v]) => PIC.wrapChoices(pic).includes(v)).map(([v, n]) => el('option', { value: v, selected: v === cur }, n)));
    const x = num(mm(pic.x)), y = num(mm(pic.y));
    const posRow = el('div.hwp-dlg-row2', el('label.hwp-field', el('span', { title: '쪽 왼쪽 끝부터' }, '가로 자리 mm'), x), el('label.hwp-field', el('span', { title: '쪽 위 끝부터' }, '세로 자리 mm'), y));
    const syncPos = () => { const off = wrap.value === 'char'; x.disabled = off; y.disabled = off; posRow.title = off ? '글자처럼 취급이면 글 줄을 따라가요' : ''; };
    wrap.addEventListener('change', syncPos); syncPos();
    const hu2mm = v => Math.round((v || 0) / HU_PER_MM * 10) / 10;
    const margin = num(hu2mm(Math.max(p.outerMarginLeft || 0, p.outerMarginRight || 0, p.outerMarginTop || 0, p.outerMarginBottom || 0)));
    const desc = el('input', { type: 'text', value: p.description || '', placeholder: '사진 설명 (화면 읽기 프로그램·찾기에 쓰임)' });
    ed.dialog('개체 속성 — 사진', el('div.hwp-dlg-body',
        el('div.hwp-dlg-row2', el('label.hwp-field', el('span', '너비 mm'), w), el('label.hwp-field', el('span', '높이 mm'), h)),
        el('label.hwp-line', keep, ' 가로·세로 비율 그대로'),
        el('label.hwp-field', el('span', '본문과의 배치'), wrap),
        posRow,
        el('label.hwp-field', el('span', { title: '네 쪽 모두 같은 값' }, '바깥 여백 mm'), margin),
        el('label.hwp-field', el('span', '설명'), desc),
        pic.inCell ? el('p.hwp-note', '표 칸 안 사진은 어울림·자리 차지를 아직 못 해요. 자리는 끌어서 옮기세요.') : null),
    () => {
        ed.picEdit(q => {
            let ref = q, out = { picKey: q.key, page: q.page };
            const nw = Math.max(5, +w.value || mm(q.w)), nh = Math.max(3, +h.value || mm(q.h));
            if (Math.abs(nw - mm(q.w)) > 0.05 || Math.abs(nh - mm(q.h)) > 0.05) PIC.resize(ed.doc, ref, nw * PX_PER_MM, nh * PX_PER_MM);
            const m = Math.round(Math.max(0, +margin.value || 0) * HU_PER_MM);
            PIC.setProps(ed.doc, ref, { outerMarginLeft: m, outerMarginRight: m, outerMarginTop: m, outerMarginBottom: m, description: desc.value.trim() });
            if (wrap.value !== cur) {
                const r = PIC.setWrap(ed.doc, ref, wrap.value);
                if (r?.picKey) out = r;
                ref = refind(ed, out.picKey, out.page) || ref;
            }
            if (wrap.value !== 'char' && !pic.inCell) {
                const nx = Math.max(0, +x.value) * PX_PER_MM, ny = Math.max(0, +y.value) * PX_PER_MM;
                const now = refind(ed, out.picKey, out.page) || ref;
                if (Math.abs(nx - now.x) > 0.5 || Math.abs(ny - now.y) > 0.5) {
                    const r = PIC.move(ed.doc, now, nx - now.x, ny - now.y, ed.pageCache?.[now.page]?.info);
                    if (r?.picKey) out = { ...out, picKey: r.picKey };
                }
            }
            return out;
        }, true);
        toast('사진 속성을 바꿨어요. Ctrl+Z 로 되돌릴 수 있어요.', 'ok');
    });
    setTimeout(() => w.select(), 0);
}
function refind(ed, key, page) {
    for (const p of [page, page + 1, page - 1]) {
        if (p == null || p < 0) continue;
        const hit = PIC.listOnPage(ed.doc, p).find(x => x.key === key);
        if (hit) return hit;
    }
    return null;
}

// ---- 사진 파일 끌어 놓기 ----
export const IMAGE_RE = /\.(png|jpe?g|gif|bmp|webp)$/i;
export function bindPictureDrop(ed) {
    ed.desk.addEventListener('drop', e => {
        const files = [...(e.dataTransfer?.files || [])].filter(f => /^image\//.test(f.type) || IMAGE_RE.test(f.name));
        if (!files.length || !ed.doc || ed.viewing) return;   // 미리보기에선 그림 넣기 없음
        e.preventDefault(); e.stopPropagation();
        ed.dropZone?.reset?.();
        const hit = ed.pageAtClient(e.clientX, e.clientY);
        const pos = hit && C.hit(ed.doc, hit.page, hit.x, hit.y);
        if (!pos) return toast('사진은 본문 줄이나 표 칸 위에 놓으세요.');
        BL.clear(ed); ed.selectPic(null); ed.anchor = null; ed.setCaret(pos);
        guarded(() => ed.pastePicture(files[0]))();
        if (files.length > 1) toast('사진은 한 번에 하나씩 넣어요 (첫 사진만 넣었어요).');
    });
}
