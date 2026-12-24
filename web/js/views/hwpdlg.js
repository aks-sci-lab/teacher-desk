// 한글 편집기의 작은 창들: 글자 모양(Alt+L)·문단 모양(Alt+T)·사진 넣기·표 만들기·줄/칸 추가(Alt+Insert).
// K0(2026-12-14): hwpedit.js 에서 동작 그대로 옮김. 창 틀은 ed.dialog() → 엑셀과 같은 공통 창 ../edkit/dialog.js (D3), 편집기(ed)는 Editor.
// K1(12-14): 글자 모양에 자간·장평·위/아래 첨자, 문단 모양에 문단 위/아래 간격 (한컴 범위로 자름, ../hwp/hanops.js).
import { el, toast } from '../ui.js';
import * as RCV from './hwprowcol.js';
import * as TX from '../hwp/textops.js';
import * as HO from '../hwp/hanops.js';
import { endOf } from '../hwp/caret.js';
import * as COL from '../edkit/colors.js';
import { slotLabel, paraProps, pxToPt, PARA_UNIT_PER_PT, applyPara, TABLE, PIC, HU_PER_CM } from '../hwp/core.js';

// 사진 파일 → { bytes, ext, w, h, note }. 한글이 읽는 png·jpg·gif·bmp 는 그대로(줄이기를 켰고 큰 것만 jpg 로 줄임), 그 밖(webp 등)은 png 로 바꿈
export async function readPicture(file, shrink) {
    const type = file.type || '';
    const raw = new Uint8Array(await file.arrayBuffer());
    let bmp;
    try { bmp = await createImageBitmap(file); } catch { throw new Error('사진을 읽지 못했어요. png·jpg·gif·bmp·webp 파일인지 확인하세요.'); }
    const w = bmp.width, h = bmp.height;
    const native = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/bmp': 'bmp' }[type];
    const big = Math.max(w, h) > 1600 || raw.length > 1.5 * 1024 * 1024;
    if (native && !(shrink && big && native !== 'gif')) { bmp.close?.(); return { bytes: raw, ext: native, w, h, note: `${w}×${h}` }; }
    const k = shrink ? Math.min(1, 1600 / Math.max(w, h)) : 1, cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    const g = c.getContext('2d');
    const asJpg = shrink && native !== 'png' || (shrink && big);
    if (asJpg) { g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch); }   // 투명한 곳은 흰색 (jpg 는 투명이 없음)
    g.drawImage(bmp, 0, 0, cw, ch);
    bmp.close?.();
    const blob = await new Promise(r => c.toBlob(r, asJpg ? 'image/jpeg' : 'image/png', 0.85));
    if (!blob) throw new Error('사진을 바꾸지 못했어요.');
    return { bytes: new Uint8Array(await blob.arrayBuffer()), ext: asJpg ? 'jpg' : 'png', w: cw, h: ch, note: `${cw}×${ch}${k < 1 ? ', 줄여서' : ''}` };
}

export function charDialog(ed) {
    ed.flushTyping();
    const s = ed.curSlot();
    if (!s && !ed.hasSel()) return toast('먼저 문서에서 글이나 표 칸을 누르세요.');
    const c = ed.curCharProps(s);
    const size = el('input', { type: 'number', min: 5, max: 127, step: 0.5, value: (c.fontSize || 1000) / 100 });
    const chk = (k, n) => el('label', el('input', { type: 'checkbox', checked: !!c[k], dataset: { k } }), n);
    const boxes = [chk('bold', '진하게'), chk('italic', '기울임'), chk('underline', '밑줄'), chk('strikethrough', '취소선'), chk('superscript', '위 첨자'), chk('subscript', '아래 첨자')];
    const sp0 = Number(c.spacings?.[0] ?? 0), ra0 = Number(c.ratios?.[0] ?? 100);
    const spacing = el('input', { type: 'number', min: HO.SPACING[0], max: HO.SPACING[1], step: 1, value: sp0, title: '-50 ~ 50 (Alt+Shift+N 좁게 · W 넓게)' });
    const ratio = el('input', { type: 'number', min: HO.RATIO[0], max: HO.RATIO[1], step: 1, value: ra0, title: '50 ~ 200 (Alt+Shift+J 좁게 · K 넓게)' });
    const fonts = [...new Set([c.fontFamily, ...TX.FONTS].filter(Boolean))];
    const font = el('select', ...fonts.map(f => el('option', { value: f, selected: f === c.fontFamily }, f)));
    const mark0 = TX.hasMark(c) ? String(c.shadeColor).toLowerCase() : TX.NO_MARK;
    // 글자 색·형광펜은 엑셀과 같은 색 판 (D3). 누르지 않으면 그대로
    let color = null, mark = null;
    const colors = COL.swatchRow(COL.TEXT, { current: c.textColor || '#000000', other: true, onPick: v => { color = v || '#000000'; } });
    const marks = COL.swatchRow(COL.MARK, { current: mark0 === TX.NO_MARK ? null : mark0, none: '없음', onPick: v => { mark = v || TX.NO_MARK; } });
    ed.dialog(`글자 모양 — ${ed.hasSel() ? '고른 글' : ed.caret ? '지금부터 치는 글자' : slotLabel(s)}`, el('div.hwp-dlg-body',
        el('label.hwp-field', el('span', '글꼴'), font),
        el('label.hwp-field', el('span', '기준 크기 (pt)'), size),
        el('label.hwp-field', el('span', '자간 (%)'), spacing),
        el('label.hwp-field', el('span', '장평 (%)'), ratio),
        el('div.hwp-field', el('span', '속성'), el('div.hwp-checks', ...boxes)),
        el('div.hwp-field', el('span', '글자 색'), colors),
        el('div.hwp-field', el('span', '형광펜'), marks)), () => {
        const props = { fontSize: Math.round(Math.max(5, Math.min(127, +size.value || (c.fontSize || 1000) / 100)) * 100) };
        for (const b of boxes) { const i = b.querySelector('input'); if (i.checked !== !!c[i.dataset.k]) props[i.dataset.k] = i.checked; }
        if (props.superscript && props.subscript) props.subscript = false;   // 둘 다 켜면 위 첨자
        if (+spacing.value !== sp0) Object.assign(props, HO.spacingProps(spacing.value));
        if (+ratio.value !== ra0) Object.assign(props, HO.ratioProps(ratio.value));
        if (color && color.toLowerCase() !== String(c.textColor).toLowerCase()) props.textColor = color;
        if (mark && mark !== mark0) props.shadeColor = mark;
        if (font.value && font.value !== c.fontFamily) props.fontFamily = font.value;
        ed.tool(x => ed.applyCharTarget(x, TX.charPatch(ed.doc, props)));
    });
}

export function paraDialog(ed) {
    const s = ed.curSlot();
    if (!s) return toast('먼저 문서에서 글이나 표 칸을 누르세요.');
    const p = paraProps(ed.doc, s);
    const align = el('select', ...[['justify', '양쪽 정렬'], ['left', '왼쪽 정렬'], ['center', '가운데 정렬'], ['right', '오른쪽 정렬'], ['distribute', '배분 정렬']]
        .map(([v, n]) => el('option', { value: v, selected: p.alignment === v }, n)));
    const pct = p.lineSpacingType === 'Percent';
    const line = el('input', { type: 'number', min: 50, max: 500, step: 10, value: pct ? Math.round(p.lineSpacing) : 160, disabled: !pct });
    // 한글 문단 모양 창처럼: 왼쪽 여백, 첫 줄 (보통·들여쓰기·내어쓰기) + 값
    const left0 = pxToPt(p.marginLeft), ind0 = pxToPt(p.indent);
    const left = el('input', { type: 'number', min: 0, max: 200, step: 1, value: left0 });
    const first = el('select', ...[['normal', '보통'], ['in', '들여쓰기'], ['out', '내어쓰기']]
        .map(([v, n]) => el('option', { value: v, selected: v === (ind0 > 0 ? 'in' : ind0 < 0 ? 'out' : 'normal') }, n)));
    const firstPt = el('input', { type: 'number', min: 0, max: 200, step: 1, value: Math.abs(ind0) || 10 });
    const before0 = HO.paraSpacePt(p, 'Before'), after0 = HO.paraSpacePt(p, 'After');
    const before = el('input', { type: 'number', min: 0, max: 500, step: 1, value: before0 });
    const after = el('input', { type: 'number', min: 0, max: 500, step: 1, value: after0 });
    line.title = '50 ~ 500 (Alt+Shift+A 좁게 · Z 넓게)';
    ed.dialog(`문단 모양 — ${slotLabel(s)}`, el('div.hwp-dlg-body',
        el('label.hwp-field', el('span', '정렬'), align),
        el('label.hwp-field', el('span', '줄 간격 (%)'), line),
        el('label.hwp-field', el('span', '문단 위 간격 (pt)'), before),
        el('label.hwp-field', el('span', '문단 아래 간격 (pt)'), after),
        pct ? null : el('p.small.muted', '이 문단은 줄 간격이 % 가 아니라 고정값이라 그대로 둡니다.'),
        el('label.hwp-field', el('span', '왼쪽 여백 (pt)'), left),
        el('div.hwp-field', el('span', '첫 줄'), el('div.hwp-checks', first, firstPt, el('span', 'pt')))), () => {
        const props = {};
        if (align.value !== p.alignment) props.alignment = align.value;
        if (+left.value !== left0) props.marginLeft = Math.round(Math.max(0, +left.value || 0) * PARA_UNIT_PER_PT);
        const ind = first.value === 'normal' ? 0 : (first.value === 'in' ? 1 : -1) * Math.abs(+firstPt.value || 0);
        if (ind !== ind0) props.indent = Math.round(ind * PARA_UNIT_PER_PT);
        if (pct && +line.value && +line.value !== Math.round(p.lineSpacing)) props.lineSpacing = Math.max(HO.LINE[0], Math.min(HO.LINE[1], +line.value));
        if (+before.value !== before0) props.spacingBefore = HO.ptToSpace(before.value);
        if (+after.value !== after0) props.spacingAfter = HO.ptToSpace(after.value);
        if (Object.keys(props).length) ed.tool(x => applyPara(ed.doc, x, props));
    });
}

// 사진 넣기 (0.6.91): 파일 고르기 + 가로 크기(cm). 큰 사진은 줄여서(긴 변 1600px) 넣어 파일 용량이 커지지 않게
export function pictureDialog(ed) {
    ed.flushTyping();
    const s = ed.curSlot();
    if (!s) return toast('먼저 문서에서 사진 넣을 본문 줄이나 표 칸을 누르세요.');
    if (s.kind !== 'para' && s.kind !== 'cell') return toast('이 자리에는 사진을 넣을 수 없어요. 본문 줄이나 표 칸을 누르세요.');
    const cap = PIC.cellMaxWidth(s);
    const maxCm = cap ? Math.max(1, Math.floor(cap / HU_PER_CM * 10) / 10) : 16;
    const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/bmp,image/webp' });
    const width = el('input', { type: 'number', min: 1, max: maxCm, step: 0.5, value: Math.min(8, maxCm) });
    const small = el('input', { type: 'checkbox', checked: true });
    ed.dialog('사진 넣기', el('div.hwp-dlg-body',
        el('label.hwp-field', el('span', '사진 파일'), file),
        el('label.hwp-field', el('span', '가로 (cm)'), width),
        el('label.hwp-field', el('span', '용량 줄이기'), el('span', small, ' 큰 사진은 긴 변 1600픽셀로 줄여서 넣기')),
        el('p.hwp-note', s.kind === 'cell' ? `표 칸 안 커서 자리에 넣어요 (칸 너비 안으로 줄어듭니다, 최대 약 ${maxCm}cm).` : '고른 본문 줄 끝에 글자처럼 들어가요. 세로는 비율대로 정해져요.')),
        async () => {
            const f = file.files[0];
            if (!f) { toast('사진 파일을 고르세요.'); return false; }
            if (f.size > 30 * 1024 * 1024) { toast('사진이 너무 커요 (30MB 까지).'); return false; }
            const img = await readPicture(f, small.checked);
            const cm = Math.min(maxCm, Math.max(1, +width.value || 8));
            const name = f.name.replace(/\.[^.]+$/, '');
            let at = null;   // 넣은 그림 바로 뒤 — 이어 치면 그림 뒤에 (한컴처럼)
            ed.tool(x => {
                const p = ed.caret && ed.slotOf(ed.caret)?.key === x.key ? ed.caret : null;
                if (p && x.kind === 'cell') at = PIC.insertAt(ed.doc, p, img.bytes, img.ext, img.w, img.h, cm * HU_PER_CM, name, x.cellBox?.w ?? null);
                else {
                    PIC.insert(ed.doc, x, img.bytes, img.ext, img.w, img.h, cm * HU_PER_CM, name);
                    if (x.kind === 'para') at = endOf(ed.doc, { sec: x.sec, para: x.para, off: 0, cell: null });
                }
            });
            if (at) ed.setCaret(at);
            toast(`사진을 넣었어요 (${img.note}). 그림을 눌러 끌면 위치를 옮길 수 있어요.`, 'ok');
        }, { okLabel: '넣기' });
}

export function tableDialog(ed) {
    const s = ed.curSlot();
    if (!s || s.kind !== 'para') return toast('표 밖 본문 줄을 누른 뒤 표를 만드세요 (그 줄 끝에 생깁니다).');
    const rows = el('input', { type: 'number', min: 1, max: 30, value: 3 });
    const cols = el('input', { type: 'number', min: 1, max: 12, value: 3 });
    ed.dialog('표 만들기', el('div.hwp-dlg-body',
        el('label.hwp-field', el('span', '줄 개수'), rows), el('label.hwp-field', el('span', '칸 개수'), cols)),
        () => {
            let r = null;
            ed.tool(x => (r = TABLE.newTable(ed.doc, x, Math.min(30, +rows.value || 3), Math.min(12, +cols.value || 3))));
            // 한컴처럼 만든 표의 첫 칸에 커서 (표만 든 문단에 남으면 화살표·글쓰기가 안 먹음)
            if (r?.paraIdx != null) ed.setCaret({ sec: s.sec, para: r.paraIdx, off: 0,
                cell: { pp: r.paraIdx, path: [{ controlIndex: r.controlIdx ?? 0, cellIndex: 0, cellParaIndex: 0 }] } });
        }, { okLabel: '만들기' });
}

// 줄/칸 추가하기(한글 Alt+Insert)·지우기(Alt+Delete) 창은 hwprowcol.js — 합친 칸 표·표 속 표도 됨 (K4)
export const rowColDialog = (ed, add) => (add ? RCV.addDialog(ed) : RCV.dialog(ed));
