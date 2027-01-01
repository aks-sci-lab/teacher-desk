// 수행평가 작업대의 블록 JSON 도우미 (0.6.144, D3) — 화면(document)을 쓰지 않아 node 로 시험함(tests/evalwb.test.mjs).
import { josa } from '../josa.js';

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
export const circled = n => CIRCLED[n - 1] || `(${n})`;
export const cloneSheet = s => JSON.parse(JSON.stringify(s));
export const ANSWER_KINDS = ['lines', 'choice', 'scale', 'table', 'sort', 'photo', 'draw', 'ai'];

export const blockCount = s => (s?.pages || []).reduce((n, p) => n + p.acts.reduce((m, a) => m + a.items.length, 0), 0);
export const isEmptySheet = s => !blockCount(s) && !(s?.rubric || []).length;
const maxPts = r => Math.max(0, ...r.levels.map(l => Number(l.pts) || 0));
export const totalPoints = s => Math.round((s.rubric || []).reduce((a, r) => a + maxPts(r), 0) * 100) / 100;   // 소수 점수 더하기 끝자리 다듬음

// 카드 하나(활동)를 다른 자리로: from=[쪽, 카드], to=[쪽, 그 쪽에서 몇 번째]
// 제목 앞 번호('2. 자기 말로 정리하기')가 차례대로였으면 카드를 옮기거나 복사한 뒤에도 차례대로 다시 매김(점검 11). 하나라도 어긋나 있으면 선생님이 붙인 번호라 그대로
const NUM = /^(\d{1,2})\.\s/;
const numbered = s => s.pages.flatMap(p => p.acts).filter(a => NUM.test(a.t || ''));
export function keepNumbers(s, change) {
    const inOrder = numbered(s).every((a, i) => Number(a.t.match(NUM)[1]) === i + 1);
    change();
    if (inOrder) numbered(s).forEach((a, i) => { a.t = a.t.replace(NUM, `${i + 1}. `); });
    return s;
}

export function moveAct(s, from, to) {
    return keepNumbers(s, () => putAct(s, from, to));
}

function putAct(s, from, to) {
    const [act] = s.pages[from[0]].acts.splice(from[1], 1);
    if (!act) return s;
    const page = s.pages[to[0]] || s.pages[s.pages.length - 1];
    page.acts.splice(Math.min(to[1], page.acts.length), 0, act);
    return s;
}

// 채점 요소 n 을 지우고 블록의 el 번호를 당김
export function removeElement(s, n) {
    s.rubric.splice(n - 1, 1);
    s.rubric.forEach((r, i) => { r.n = i + 1; });
    for (const p of s.pages) for (const a of p.acts) for (const it of a.items) {
        if (!it.el) continue;
        it.el = it.el.filter(x => x !== n).map(x => (x > n ? x - 1 : x));
        if (!it.el.length) delete it.el;
    }
    return s;
}

// 올리기 전에 볼 것: 채점 요소 없는 답 블록, 블록 없는 요소, 빈 물음
export function checkSheet(s) {
    const out = [];
    const usedEl = new Set();
    // 풀이는 종이에 쓰고 태블릿은 AI 질문만인 평가: 채점 요소를 쓰는 블록이 없는 것이 정상 (2026-12-29)
    const kinds = s.pages.flatMap(p => p.acts.flatMap(a => a.items.map(it => it.kind))).filter(k => ANSWER_KINDS.includes(k));
    const aiOnly = kinds.length > 0 && kinds.every(k => k === 'ai');
    for (const p of s.pages) for (const a of p.acts) for (const it of a.items) {
        (it.el || []).forEach(n => usedEl.add(n));
        if (ANSWER_KINDS.includes(it.kind) && !(it.el || []).length && (s.rubric || []).length && !aiOnly) out.push(`'${it.ask || a.t || it.kind}' 에 채점 요소가 없어요`);
        if (it.kind === 'choice' && (it.opts || []).length < 2) out.push(`'${it.ask || a.t}' 보기가 2개보다 적어요`);
        if (it.kind === 'scale' && !(it.rows || []).length) out.push(`'${it.ask || a.t}' 척도에 문장이 없어요`);
    }
    (s.rubric || []).forEach((r, i) => { if (!usedEl.has(i + 1) && !aiOnly) out.push(`채점 요소 ${circled(i + 1)} ${josa(r.name, '을')} 쓰는 블록이 없어요`); });
    if (!blockCount(s)) out.push('블록이 하나도 없어요');
    return out;
}
