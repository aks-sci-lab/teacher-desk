// 한글 편집기 (0.6.46) 핵심: rhwp(MIT, 브라우저 안 WASM) 의 HwpDocument 위에서 '칸' 단위로 읽고 고치기.
// 칸 = 본문 문단 하나, 또는 표 칸 하나(칸 안 문단 여러 개). 안쪽에 표가 든 칸은 글 문단 하나씩.
// 화면(DOM)을 쓰지 않아 node 로도 시험합니다 (tests/hwpedit-core.test.mjs).
import { keepShape, DEL_ERR } from './tablecheck.js';

const J = JSON.stringify;
export const PX_TO_HWPUNIT = 75;   // 96dpi 화면 1px = 7200/96 HWPUNIT

// 두 글의 같은 앞·뒤는 두고 가운데만 바꿈 → 손대지 않은 글자의 모양(굵게·색)이 그대로 남음
export function diff(a, b) {
    const A = [...a], B = [...b];
    let s = 0;
    while (s < A.length && s < B.length && A[s] === B[s]) s++;
    let e = 0;
    while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
    return { off: s, del: A.length - s - e, ins: B.slice(s, B.length - e).join('') };
}

function check(res) {
    const r = typeof res === 'string' ? JSON.parse(res) : res;
    if (r && r.ok === false) throw new Error(r.error || r.reason || '이 칸은 고칠 수 없습니다');
    return r;
}

function cellParaPath(s, i) {
    const p = s.path.map(c => ({ ...c }));
    p[p.length - 1].cellParaIndex = i;
    return p;
}

function cellParaCount(doc, s) {
    return doc.getCellParagraphCountByPath(s.sec, s.para, J(cellParaPath(s, 0)));
}

const grow = (b, x1, y1, x2, y2) => {
    b.x1 = Math.min(b.x1, x1); b.y1 = Math.min(b.y1, y1);
    b.x2 = Math.max(b.x2, x2); b.y2 = Math.max(b.y2, y2);
};
const box = () => ({ x1: 1e9, y1: 1e9, x2: 0, y2: 0 });

// 한 쪽 안의 고칠 수 있는 칸 목록 (화면 좌표 x1·y1·x2·y2 는 쪽 SVG 와 같은 px)
// rhwp 쪽 SVG 의 id(자르기 틀 body-clip-3·cell-clip-71 …)는 쪽마다 같은 번호를 다시 씀. 한 화면에 여러 쪽(·여러 문서 탭)을
// 붙이면 url(#cell-clip-71) 이 첫 쪽의 틀을 가리켜 다른 쪽 표 칸 글이 잘려 안 보이거나 엉뚱한 칸에 보임 (0.6.57 선생님 "줄 밀림").
// → 쪽마다 앞붙이를 달아 id 를 겹치지 않게.
export function scopeSvgIds(svg, prefix) {
    return svg.replace(/\bid="([^"]+)"/g, `id="${prefix}$1"`)
        .replace(/url\(#([^)]+)\)/g, `url(#${prefix}$1)`)
        .replace(/(xlink:)?href="#([^"]+)"/g, (m, x, id) => `${x || ''}href="#${prefix}${id}"`);
}

export function pageSlots(doc, page) {
    const lay = JSON.parse(doc.getPageTextLayout(page));
    const slots = new Map();
    const bboxCache = new Map();
    for (const r of lay.runs) {
        if (r.charStart == null) continue;   // 글머리표·번호 같은 표시용 글자
        // 표 칸 안 글상자(칸 번호 65534): rhwp 가 parentParaIdx 에 칸 문단 번호를 넣어 주어 본문 문단으로 찾으면
        // '문단 22 범위 초과' 로 문서 전체가 안 열림 (0.6.62 선생님 "안열려") → 그림만 보이고 고칠 칸에서는 뺌
        if (r.cellPath?.some(c => c.cellIndex >= 65534)) continue;
        let slot;
        if (r.cellPath) {
            const cell = cellParaPath({ path: r.cellPath }, 0);
            const key = `c|${r.secIdx}|${r.parentParaIdx}|${J(cell)}`;
            slot = slots.get(key);
            if (!slot) {
                slot = { key, kind: 'cell', sec: r.secIdx, para: r.parentParaIdx, path: cell, ...box(), paras: {} };
                if (r.cellPath.length === 1) {   // 겉 표만 칸 테두리·줄·칸 번호를 알아 옴
                    const tk = `${r.secIdx}|${r.parentParaIdx}|${r.controlIdx}`;
                    if (!bboxCache.has(tk)) {
                        try { bboxCache.set(tk, JSON.parse(doc.getTableCellBboxesAtPage(r.secIdx, r.parentParaIdx, r.controlIdx, page))); }
                        catch { bboxCache.set(tk, []); }
                    }
                    const b = bboxCache.get(tk).find(c => c.cellIdx === r.cellIdx);
                    if (b) Object.assign(slot, { cellBox: b, row: b.row, col: b.col, colSpan: b.colSpan, table: tk, ctrl: r.controlIdx });
                }
                slots.set(key, slot);
            }
            const i = r.cellPath[r.cellPath.length - 1].cellParaIndex;
            grow(slot.paras[i] ||= box(), r.x, r.y, r.x + Math.max(r.w, 4), r.y + Math.max(r.h, 10));
        } else {
            const key = `p|${r.secIdx}|${r.paraIdx}`;
            slot = slots.get(key);
            if (!slot) slots.set(key, slot = { key, kind: 'para', sec: r.secIdx, para: r.paraIdx, ...box() });
        }
        grow(slot, r.x, r.y, r.x + Math.max(r.w, 4), r.y + Math.max(r.h, 10));
    }
    const all = [...slots.values()];
    let out = [];
    for (const s of all) {
        if (s.kind !== 'cell') { out.push(s); continue; }
        // 안쪽에 표가 든 칸(예: '협의 내용' 칸 속 평가표): 칸 통째로 바꾸면 표가 지워지므로 글 문단만 하나씩
        const inner = all.filter(o => o !== s && o.kind === 'cell' && o.sec === s.sec && o.para === s.para && o.path.length > s.path.length
            && s.path.every((c, i) => i === s.path.length - 1
                ? o.path[i].controlIndex === c.controlIndex && o.path[i].cellIndex === c.cellIndex
                : J(o.path[i]) === J(c)));
        if (!inner.length) { out.push(s); continue; }
        const holders = new Set(inner.map(o => o.path[s.path.length - 1].cellParaIndex));
        for (const [i, b] of Object.entries(s.paras)) {
            if (!holders.has(+i)) out.push({ ...s, key: `${s.key}|${i}`, kind: 'cellpara', idx: +i, cellBox: null, colBox: s.cellBox, ...b });
        }
        out.push({ ...s, kind: 'frame' });   // 이름 찾기용 (목록·화면에는 안 나옴)
    }
    // 글이 놓이는 폭(눈금줄 기준): 본문은 쪽 단, 표 칸은 칸 테두리
    let cols = [];
    try { cols = JSON.parse(doc.getPageInfo(page)).columns || []; } catch { /* 모름 */ }
    for (const s of out) {
        const cb = s.cellBox || s.colBox;
        if (cb) { s.colX1 = cb.x; s.colX2 = cb.x + cb.w; }
        else if (s.kind === 'para' && cols.length) {
            const c = cols.find(c => s.x1 >= c.x - 2 && s.x1 <= c.x + c.width) || cols[0];
            s.colX1 = c.x; s.colX2 = c.x + c.width;
        }
        if (s.cellBox) {
            const b = s.cellBox;
            Object.assign(s, { x1: b.x, y1: b.y, x2: b.x + b.w, y2: b.y + b.h });
        }
        s.page = page;
        try { s.text = s.kind === 'frame' ? '' : readSlot(doc, s); } catch { s.bad = true; }   // 못 읽는 칸은 빼고 문서는 열림
    }
    out = out.filter(s => !s.bad);
    // 표 칸 이름 = 같은 줄 왼쪽의 짧은 글 칸 (예: '일 시' 옆 빈칸 → '일시')
    for (const s of out) {
        if (s.table == null || s.kind === 'para') continue;
        const left = out.filter(o => o.kind === 'cell' && o.table === s.table && o.row === s.row && o.col < s.col && o.text.trim())
            .sort((a, b) => b.col - a.col)[0];
        if (left && left.text.trim().length <= 12) {
            left.isLabel = true;
            const words = left.text.trim().split(/\s+/);
            s.label = words.every(w => [...w].length === 1) ? words.join('') : words.join(' ');   // '협 의 내 용' → '협의내용'
        }
        if (s.kind === 'cellpara' && s.label) s.label += ` · 문단 ${s.idx + 1}`;
    }
    return out.filter(s => s.kind !== 'frame');
}

export function slotLabel(s) {
    if (s.label) return s.label;
    if (s.kind === 'para') return s.text.trim() ? '본문' : '본문 (빈 줄)';
    return s.path?.length > 1 ? '안쪽 표 칸' : '표 칸';
}

export function readSlot(doc, s) {
    if (s.kind === 'para') {
        const n = doc.getParagraphLength(s.sec, s.para);
        return n ? doc.getTextRange(s.sec, s.para, 0, n) : '';
    }
    const one = i => {
        const path = J(cellParaPath(s, i));
        const n = doc.getCellParagraphLengthByPath(s.sec, s.para, path);
        return n ? doc.getTextInCellByPath(s.sec, s.para, path, 0, n) : '';
    };
    if (s.kind === 'cellpara') return one(s.idx);
    const out = [];
    for (let i = 0, n = cellParaCount(doc, s); i < n; i++) out.push(one(i));
    return out.join('\n');
}

const oneLine = t => t.replace(/\s*\n\s*/g, ' ');

// 칸 글을 새 글로. 본문 문단은 줄마다 새 문단(0.6.54), '문단 n' 은 한 줄(줄바꿈은 띄어쓰기로), 표 칸은 줄마다 문단
export function writeSlot(doc, s, text) {
    if (s.kind === 'para') {
        // 0.6.54 여러 줄이면 첫 줄은 이 문단, 나머지는 바로 아래 새 문단으로 (빈 문서에 글 쓰기, Shift+Enter)
        const [first, ...more] = text.replace(/\r/g, '').split('\n');
        const d = diff(readSlot(doc, s), first);
        if (d.del) check(doc.deleteText(s.sec, s.para, d.off, d.del));
        if (d.ins) check(doc.insertText(s.sec, s.para, d.off, d.ins));
        let p = s.para;
        for (const line of more) {
            check(doc.splitParagraph(s.sec, p, doc.getParagraphLength(s.sec, p)));
            p += 1;
            if (line) check(doc.insertText(s.sec, p, 0, line));
        }
        return;
    }
    if (s.kind === 'cellpara') {
        const d = diff(readSlot(doc, s), oneLine(text));
        const path = J(cellParaPath(s, s.idx));
        if (d.del) check(doc.deleteTextInCellByPath(s.sec, s.para, path, d.off, d.del));
        if (d.ins) check(doc.insertTextInCellByPath(s.sec, s.para, path, d.off, d.ins));
        return;
    }
    const lines = text.split('\n');
    let n = cellParaCount(doc, s);
    while (n < lines.length) {   // 문단이 모자라면 마지막 문단 끝에서 나눔 (같은 문단 모양을 이어 씀)
        const path = J(cellParaPath(s, n - 1));
        check(doc.splitParagraphInCellByPath(s.sec, s.para, path, doc.getCellParagraphLengthByPath(s.sec, s.para, path)));
        n++;
    }
    while (n > lines.length) {   // 남으면 마지막 문단을 앞 문단에 붙임
        check(doc.mergeParagraphInCellByPath(s.sec, s.para, J(cellParaPath(s, n - 1))));
        n--;
    }
    const old = readSlot(doc, s).split('\n');
    for (let i = 0; i < lines.length; i++) {
        const d = diff(old[i] || '', lines[i]);
        const path = J(cellParaPath(s, i));
        if (d.del) check(doc.deleteTextInCellByPath(s.sec, s.para, path, d.off, d.del));
        if (d.ins) check(doc.insertTextInCellByPath(s.sec, s.para, path, d.off, d.ins));
    }
}

// ---- 자주 쓰는 편집: 고른 칸 전체에 ----
function cellParas(doc, s) {   // [[path 글, 글자 수]]
    const idx = s.kind === 'cellpara' ? [s.idx] : [...Array(cellParaCount(doc, s)).keys()];
    return idx.map(i => {
        const path = J(cellParaPath(s, i));
        return [path, doc.getCellParagraphLengthByPath(s.sec, s.para, path)];
    });
}

export function charProps(doc, s) {
    const r = s.kind === 'para' ? doc.getCharPropertiesAt(s.sec, s.para, 0)
        : doc.getCellCharPropertiesAtByPath(s.sec, s.para, cellParas(doc, s)[0][0], 0);
    return JSON.parse(r);
}

export function paraProps(doc, s) {
    const r = s.kind === 'para' ? doc.getParaPropertiesAt(s.sec, s.para)
        : doc.getCellParaPropertiesAtByPath(s.sec, s.para, cellParas(doc, s)[0][0]);
    return JSON.parse(r);
}

// 문단 여백·첫 줄: rhwp 는 읽을 때 화면 px, 넣을 때 1pt = 200 (한글 문단 여백은 HWPUNIT 의 2배로 저장)
export const PARA_UNIT_PER_PT = 200;
export const pxToPt = px => Math.round(px * 0.75 * 10) / 10;
// 눈금줄에서 끈 자리(쪽 px, 단 왼쪽 기준) → 문단 모양 값. first = 첫 줄 시작, rest = 둘째 줄부터 시작, right = 오른쪽 여백
// rhwp: 들여쓰기(indent>0) 면 첫 줄 = 왼쪽 여백 + indent, 내어쓰기(indent<0) 면 둘째 줄부터 = 왼쪽 여백 + |indent|
export function rulerMarks(p) {
    return { first: p.marginLeft + Math.max(p.indent, 0), rest: p.marginLeft + Math.max(-p.indent, 0), right: p.marginRight };
}
export function rulerProps(m) {
    const u = px => Math.round(Math.max(0, px) * 0.75) * PARA_UNIT_PER_PT;   // 1pt 단위로 맞춤
    const left = Math.min(m.first, m.rest);
    return { marginLeft: u(left), indent: u(m.first - left) - u(m.rest - left), marginRight: u(m.right) };
}

export function indentProps(doc, s, what, stepPt = 10) {
    const p = paraProps(doc, s);
    const left = Math.round(pxToPt(p.marginLeft) * PARA_UNIT_PER_PT), first = Math.round(pxToPt(p.indent) * PARA_UNIT_PER_PT);
    const st = stepPt * PARA_UNIT_PER_PT;
    if (what === 'in') return { indent: first + st };                 // 첫 줄 들여쓰기
    if (what === 'out') return { indent: first - st };                // 첫 줄 내어쓰기 (나머지 줄이 들어감)
    if (what === 'more') return { marginLeft: left + st };            // 왼쪽 여백 늘리기
    return { marginLeft: Math.max(0, left - st) };                    // 왼쪽 여백 줄이기
}

export function applyChar(doc, s, props) {
    if (s.cells) { for (const x of s.cells) applyChar(doc, x, props); return true; }   // 칸 블록 (cellblock.js blockSlot)
    if (s.kind === 'para') return check(doc.applyCharFormat(s.sec, s.para, 0, doc.getParagraphLength(s.sec, s.para), J(props)));
    for (const [p, n] of cellParas(doc, s)) check(doc.applyCharFormatInCellByPath(s.sec, s.para, p, 0, n, J(props)));
}

export function applyPara(doc, s, props) {
    if (s.cells) { for (const x of s.cells) applyPara(doc, x, props); return true; }
    if (s.kind === 'para') return check(doc.applyParaFormat(s.sec, s.para, J(props)));
    for (const [p] of cellParas(doc, s)) check(doc.applyParaFormatInCellByPath(s.sec, s.para, p, J(props)));
}

function needTable(s) {
    if (s.table == null) throw new Error('표 칸을 먼저 누르세요 (안쪽 표는 아직 안 됩니다)');
    return s.table.split('|').map(Number);
}

function tableWidth(doc, sec, para, ctrl) {
    const cells = JSON.parse(doc.getTableCellBboxes(sec, para, ctrl, 0));
    const x1 = Math.min(...cells.map(c => c.x)), x2 = Math.max(...cells.map(c => c.x + c.w));
    return { cells, w: x2 - x1 };
}

// 칸을 더해도 표 너비는 그대로 (한글처럼 쪽 밖으로 넘치지 않게): 모든 칸 너비를 같은 비율로 줄임
function keepWidth(doc, sec, para, ctrl, before) {
    const { cells, w } = tableWidth(doc, sec, para, ctrl);
    if (!(w > before + 1)) return;
    const k = before / w;
    // 모든 칸을 같은 비율로 (합친 칸이 없는 표만 여기 옴 — plainTable)
    const deltas = cells.map(c => ({ cellIdx: c.cellIdx, widthDelta: Math.round((c.w * k - c.w) * PX_TO_HWPUNIT) }));
    if (deltas.length) check(doc.resizeTableCells(sec, para, ctrl, J(deltas)));
}

// rhwp 0.9.1 은 칸이 합쳐진 표에 줄·칸을 더하거나 지우면 열 너비가 틀어짐 (학교 교과협의록 서식으로 확인) → 그런 표는 막음.
// 0.9.2 는 칸 경계가 줄마다 다른 표도 '합친 칸 있음'으로 봄(한컴처럼 칸 주소를 나눔) → 그런 표도 여기서 막힘 (K4 에서 풂)
export function hasMerged(doc, sec, para, ctrl) {
    return JSON.parse(doc.getTableCellBboxes(sec, para, ctrl, 0)).some(c => c.colSpan > 1 || c.rowSpan > 1);
}
function plainTable(doc, s) {
    const t = needTable(s);
    if (hasMerged(doc, ...t)) throw new Error('칸이 합쳐진 표는 줄·칸 추가/지우기를 아직 막아 두었습니다 (표 모양이 틀어짐). 이 표는 한글에서 고쳐 주세요.');
    return t;
}

const WRAPS = ['Square', 'TopAndBottom', 'BehindText', 'InFrontOfText'];

export const TABLE = {
    // E1: 넣고·지운 뒤 '파일에 적힌 칸 너비'가 줄마다 달라지면 되돌림 (tablecheck.js)
    rowBelow(doc, s) { const [a, b, c] = plainTable(doc, s); return keepShape(doc, a, b, c, () => check(doc.insertTableRow(a, b, c, s.row, true))); },
    deleteRow(doc, s) { const [a, b, c] = plainTable(doc, s); return keepShape(doc, a, b, c, () => check(doc.deleteTableRow(a, b, c, s.row)), DEL_ERR); },
    colRight(doc, s) {
        const [a, b, c] = plainTable(doc, s);
        const before = tableWidth(doc, a, b, c).w;
        keepShape(doc, a, b, c, () => { check(doc.insertTableColumn(a, b, c, s.col + (s.colSpan || 1) - 1, true)); keepWidth(doc, a, b, c, before); });
    },
    deleteCol(doc, s) { const [a, b, c] = plainTable(doc, s); return keepShape(doc, a, b, c, () => check(doc.deleteTableColumn(a, b, c, s.col)), DEL_ERR); },
    mergeRight(doc, s) {
        const [a, b, c] = needTable(s);
        const end = s.col + (s.colSpan || 1);
        const cols = Math.max(...JSON.parse(doc.getTableCellBboxes(a, b, c, 0)).map(x => x.col + x.colSpan));
        if (end >= cols) throw new Error('맨 오른쪽 칸이라 합칠 오른쪽 칸이 없습니다');
        return check(doc.mergeTableCells(a, b, c, s.row, s.col, s.row, end));
    },
    // 칸 경계 끌기 (한글처럼 세로 선을 끌어 너비 바꾸기): 경계 x 의 왼쪽 칸들은 dx 만큼 넓게, 오른쪽 칸들은 좁게.
    // 맨 오른쪽 선이면 표 너비가 바뀜. 칸이 합쳐진 표도 됨 (rhwp resizeTableCells 로 확인)
    resizeBorder(doc, table, x, dx) {
        const [a, b, c] = table.split('|').map(Number);
        const cells = JSON.parse(doc.getTableCellBboxes(a, b, c, 0));
        const left = cells.filter(k => Math.abs(k.x + k.w - x) < 1.5), right = cells.filter(k => Math.abs(k.x - x) < 1.5);
        if (!left.length) throw new Error('칸 경계를 찾지 못했습니다');
        const MIN = 12;   // 칸이 너무 좁아지지 않게 (px)
        dx = Math.max(dx, MIN - Math.min(...left.map(k => k.w)));
        if (right.length) dx = Math.min(dx, Math.min(...right.map(k => k.w)) - MIN);
        const d = Math.round(dx * PX_TO_HWPUNIT);
        if (!d) return;
        return check(doc.resizeTableCells(a, b, c, J([...left.map(k => ({ cellIdx: k.cellIdx, widthDelta: d })),
            ...right.map(k => ({ cellIdx: k.cellIdx, widthDelta: -d }))])));
    },
    // 가로선 끌기 (선생님 2026-12-10 "셀 높이 변경이 안되"): 경계 y 위쪽 줄의 높이를 dy 만큼. 줄 높이는 그 줄에서 시작하고 한 줄만 차지하는 칸이 정함
    // (합친 칸은 높이를 못 바꿈) → 합친 칸뿐인 줄이면 오류
    resizeRowBorder(doc, table, y, dy) {
        const [a, b, c] = table.split('|').map(Number);
        const cells = JSON.parse(doc.getTableCellBboxes(a, b, c, 0));
        const above = cells.find(k => Math.abs(k.y + k.h - y) < 1.5);
        if (!above) throw new Error('칸 경계를 찾지 못했습니다');
        const row = above.row + above.rowSpan - 1;
        const rowCells = cells.filter(k => k.row === row && k.rowSpan === 1);
        if (!rowCells.length) throw new Error('이 줄은 합친 칸뿐이라 높이를 바꿀 수 없어요. 아래 줄 경계를 끌어 보세요.');
        const d = Math.round(Math.max(dy, 12 - Math.min(...rowCells.map(k => k.h))) * PX_TO_HWPUNIT);
        if (!d) return;
        return check(doc.resizeTableCells(a, b, c, J(rowCells.map(k => ({ cellIdx: k.cellIdx, heightDelta: d })))));
    },
    // 0.6.116 (선생님 "셀 내부 세로정렬을 위 가운데 아래로 정할 수 있게해"): 고른 칸의 세로 정렬. 엔진 값 0 위 · 1 가운데 · 2 아래
    // 칸이 다음 쪽으로 이어질 때 '가운데'면 엔진이 이어진 부분의 글·커서를 그 쪽 칸 한가운데에 둠 → '위' 로 바꾸면 칸 맨 위부터
    cellVAlign(doc, s) {
        if (s?.table == null || !Number.isInteger(s.cellBox?.cellIdx)) return null;
        const [a, b, c] = s.table.split('|').map(Number);
        try { return JSON.parse(doc.getCellProperties(a, b, c, s.cellBox.cellIdx)).verticalAlign ?? null; } catch { return null; }
    },
    setVAlign(doc, s, v) {
        const [a, b, c] = needTable(s);
        const i = s.cellBox?.cellIdx;
        if (!Number.isInteger(i)) throw new Error('이 칸은 세로 정렬을 바꿀 수 없어요 (표 속 표는 아직 안 됩니다)');
        if (![0, 1, 2].includes(v)) throw new Error('세로 정렬은 위·가운데·아래 중 하나예요');
        if (TABLE.cellVAlign(doc, s) === v) return null;
        return check(doc.setCellProperties(a, b, c, i, J({ verticalAlign: v })));
    },
    newTable(doc, s, rows = 3, cols = 3) {
        if (s.kind !== 'para') throw new Error('본문 줄을 누른 뒤 표를 넣으세요 (그 줄 끝에 생깁니다)');
        return check(doc.createTable(s.sec, s.para, doc.getParagraphLength(s.sec, s.para), rows, cols));
    },
};

const clampIn = (v, lo, hi) => Math.max(lo, Math.min(Math.max(lo, hi), v));

// 같은 표 칸인지 (칸 안 문단 번호는 맨 끝 단계만 빼고 비교 — withPara 면 끝까지)
function sameCell(a, b, withPara = false) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((c, i) => c.controlIndex === b[i].controlIndex && c.cellIndex === b[i].cellIndex
        && (!withPara && i === a.length - 1 ? true : c.cellParaIndex === b[i].cellParaIndex));
}

// 쪽 위 그림 목록에서 { sec, para(칸 그림이면 표가 든 본문 문단), ctrl, cellPath } 인 그림 찾기
function findPic(doc, page, ref) {
    const inCell = Array.isArray(ref.cellPath) && ref.cellPath.length > 0;
    return PIC.listOnPage(doc, page).find(p => p.sec === ref.sec && p.ctrl === ref.ctrl && p.inCell === inCell
        && (inCell ? p.parentPara === (ref.parentPara ?? ref.para) && sameCell(p.cellPath, ref.cellPath, true) : p.para === ref.para)) || null;
}

// 표 칸 그림을 화면 자리 (tx, ty) 에 놓기: 칸 그림 기준(가로 칸·세로 칸 문단)을 px 로 바로 알 수 없어서
// 한 번 놓고 실제 그려진 자리와의 차이만큼 고치기를 몇 번 (엔진이 칸 안으로 맞추면 더 못 가니 멈춤)
// 0.6.116 (선생님 "그림이 문자가 있는 영역을 전혀 침범 못해"): 엔진이 칸 그림에 주는 기본은 '어울림'(Square)·쪽 안 제한·겹침 안 됨이라
// 글이 있는 줄 위로는 못 올라감(위로 175px 끌어도 0px). 칸 안 '어울림·자리 차지'는 엔진이 글을 비켜 그리지도 못하고 그림만 칸 맨 위로 튐
// → 칸 안에서 옮길 땐 '글 앞으로'(원래 '글 뒤로'면 그대로) + 제한 풀기 → 놓은 자리 그대로, 글은 그대로
function placeInCell(doc, page, ref, tx, ty) {
    let now = findPic(doc, page, ref);
    let wrap = 'InFrontOfText';
    try { if (now && PIC.props(doc, now).textWrap === 'BehindText' && !PIC.props(doc, now).treatAsChar) wrap = 'BehindText'; } catch { /* 모르면 글 앞으로 */ }
    for (let i = 0; i < 4 && now; i++) {
        const ex = tx - now.x, ey = ty - now.y;
        if (Math.abs(ex) < 0.5 && Math.abs(ey) < 0.5) break;
        const cur = PIC.props(doc, now);
        check(doc.setCellPicturePropertiesByPath(now.sec, now.parentPara, J(now.cellPath), now.ctrl, J({
            treatAsChar: false, textWrap: wrap, restrictInPage: false, allowOverlap: true,
            horzOffset: Math.round((cur.horzOffset || 0) + ex * PX_TO_HWPUNIT),
            vertOffset: Math.round((cur.vertOffset || 0) + ey * PX_TO_HWPUNIT),
        })));
        const next = findPic(doc, page, ref);
        if (!next || (Math.abs(next.x - now.x) < 0.1 && Math.abs(next.y - now.y) < 0.1)) { now = next; break; }
        now = next;
    }
    return now;
}

// 그림이 화면 다시 맞춤으로 앞·뒤 쪽으로 밀렸을 때도 찾기 (page 부터 가까운 쪽 순서)
function findPicNear(doc, page, ref) {
    const n = doc.pageCount();
    for (const p of [page, page + 1, page - 1, page + 2, page - 2]) {
        if (p < 0 || p >= n) continue;
        const hit = findPic(doc, p, ref);
        if (hit) return hit;
    }
    return null;
}

// page 쪽에서 '시작하는' 본문 문단 (앞 쪽에서 이어진 문단에 붙이면 그림이 앞 쪽에 나옴). 놓은 곳(cy)과 가까운 순서.
// 단, 그 쪽 맨 첫 문단·맨 끝 문단은 뒤로 미룸: 앞 쪽 글이 조금만 줄거나 늘어도 그 문단이 앞·뒤 쪽으로 넘어가고
// 그림도 따라가 버림 (브라우저 확인: 1쪽 표 칸 사진을 빼서 칸이 줄자 2쪽 첫 문단에 붙은 그림이 1쪽으로 감)
function bodyParasOnPage(doc, page, slots, cy) {
    const starts = s => { try { return JSON.parse(doc.getPageOfPosition(s.sec, s.para)).page === page; } catch { return true; } };
    const seen = new Set();
    const own = slots.filter(s => s.kind === 'para' && starts(s));
    const edge = new Set(own.length > 2 ? [Math.min(...own.map(s => s.para)), Math.max(...own.map(s => s.para))] : []);
    const out = own
        .map(s => ({ s, d: (cy < s.y1 ? s.y1 - cy : cy > s.y2 ? cy - s.y2 : 0) + (edge.has(s.para) ? 1e6 : 0) }))
        .sort((a, b) => a.d - b.d).map(o => ({ sec: o.s.sec, para: o.s.para }));
    // 글 줄이 없는 문단(표만 든 문단 등)도 그 쪽 첫 문단이면 후보로
    try {
        const first = JSON.parse(doc.getPositionOfPage(page));
        if (first?.ok !== false && Number.isInteger(first?.para)) out.push({ sec: first.sec ?? 0, para: first.para });
    } catch { /* 모름 */ }
    return out.filter(c => { const k = `${c.sec}|${c.para}`; return !seen.has(k) && seen.add(k); });
}

// 그림(src = relocateFloatingPicture 앞 4 인자)을 page 쪽 본문 줄에 붙여 (x, y) 에 '글 앞으로' 띄우기. 못 하면 손대기 전으로 되돌리고 null.
// 1단계: 그 쪽 첫 후보 줄로 옮겨 일단 띄움 — 글자처럼 붙은 그림·표 칸 그림이 빠지면 글이 당겨져 쪽이 바뀔 수 있어서
// 2단계: 바뀐 모양에서 그 쪽에서 시작하는 줄을 다시 골라 붙이고, 실제로 그 쪽 그 자리에 나오는지 확인
function toBodyOnPage(doc, src, page, x, y, slots) {
    const cy = y;
    const snap = doc.saveSnapshot?.();
    const undo = () => { if (snap != null) { doc.restoreSnapshot(snap); doc.discardSnapshot(snap); } };
    let ref = null;
    const put = (c, from) => {
        const r = check(doc.relocateFloatingPicture(...from, c.sec, c.para, 0, '[]', Math.round(x * PX_TO_HWPUNIT), Math.round(y * PX_TO_HWPUNIT)));
        ref = { sec: r.sec ?? c.sec, para: r.paraIdx, ctrl: r.controlIdx, inCell: false };
        check(doc.setPictureProperties(ref.sec, ref.para, ref.ctrl, J(PIC.floatProps(doc, ref, x, y, from[2] === '[]'))));
        const hit = findPic(doc, page, ref);
        return hit && Math.abs(hit.x - x) < 1.5 && Math.abs(hit.y - y) < 1.5 ? hit : null;
    };
    try {
        const first = bodyParasOnPage(doc, page, slots, cy);
        if (!first.length) { undo(); return null; }
        const hit = put(first[0], src);
        if (hit) { if (snap != null) doc.discardSnapshot(snap); return { ok: true, where: 'page', page, picKey: hit.key }; }
        let again;
        try { again = pageSlots(doc, page); } catch { again = []; }
        for (const c of bodyParasOnPage(doc, page, again, cy).slice(0, 8)) {
            if (c.sec === ref.sec && c.para === ref.para) continue;
            const h = put(c, [ref.sec, ref.para, '[]', ref.ctrl]);
            if (h) { if (snap != null) doc.discardSnapshot(snap); return { ok: true, where: 'page', page, picKey: h.key }; }
        }
    } catch { /* 이 쪽 본문에는 못 붙임 */ }
    undo();
    return null;
}

// 사진 넣기 (0.6.91 선생님 "문서 작성에 사진 추가가 안돼"): 본문 줄이면 그 줄 끝에 글자처럼, 표 칸이면 그 칸 안에 칸과 함께 움직이게.
// 크기는 HWPUNIT(1cm = 2835). 가로 maxWidth 안으로 줄이고 가로세로 비율은 그대로. 사진 바이트는 이 PC 밖으로 나가지 않음.
export const HU_PER_CM = 2835;
// 0.6.136 선생님 "아래쪽에 공간이 남아 있음에도 그림이 아래 내려가있고": 엔진은 칸 그림을 '어울림'(떠 있는 그림)으로 넣어
// 큰 칸에서는 그림이 다음 쪽 칸 맨 위로 튐 → 한글에서 붙여 넣은 그림처럼 '글자처럼 취급'으로 그 줄에 붙임 (글과 함께 흐름)
function cellInline(doc, sec, pp, path, r) {
    const ctrl = r?.controlIdx;
    if (Number.isInteger(ctrl)) {
        try { check(doc.setCellPicturePropertiesByPath(sec, pp, path, ctrl, J({ treatAsChar: true }))); } catch { /* 못 바꾸면 엔진 기본 그대로 */ }
        // 한글에서 만든 hwp 서식은 엔진이 그 문단 줄 높이를 다시 재지 않아 그림이 칸 밖으로 잘리고 표도 안 늘어남
        // → 빈칸 하나를 넣었다 지워 그 문단 줄을 다시 재게 함 (글은 그대로)
        reflowCellPara(doc, sec, pp, path);
    }
    return r;
}
function reflowCellPara(doc, sec, pp, path) {
    try { check(doc.insertTextInCellByPath(sec, pp, path, 0, ' ')); check(doc.deleteTextInCellByPath(sec, pp, path, 0, 1)); } catch { /* 다시 못 재도 그림은 그대로 */ }
}

export const PIC = {
    EXT: { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/bmp': 'bmp' },
    // 가로 widthHu 로 맞춘 (가로, 세로)
    fit(naturalW, naturalH, widthHu) {
        if (!(naturalW > 0 && naturalH > 0)) throw new Error('사진 크기를 읽지 못했습니다');
        const w = Math.max(HU_PER_CM / 2, Math.round(widthHu));
        return { width: w, height: Math.max(HU_PER_CM / 4, Math.round(w * naturalH / naturalW)) };
    },
    // 칸에 넣을 수 있는 가로 (칸 너비 px → HWPUNIT, 여백 조금 뺌). 본문이면 null
    cellMaxWidth(s) {
        return s.kind === 'cell' && s.cellBox?.w ? Math.floor(s.cellBox.w * PX_TO_HWPUNIT * 0.92) : null;
    },
    insert(doc, s, bytes, ext, naturalW, naturalH, widthHu, desc = '') {
        if (!s) throw new Error('먼저 문서에서 글이나 표 칸을 누르세요');
        if (!bytes?.length) throw new Error('사진 파일이 비어 있습니다');
        const { width, height } = PIC.fit(naturalW, naturalH, Math.min(widthHu, PIC.cellMaxWidth(s) ?? widthHu));
        // 엔진은 '원래 크기'(픽셀 × 75)보다 크게 넣으면 그림을 잘라 낸 것으로 기록해서, 원래 크기를 넣는 크기와 같게 알려 줌
        const nw = Math.max(1, Math.round(width / PX_TO_HWPUNIT)), nh = Math.max(1, Math.round(height / PX_TO_HWPUNIT));
        if (s.kind === 'para') {
            const r = check(doc.insertPicture(s.sec, s.para, doc.getParagraphLength(s.sec, s.para), '', bytes, width, height, nw, nh, ext, desc));
            // 기본은 쪽 맨 위 왼쪽에 떠 있는 그림이라 글자처럼 그 줄에 붙임
            check(doc.setPictureProperties(s.sec, r.paraIdx, r.controlIdx, J({ treatAsChar: true })));
            return r;
        }
        if (s.kind === 'cell') {
            const i = Number.isInteger(s.cellPara) ? s.cellPara : 0;
            const path = J(cellParaPath(s, i));
            return cellInline(doc, s.sec, s.para, path, check(doc.insertPictureInCell(s.sec, s.para, 0, path, bytes, width, height, nw, nh, ext, desc)));
        }
        throw new Error('이 자리에는 사진을 넣을 수 없어요. 본문 줄이나 표 칸을 누르세요');
    },
    // 커서 자리(caret.js 의 { sec, para, off, cell })에 넣고 새 커서 자리를 돌려 줌 (붙여넣기용)
    // cellWidthPx: 표 칸 안이면 그 칸 너비(px, 모르면 생략)
    insertAt(doc, pos, bytes, ext, naturalW, naturalH, widthHu, desc = '', cellWidthPx = null) {
        if (!pos) throw new Error('먼저 문서에서 사진 넣을 자리를 누르세요');
        if (!bytes?.length) throw new Error('사진 파일이 비어 있습니다');
        const cap = pos.cell && cellWidthPx ? Math.floor(cellWidthPx * PX_TO_HWPUNIT * 0.92) : null;
        const { width, height } = PIC.fit(naturalW, naturalH, Math.min(widthHu, cap ?? widthHu));
        const nw = Math.max(1, Math.round(width / PX_TO_HWPUNIT)), nh = Math.max(1, Math.round(height / PX_TO_HWPUNIT));
        if (!pos.cell) {
            const r = check(doc.insertPicture(pos.sec, pos.para, pos.off, '', bytes, width, height, nw, nh, ext, desc));
            check(doc.setPictureProperties(pos.sec, r.paraIdx, r.controlIdx, J({ treatAsChar: true })));
            return { ...pos };   // 글자 자리 번호는 그림을 세지 않으므로 그대로 (엔진이 주는 logicalOffset 은 그림을 센 번호라 쓰면 한 글자 건너뜀)
        }
        // 0.6.136: 칸 너비의 반이 넘는 그림을 글 뒤에 붙이면 엔진이 다음 줄로 넘기지 않아 오른쪽이 칸 밖으로 잘림
        // → 한글처럼 그림이 제 줄에 오게 커서 앞에서 문단을 나눠 그 줄 맨 앞에 넣음
        let at = pos;
        if (cap && width > cap / 2 && pos.off > 0) {
            const r = check(doc.splitParagraphInCellByPath(pos.sec, pos.cell.pp, J(pos.cell.path), pos.off));
            const last = pos.cell.path.length - 1;
            const path = pos.cell.path.map((c, k) => (k === last ? { ...c, cellParaIndex: r.cellParaIndex ?? c.cellParaIndex + 1 } : c));
            at = { ...pos, off: 0, cell: { ...pos.cell, path } };
        }
        cellInline(doc, at.sec, at.cell.pp, J(at.cell.path), check(doc.insertPictureInCell(at.sec, at.cell.pp, at.off, J(at.cell.path), bytes, width, height, nw, nh, ext, desc)));
        return { ...at };
    },
    // 0.6.96: 쪽 위 그림 목록 (위치·크기·본문/표 칸 구분)
    listOnPage(doc, page) {
        let lay;
        try { lay = JSON.parse(doc.getPageControlLayout(page)); } catch { return []; }
        const out = [];
        for (const c of lay?.controls || []) {
            if (c.type !== 'image' || !(c.w > 0 && c.h > 0)) continue;
            const inCell = Array.isArray(c.cellPath) && c.cellPath.length > 0;
            const sec = c.secIdx ?? 0;
            const para = c.paraIdx ?? 0;
            const parentPara = c.parentParaIdx ?? para;
            const ctrl = c.controlIdx ?? 0;
            const key = inCell ? `img|c|${sec}|${parentPara}|${J(c.cellPath)}|${ctrl}` : `img|p|${sec}|${para}|${ctrl}`;
            out.push({ key, page, x: c.x, y: c.y, w: c.w, h: c.h, sec, para, parentPara, ctrl, cellPath: inCell ? c.cellPath : null, inCell });
        }
        return out;
    },
    props(doc, pic) {
        const raw = pic.inCell
            ? doc.getCellPicturePropertiesByPath(pic.sec, pic.parentPara, J(pic.cellPath), pic.ctrl)
            : doc.getPictureProperties(pic.sec, pic.para, pic.ctrl);
        return JSON.parse(raw);
    },
    // 그림을 화면 기준 (dxPx, dyPx) 만큼 옮김 — 놓은 자리 그대로 (0.6.101 선생님 "그림 이동 자유도가 많이 떨어져").
    // - 본문 그림: 용지(Paper) 기준 자유 배치 + '글 앞으로'(둘레 글이 밀리거나 줄이 갈라지지 않음)
    // - 표 칸 그림: 그림 가운데를 놓은 곳이 같은 칸이면 그 칸 안에서, 다른 칸이면 그 칸으로 옮겨 넣고,
    //   표 칸 밖이면 표에서 꺼내 쪽 위(본문)에 '글 앞으로' 띄움 (엔진 relocateFloatingPicture: 같은 그림 그대로 옮김)
    // 돌려 주는 값: { ok, where: 'page'|'cell'|'other-cell'|'out', picKey: 옮긴 뒤 그림 열쇠(못 찾으면 null) }
    move(doc, pic, dxPx, dyPx, pageInfo = null, slots = null) {
        if (!pic || (Math.abs(dxPx) < 0.5 && Math.abs(dyPx) < 0.5)) return null;
        const { x, y } = PIC.clampToPage(pic, pic.x + dxPx, pic.y + dyPx, pageInfo);
        if (!pic.inCell) {
            check(doc.setPictureProperties(pic.sec, pic.para, pic.ctrl, J(PIC.floatProps(doc, pic, x, y, true))));
            return { ok: true, where: 'page', picKey: findPic(doc, pic.page, pic)?.key ?? pic.key };
        }
        if (!slots) { try { slots = pageSlots(doc, pic.page); } catch { slots = []; } }
        const cx = x + pic.w / 2, cy = y + pic.h / 2;
        const inBox = b => !!b && cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h;
        const cells = slots.filter(s => s.kind === 'cell' && s.cellBox && s.path);
        const own = cells.find(s => s.sec === pic.sec && s.para === pic.parentPara && sameCell(s.path, pic.cellPath));
        const inOwn = () => {
            // 가로는 칸 너비 안, 세로는 칸 위쪽 아래로 (아래로 끌면 칸이 늘어남). 칸 테두리를 모르면(표 속 표) 엔진이 칸 안으로 맞춰 줌
            const b = own?.cellBox;
            const hit = placeInCell(doc, pic.page, pic, b ? clampIn(x, b.x, b.x + b.w - pic.w) : x, b ? Math.max(b.y, y) : y);
            return { ok: true, where: 'cell', picKey: hit?.key ?? pic.key };
        };
        if (!own || inBox(own.cellBox)) return inOwn();
        const src = [pic.sec, pic.parentPara, J(pic.cellPath), pic.ctrl];
        const other = cells.find(s => s !== own && inBox(s.cellBox));
        if (other) {
            const r = check(doc.relocateFloatingPicture(...src, other.sec, other.para, 0, J(other.path), 0, 0));
            const ref = { sec: r.sec ?? other.sec, para: r.paraIdx, ctrl: r.controlIdx, cellPath: r.cellPath, inCell: true };
            const b = other.cellBox;
            const hit = placeInCell(doc, pic.page, ref, clampIn(x, b.x, b.x + b.w - pic.w), Math.max(b.y, y));
            return { ok: true, where: 'other-cell', picKey: hit?.key ?? null };
        }
        // 표 칸 밖 → 놓은 곳과 가까운 본문 줄에 붙여 쪽 위에 띄움. 그 쪽에 제대로 안 나오면(쪽 전체가 표인 서식 등) 되돌리고 다음 줄
        const paras = slots.filter(s => s.kind === 'para')
            .map(s => ({ s, d: cy < s.y1 ? s.y1 - cy : cy > s.y2 ? cy - s.y2 : 0 }))
            .sort((a, b) => a.d - b.d).slice(0, 4).map(o => o.s);
        for (const s of paras) {
            const snap = doc.saveSnapshot?.();
            try {
                const r = check(doc.relocateFloatingPicture(...src, s.sec, s.para, 0, '[]', Math.round(x * PX_TO_HWPUNIT), Math.round(y * PX_TO_HWPUNIT)));
                const ref = { sec: r.sec ?? s.sec, para: r.paraIdx, ctrl: r.controlIdx, inCell: false };
                check(doc.setPictureProperties(ref.sec, ref.para, ref.ctrl, J(PIC.floatProps(doc, ref, x, y))));
                const hit = findPic(doc, pic.page, ref);
                if (hit && Math.abs(hit.x - x) < 1.5 && Math.abs(hit.y - y) < 1.5) {
                    if (snap != null) doc.discardSnapshot(snap);
                    return { ok: true, where: 'out', picKey: hit.key };
                }
            } catch { /* 이 줄에는 못 붙임 → 되돌리고 다음 줄 */ }
            if (snap == null) break;
            doc.restoreSnapshot(snap);
            doc.discardSnapshot(snap);
        }
        return inOwn();   // 꺼낼 곳이 없으면 칸 안에서 가장 가까운 자리로
    },
    // 다른 쪽으로 옮기기 (0.6.104 선생님 "한글 편집기에서 다른 페이지로 이동하는 것도 구현해"):
    // page 쪽의 (x, y) px 에 그림 왼쪽 위가 오게. 같은 쪽이면 move 와 같음.
    // 떠 있는 그림의 '용지 기준' 자리는 그림이 붙은 문단이 있는 쪽 기준이라, 그 쪽에서 시작하는 문단으로 다시 붙임(relocateFloatingPicture).
    // - 표 칸 그림을 그 쪽 표 칸 위에 놓으면 그 칸 안으로
    // - 그 밖에는 그 쪽 본문 줄에 붙여 '글 앞으로' 띄움 (놓은 자리와 가까운 줄부터)
    // - 그 쪽이 통째로 표라 붙일 본문 줄이 없으면 놓은 곳 아래 표 칸 안으로, 칸도 없으면 오류(그림은 그대로)
    // 돌려 주는 값: { ok, where: 'page'|'cell'|'other-cell'|'cell-fallback', page: 옮긴 뒤 쪽, picKey }
    moveToPage(doc, pic, page, x, y, pageInfo = null) {
        if (!pic) return null;
        const n = doc.pageCount();
        page = Math.max(0, Math.min(n - 1, Math.round(page)));   // 마지막 쪽 뒤에 놓으면 마지막 쪽으로
        if (page === pic.page) {
            const r = PIC.move(doc, pic, x - pic.x, y - pic.y, pageInfo);
            return r && { ...r, page };
        }
        const info = pageInfo || JSON.parse(doc.getPageInfo(page));
        ({ x, y } = PIC.clampToPage(pic, x, y, info));
        let slots;
        try { slots = pageSlots(doc, page); } catch { slots = []; }
        const cx = x + pic.w / 2, cy = y + pic.h / 2;
        const inBox = b => !!b && cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h;
        const cellAt = slots.find(s => s.kind === 'cell' && s.cellBox && s.path && inBox(s.cellBox));
        // 엔진은 '글자처럼' 붙은 그림은 옮겨 붙이지 못함 → 먼저 띄움 (실패하면 바깥 change() 가 통째로 되돌림)
        let inline = false;
        try { inline = !!PIC.props(doc, pic).treatAsChar; } catch { /* 모르면 그대로 */ }
        if (inline) {
            if (pic.inCell) check(doc.setCellPicturePropertiesByPath(pic.sec, pic.parentPara, J(pic.cellPath), pic.ctrl, J({ treatAsChar: false })));
            else check(doc.setPictureProperties(pic.sec, pic.para, pic.ctrl, J(PIC.floatProps(doc, pic, pic.x, pic.y))));
        }
        const src = pic.inCell ? [pic.sec, pic.parentPara, J(pic.cellPath), pic.ctrl] : [pic.sec, pic.para, '[]', pic.ctrl];
        const intoCell = (s, where) => {
            const r = check(doc.relocateFloatingPicture(...src, s.sec, s.para, 0, J(s.path), 0, 0));
            const ref = { sec: r.sec ?? s.sec, para: r.paraIdx, ctrl: r.controlIdx, cellPath: r.cellPath, inCell: true };
            const b = s.cellBox;
            const hit = placeInCell(doc, page, ref, clampIn(x, b.x, b.x + b.w - pic.w), Math.max(b.y, y))
                || findPicNear(doc, page, ref);
            return { ok: true, where, page: hit?.page ?? page, picKey: hit?.key ?? null };
        };
        if (pic.inCell && cellAt) return intoCell(cellAt, 'other-cell');
        const body = toBodyOnPage(doc, src, page, x, y, slots);
        if (body) return body;
        if (cellAt) return intoCell(cellAt, 'cell-fallback');
        throw new Error(`${page + 1}쪽은 표로 꽉 차 있어 그림을 붙일 본문 줄이 없어요. 그 쪽의 표 칸 위에 놓아 보세요.`);
    },
    // 쪽 밖으로 나가지 않게 (그림이 쪽보다 크면 80% 는 보이게)
    clampToPage(pic, x, y, pageInfo) {
        const maxX = pageInfo?.width ? Math.max(0, pageInfo.width - Math.min(pic.w, pageInfo.width * 0.8)) : 1e6;
        const maxY = pageInfo?.height ? Math.max(0, pageInfo.height - Math.min(pic.h, pageInfo.height * 0.8)) : 1e6;
        return { x: clampIn(x, 0, maxX), y: clampIn(y, 0, maxY) };
    },
    // 쪽 위 자유 배치 속성. 글자 배치는 '글 앞으로'(글이 그림을 피해 밀리지 않음). 원래 '글 뒤로'였던 그림(배경·워터마크)만 그대로 둠
    // keep: 이미 떠 있던 본문 그림은 고른 배치(어울림·자리 차지 등)를 그대로 (0.6.116 [배치] 메뉴로 고른 것을 끌어도 안 바뀌게).
    //       글자처럼 붙어 있던 그림은 남은 '어울림' 때문에 줄이 갈라지므로(0.6.101) 늘 '글 앞으로'
    floatProps(doc, pic, x, y, keep = false) {
        let wrap = 'InFrontOfText';
        try {
            const p = PIC.props(doc, pic);
            if (p.textWrap === 'BehindText') wrap = 'BehindText';
            else if (keep && !p.treatAsChar && WRAPS.includes(p.textWrap)) wrap = p.textWrap;
        } catch { /* 모르면 글 앞으로 */ }
        return {
            treatAsChar: false, horzRelTo: 'Paper', vertRelTo: 'Paper', horzAlign: 'Left', vertAlign: 'Top',
            horzOffset: Math.round(Math.max(0, x) * PX_TO_HWPUNIT), vertOffset: Math.round(Math.max(0, y) * PX_TO_HWPUNIT),
            textWrap: wrap, restrictInPage: false, allowOverlap: true,
        };
    },
    resize(doc, pic, newWPx, newHPx) {
        if (!pic) return null;
        // 0.6.136: 표 칸 그림은 칸 너비를 넘으면 칸 밖이 잘려 보임 → 칸 안 너비까지만 (비율 그대로)
        const box = pic.inCell ? PIC.cellInnerWidth(doc, pic) : null;
        // 글자처럼 붙은 그림은 그 줄의 그림 자리부터 칸 오른쪽 끝까지, 떠 있는 그림은 칸 너비까지
        const cap = box && Math.max(40, pic.x != null && PIC.isInline(doc, pic) ? Math.min(box.w, box.right - pic.x) : box.w);
        if (cap && newWPx > cap) { newHPx = newHPx * cap / newWPx; newWPx = cap; }
        const width = Math.max(Math.round(HU_PER_CM / 2), Math.round(newWPx * PX_TO_HWPUNIT));
        const height = Math.max(Math.round(HU_PER_CM / 4), Math.round(newHPx * PX_TO_HWPUNIT));
        if (!pic.inCell) return check(doc.setPictureProperties(pic.sec, pic.para, pic.ctrl, J({ width, height })));
        const r = check(doc.setCellPicturePropertiesByPath(pic.sec, pic.parentPara, J(pic.cellPath), pic.ctrl, J({ width, height })));
        reflowCellPara(doc, pic.sec, pic.parentPara, J(pic.cellPath));   // 칸 높이도 새 크기에 맞게
        return r;
    },
    isInline(doc, pic) { try { return !!PIC.props(doc, pic).treatAsChar; } catch { return false; } },
    // 그림이 든 표 칸의 안쪽 너비·오른쪽 끝 { w, right } (px, 칸 여백 조금 뺌). 모르면 null
    cellInnerWidth(doc, pic) {
        const c = pic?.cellPath?.[0];
        if (!c) return null;
        try {
            const box = JSON.parse(doc.getTableCellBboxes(pic.sec, pic.parentPara, c.controlIndex, 0)).find(b => b.cellIdx === c.cellIndex);
            return box?.w > 0 ? { w: Math.floor(box.w * 0.96), right: box.x + box.w * 0.98 } : null;
        } catch { return null; }
    },
    setInline(doc, pic, inline) {
        if (!pic || pic.inCell) return null;
        // 글자처럼: 처음 넣을 때와 같은 '어울림' 으로 (글 앞으로 상태가 남지 않게)
        if (inline) return check(doc.setPictureProperties(pic.sec, pic.para, pic.ctrl, J({ treatAsChar: true, textWrap: 'Square' })));
        return check(doc.setPictureProperties(pic.sec, pic.para, pic.ctrl, J(PIC.floatProps(doc, pic, pic.x, pic.y))));
    },
    // 0.6.116 (선생님 "사진 넣는 위치가 너무 제한적이야 원래 한컴 오피스처럼"): 한글의 '본문과의 배치'
    // 'char' 글자처럼 취급 · 'Square' 어울림 · 'TopAndBottom' 자리 차지 · 'BehindText' 글 뒤로 · 'InFrontOfText' 글 앞으로
    wrapOf(doc, pic) {
        try { const p = PIC.props(doc, pic); return p.treatAsChar ? 'char' : (p.textWrap || 'Square'); } catch { return null; }
    },
    // 표 칸 안에서는 rhwp 0.9.1 이 '어울림·자리 차지' 그림 둘레로 글을 비켜 그리지 못해(그림만 칸 맨 위로 튐) 셋만 고를 수 있게
    wrapChoices(pic) { return pic?.inCell ? ['char', 'InFrontOfText', 'BehindText'] : ['char', ...WRAPS]; },
    setWrap(doc, pic, mode) {
        if (!pic) return null;
        if (!PIC.wrapChoices(pic).includes(mode)) throw new Error('표 칸 안 그림은 글자처럼·글 앞으로·글 뒤로만 고를 수 있어요');
        if (PIC.wrapOf(doc, pic) === mode) return null;
        if (mode === 'char') {
            if (!pic.inCell) return PIC.setInline(doc, pic, true);
            const r = check(doc.setCellPicturePropertiesByPath(pic.sec, pic.parentPara, J(pic.cellPath), pic.ctrl, J({ treatAsChar: true, textWrap: 'Square' })));
            reflowCellPara(doc, pic.sec, pic.parentPara, J(pic.cellPath));   // 0.6.136 칸이 그림 높이만큼 늘어나게
            return r;
        }
        if (pic.inCell) {
            check(doc.setCellPicturePropertiesByPath(pic.sec, pic.parentPara, J(pic.cellPath), pic.ctrl,
                J({ treatAsChar: false, textWrap: mode, restrictInPage: false, allowOverlap: true })));
            const hit = placeInCell(doc, pic.page, pic, pic.x, pic.y) || findPicNear(doc, pic.page, pic);   // 글자처럼에서 띄우면 칸 위로 튀므로 제자리로
            return { ok: true, picKey: hit?.key ?? pic.key, page: hit?.page ?? pic.page };
        }
        // 본문: 지금 보이는 자리 그대로 띄우고 배치만 바꿈 (글자처럼이던 그림도 제자리에서 떠오름)
        check(doc.setPictureProperties(pic.sec, pic.para, pic.ctrl, J({ ...PIC.floatProps(doc, pic, pic.x, pic.y), textWrap: mode })));
        const hit = findPicNear(doc, pic.page, pic);
        return { ok: true, picKey: hit?.key ?? pic.key, page: hit?.page ?? pic.page };
    },
    // 0.6.118 개체 속성 창: 여러 속성을 한 번에 (크기·바깥 여백·설명 등). 자리·배치는 move·setWrap 으로
    setProps(doc, pic, props) {
        if (!pic) return null;
        return pic.inCell
            ? check(doc.setCellPicturePropertiesByPath(pic.sec, pic.parentPara, J(pic.cellPath), pic.ctrl, J(props)))
            : check(doc.setPictureProperties(pic.sec, pic.para, pic.ctrl, J(props)));
    },
    remove(doc, pic) {
        if (!pic) return null;
        return pic.inCell
            ? check(doc.deleteCellPictureControlByPath(pic.sec, pic.parentPara, J(pic.cellPath), pic.ctrl))
            : check(doc.deletePictureControl(pic.sec, pic.para, pic.ctrl));
    },
};

// ---- rhwp 불러오기: 글루(rhwp.js)는 앱 안 web/vendor, 28MB WASM 은 jsdelivr 에서 받아 지문(SHA-256) 확인 뒤 씀 ----
export const RHWP_VERSION = '0.9.2';   // E1(12-14) 0.9.1 → 0.9.2: 칸 경계가 줄마다 다른 표에 줄을 넣으면 새 줄만 넓게 저장되던 것 고쳐짐
export const RHWP_WASM_URL = `https://cdn.jsdelivr.net/npm/@rhwp/core@${RHWP_VERSION}/rhwp_bg.wasm`;
export const RHWP_WASM_SHA256 = 'a26dc0eace2b4b4a59844eb334c9efacb31e4be4483e20c73aa0360c7db7ecb5';

let loading = null;
export function loadRhwp(progress = () => {}) {
    loading ||= (async () => {
        const mod = await import('../../vendor/rhwp/rhwp.js');
        let ctx = null, last = '';
        globalThis.measureTextWidth ||= (font, text) => {   // 예전 판 rhwp 가 찾는 글자 폭 재기
            ctx ||= document.createElement('canvas').getContext('2d');
            if (font !== last) { ctx.font = font; last = font; }
            return ctx.measureText(text).width;
        };
        progress('한글 엔진 받는 중… (처음 한 번 28MB)');
        let res;
        try {
            res = await fetch(RHWP_WASM_URL, { cache: 'force-cache' });
        } catch {
            throw new Error('한글 엔진을 받지 못했습니다. 인터넷 연결(cdn.jsdelivr.net)을 확인하세요.');
        }
        if (!res.ok) throw new Error(`한글 엔진을 받지 못했습니다 (${res.status})`);
        const bytes = new Uint8Array(await res.arrayBuffer());
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
        if (hash !== RHWP_WASM_SHA256) throw new Error('받은 한글 엔진 파일이 예상과 달라 쓰지 않았습니다 (지문 불일치).');
        progress('한글 엔진 준비 중…');
        await mod.default({ module_or_path: bytes });
        return mod;
    })();
    loading.catch(() => { loading = null; });
    return loading;
}
