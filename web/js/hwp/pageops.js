// 쪽 모양 계산 (K3 2026-12-15, 한컴 편집 용지 F7·쪽 번호 매기기 Ctrl+N,P·머리말/꼬리말 Ctrl+N,H)
// 엔진 값(HWPUNIT·번호)과 창 값(mm·이름) 사이를 바꾸고, 창에서 바꾼 것만 문서에 씀.
// DOM 없이 doc 만 다룸 → Node 시험(tests/hwp_page.test.mjs, RHWP_DIR). 창은 ../views/hwppage.js.
// 엔진 성질(재 봄): 가로 용지는 폭·길이를 세로 그대로 두고 landscape 만 켬(한컴 hwpx landscape="NARROWLY" 와 같음),
// 머리말이 있는데 또 만들면 오류 → 있으면 고치기, 쪽 번호는 다시 넣으면 바뀜(옛 것은 지움), 구역 pageNum 0 = 앞 쪽에 이어서.

const J = r => {
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    if (o && o.ok === false) throw new Error(o.error || o.message || '한글 엔진이 거절했습니다');
    return o;
};

export const HU_PER_MM = 7200 / 25.4;
export const toMm = h => Math.round((h / HU_PER_MM) * 10) / 10;   // 한컴처럼 0.1mm 까지
export const toHu = mm => Math.round(mm * HU_PER_MM);

// 용지 종류 (한컴 목록에서 학교에서 쓰는 것) — [이름, 폭 mm, 길이 mm] 세로 기준
export const PAPERS = [['A4', 210, 297], ['A3', 297, 420], ['B4', 257, 364], ['B5', 182, 257], ['A5', 148, 210], ['레터', 215.9, 279.4], ['리걸', 215.9, 355.6]];
export function paperName(w, h) {
    const a = Math.min(w, h), b = Math.max(w, h);
    return PAPERS.find(([, x, y]) => Math.abs(x - a) < 1 && Math.abs(y - b) < 1)?.[0] || '';   // '' = 사용자 정의
}
export const MARGINS = [['marginTop', '위쪽'], ['marginBottom', '아래쪽'], ['marginLeft', '왼쪽'], ['marginRight', '오른쪽'], ['marginHeader', '머리말'], ['marginFooter', '꼬리말']];
export const MARGIN_MAX = 100;   // mm (한컴도 여백은 이 안에서 씀)

// 쪽 번호 자리·모양 (엔진 번호 그대로)
export const PN_POS = [[0, '없음'], [1, '위 왼쪽'], [2, '위 가운데'], [3, '위 오른쪽'], [4, '아래 왼쪽'], [5, '아래 가운데'], [6, '아래 오른쪽'],
    [7, '바깥쪽 위'], [8, '바깥쪽 아래'], [9, '안쪽 위'], [10, '안쪽 아래']];
export const PN_FMT = [[0, '1, 2, 3'], [1, '①, ②, ③'], [2, 'I, II, III'], [3, 'i, ii, iii'], [4, 'A, B, C'], [5, 'a, b, c'], [8, '가, 나, 다'], [13, '一, 二, 三']];
export const HF_ALIGN = [['left', '왼쪽'], ['center', '가운데'], ['right', '오른쪽']];
const alignOf = a => (a === 'center' || a === 'right' ? a : 'left');   // 양쪽·배분은 왼쪽으로 보임

// 머리말(isHeader) 또는 꼬리말 — 그 쪽에 실제로 나오는 것(홀수·짝수 쪽, 앞 구역에서 이어 온 것)을 엔진에 물어 고름
function readHf(doc, page, sec, isHeader) {
    let s = sec, a = 0;
    try { const t = J(doc.getHeaderFooterEditTarget(page, isHeader)); s = t.sectionIndex ?? sec; a = t.applyTo ?? 0; } catch { /* 옛 엔진: 이 구역 양 쪽 */ }
    const g = J(doc.getHeaderFooter(s, isHeader, a));
    let align = 'left';
    if (g.exists) { try { align = alignOf(J(doc.getParaPropertiesInHf(s, isHeader, a, 0)).alignment); } catch { /* 문단 없음 */ } }
    const side = a === 1 ? '짝수 쪽' : a === 2 ? '홀수 쪽' : '';
    return { sec: s, applyTo: a, exists: !!g.exists, text: g.exists ? String(g.text || '') : '', align, side };
}

// 창에 보일 값 (sec = 고칠 구역, page = 지금 보는 쪽)
export function readPage(doc, sec = 0, page = 0) {
    const pd = J(doc.getPageDef(sec));
    const paper = { w: toMm(pd.width), h: toMm(pd.height), landscape: !!pd.landscape };
    for (const [k] of MARGINS) paper[k] = toMm(pd[k] || 0);
    const pn = J(doc.getPageNumberPosition(sec));
    const sd = J(doc.getSectionDef(sec));
    const sections = typeof doc.getSectionCount === 'function' ? doc.getSectionCount() : 1;
    return {
        sec, page, sections, paper,
        num: { pos: pn.exists ? pn.position || 0 : 0, fmt: pn.format ?? 0, dash: !!pn.dash, start: sd.pageNum || 0 },
        head: readHf(doc, page, sec, true), foot: readHf(doc, page, sec, false),
    };
}

// 옛 글 → 새 글 중 바뀐 가운데만 (앞뒤 같은 글은 그대로 두어 글자 모양·쪽 번호 같은 개체를 지킴)
export function textDiff(a, b) {
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    let j = 0;
    while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    return { from: i, to: a.length - j, text: b.slice(i, b.length - j) };
}
// 줄로 이은 글의 자리 → [문단, 문단 안 자리]
export function hfPos(text, at) {
    const before = text.slice(0, at);
    const nl = before.lastIndexOf('\n');
    return [before.split('\n').length - 1, at - nl - 1];
}

// 머리말·꼬리말 글 쓰기: 없으면 만들고, 비우면 지움(원래 있던 것). 바뀐 게 없으면 false
export function writeHf(doc, h, isHeader, text, align) {
    text = String(text ?? '').replace(/\r\n?/g, '\n');
    const empty = !text.trim();
    if (!h.exists) {
        if (empty) return false;
        J(doc.createHeaderFooter(h.sec, isHeader, h.applyTo));
        J(doc.replaceRangeInHeaderFooter(h.sec, isHeader, h.applyTo, 0, 0, 0, 0, text));   // 줄 바꿈은 엔진이 문단으로 나눔
        alignHf(doc, h, isHeader, align, true);
        return true;
    }
    if (empty) {
        if (!h.text.trim()) return false;   // 처음부터 빈 머리말은 그대로 둠
        J(doc.deleteHeaderFooter(h.sec, isHeader, h.applyTo));
        return true;
    }
    let did = false;
    if (text !== h.text) {
        const d = textDiff(h.text, text);
        const [sp, so] = hfPos(h.text, d.from), [ep, eo] = hfPos(h.text, d.to);
        J(doc.replaceRangeInHeaderFooter(h.sec, isHeader, h.applyTo, sp, so, ep, eo, d.text));
        did = true;
    }
    return alignHf(doc, h, isHeader, align) || did;
}
// 정렬은 바꿨을 때만 (새 머리말의 기본 '양쪽'은 왼쪽으로 보이므로 왼쪽이면 그대로). 줄이 여럿이면 모두
function alignHf(doc, h, isHeader, align, fresh = false) {
    if (!align || align === (fresh ? 'left' : h.align)) return false;
    const n = J(doc.getHeaderFooter(h.sec, isHeader, h.applyTo)).paraCount || 1;
    for (let p = 0; p < n; p++) J(doc.applyParaFormatInHf(h.sec, isHeader, h.applyTo, p, JSON.stringify({ alignment: align })));
    return true;
}

// 창에서 고친 값(b)을 처음 값(a)과 견주어 바뀐 것만 문서에 씀 → 바뀐 것 이름 목록 (없으면 [])
// b.all = 편집 용지를 모든 구역에 (구역이 여럿일 때)
export function writePage(doc, a, b) {
    const done = [];
    const pkeys = ['w', 'h', 'landscape', ...MARGINS.map(m => m[0])];
    const changed = pkeys.filter(k => b.paper[k] !== a.paper[k]);
    if (changed.length || (b.all && a.sections > 1)) {
        const secs = b.all ? [...Array(a.sections).keys()] : [a.sec];
        for (const s of secs) {
            const pd = J(doc.getPageDef(s));
            const keys = s === a.sec ? changed : pkeys;   // 다른 구역은 이 구역 값과 똑같이
            for (const k of keys) {
                if (k === 'landscape') pd.landscape = !!b.paper.landscape;
                else pd[k === 'w' ? 'width' : k === 'h' ? 'height' : k] = toHu(b.paper[k]);
            }
            if (keys.length) J(doc.setPageDef(s, JSON.stringify(pd)));
        }
        if (changed.length || b.all) done.push('편집 용지');
    }
    const n0 = a.num, n1 = b.num;
    if (n1.pos !== n0.pos || (n1.pos && (n1.fmt !== n0.fmt || n1.dash !== n0.dash))) {
        J(doc.setPageNumberPosition(a.sec, n1.pos, n1.fmt, !!n1.dash));
        done.push('쪽 번호');
    }
    if (n1.start !== n0.start) {
        const sd = J(doc.getSectionDef(a.sec));
        sd.pageNum = Math.max(0, Math.min(9999, Math.round(n1.start) || 0));
        J(doc.setSectionDef(a.sec, JSON.stringify(sd)));
        if (!done.includes('쪽 번호')) done.push('시작 번호');
    }
    if (writeHf(doc, a.head, true, b.head.text, b.head.align)) done.push('머리말');
    if (writeHf(doc, a.foot, false, b.foot.text, b.foot.align)) done.push('꼬리말');
    return done;
}

// 빠른 단추 '가로': 지금 구역 용지를 눕히거나 세움 → 새 상태
export function toggleLandscape(doc, sec = 0) {
    const pd = J(doc.getPageDef(sec));
    pd.landscape = !pd.landscape;
    J(doc.setPageDef(sec, JSON.stringify(pd)));
    return pd.landscape;
}
