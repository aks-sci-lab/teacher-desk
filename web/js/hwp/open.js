// 한글 파일 열기: 엔진이 잘못 읽는 파일을 열 때 바로잡음.
// 표 전체 너비가 0 으로 적힌 파일 바로잡기 (2026-12-28 학교 PC 확인).
// 한컴을 화면 없이 돌려 만든 파일은 표 너비를 0 으로 적어 두는 일이 있음(칸 너비는 맞음). 한컴은 열 때 칸 너비로 다시 세지만
// 엔진(rhwp 0.9.2)은 0 을 그대로 믿어 표가 자리를 차지하지 않는다고 봄 → 쪽을 안 넘기고 종이 밖으로 그림(한컴 13쪽이 3쪽으로).
// 표 너비를 바로 쓰는 엔진 함수는 없고, 칸 너비를 바꾸면 엔진이 표 너비를 다시 셈 → 첫 칸을 1 늘렸다 1 줄임(칸 너비는 그대로).
import { eachTable } from './tablecheck.js';

const J = JSON.stringify;
export function healWidths(doc) {
    let n = 0;
    eachTable(doc, (sec, para, ctrl, path) => {
        try {
            const at = path && J([...path.slice(0, -1), { ...path[path.length - 1], cellIndex: 0, cellParaIndex: 0 }]);
            const p = JSON.parse(path ? doc.getTablePropertiesByPath(sec, para, at) : doc.getTableProperties(sec, para, ctrl));
            if (p.tableWidth !== 0) return;
            for (const widthDelta of [1, -1]) {
                const job = J([{ cellIdx: 0, widthDelta }]);
                if (path) doc.resizeTableCellsByPath(sec, para, at, job); else doc.resizeTableCells(sec, para, ctrl, job);
            }
            n++;
        } catch { /* 못 재는 표는 그대로 */ }
    });
    return n;
}

// 파일을 열 때는 이것으로 (hwpedit.js 열기·판 되돌리기)
export function openDoc(mod, bytes) {
    const doc = new mod.HwpDocument(bytes);
    healWidths(doc);
    return doc;
}
