// 수행평가 쪽 JSON(v:1) 읽기·검사·진행률.
// EvalAI 45.0 의 S.design.sheet(pages → acts → items, el=채점 요소, kind lines/box/table)를 넓혀 쓴다.
//   옛 kind: lines(줄 칸) → 서술, box(빈 상자) → 그리기, table → 표
//   새 kind: info(안내 글·그림) choice(선택형) sort(분류 끌어 놓기) photo(사진 올리기) ai(AI 대화 과제) submit(제출)
//            scale(척도: 문장 여러 줄 × '아주 그렇다~전혀 아니다' 단계 — 학생 자기 평가서, 0.6.167)
// 평가 기본 형식 = 학생도 AI 를 쓰고 그 질문(프롬프트)을 평가: ai 칸이 질문마다 시각·걸린 시간·붙여넣기 시도·긴 입력을 남기고,
// 쪽 전체는 화면을 벗어난 횟수·붙여넣기 시도를 남긴다(trace). 이 기록은 교사가 '확인할 것'으로 보는 참고용이다.
// 이 파일은 화면(document)을 쓰지 않는다 → node 에서 그대로 시험한다.

import { normalizeAiSettings } from './studentai/rules.js';
import { isCounted, marksOf } from './studentai/questions.js';

export const SHEET_VERSION = 1;
export const BIG_INPUT = 20; // 한글 조합이 아닌데 한 번에 이만큼 넘게 들어오면 '긴 입력'
export const KINDS = ['info', 'lines', 'choice', 'scale', 'table', 'sort', 'photo', 'draw', 'ai', 'submit'];
// 답을 받는 문항(진행률에 셈). info·ai·submit 은 안 셈.
export const ANSWER_KINDS = ['lines', 'choice', 'scale', 'table', 'sort', 'photo', 'draw', 'ai'];
export const SCALE_LEVELS = ['아주 그렇다', '그렇다', '아니다', '전혀 아니다'];
const KIND_ALIAS = { box: 'draw' };
const IMG_RE = /^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/;

export const DEFAULT_RULES = { noPaste: true, noCopy: true };

const str = (v, d = '') => (typeof v === 'string' ? v : v === null || v === undefined ? d : String(v));
const strList = (v) => (Array.isArray(v) ? v.map((x) => str(x)).filter((x) => x !== '') : []);
const num = (v, d, lo, hi) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
};

export function safeImage(src) {
    return typeof src === 'string' && src.length < 4_000_000 && IMG_RE.test(src) ? src : '';
}

export function normalizeItem(raw, auto, rules = DEFAULT_RULES) {
    const r = raw && typeof raw === 'object' ? raw : {};
    let kind = KIND_ALIAS[r.kind] || r.kind;
    if (!KINDS.includes(kind)) kind = 'info';
    const it = { id: str(r.id) || `q${auto}`, kind, ask: str(r.ask), el: Array.isArray(r.el) ? r.el.filter(Number.isInteger) : [] };
    if (!KINDS.includes(KIND_ALIAS[r.kind] || r.kind)) {
        it.text = '(이 화면에서 아직 지원하지 않는 문항이에요. 선생님께 알려 주세요.)';
        it.unknown = true;
    }
    it.wide = r.wide === true;
    it.ex = str(r.ex);
    if (kind === 'info') {
        it.text = it.unknown ? it.text : str(r.text);
        it.img = safeImage(r.img);
        it.alt = str(r.alt);
    } else if (kind === 'lines') {
        it.n = num(r.n, 6, 2, 30);
        it.min = num(r.min, 0, 0, 20000);
        it.max = num(r.max, 2000, 10, 20000);
        if (it.min > it.max) it.min = it.max;
        it.ph = str(r.ph);
        it.noPaste = r.noPaste === undefined ? rules.noPaste : r.noPaste === true;
    } else if (kind === 'choice') {
        it.opts = strList(r.opts);
        it.multi = r.multi === true;
    } else if (kind === 'scale') {
        it.rows = strList(r.rows).slice(0, 20);
        if (!it.rows.length) it.rows = ['문장 1'];
        it.lv = strList(r.lv).slice(0, 7);
        if (it.lv.length < 2) it.lv = SCALE_LEVELS.slice();
        it.wide = true;
    } else if (kind === 'table') {
        it.cols = strList(r.cols);
        if (!it.cols.length) it.cols = ['내용'];
        it.rows = Array.isArray(r.rows) ? r.rows.map((x) => str(x)) : [];
        if (!it.rows.length) it.rows = Array.from({ length: num(r.n, 3, 1, 20) }, () => '');
        it.rows = it.rows.slice(0, 40);
        it.given = Array.isArray(r.given) ? r.given.map((row) => (Array.isArray(row) ? row.map((c) => str(c)) : [])) : [];
        it.wide = true;
        it.noPaste = r.noPaste === undefined ? rules.noPaste : r.noPaste === true;
    } else if (kind === 'sort') {
        it.cards = strList(r.cards);
        it.bins = strList(r.bins);
        it.wide = true;
    } else if (kind === 'photo') {
        it.max = num(r.max, 1, 1, 6);
    } else if (kind === 'draw') {
        it.ratio = num(r.ratio * 100, 60, 25, 150) / 100; // 높이 ÷ 너비
        it.wide = true;
    } else if (kind === 'ai') {
        // AI 대화 과제(학생 AI 모듈 studentai/): 블록에는 goal(과제 목표)·ph(입력 칸 안내)·off(끔)만.
        // 질문 횟수·글자 수·복사 막기는 평가 전체 설정(sheet.ai)에서 normalizeSheet 가 채운다.
        it.goal = str(r.goal);
        it.ph = str(r.ph);
        it.off = r.off === true;
        it.wide = true;
    } else if (kind === 'submit') {
        it.text = str(r.text);
    }
    return it;
}

// 쪽 JSON 한 벌을 화면이 안심하고 그릴 수 있는 모양으로. 맨 끝에 제출이 없으면 붙인다.
export function normalizeSheet(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('평가 자료를 읽을 수 없어요.');
    if (raw.v !== SHEET_VERSION) throw new Error('이 평가는 더 새로운 판이에요. 페이지를 새로고침해 보세요.');
    const rr = raw.rules && typeof raw.rules === 'object' ? raw.rules : {};
    const rules = { noPaste: rr.noPaste !== false, noCopy: rr.noCopy !== false }; // 평가 전체 기본값: 켬
    let auto = 1;
    const seen = new Set();
    const pages = (Array.isArray(raw.pages) ? raw.pages : []).map((p, pi) => ({
        per: str(p && p.per),
        acts: (Array.isArray(p && p.acts) ? p.acts : []).map((a) => ({
            t: str(a && a.t),
            d: str(a && a.d),
            items: (Array.isArray(a && a.items) ? a.items : []).map((x) => {
                const it = normalizeItem(x, auto++, rules);
                while (seen.has(it.id)) it.id += '_';
                seen.add(it.id);
                return it;
            }),
        })).filter((a) => a.items.length || a.t),
    })).filter((p) => p.acts.length);
    // 학생 AI: 평가 전체 설정 하나(🤖 학생 AI 설정). 꺼 둔 AI 블록은 학생 화면에 나오지 않는다.
    const rawItems = (Array.isArray(raw.pages) ? raw.pages : []).flatMap((p) => (Array.isArray(p && p.acts) ? p.acts : []).flatMap((a) => (Array.isArray(a && a.items) ? a.items : [])));
    const ai = normalizeAiSettings(raw.ai, rawItems.find((x) => x && x.kind === 'ai'), rules);
    for (const p of pages) for (const a of p.acts) a.items = a.items.filter((i) => !(i.kind === 'ai' && i.off));
    for (const p of pages) p.acts = p.acts.filter((a) => a.items.length || a.t);
    const aiOn = pages.flatMap((p) => p.acts.flatMap((a) => a.items.filter((i) => i.kind === 'ai')));
    // aiExtra: 선생님이 자리표에서 이 학생에게 더 준 질문 수(D4, 자리 문서 aiExtra → loader 가 채움). 한도 = ai.n + aiExtra
    const aiExtra = Number.isFinite(Number(raw.aiExtra)) ? Math.min(50, Math.max(0, Math.round(Number(raw.aiExtra)))) : 0;
    for (const it of aiOn) {
        // 블록마다 같은 값을 붙여 둔다(화면·정리 코드가 그대로 씀). 최소 질문 수는 AI 블록이 하나일 때만 그 블록 기준, 여럿이면 블록마다 1번.
        Object.assign(it, { limit: ai.n + aiExtra, qMin: ai.qMin, qMax: ai.qMax, minAsk: aiOn.length === 1 ? ai.minAsk : Math.min(1, ai.minAsk), noPaste: ai.guard, noCopy: ai.guard });
    }
    if (!pages.some((p) => p.acts.length)) throw new Error('평가에 문항이 없어요.');
    const sheet = { v: 1, id: str(raw.id), title: str(raw.title, '수행평가'), subject: str(raw.subject), intro: str(raw.intro), rules, ai, aiExtra, pages: pages.filter((p) => p.acts.length) };
    const hasSubmit = sheet.pages.some((p) => p.acts.some((a) => a.items.some((i) => i.kind === 'submit')));
    if (!hasSubmit) {
        const last = sheet.pages[sheet.pages.length - 1];
        last.acts.push({ t: '', d: '', items: [normalizeItem({ id: 'submit', kind: 'submit' }, 0, rules)] });
    }
    return sheet;
}

export function allItems(sheet) {
    const out = [];
    for (const p of sheet.pages) for (const a of p.acts) for (const i of a.items) out.push(i);
    return out;
}

export function labelOf(sheet, item) {
    let n = 0;
    for (const it of allItems(sheet)) {
        if (ANSWER_KINDS.includes(it.kind)) n++;
        if (it === item) break;
    }
    return `${n}번${item.ask ? ' ' + item.ask.slice(0, 24) : ''}`;
}

// ---- 답 모양 -------------------------------------------------------------
// lines: 글 / choice: [고른 번호…] / scale: [줄마다 고른 단계 번호|-1 …](0 = 맨 앞 '아주 그렇다') / table: [[칸…]…] / sort: [칸 번호|-1 …](카드마다)
// photo: [{w,h,data}…] / draw: {strokes:[{t,c,w,p}]}
// ai: {log:[{r:'me'|'ai', t, n, (me 만) at ms pa big, (me 만) rej back, (ai 만) wait}], used, ack} — n=평가 전체 질문 번호 at=보낸 시각 ms=쓰는 데 걸린 시간 pa=붙여넣기 시도 big=긴 입력 수

export function blankAnswer(item) {
    switch (item.kind) {
        case 'lines': return '';
        case 'choice': return [];
        case 'scale': return item.rows.map(() => -1);
        case 'table': return item.rows.map(() => item.cols.map(() => ''));
        case 'sort': return item.cards.map(() => -1);
        case 'photo': return [];
        case 'draw': return { strokes: [] };
        case 'ai': return { log: [], used: 0, ack: false };
        default: return null;
    }
}

export function countChars(s) {
    return Array.from(String(s || '').replace(/\s+/g, ' ').trim()).length;
}

const isGiven = (item, r, c) => !!(item.given[r] && item.given[r][c]);

// 'empty' | 'partial' | 'done'
export function statusOf(item, ans) {
    switch (item.kind) {
        case 'lines': {
            const n = countChars(ans);
            if (!n) return 'empty';
            return n >= item.min ? 'done' : 'partial';
        }
        case 'choice': return Array.isArray(ans) && ans.length ? 'done' : 'empty';
        case 'scale': {
            const picked = (Array.isArray(ans) ? ans : []).filter((x) => Number.isInteger(x) && x >= 0).length;
            if (!picked) return 'empty';
            return picked >= item.rows.length ? 'done' : 'partial';
        }
        case 'table': {
            let filled = 0, total = 0;
            (item.rows || []).forEach((_, r) => item.cols.forEach((_c, c) => {
                if (isGiven(item, r, c)) return;
                total++;
                if (ans && ans[r] && String(ans[r][c] || '').trim()) filled++;
            }));
            if (!filled) return 'empty';
            return filled >= total ? 'done' : 'partial';
        }
        case 'sort': {
            const a = Array.isArray(ans) ? ans : [];
            const placed = a.filter((x) => x >= 0).length;
            if (!placed) return 'empty';
            return placed >= item.cards.length ? 'done' : 'partial';
        }
        case 'photo': return Array.isArray(ans) && ans.length ? 'done' : 'empty';
        case 'draw': return ans && ans.strokes && ans.strokes.length ? 'done' : 'empty';
        case 'ai': {
            const asked = ans && Array.isArray(ans.log) ? ans.log.filter(isCounted).length : 0; // 거절·돌려준 질문은 안 셈
            if (!asked) return 'empty';
            return asked >= Math.max(1, item.minAsk) ? 'done' : 'partial';
        }
        default: return 'done';
    }
}

export function progress(sheet, answers) {
    const items = allItems(sheet).filter((i) => ANSWER_KINDS.includes(i.kind));
    const missing = [];
    let done = 0;
    for (const it of items) {
        const st = statusOf(it, answers[it.id] === undefined ? blankAnswer(it) : answers[it.id]);
        if (st === 'done') done++;
        else missing.push({ id: it.id, label: labelOf(sheet, it), status: st });
    }
    return { done, total: items.length, missing };
}

// 저장·제출용 답: 모르는 번호·길이 넘침을 정리한다.
export function cleanAnswers(sheet, answers) {
    const out = {};
    for (const it of allItems(sheet)) {
        const a = answers ? answers[it.id] : undefined;
        if (a === undefined || a === null) continue;
        if (it.kind === 'lines') out[it.id] = String(a).slice(0, it.max);
        else if (it.kind === 'choice') {
            const ok = (Array.isArray(a) ? a : []).filter((n) => Number.isInteger(n) && n >= 0 && n < it.opts.length);
            out[it.id] = it.multi ? [...new Set(ok)].sort((x, y) => x - y) : ok.slice(0, 1);
        } else if (it.kind === 'scale') {
            out[it.id] = it.rows.map((_, r) => (Number.isInteger(a[r]) && a[r] >= 0 && a[r] < it.lv.length ? a[r] : -1));
        } else if (it.kind === 'table') {
            out[it.id] = it.rows.map((_, r) => it.cols.map((_c, c) => (isGiven(it, r, c) ? '' : String((a[r] && a[r][c]) || '').slice(0, 300))));
        } else if (it.kind === 'sort') {
            out[it.id] = it.cards.map((_, i) => (Number.isInteger(a[i]) && a[i] >= 0 && a[i] < it.bins.length ? a[i] : -1));
        } else if (it.kind === 'photo') {
            out[it.id] = (Array.isArray(a) ? a : []).filter((p) => p && safeImage(p.data)).slice(0, it.max);
        } else if (it.kind === 'draw') {
            out[it.id] = { strokes: Array.isArray(a.strokes) ? a.strokes.filter((s) => s && Array.isArray(s.p) && s.p.length >= 2).slice(0, 3000) : [] };
        } else if (it.kind === 'ai') {
            const log = Array.isArray(a.log) ? a.log.filter((m) => m && (m.r === 'me' || m.r === 'ai')).map((m) => {
                const o = { r: m.r, t: str(m.t).slice(0, m.r === 'me' ? it.qMax : 4000) };
                if (Number.isInteger(m.n) && m.n > 0) o.n = m.n; // 평가 전체에서 몇 번째 질문인지(클라우드 질문 문서 번호)
                if (m.r === 'me') Object.assign(o, { at: num(m.at, 0, 0, 1e13), ms: num(m.ms, 0, 0, 86400000), pa: num(m.pa, 0, 0, 1000), big: num(m.big, 0, 0, 1000) }, marksOf(m));
                else if (m.wait === true) o.wait = true; // 데스크 AI 답을 아직 못 받음 → [답 다시 확인]
                return o;
            }).slice(-80) : [];
            out[it.id] = { log, used: num(a.used, log.filter((m) => m.r === 'me').length, 0, 1000), ack: a.ack === true };
        }
    }
    return out;
}

// 쪽 전체 기록: away=화면을 벗어난 횟수 awayMs=벗어나 있던 시간 pa=붙여넣기 시도 합계 big=긴 입력 합계
export const blankTrace = () => ({ away: 0, awayMs: 0, pa: 0, big: 0 });
export function cleanTrace(t) {
    const o = t && typeof t === 'object' ? t : {};
    return { away: num(o.away, 0, 0, 100000), awayMs: num(o.awayMs, 0, 0, 864000000), pa: num(o.pa, 0, 0, 100000), big: num(o.big, 0, 0, 100000) };
}
