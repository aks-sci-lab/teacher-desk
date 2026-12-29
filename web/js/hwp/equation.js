// 한글 편집기 수식 넣기·고치기 (2026-12-29, 선생님 "한글 문서 작성에서 수식 입력 되게 해줘"). 화면은 views/hwpeq.js, 수식 글 다루기는 eqscript.js.
// 엔진(0.9.2)에서 잰 것:
// - 수식 넣기 함수는 본문용뿐 → 표 칸(표 속 표 포함)에는 문서 맨 끝에 잠깐 만든 빈 문단에서 만들어 엔진 안 복사로 옮기고 그 문단은 지움.
//   이때 선생님이 복사해 둔 것이 바뀌지 않게, 옆 빈 문단에 붙여 두었다가 다시 복사해 둠
// - 속성 읽기·바꾸기는 본문은 컨트롤 번호로, 한 겹 표 칸은 그 문단의 첫 수식만 됨 → 나머지는 같은 빈 문단에서 고쳐 바꿔 넣음
// - 바꾸면 너비·높이·기준선은 엔진이 다시 잼. 넣은 것은 hwp·hwpx 모두 진짜 수식(<hp:equation>, 스크립트 그대로)으로 저장됨
// DOM 없음 → tests/hwp_equation.test.mjs
import { objects, past, withPast, atPoint } from './inline.js';
import { rect, cutBetween } from './caret.js';
import { normalize } from './selection.js';
import { copyInternal, pasteInternal } from './clip.js';
import { readableEq } from './eqfont.js';

const J = JSON.stringify;
function ok(r) {
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    if (o && o.ok === false) throw new Error(o.error || '한글 엔진이 수식을 거절했어요');
    return o;
}
const EQ = '수식';
const props = (doc, sec, para, ctrl, cell = -1, cp = -1) => JSON.parse(doc.getEquationProperties(sec, para, ctrl, cell, cp));

// '#rrggbb' ↔ 엔진 색 번호(파랑·초록·빨강 차례)
export function colorNo(css) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(css || '');
    return m ? parseInt(m[3] + m[2] + m[1], 16) : 0;
}

// 문서 맨 끝 빈 문단에서 수식을 만들어(build) 엔진 안에 복사해 두고 place() → 빈 문단은 지움
function viaScratch(doc, sec, build, place) {
    const n = doc.getParagraphCount(sec), at = i => ({ sec, para: n + i, off: 0, cell: null });
    let kept = null;
    ok(doc.insertParagraph(sec, n));
    try {
        if (doc.hasInternalClipboard()) {
            ok(doc.insertParagraph(sec, n + 1));
            try { kept = [at(1), pasteInternal(doc, at(1))]; } catch { /* 못 지키면 아래에서 비움 */ }
        }
        build(at(0));
        copyInternal(doc, at(0), withPast(at(0), 1));
        const r = place(at(0));
        let back = false;
        try { back = !!kept && copyInternal(doc, ...kept); } catch { /* 비움 */ }
        if (!back) doc.clearClipboard();   // 수식이 '복사한 것'으로 남아 Ctrl+V 에 붙지 않게
        return r;
    } finally {
        for (let i = doc.getParagraphCount(sec) - 1; i >= n; i--) ok(doc.deleteParagraph(sec, i));
    }
}

// 기준선(%) 바로잡기: 엔진은 여러 줄·근호·행렬의 기준선을 늘 85 로 적음 → 식이 제 상자보다 아래로 내려가 다음 줄·칸 아래에 가림(한컴도 이 값으로 줄을 맞춤).
// 빈 문서에 그 식만 그려 보고, 미리 보기(상자 안에 딱 맞게 그림)보다 내려간 만큼 올림. 못 재면 엔진 값 그대로(null)
const lines = new Map();
const inkOf = (svg, pat) => [...svg.matchAll(pat)].map(m => ({ y: +m[1], c: m[2].replace(/<[^>]+>/g, '').normalize('NFKC') }));
function baseline(doc, script, size) {
    const key = `${size}|${script}`;
    if (lines.has(key)) return lines.get(key);
    let v = null, d = null;
    try {
        d = doc.constructor.createEmpty();
        d.createBlankDocument();
        const c = ok(d.insertEquation(0, 0, 0, script, size, 0)).controlIdx;
        ok(d.setEquationProperties(0, 0, c, -1, -1, J({ fontName: 'HancomEQN' })));
        const now = props(d, 0, 0, c), high = now.height / 75;
        const drawn = inkOf(readableEq(d.renderPageSvg(0), () => false), /<text x="0" y="0" transform="matrix\([^)]* ([\d.-]+)\)"[^>]*>(.*?)<\/text>/g);
        const fit = inkOf(d.renderEquationPreview(script, size, 0), /<text x="[^"]*" y="([\d.-]+)"[^>]*>(.*?)<\/text>/g);
        const a = drawn.find(x => fit.some(y => y.c === x.c)), b = a && fit.find(y => y.c === a.c);
        const down = b ? (a.y - b.y) / high * 100 : 0;
        if (down > 4) v = Math.max(20, Math.round(now.baseline - down));
    } catch { v = null; } finally { d?.free?.(); }
    if (lines.size > 300) lines.clear();
    lines.set(key, v);
    return v;
}
const setLine = (doc, a, script, size) => { const b = baseline(doc, script, size); if (b != null) ok(doc.setEquationProperties(...a, J({ baseline: b }))); };

// 본문 자리에 만들기. 글꼴은 요즘 한컴이 쓰는 HancomEQN (엔진 기본값은 옛 글꼴 HYhwpEQ)
function make(doc, p, { script, size = 1000, color = 0 }) {
    const r = ok(doc.insertEquation(p.sec, p.para, p.off, script, size, color));
    ok(doc.setEquationProperties(p.sec, p.para, r.controlIdx, -1, -1, J({ fontName: 'HancomEQN' })));
    setLine(doc, [p.sec, p.para, r.controlIdx, -1, -1], script, size);
}
// 커서 자리에 수식 넣기 → 수식 바로 뒤 자리. size 는 1/100pt, color 는 엔진 색 번호
export function insertEq(doc, pos, eq) {
    if (!pos.cell) return atPoint(doc, pos, p => { make(doc, p, eq); return p; });
    return viaScratch(doc, pos.sec, p => make(doc, p, eq), () => pasteInternal(doc, pos));
}

// ref = { pos: 수식 바로 앞 자리, end: 바로 뒤 자리, control, first: 그 문단의 첫 수식인지 }
function refOf(list, pos, o) {
    const k = list.filter(x => x.offset === o.offset).indexOf(o), p = { ...pos, off: o.offset };
    return { pos: withPast(p, k), end: withPast(p, k + 1), control: o.control, first: list.find(x => x.kind === EQ) === o };
}
// 이 문단(칸 문단)의 수식들, 앞에서부터
export const refsIn = (doc, pos) => { const list = objects(doc, pos); return list.filter(o => o.kind === EQ).map(o => refOf(list, pos, o)); };
// 엔진이 바로 읽고 고칠 수 있는 수식이면 그 주소
function direct(ref) {
    const { sec, para, cell } = ref.pos;
    if (!cell) return [sec, para, ref.control, -1, -1];
    const c = cell.path[0];
    return cell.path.length === 1 && ref.first ? [sec, cell.pp, c.controlIndex, c.cellIndex, c.cellParaIndex] : null;
}
const inScratch = (doc, ref) => p => { copyInternal(doc, ref.pos, ref.end); pasteInternal(doc, p); };

export function readEq(doc, ref) {
    const a = direct(ref);
    let r;
    if (a) r = props(doc, ...a);
    else {
        const snap = doc.saveSnapshot();
        try { r = viaScratch(doc, ref.pos.sec, inScratch(doc, ref), p => props(doc, p.sec, p.para, 0)); } finally { doc.restoreSnapshot(snap); doc.discardSnapshot(snap); }
    }
    return { script: r.script, size: r.fontSize, color: r.color };
}

// 수식 고치기 (글꼴·색·여백 같은 나머지 속성은 그대로) → 수식 바로 뒤 자리
export function writeEq(doc, ref, { script, size }) {
    const json = J({ script, fontSize: size }), a = direct(ref);
    if (a) { ok(doc.setEquationProperties(...a, json)); setLine(doc, a, script, size); return ref.end; }
    return viaScratch(doc, ref.pos.sec, p => { inScratch(doc, ref)(p); ok(doc.setEquationProperties(p.sec, p.para, 0, -1, -1, json)); setLine(doc, [p.sec, p.para, 0, -1, -1], script, size); }, () => {
        if (!cutBetween(doc, ref.pos, ref.end)) throw new Error('이 수식은 여기서 바꾸지 못했어요.');
        return pasteInternal(doc, ref.pos);
    });
}

// 쪽 좌표에 그려진 수식 → ref (없으면 null)
export function eqAt(doc, page, x, y) {
    try {
        const eqs = JSON.parse(doc.getPageControlLayout(page)).controls.filter(c => c.type === 'equation');
        const b = eqs.filter(c => x >= c.x - 2 && x <= c.x + c.w + 2 && y >= c.y - 2 && y <= c.y + c.h + 2).sort((p, q) => p.w * p.h - q.w * q.h)[0];
        if (!b) return null;
        const [sec, para, ...rest] = b.stableIndex, inner = rest.pop();
        if (!rest.length) {
            const pos = { sec, para, off: 0, cell: null }, list = objects(doc, pos), o = list.find(q => q.kind === EQ && q.control === inner);
            return o ? refOf(list, pos, o) : null;
        }
        // 칸 안 수식은 엔진이 번호를 모두 0 으로 주고, 표 속 표의 것도 바깥 칸으로 알려 줌
        // → 그 바깥 칸 문단에 든 수식과 차례로 맞춤, 수가 다르면 그려진 자리와 커서 자리가 가장 가까운 것
        const [ctrl, cell, cp] = rest, paths = new Set(JSON.parse(doc.getControlCodes(J([EQ])))
            .filter(c => c.section === sec && c.para === para && c.path[0]?.controlIndex === ctrl && c.path[0].cellIndex === cell && c.path[0].cellParaIndex === cp)
            .map(c => J(c.path.map(p => ({ controlIndex: p.controlIndex, cellIndex: p.cellIndex, cellParaIndex: p.cellParaIndex })))));
        const far = (q, px) => { const r = rect(doc, q); return r && r.pageIndex === page ? Math.abs(r.x - px) + Math.abs(r.y + r.height / 2 - b.y - b.h / 2) : Infinity; };
        const refs = [...paths].flatMap(p => {
            const pos = { sec, para, off: 0, cell: { pp: para, path: JSON.parse(p) } }, list = objects(doc, pos);
            return list.filter(o => o.kind === EQ).map(o => refOf(list, pos, o));
        });
        const drawn = eqs.filter(c => J(c.stableIndex) === J(b.stableIndex));
        if (drawn.length === refs.length) return refs[drawn.indexOf(b)];
        let best = null, bd = Infinity;   // 쪽에 걸쳐 일부만 보이는 칸
        for (const ref of refs) {
            const d = Math.min(far(ref.pos, b.x), far(ref.end, b.x + b.w));
            if (d < bd) { bd = d; best = ref; }
        }
        return best;
    } catch { return null; }
}

// 고른 범위가 수식 하나뿐이면 그 ref
export function eqSelected(doc, a, b) {
    const r = normalize(a, b);
    if (!r || r.start.off !== r.end.off || past(r.end) !== past(r.start) + 1) return null;
    const list = objects(doc, r.start), o = list.filter(x => x.offset === r.start.off)[past(r.start)];
    return o?.kind === EQ ? refOf(list, r.start, o) : null;
}
