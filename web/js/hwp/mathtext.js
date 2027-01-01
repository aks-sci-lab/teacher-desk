// AI 글 속 수식 → 한글 수식 개체 (2026-12-29, 선생님 "Ai도 수식 쓸수있게"). AI 글을 문서에 넣는 길(writekeep·bodyput·comment·새 문서 열기)이 함께 씀.
// AI 가 쓴 $…$(LaTeX) → 표시 ⟪LaTeX⟫ 로 문서에 글로 들어간 뒤 → 그 자리에서 진짜 수식으로 바꿈(수식 만들기 equation.js, 말 바꾸기 latex.js).
// 문서에 이미 있는 수식은 AI 에게 ⟦한글 수식 글⟧ 로 보여 줌 → 그대로 돌아오면 같은 수식(크기·색도), 빠지면 지운 것.
// $ 가 값('$5')처럼 보이면 건드리지 않음. DOM 없음 — tests/hwp_mathtext.test.mjs. 서버 쪽 짝은 desk/mathmark.py
import { paraLen, delRange, cutBetween, insert } from './caret.js';
import { insertEq, readEq, refsIn, colorNo } from './equation.js';
import { matchRange } from './textops.js';
import { toScript } from './latex.js';
import { GREEK, SIGNS } from './eqscript.js';

const J = JSON.stringify;
const SPANS = /\$\$([^$]{1,3000}?)\$\$|\\\[([\s\S]{1,3000}?)\\\]|\\\(([\s\S]{1,1000}?)\\\)|(?<![\\$])\$(?![\s$])([^$\n]{1,1000}?)(?<![\s\\])\$(?![\d$])/g;
export const TOKEN = /⟪([^⟪⟫]*)⟫|⟦([^⟦⟧]*)⟧/g;
const looksMath = t => (/[\\^_=<>+*/]/.test(t) || t.length <= 12) && /[A-Za-z\\\d]/.test(t) && !/[가-힣]/.test(t.replace(/\\(?:text|mathrm|textrm|operatorname|mbox)\s*\{[^{}]*\}/g, ''));

/** 글 속 수식($…$, \(…\), \[…\]) → ⟪…⟫. 표 줄이 갈라지지 않게 | 는 \vert 로, 여러 줄에 걸친 식은 한 줄로 */
export const mark = text => String(text ?? '').replace(SPANS, (all, a, b, c, d) => {
    const t = (a ?? b ?? c ?? d).replace(/\s+/g, ' ').trim();
    return t && (d === undefined || looksMath(d)) ? `⟪${t.replace(/\\\|/g, '\\Vert ').replace(/\|/g, '\\vert ')}⟫` : all;
});
export const hasMath = text => new RegExp(TOKEN.source).test(text);

// 카드에 보일 한 줄 모양: ⟪\frac{a}{b}⟫ → a/b, √(2gh) (고치기 전·후를 눈으로 견주는 용도)
const SHOW = new Map([...GREEK, ...SIGNS].map(([ch, w]) => [w, ch]));
function plain(script) {
    let s = script.replace(/"([^"]*)"/g, '$1').replace(/[`~]+/g, ' ').replace(/\b(rm|it|bold|LEFT|RIGHT|vec|bar|hat|dot|ddot|tilde|under|box)\b ?/g, (m, w) => ({ vec: '→', bar: '‾' }[w] || ''));
    const wrap = t => (/^[\p{L}\d.√()]*$/u.test(t.trim()) ? t.trim() : `(${t.trim()})`);
    for (let n = 0; n < 60; n++) {
        const was = s;
        s = s.replace(/\{([^{}]*)\} *over *\{([^{}]*)\}/g, (m, a, b) => `${wrap(a)}/${wrap(b)}`).replace(/root *\{([^{}]*)\} *of *\{([^{}]*)\}/g, (m, a, b) => `${a}√${wrap(b)}`)
            .replace(/sqrt *\{([^{}]*)\}/g, (m, a) => `√${wrap(a)}`).replace(/ *([\^_]) *\{([^{}]*)\}/g, (m, c, a) => `${c}${wrap(a)}`)
            .replace(/(?:eqalign|cases|[pbd]?matrix) *\{([^{}]*)\}/g, (m, a) => a.replace(/&/g, ' ').replace(/ *# */g, ' ; '));
        if (s === was) s = s.replace(/(?<!(?:over|of|root|sqrt|[\^_]|eqalign|cases|matrix) *)\{([^{}]*)\}(?! *(?:over|of)\b)/, '$1');
        if (s === was) break;
    }
    return s.replace(/[A-Za-z+-]{2,}/g, w => SHOW.get(w) || w).replace(/[{}]/g, '').replace(/ {2,}/g, ' ').trim();
}
export const readable = text => mark(text).replace(TOKEN, (all, tex, script) => plain(tex === undefined ? script : toScript(tex)));

// ---- 문서에서 ----
function style(doc, p) {   // 그 자리 글자 크기·색
    try {
        const c = JSON.parse(p.cell ? doc.getCellCharPropertiesAtByPath(p.sec, p.cell.pp, J(p.cell.path), p.off) : doc.getCharPropertiesAt(p.sec, p.para, p.off));
        return { size: c.fontSize || 1000, color: colorNo(c.textColor) };
    } catch { return { size: 1000, color: 0 }; }
}
const textOf = (doc, p, n = paraLen(doc, p)) => (!n ? '' : p.cell ? doc.getTextInCellByPath(p.sec, p.cell.pp, J(p.cell.path), 0, n) : doc.getTextRange(p.sec, p.para, 0, n));
const len = t => [...t].length;

/** 문단 하나 안의 표시를 수식으로 (뒤에서부터). known: 전에 있던 수식 글 → { size, color }. 바꾼 수 */
export function placeInPara(doc, pos, known = null) {
    const text = textOf(doc, pos), hits = [...text.matchAll(TOKEN)].reverse();
    let n = 0;
    for (const m of hits) {
        const at = { ...pos, off: len(text.slice(0, m.index)) }, old = m[2] !== undefined && known?.get(m[2]);
        const script = m[2] ?? toScript(m[1]);
        const st = old || style(doc, at);
        const p = delRange(doc, at, len(m[0])) || at;
        if (!script.trim()) continue;
        insertEq(doc, p, { script, ...st });
        n++;
    }
    return n;
}

// 칸(slot)의 문단 자리들. 본문 문단은 여러 줄을 넣으면 아래로 늘어나므로 lines 만큼
export function parasOf(doc, s, lines = 1) {
    if (s.kind === 'para') return Array.from({ length: lines }, (_, i) => ({ sec: s.sec, para: s.para + i, off: 0, cell: null }));
    const at = i => ({ sec: s.sec, para: s.para, off: 0, cell: { pp: s.para, path: s.path.map((c, k) => (k === s.path.length - 1 ? { ...c, cellParaIndex: i } : { ...c })) } });
    if (s.kind === 'cellpara') return [at(s.idx)];
    return Array.from({ length: doc.getCellParagraphCountByPath(s.sec, s.para, J(at(0).cell.path)) }, (_, i) => at(i));
}
/** 방금 글을 넣은 칸의 표시를 수식으로 */
export function place(doc, s, text, known) {
    if (!hasMath(text)) return 0;
    const list = parasOf(doc, s, String(text).split('\n').length).filter(p => p.cell || p.para < doc.getParagraphCount(p.sec));
    return list.reduce((n, p) => n + placeInPara(doc, p, known), 0);
}
/** 문서 전체에서 (서버가 새로 쓴 문서를 열 때 — desk/docdraft.py 가 표시를 남겨 둠) */
export function placeAll(doc) {
    const seen = new Map();
    for (const m of JSON.parse(doc.searchAllText('⟪', true, true))) { const p = { ...matchRange(m).start, off: 0 }; seen.set(J([p.sec, p.para, p.cell]), p); }
    return [...seen.values()].reduce((n, p) => n + placeInPara(doc, p), 0);
}
/** 수식으로 못 바꾸고 글로 남은 표시 수 */
export const unplaced = doc => JSON.parse(doc.searchAllText('⟪', true, true)).length;

/** 칸 글에 든 수식들 [{ at: 칸 글에서 몇 번째 글자, script, size, color }] (칸 안 문단 사이는 줄바꿈 한 글자) */
export function eqsIn(doc, s) {
    const out = [];
    let base = 0;
    for (const p of parasOf(doc, s)) {
        for (const r of refsIn(doc, p)) out.push({ at: base + r.pos.off, ...readEq(doc, r) });
        base += paraLen(doc, p) + 1;
    }
    return out;
}
/** 칸 글의 from~to 를 수식 표시와 함께 ('속력은 ⟦v= {s} over {t}⟧ 이다'). 맨 끝의 수식은 끝까지 고른 것에만 */
export function withEqs(text, eqs, from = 0, to = len(text)) {
    const ch = [...text], all = ch.length;
    let out = '';
    for (let i = from; i <= to; i++) {
        if (i < to || to === all) for (const e of eqs) if (e.at === i) out += `⟦${e.script}⟧`;
        if (i < to) out += ch[i];
    }
    return out;
}
/** 칸의 수식을 표시 글로 바꿔 둠 → 새 글을 넣고 place(…, known) 하면 남은 것은 그대로, 빠진 것은 지워짐 */
export function lift(doc, s) {
    const known = new Map();
    for (const p of parasOf(doc, s)) {
        for (const r of refsIn(doc, p).reverse()) {
            const e = readEq(doc, r);
            known.set(e.script, { size: e.size, color: e.color });
            const q = cutBetween(doc, r.pos, r.end);
            if (!q) throw new Error('이 칸의 수식을 다시 쓰지 못했어요');
            insert(doc, r.pos, `⟦${e.script}⟧`);
        }
    }
    return known;
}
