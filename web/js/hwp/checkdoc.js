// '한컴 확인용 파일' 만들기 (E1 2026-12-14, 학교 PC 관문 G0)
// 앱이 저장한 한글 파일이 한컴 한글에서도 같은 모양인지 선생님이 견주어 보는 가짜 문서. 실제 학교 자료는 넣지 않음(김가온·이하늘).
// 앱이 실제로 쓰는 길(TABLE·RC·PIC)로 고쳐서, 한컴에서 어긋나면 그 기능이 어긋난다는 뜻이 되게 함.
// DOM 없이 doc 만 다뤄 Node 에서 시험(tests/hwp_checkdoc.test.mjs).
import { PIC, HU_PER_CM } from './core.js';
import { deleteRows, insert, splitTable } from './rowcol.js';
import { readPage, writePage } from './pageops.js';
import { write as writeTable, blockCalc } from './tableprops.js';

function check(r) {
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    if (o && o.ok === false) throw new Error(o.error || o.message || '한글 엔진이 거절했습니다');
    return o;
}
const key = t => `0|${t.para}|${t.ctrl}`;   // TABLE·RC 가 쓰는 표 열쇠 '구역|문단|표'
const SEVEN = v => Array(7).fill(v);   // 한글·영문·한자·일어·외국어·기호·사용자 (엔진은 배열로만 받음)

// 맨 끝 문단 뒤에 새 문단을 만들고 글을 넣음 → 그 문단 번호
function addPara(doc, text) {
    const last = doc.getParagraphCount(0) - 1;
    check(doc.splitParagraph(0, last, doc.getParagraphLength(0, last)));
    const p = last + 1;
    if (text) check(doc.insertText(0, p, 0, text));
    return p;
}

// 표 칸에 글 넣기 (칸 번호 = getTableCellBboxes 의 cellIdx)
function cellText(doc, para, ctrl, cellIdx, text) {
    const path = JSON.stringify([{ controlIndex: ctrl, cellIndex: cellIdx, cellParaIndex: 0 }]);
    check(doc.insertTextInCellByPath(0, para, path, 0, text));
}
const cells = (doc, para, ctrl) => JSON.parse(doc.getTableCellBboxes(0, para, ctrl, 0));

// 표 하나 (rows×cols, 칸마다 이름·번호), 표가 든 문단 번호와 표 번호
function table(doc, rows, cols) {
    const p = addPara(doc, '');
    const t = check(doc.createTable(0, p, 0, rows, cols));
    const names = ['김가온', '이하늘'];
    for (const k of cells(doc, t.paraIdx, t.controlIdx)) cellText(doc, t.paraIdx, t.controlIdx, k.cellIdx, k.row === 0 ? `${k.col + 1}열` : `${names[(k.row + k.col) % 2]} ${k.row}`);
    return { para: t.paraIdx, ctrl: t.controlIdx };
}

// 빈 문서(서버 /api/hwpedit/blank 모양: 빈 문단 하나)에 확인할 것들을 차례로 넣음. img = { bytes, ext, w, h } 작은 그림
export function buildCheckDoc(doc, img, when = '') {
    const title = '한컴 확인용 문서';
    check(doc.insertText(0, 0, 0, title));
    addPara(doc, `앱(업무 데스크)에서 만들어 저장한 문서예요${when ? ` (${when})` : ''}. 한컴 한글에서 연 모양이 앱과 같은지 봐 주세요.`);

    const sample = '가나다라마바사 ABC 123';
    const p1 = addPara(doc, `① 글자: 이 줄 뒤쪽 글자만 자간 -10%·장평 90% → ${sample}`);
    const len = doc.getParagraphLength(0, p1);
    check(doc.applyCharFormat(0, p1, len - sample.length, len, JSON.stringify({ spacings: SEVEN(-10), ratios: SEVEN(90) })));

    addPara(doc, '② 아래 표는 줄과 칸을 하나씩 더 넣은 표예요. 오른쪽 끝이 줄마다 똑같이 맞으면 됨');
    const a = table(doc, 3, 3);
    const one = (t, r, c) => ({ table: key(t), r1: r, c1: c, r2: r, c2: c, ar: r, ac: c });
    insert(doc, one(a, 1, 0), 'below');
    insert(doc, one(a, 0, 1), 'right');

    addPara(doc, '③ 아래 표는 왼쪽 세 칸을 아래로 합친 뒤 둘째 줄을 지운 표예요. 합친 칸이 두 줄 높이이고 칸이 어긋나지 않으면 됨');
    const b = table(doc, 4, 3);
    check(doc.mergeTableCells(0, b.para, b.ctrl, 0, 0, 2, 0));
    deleteRows(doc, { table: key(b), r1: 1, r2: 1, c1: 0, c2: 2 });

    const p3 = addPara(doc, '④ 그림: 이 줄 끝에 빨간 네모가 있으면 됨 ');
    const p4 = addPara(doc, '⑤ 이 줄 다음은 2쪽으로 넘어가요.');
    check(doc.insertPageBreak(0, p4, doc.getParagraphLength(0, p4)));
    const p5 = doc.getParagraphCount(0) - 1;
    check(doc.insertText(0, p5, 0, '⑥ 2쪽: 이 줄이 2쪽 맨 위에 있으면 됨'));
    // G1(K3): 쪽 모양 창과 같은 길로 가로 용지·머리말·꼬리말·쪽 번호
    addPara(doc, '⑦ 쪽: 용지가 가로(A4 눕힘), 쪽마다 맨 위 가운데 머리말, 맨 아래 오른쪽 꼬리말, 아래 가운데 쪽 번호 - 1 - · - 2 - 가 있으면 됨');
    const pg = readPage(doc, 0, 0);
    writePage(doc, pg, { paper: { ...pg.paper, landscape: true }, num: { pos: 5, fmt: 0, dash: true, start: 0 },
        head: { text: '한컴 확인용 문서 — 머리말', align: 'center' }, foot: { text: '꼬리말 김가온', align: 'right' } });
    // K4: 합친 칸 표에 줄·칸 넣기(합친 칸 안에 넣어 그 칸이 늘어남) + 표 나누기
    addPara(doc, '⑧ 표(K4): 왼쪽 칸을 아래로, 윗줄 오른쪽 두 칸을 옆으로 합친 표에 줄·칸을 하나씩 넣고 마지막 줄을 따로 나눈 두 표예요. 두 표 모두 오른쪽 끝이 줄마다 맞고, 합친 칸이 세 줄·세 칸이면 됨');
    const c = table(doc, 4, 3);
    check(doc.mergeTableCells(0, c.para, c.ctrl, 0, 0, 1, 0));
    check(doc.mergeTableCells(0, c.para, c.ctrl, 0, 1, 0, 2));
    insert(doc, one(c, 0, 1), 'below');   // 왼쪽 합친 칸 안 → 세 줄 높이
    insert(doc, one(c, 1, 1), 'right');   // 윗줄 합친 칸 안 → 세 칸 너비
    const back = splitTable(doc, one(c, 4, 0));
    // K4b: 표/셀 속성 창·블록 합계와 같은 길 — 바깥 굵은 파랑 선, 윗줄 연파랑·제목 줄 반복, 맨 아래 줄·맨 오른쪽 칸 블록 합계(계산식)
    addPara(doc, '⑨ 표(K4b): 바깥 선이 굵은 파랑, 윗줄이 연파랑, 맨 오른쪽 칸 6·15·24, 맨 아래 줄 12·15·18·45 이면 됨. 1 을 11 로 고쳐 합계가 16·22·55 로 바뀌면 더 좋음');
    const t9 = check(doc.createTable(0, addPara(doc, ''), 0, 4, 4)), e = { para: t9.paraIdx, ctrl: t9.controlIdx };
    for (let i = 0; i < 9; i++) cellText(doc, e.para, e.ctrl, Math.floor(i / 3) * 4 + (i % 3), String(i + 1));   // 맨 아래 줄·맨 오른쪽 칸은 비움(합계 자리)
    const all = { table: key(e), r1: 0, c1: 0, r2: 3, c2: 3, ar: 0, ac: 0 }, thick = { type: 1, width: 7, color: '#0070c0' };
    writeTable(doc, all, { edges: { top: thick, bottom: thick, left: thick, right: thick }, repeat: true, headRows: 1 });
    writeTable(doc, { ...all, r2: 0 }, { fill: '#ddebf7' });
    blockCalc(doc, all, 'SUM');
    // 그림은 문단을 다 만든 뒤에 넣음: 글자 수(getParagraphLength)는 그림을 세지 않아서, 그림 뒤에서 문단을 나누면 그림이 다음 문단으로 딸려 감
    PIC.insertAt(doc, { sec: 0, para: p3, off: doc.getParagraphLength(0, p3), cell: null }, img.bytes, img.ext, img.w, img.h, 2 * HU_PER_CM, '확인용 그림');
    // 제목 모양은 맨 끝에: 먼저 바꾸면 그 뒤에 나눈 문단들이 제목 글자 모양(굵게·16pt)을 이어받음
    check(doc.applyCharFormat(0, 0, 0, title.length, JSON.stringify({ bold: true, fontSize: 1600 })));
    return { pages: doc.pageCount(), tables: [a, b, c, { para: back.para, ctrl: 0 }, e], picPara: p3 };
}

