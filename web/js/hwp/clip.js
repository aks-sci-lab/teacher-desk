// 한글 편집기 복사·붙이기 (K2, 계획 'K2 붙이기·문자표'):
// - 같은 문서 안: 엔진 안 복사(copySelection…) → 붙일 때 pasteInternal (표·그림·서식 그대로)
// - 다른 문서·한컴·엑셀로: 시스템 클립보드에 글 + HTML (문단은 엔진 HTML, 표는 여기서 만든 <table>)
//   엔진 안 복사는 문서마다 따로라 탭 사이는 HTML 로 감. 엔진 HTML 은 표·빈 문단을 빼서 문단마다 따로 만듦.
// - 붙이기: 한컴에서 복사(HTML 주석에 실린 문서 모델) → pasteHwpJson, 그 밖 HTML → pasteHtml,
//   표 칸 안에 표를 붙이면 칸에 나눠 채우기(fillCells — 한컴 '표 붙이기'의 내용만 덮어쓰기)
// DOM 없이 rhwp 문서만 다뤄 Node 에서 시험 (tests/hwp_clip.test.mjs).
import { normalize } from './selection.js';
import { cleanText } from './cleantext.js';
import { objects, toView, touches, atPoint, landed, splitsStack, between } from './inline.js';
import { tableApi, tableCells, cellPath } from './cellblock.js';

const J = JSON.stringify;
function ok(r) {
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    if (o && o.ok === false) throw new Error(o.error || '붙이지 못했어요');
    return o;
}
const last = pos => pos.cell.path[pos.cell.path.length - 1];
const withIdx = (pos, i, off) => ({ ...pos, off, cell: { ...pos.cell, path: [...pos.cell.path.slice(0, -1), { ...last(pos), cellParaIndex: i }] } });
const FRAG = /<!--StartFragment-->([\s\S]*?)<!--EndFragment-->/;
const frag = h => (FRAG.exec(h || '') || /<body[^>]*>([\s\S]*?)<\/body>/i.exec(h || '') || [null, h || ''])[1].trim();   // 붙이기 사건 HTML 은 <html><body> 로 싸여 옴
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#'
    ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m));

// 문단에 든 표 컨트롤 번호들 (첫 문단은 구역·단 정의 컨트롤이 앞에 올 수 있어 몇 개 더 봄)
function tablesIn(doc, sec, para) {
    const out = [];
    for (let ci = 0; ci < 8; ci++) {
        try { if (JSON.parse(doc.getTableDimensions(sec, para, ci)).cellCount > 0) out.push(ci); } catch { /* 표 아님 */ }
    }
    return out;
}

// 같은 문서에 붙일 엔진 안 복사 (본문 범위 또는 한 칸 안 범위)
export function copyInternal(doc, a, b) {
    const rng = normalize(a, b);
    if (!rng) return false;
    if (splitsStack(doc, rng.start, rng.end)) return between(doc, rng.start, rng.end, (s, e) => copyRange(doc, s, e));
    return copyRange(doc, rng.start, rng.end);
}
function copyRange(doc, s, e) {
    if (touches(doc, s, e)) {   // 수식·그림이 낀 줄: 개체까지 센 자리로 (범위 맨 앞 개체를 넘어섰는지도 가림)
        const a1 = toView(doc, s), b1 = toView(doc, e);
        if (s.cell) ok(doc.copySelectionInCellByPathLogical(s.sec, s.cell.pp, J(s.cell.path), last(s).cellParaIndex, a1, last(e).cellParaIndex, b1));
        else ok(doc.copySelectionLogical(s.sec, s.para, a1, e.para, b1));
    } else if (s.cell) ok(doc.copySelectionInCellByPath(s.sec, s.cell.pp, J(s.cell.path), last(s).cellParaIndex, s.off, last(e).cellParaIndex, e.off));
    else ok(doc.copySelection(s.sec, s.para, s.off, e.para, e.off));
    return true;
}

// 글 없이 수식·그림만 고른 범위의 이름표 ('[수식]'). 같은 문서에 붙이면 엔진 안 복사라 수식 그대로
export function objectLabel(doc, a, b) {
    const rng = normalize(a, b), o = rng && objects(doc, rng.start).find(x => x.offset >= rng.start.off);
    return o ? `[${o.kind}]` : '';
}

// 칸 하나의 글 (문단은 줄 바꿈으로)
function cellText(doc, r, idx) {
    const n = doc.getCellParagraphCountByPath(r.sec, r.pp, J(cellPath(r, idx, 0))), out = [];
    for (let i = 0; i < n; i++) {
        const path = J(cellPath(r, idx, i)), len = doc.getCellParagraphLengthByPath(r.sec, r.pp, path);
        out.push(len ? doc.getTextInCellByPath(r.sec, r.pp, path, 0, len) : '');
    }
    return out.join('\n');
}

// 칸 하나의 글 HTML (칸 안 문단 모두)
function cellInner(doc, r, idx) {
    const sec = r.sec, pp = r.pp, first = J(cellPath(r, idx, 0));
    const n = doc.getCellParagraphCountByPath(sec, pp, first);
    const parts = [];
    for (let i = 0; i < n; i++) {
        const path = J(cellPath(r, idx, i)), len = doc.getCellParagraphLengthByPath(sec, pp, path);
        parts.push(len ? frag(doc.exportSelectionInCellHtmlByPath(sec, pp, path, i, 0, i, len)) : '<p>&nbsp;</p>');
    }
    return parts.join('');
}

// 한컴 선 굵기 번호 → mm, 선 종류 번호 → CSS (엔진 pasteHtml 이 mm·dotted 를 같은 번호로 되읽음)
const LINE_MM = [0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 1, 1.5, 2, 3, 4, 5];
const BORDER = b => (b && b.type ? `${LINE_MM[b.width] ?? 0.12}mm ${{ 2: 'dashed', 3: 'dotted', 8: 'double' }[b.type] || 'solid'} ${b.color || '#000000'}` : 'none');

// 표 하나 → <table> (합친 칸·너비·배경색·테두리 있음/없음·세로 정렬). table = 칸 블록 열쇠('sec|문단|컨트롤' 또는 경로),
// b = 칸 블록 { r1, c1, r2, c2 } 이면 그 칸들만
export function tableHtml(doc, table, b = null) {
    const api = tableApi(doc, table), r = api.r;
    const rows = [];
    for (const c of tableCells(doc, table).sort((x, y) => x.row - y.row || x.col - y.col)) {
        if (!b || (c.row >= b.r1 && c.row <= b.r2 && c.col >= b.c1 && c.col <= b.c2)) (rows[c.row - (b?.r1 || 0)] ||= []).push(c);
    }
    const td = c => {
        let st = '';
        try {
            const p = JSON.parse(api.getProps(c.cellIdx));
            if (p.width) st += `width:${(p.width / 100).toFixed(2)}pt;`;
            if (p.fillType && p.fillType !== 'none' && p.fillColor) st += `background-color:${p.fillColor};`;
            st += `border-left:${BORDER(p.borderLeft)};border-right:${BORDER(p.borderRight)};border-top:${BORDER(p.borderTop)};border-bottom:${BORDER(p.borderBottom)};`;
            st += `vertical-align:${['top', 'middle', 'bottom'][p.verticalAlign] || 'middle'};`;
        } catch { st = 'border:0.5pt solid #000000;'; }
        const span = (c.rowSpan > 1 ? ` rowspan="${c.rowSpan}"` : '') + (c.colSpan > 1 ? ` colspan="${c.colSpan}"` : '');
        return `<td${span} style="${st}">${cellInner(doc, r, c.cellIdx)}</td>`;
    };
    return `<table border="1" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">${rows.map(rc => `<tr>${(rc || []).map(td).join('')}</tr>`).join('')}</table>`;
}

// 칸 블록 → { text: 탭·줄로 나눈 글(엑셀처럼), html: <table> }
export function blockCopy(doc, b) {
    const r = tableApi(doc, b.table).r, grid = [];
    for (const k of tableCells(doc, b.table)) {
        if (k.row < b.r1 || k.row > b.r2 || k.col < b.c1 || k.col > b.c2) continue;
        const v = cellText(doc, r, k.cellIdx);
        (grid[k.row - b.r1] ||= [])[k.col - b.c1] = /[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    }
    const text = Array.from(grid, row => Array.from({ length: b.c2 - b.c1 + 1 }, (_, j) => row?.[j] ?? '').join('\t')).join('\n');
    return { text, html: tableHtml(doc, b.table, b) };
}

// 고른 범위 → 시스템 클립보드에 실을 HTML 조각 (표·빈 줄 그대로)
export function selectionHtml(doc, a, b) {
    const rng = normalize(a, b);
    if (!rng) return '';
    const { start: s, end: e } = rng;
    if (s.cell) {
        const si = last(s).cellParaIndex, ei = last(e).cellParaIndex, parts = [];
        for (let i = si; i <= ei; i++) {
            const p = withIdx(s, i, 0), path = J(p.cell.path);
            const len = doc.getCellParagraphLengthByPath(p.sec, p.cell.pp, path);
            const from = i === si ? Math.min(s.off, len) : 0, to = i === ei ? Math.min(e.off, len) : len;
            parts.push(to > from ? frag(doc.exportSelectionInCellHtmlByPath(p.sec, p.cell.pp, path, i, from, i, to)) : '<p>&nbsp;</p>');
        }
        return parts.join('');
    }
    const parts = [];
    for (let p = s.para; p <= e.para; p++) {
        const len = doc.getParagraphLength(s.sec, p);
        const from = p === s.para ? Math.min(s.off, len) : 0, to = p === e.para ? Math.min(e.off, len) : len;
        const ts = tablesIn(doc, s.sec, p);
        if (to > from) parts.push(frag(doc.exportSelectionHtml(s.sec, p, from, p, to)));
        for (const ci of ts) parts.push(tableHtml(doc, `${s.sec}|${p}|${ci}`));
        if (!ts.length && to <= from && !(p === e.para && p !== s.para && to === 0)) parts.push('<p>&nbsp;</p>');
    }
    return parts.join('\n');
}

// 한컴 한글이 복사할 때 HTML 주석에 싣는 문서 모델(hwpjson). 없으면 null
export function hwpJson(html) {
    let raw = /<!--\s*sudal-clipboard:([\s\S]*?)-->/i.exec(html || '')?.[1]?.trim();
    if (!raw) {
        const m = /data-hwpjson\s*=\s*(["'])([\s\S]*?)\1/i.exec(html || '');
        raw = m ? decode(m[2]).trim() : '';
    }
    if (!raw) return null;
    if (raw[0] === '{') return raw;
    try {
        const t = new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/\s+/g, '')), ch => ch.charCodeAt(0))).trim();
        return t[0] === '{' ? t : null;
    } catch { return null; }
}

// 붙일 만한 HTML 인지 (글자 모양·표가 있음). 글만 든 HTML 은 글로 붙여도 같음
export const richHtml = html => /<(table|b|strong|i|em|u|span|font|p|h\d|li)\b/i.test(frag(html));
export const hasTable = html => /<table\b/i.test(html || '');

// HTML 첫 표 → 글 칸 배열 [[글]] (합친 칸은 왼쪽 위 칸에 글, 나머지 빈칸). 표가 없으면 null
export function htmlRows(html) {
    const t = /<table\b[\s\S]*?<\/table>/i.exec(html || '');
    if (!t) return null;
    const rows = [], taken = [];
    let r = 0;
    for (const tr of t[0].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const row = rows[r] ||= [];
        let c = 0;
        for (const cell of tr[1].matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)<\/t[dh]>/gi)) {
            while (taken[r]?.[c]) c++;
            const cs = Math.max(1, +(/colspan\s*=\s*["']?(\d+)/i.exec(cell[1])?.[1] || 1));
            const rs = Math.max(1, +(/rowspan\s*=\s*["']?(\d+)/i.exec(cell[1])?.[1] || 1));
            row[c] = textOf(cell[2]);
            for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) {
                (taken[r + i] ||= [])[c + j] = true;
                if (i || j) (rows[r + i] ||= [])[c + j] = '';
            }
            c += cs;
        }
        r++;
    }
    const out = rows.map(x => Array.from(x || [], v => v ?? ''));
    return out.length ? out : null;
}
export function textOf(h) {
    return decode(String(h).replace(/<!--[\s\S]*?-->/g, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d)>\s*(?=<)/gi, '\n')
        .replace(/<[^>]+>/g, '')).replace(/ /g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
}

// 어떻게 붙일지 (Ctrl+V): d = { text, html, img }, at = { cell: 표 칸(블록) 자리인지, same: 같은 문서에서 복사한 것인지, body: 커서가 본문인지 }
// → table(칸에 표 — 물음) · internal(같은 문서, 엔진 안 복사) · hwpjson(한컴) · html · text · img · null
export function pasteKind(d, at) {
    if (at.cell && hasTable(d.html)) return 'table';
    if (at.same) return 'internal';
    if (at.body && hwpJson(d.html)) return 'hwpjson';
    if (d.html && richHtml(d.html)) return 'html';
    if (d.text) return 'text';
    return d.img ? 'img' : null;
}

// 빈 문단(<p>&nbsp;</p>)은 정말 빈 문단으로 (엔진은 &nbsp; 를 빈칸 글자로 넣음)
const tidy = html => html.replace(/<p\b([^>]*)>(?:\s|&nbsp;|&#160;| )*<\/p>/gi, '<p$1></p>');

export const pasteInternal = (doc, pos) => landed(doc, pos, at => pasteInternalAt(doc, pos, at));
function pasteInternalAt(doc, pos, at) {   // at = 개체까지 센 자리
    if (pos.cell) {
        const r = ok(doc.pasteInternalInCellByPathLogical(pos.sec, pos.cell.pp, J(pos.cell.path), at));
        return withIdx(pos, r.cellParaIdx ?? last(pos).cellParaIndex, r.charOffset ?? pos.off);
    }
    const r = ok(doc.pasteInternalLogical(pos.sec, pos.para, at));
    return pastTable(doc, { sec: pos.sec, para: r.paraIdx ?? pos.para, off: r.charOffset ?? pos.off, cell: null });
}

// 붙인 뒤 커서가 표만 든 문단에 오면 그 다음 문단 처음으로 (표 뒤에 이어 쓰기)
function pastTable(doc, pos) {
    if (pos.cell || !tablesIn(doc, pos.sec, pos.para).length || pos.para + 1 >= doc.getParagraphCount(pos.sec)) return pos;
    return { ...pos, para: pos.para + 1, off: 0 };
}

export const pasteHtml = (doc, pos, html) => landed(doc, pos, at => pasteHtmlAt(doc, pos, html, at));
function pasteHtmlAt(doc, pos, html, at) {
    html = tidy(html);
    // 문서 끝에 표로 끝나는 것을 붙이면 표 뒤에 빈 문단 하나 (커서 둘 곳)
    if (!pos.cell && /<\/table>\s*$/i.test(frag(html)) && pos.para === doc.getParagraphCount(pos.sec) - 1 && pos.off >= doc.getParagraphLength(pos.sec, pos.para)) {
        html = frag(html) + '<p></p>';
    }
    if (pos.cell) {
        const r = ok(doc.pasteHtmlInCellByPathLogical(pos.sec, pos.cell.pp, J(pos.cell.path), at, html));
        return withIdx(pos, r.cellParaIdx ?? last(pos).cellParaIndex, r.charOffset ?? pos.off);
    }
    const r = ok(doc.pasteHtml(pos.sec, pos.para, at, html));   // 본문 pasteHtml 자리는 개체까지 센 자리
    const para = r.paraIdx ?? pos.para;
    return pastTable(doc, { sec: pos.sec, para, off: doc.logicalToTextOffset(pos.sec, para, r.charOffset ?? 0), cell: null });
}

// 한컴 문서 모델로 붙이기 (본문만). 안 되면 문서를 그대로 돌려 두고 null → HTML 로
export const pasteHwpJson = (doc, pos, json) => (pos.cell || !json ? null : atPoint(doc, pos, p => pasteJsonAt(doc, p, json)));
function pasteJsonAt(doc, pos, json) {
    const snap = doc.saveSnapshot();
    let r = null;
    try { r = JSON.parse(doc.pasteHwpJson(pos.sec, pos.para, pos.off, json)); } catch { r = null; }
    if (!r?.ok) doc.restoreSnapshot(snap);
    doc.discardSnapshot(snap);
    return r?.ok ? pastTable(doc, { sec: pos.sec, para: r.paraIdx ?? pos.para, off: r.charOffset ?? pos.off, cell: null }) : null;
}

// 칸 글 바꾸기 (칸 안 문단을 다 지우고 새 글, 줄 바꿈은 문단으로) → 글 끝 자리
function setCellText(doc, r, idx, text) {
    const sec = r.sec, pp = r.pp, p0 = J(cellPath(r, idx, 0));
    const n = doc.getCellParagraphCountByPath(sec, pp, p0);
    const endLen = doc.getCellParagraphLengthByPath(sec, pp, J(cellPath(r, idx, n - 1)));
    if (n > 1) ok(doc.deleteRangeInCellByPath(sec, pp, p0, 0, 0, n - 1, endLen));
    else if (endLen) ok(doc.deleteTextInCellByPath(sec, pp, p0, 0, endLen));
    let i = 0, off = 0;
    cleanText(text).split('\n').forEach((line, k) => {
        if (k) { ok(doc.splitParagraphInCellByPath(sec, pp, J(cellPath(r, idx, i)), off)); i++; off = 0; }
        if (line) { ok(doc.insertTextInCellByPath(sec, pp, J(cellPath(r, idx, i)), off, line)); off += line.length; }
    });
    return { sec, para: pp, off, cell: { pp, path: cellPath(r, idx, i) } };
}

// 표 글 칸 배열을 (r0, c0) 칸부터 오른쪽·아래로 한 칸씩 덮어씀 (글만). 표 밖으로 넘치는 칸은 건너뜀
export function fillCells(doc, table, r0, c0, rows) {
    const r = tableApi(doc, table).r, cells = tableCells(doc, table);
    const at = (row, col) => cells.find(k => k.row === row && k.col === col);
    let filled = 0, skipped = 0, end = null;
    rows.forEach((line, i) => line.forEach((v, j) => {
        const k = at(r0 + i, c0 + j);
        if (!k) { if (v) skipped++; return; }
        end = setCellText(doc, r, k.cellIdx, v);
        filled++;
    }));
    return { filled, skipped, pos: end };
}
