// 표 모양 검사 — '파일에 적힌 칸 너비'로 (E1, 2026-12-14)
// 화면 상자(getTableCellBboxes 의 w)만 보면 못 잡는 고장이 있었음: rhwp 0.9.1 은 칸 경계가 줄마다 다른 표에 줄을 넣으면
// 파일에는 새 줄만 1,500 HWPUNIT(약 5mm) 넓게 적는데 화면은 모든 줄을 똑같이 그림(한컴은 파일 값대로 그려 새 줄이 튀어나옴).
// 그래서 줄·칸을 넣거나 지운 뒤 getCellProperties 의 width 를 줄마다(아래로 합친 칸은 걸친 줄마다) 더해 같은지 봄.
// 하기 전부터 줄마다 달랐던 표는 그대로 둠(학교 서식은 원래 조금씩 다를 수 있음). DOM 없이 doc 만 다뤄 Node 에서 시험.
import { moved } from './formulas.js';

export const FILE_TOL = 150;   // HWPUNIT(≈2px, 0.5mm) 까지는 반올림 차이로 봄
export const ADD_ERR = '이 표는 줄·칸을 넣으면 모양이 틀어져서 넣지 않았어요. 한글 프로그램에서 넣어 주세요.';
export const DEL_ERR = '이 표는 지우면 모양이 틀어져서 지우지 않았어요. 한글 프로그램에서 지워 주세요.';

// 줄마다 파일에 적힌 칸 너비 합 (HWPUNIT)
export function fileRowWidths(doc, sec, para, ctrl) {
    const cells = JSON.parse(doc.getTableCellBboxes(sec, para, ctrl, 0));
    const rows = Math.max(0, ...cells.map(k => k.row + k.rowSpan));
    const sum = new Array(rows).fill(0);
    for (const k of cells) {
        const w = JSON.parse(doc.getCellProperties(sec, para, ctrl, k.cellIdx)).width || 0;
        for (let r = k.row; r < k.row + k.rowSpan; r++) sum[r] += w;
    }
    return sum;
}

export const widthsEven = (sum, tol = FILE_TOL) => !sum.length || Math.max(...sum) - Math.min(...sum) <= tol;
export const fileEven = (doc, sec, para, ctrl) => widthsEven(fileRowWidths(doc, sec, para, ctrl));

// fn() 을 한 뒤, 하기 전엔 고른 표였는데 줄마다 너비가 달라졌으면 오류 → Editor.change 가 스냅숏으로 되돌림
export function keepShape(doc, sec, para, ctrl, fn, msg = ADD_ERR) {
    const was = fileEven(doc, sec, para, ctrl);
    const r = fn();
    if (was && !fileEven(doc, sec, para, ctrl)) throw new Error(msg);
    return r;
}

// 칸이 하나도 시작하지 않는 줄(위아래로 합친 칸만 지나가는 줄) 지우기 (12-15 선생님 "이건 안열려").
// 세 줄을 칸마다 위아래로 합치면 엔진은 가운데·아래 줄을 칸 없는 줄로 남기는데, 한컴은 이런 줄을 만들지 않고 이런 파일을 못 엶.
// 줄을 지우면 그 줄을 지나던 합친 칸이 한 줄 짧아지고 칸 높이는 그대로라 보이는 모양이 같음. → 지운 줄 수
const J = JSON.stringify;
export function emptyRows(cells, rowCount) {
    const has = new Set(cells.map(k => k.row));
    return [...Array(rowCount).keys()].filter(r => !has.has(r));
}
function dropIn(read, del) {
    let n = 0;
    for (let guard = 0; guard < 200; guard++) {
        let t;
        try { t = read(); } catch { return n; }
        const e = emptyRows(t.cells, t.rows);
        if (!e.length) return n;
        del(e[e.length - 1]);
        n++;
    }
    return n;
}
// 표 하나 — top = 본문 표(sec, para, ctrl), 안쪽 표는 path(바깥 칸을 지나는 단계 + {controlIndex})
export function dropEmptyRows(doc, sec, para, ctrl, path = null) {
    return path
        ? dropIn(() => ({ cells: JSON.parse(doc.getTableCellBboxesByPath(sec, para, J(path))), rows: JSON.parse(doc.getTableDimensionsByPath(sec, para, J(path))).rowCount }),
            r => doc.deleteTableRowByPath(sec, para, J(path), r))
        : dropIn(() => ({ cells: JSON.parse(doc.getTableCellBboxes(sec, para, ctrl, 0)), rows: JSON.parse(doc.getTableDimensions(sec, para, ctrl)).rowCount }),
            r => { doc.deleteTableRow(sec, para, ctrl, r); moved(doc, sec, para, ctrl, 'row', r, -1); });
}
const dims = f => { try { return JSON.parse(f()).cellCount > 0; } catch { return false; } };
const MAX_CTRL = 8;
// 안쪽 표: 칸마다 문단마다 (두 단계까지)
function eachInner(doc, sec, para, outer, depth, fn) {
    let cells = [];
    try { cells = JSON.parse(doc.getTableCellBboxesByPath(sec, para, J(outer))); } catch { return; }
    for (const id of new Set(cells.map(k => k.cellIdx))) {
        const at = i => [...outer.slice(0, -1), { controlIndex: outer[outer.length - 1].controlIndex, cellIndex: id, cellParaIndex: i }];
        let np = 0;
        try { np = doc.getCellParagraphCountByPath(sec, para, J(at(0))); } catch { continue; }
        for (let i = 0; i < np; i++) for (let c = 0; c < MAX_CTRL; c++) {
            const tp = [...at(i), { controlIndex: c }];
            if (!dims(() => doc.getTableDimensionsByPath(sec, para, J(tp)))) continue;
            fn(sec, para, null, tp);
            if (depth < 2) eachInner(doc, sec, para, tp, depth + 1, fn);
        }
    }
}
// 문서의 모든 표를 하나씩: fn(sec, para, ctrl, path) — 안쪽 표면 ctrl 은 null, path 가 주소
export function eachTable(doc, fn) {
    const secs = typeof doc.getSectionCount === 'function' ? doc.getSectionCount() : 1;
    for (let s = 0; s < secs; s++) {
        const paras = doc.getParagraphCount(s);
        for (let p = 0; p < paras; p++) for (let c = 0; c < MAX_CTRL; c++) {
            if (!dims(() => doc.getTableDimensions(s, p, c))) continue;
            fn(s, p, c, null);
            eachInner(doc, s, p, [{ controlIndex: c }], 1, fn);
        }
    }
}
// 문서 전체 (저장할 때 hwp/exportcheck.js 가 부름)
export function dropEmptyRowsAll(doc) {
    let n = 0;
    eachTable(doc, (...t) => { n += dropEmptyRows(doc, ...t); });
    return n;
}
