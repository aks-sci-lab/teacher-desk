// 표 모양 검사 — '파일에 적힌 칸 너비'로 (E1, 2026-12-14)
// 화면 상자(getTableCellBboxes 의 w)만 보면 못 잡는 고장이 있었음: rhwp 0.9.1 은 칸 경계가 줄마다 다른 표에 줄을 넣으면
// 파일에는 새 줄만 1,500 HWPUNIT(약 5mm) 넓게 적는데 화면은 모든 줄을 똑같이 그림(한컴은 파일 값대로 그려 새 줄이 튀어나옴).
// 그래서 줄·칸을 넣거나 지운 뒤 getCellProperties 의 width 를 줄마다(아래로 합친 칸은 걸친 줄마다) 더해 같은지 봄.
// 하기 전부터 줄마다 달랐던 표는 그대로 둠(학교 서식은 원래 조금씩 다를 수 있음). DOM 없이 doc 만 다뤄 Node 에서 시험.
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
