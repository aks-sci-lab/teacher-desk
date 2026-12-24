// 한글 편집기 글 다루기 (0.6.119, 선생님 "기존 기능도 최대한 한컴 오피스와 비슷하게 구현해줘" 3묶음):
// 찾기·바꾸기(Ctrl+F·Ctrl+H), 모양 복사(Alt+C), 글꼴, 문단 번호·글머리표, 쪽 나누기(Ctrl+Enter).
// DOM 없이 rhwp 문서(doc)만 다룸 → Node 에서 시험 (tests/hwpedit-core.test.mjs).
// 자리(pos)는 caret.js 와 같은 모양 { sec, para, off, cell: null | { pp, path } }.
import * as C from './caret.js';
import * as S from './selection.js';
import { past, afterAll, countAt, toView } from './inline.js';
import { applyPara, paraProps } from './core.js';

const J = JSON.stringify;
function ok(r) {
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    if (o && o.ok === false) throw new Error(o.error || o.message || '한글 엔진이 거절했습니다');
    return o;
}

// 글꼴 고르기 목록 (학교 PC 에 흔한 글꼴. 문서에 쓰인 글꼴은 화면에서 맨 앞에 덧붙임)
export const FONTS = ['함초롬바탕', '함초롬돋움', '맑은 고딕', '바탕', '돋움', '굴림', '궁서', '나눔고딕', '나눔명조', 'HY헤드라인M', '휴먼명조', 'HY견고딕'];

// 형광펜 색 (한글 형광펜처럼). 없음 = 흰 음영(엔진 기본값)
export const MARKS = [['#fff200', '노랑'], ['#a6f28f', '연두'], ['#8fd8ff', '하늘'], ['#ffb3d9', '분홍'], ['#ffc78f', '주황']];
export const NO_MARK = '#ffffff';
export const hasMark = cp => !!cp?.shadeColor && cp.shadeColor.toLowerCase() !== NO_MARK;

// ---- 찾기 ----
// 엔진 검색 결과 하나 → { start, end } (커서 자리 두 개, 고르기에 바로 씀)
export function matchRange(m) {
    const c = m.cellContext;
    const at = off => (c
        ? { sec: m.sec, para: c.parentPara, off, cell: { pp: c.parentPara, path: [{ controlIndex: c.ctrlIdx, cellIndex: c.cellIdx, cellParaIndex: c.cellPara }] } }
        : { sec: m.sec, para: m.para, off, cell: null });
    return { start: at(m.charOffset), end: at(m.charOffset + m.length) };
}

// 문서 순서 비교 열쇠: 구역 → 본문 문단 → (본문 글이 표보다 먼저) 칸 번호 → 칸 문단 → 글자 자리
function orderKey(pos) {
    const l = pos.cell?.path?.[pos.cell.path.length - 1];
    return [pos.sec, pos.cell ? pos.cell.pp : pos.para, l ? l.controlIndex : -1, l ? l.cellIndex : -1, l ? l.cellParaIndex : -1, pos.off, past(pos)];
}
export function before(a, b) {
    const x = orderKey(a), y = orderKey(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i];
    return false;
}

export function findAll(doc, q, caseSensitive = false) {
    if (!q) return [];
    // 찾은 말 바로 앞에 수식·그림이 있으면 그 뒤부터 (지우거나 바꿀 때 개체가 딸려 가지 않게)
    try { return JSON.parse(doc.searchAllText(q, !!caseSensitive, true)).map(matchRange).map(m => ({ ...m, start: afterAll(doc, m.start) })); } catch { return []; }
}

// from(커서) 다음(또는 앞)에 있는 것. 끝까지 가면 처음부터 다시 (wrapped)
export function findNext(doc, q, from, forward = true, caseSensitive = false) {
    const all = findAll(doc, q, caseSensitive);
    if (!all.length) return null;
    if (!from) return { ...all[forward ? 0 : all.length - 1], index: forward ? 0 : all.length - 1, total: all.length, wrapped: false };
    let i = forward ? all.findIndex(m => before(from, m.start) || J(orderKey(from)) === J(orderKey(m.start)))
        : all.findLastIndex(m => before(m.start, from));
    const wrapped = i < 0;
    if (wrapped) i = forward ? 0 : all.length - 1;
    return { ...all[i], index: i, total: all.length, wrapped };
}

// 고른 것 하나 바꾸기 → 바꾼 글 끝 자리
export function replaceRange(doc, start, end, text) {
    if (countAt(doc, start)) return C.replaceRange(doc, start, end.off - start.off, text);   // 바로 앞이 수식·그림: 새 글이 그 뒤에 남게
    if (!start.cell) {
        const r = ok(doc.replaceText(start.sec, start.para, start.off, end.off - start.off, text));
        return { ...start, off: (r.charOffset ?? start.off) + text.length };
    }
    const p = S.deleteSelection(doc, start, end) || start;
    return text ? C.insert(doc, p, text) : p;
}

const HOLD = '\uE0A8';
export function replaceAll(doc, q, text, caseSensitive = false) {
    if (!q) return 0;
    // 엔진 '모두 바꾸기'는 수식·그림 바로 뒤의 말을 바꾸면 새 글을 개체 앞에 둠 → 그런 곳만 따로 바꿈
    // (바꿀 말에 찾는 말이 들어 있어도 두 번 안 바뀌게, 표시 글자로 두었다가 마지막에 새 글로)
    const near = findAll(doc, q, caseSensitive).filter(m => past(m.start)).reverse();
    for (const m of near) C.replaceRange(doc, m.start, m.end.off - m.start.off, HOLD);
    const n = ok(doc.replaceAll(q, text, !!caseSensitive)).count || 0;
    if (near.length) for (const m of findAll(doc, HOLD, true).reverse()) C.replaceRange(doc, m.start, HOLD.length, text);
    return n + near.length;
}

// ---- 쪽 나누기 (한글 Ctrl+Enter) — 본문에서만. 새 쪽 첫 자리 돌려줌 ----
export function pageBreak(doc, pos) {
    if (!pos || pos.cell) throw new Error('쪽 나누기는 표 밖 본문에서만 돼요.');
    const r = ok(doc.insertPageBreak(pos.sec, pos.para, toView(doc, pos)));
    return { sec: pos.sec, para: r.paraIdx ?? pos.para + 1, off: r.charOffset ?? 0, cell: null };
}

// ---- 문단 번호·글머리표 (한글 서식 > 문단 번호 / 글머리표). 같은 것을 다시 누르면 없앰 ----
export function headOf(doc, s) {
    try { return paraProps(doc, s).headType || 'None'; } catch { return 'None'; }
}
export function setHead(doc, s, kind) {
    const now = headOf(doc, s);
    if (kind === 'None' || now === kind) return applyPara(doc, s, { headType: 'None' });
    const id = kind === 'Bullet' ? doc.ensureDefaultBullet('●') : doc.ensureDefaultNumbering();
    if (!(id > 0)) throw new Error('문단 번호를 만들지 못했어요.');
    return applyPara(doc, s, { headType: kind, numberingId: id });
}

// ---- 글꼴: 엔진은 이름(fontFamily)으로는 안 바뀌고 번호(fontId)로만 바뀜 ----
export function fontPatch(doc, name) {
    const id = doc.findOrCreateFontId(String(name));
    if (!(id >= 0)) throw new Error(`글꼴 '${name}' 을 넣지 못했어요.`);
    if (!names.has(doc)) names.set(doc, new Map());
    names.get(doc).set(id, String(name));
    return { fontId: id };
}
const names = new WeakMap();   // 번호로 넣은 글꼴의 이름 (아직 안 친 글자의 글꼴을 막대에 보이려고)
export const fontName = (doc, id) => names.get(doc)?.get(id) || '';

// 글자 모양 props 를 엔진에 넣을 모양으로 (fontFamily → fontId)
export function charPatch(doc, props) {
    const out = { ...props };
    if (out.fontFamily) { Object.assign(out, fontPatch(doc, out.fontFamily)); delete out.fontFamily; }
    return out;
}

// ---- 모양 복사 (한글 Alt+C): 커서 자리 글자·문단 모양을 기억했다가 다른 곳에 그대로 ----
const CHAR_KEYS = ['fontFamily', 'fontSize', 'bold', 'italic', 'underline', 'strikethrough', 'textColor', 'shadeColor'];
const PARA_KEYS = ['alignment', 'marginLeft', 'indent'];
export function grabFormat(doc, pos) {
    if (!pos) return null;
    const off = Math.max(0, pos.off > 0 ? pos.off - 1 : 0);
    const cp = JSON.parse(pos.cell ? doc.getCellCharPropertiesAtByPath(pos.sec, pos.cell.pp, J(pos.cell.path), off)
        : doc.getCharPropertiesAt(pos.sec, pos.para, off));
    const pp = JSON.parse(pos.cell ? doc.getCellParaPropertiesAtByPath(pos.sec, pos.cell.pp, J(pos.cell.path))
        : doc.getParaPropertiesAt(pos.sec, pos.para));
    const pick = (o, ks) => Object.fromEntries(ks.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
    const para = pick(pp, PARA_KEYS);
    // 문단 여백·들여쓰기: 읽을 때 화면 px, 넣을 때 1pt = 200 (core.js PARA_UNIT_PER_PT)
    for (const k of ['marginLeft', 'indent']) if (para[k] != null) para[k] = Math.round(para[k] * 0.75 * 200);
    if (pp.lineSpacingType === 'Percent') para.lineSpacing = pp.lineSpacing;
    return { char: pick(cp, CHAR_KEYS), para, font: cp.fontFamily };
}

export function formatLabel(f) {
    if (!f) return '';
    const c = f.char, bits = [f.font, c.fontSize ? `${c.fontSize / 100}pt` : '', c.bold ? '진하게' : '', c.italic ? '기울임' : '', c.underline ? '밑줄' : ''];
    return bits.filter(Boolean).join(' · ');
}
