// 12-10 가상 교사 점검(담임 고-5·교과 고-7·부장 고-12, 정할 것 마): AI 답을 [빈 문서에 넣기] 할 때
// 제목과 본문만 넣는다 — AI 의 머리말("…초안을 썼어요")·맺음말("필요하면 말씀해 주세요")·'참고:' 줄은 빼고,
// 문서 이름은 제목 줄에서 따고(편집기가 첫 줄로 이름을 지음), 마크다운 표는 진짜 한글 표로.
import { writeSlot } from './core.js';
import { cleanMd } from './cleantext.js';
import { letSplit } from './fitpages.js';
import { mark as markMath, place, readable } from './mathtext.js';

const INLINE = /(\*\*|__)(?=\S)([\s\S]*?\S)\1|`([^`\n]+)`/g;
const plain = s => String(s || '').replace(INLINE, (m, a, b, c) => b ?? c ?? m).replace(/\*([^*\n]+)\*/g, '$1').trim();
const row = line => /^\s*\|.*\|\s*$/.test(line) ? line.trim().slice(1, -1).split('|').map(c => plain(c)) : null;
const sep = cells => cells.every(c => /^:?-{2,}:?$/.test(c));
// 답 맨 끝의 '참고한 파일' 목록 (4차 점검 2: 글 가운데의 '근거: …'·'참고: 비가 오면 …' 은 문서 글이라 자리와 파일 이름을 같이 봄)
const REF = /^\s*(참고|출처|근거|참고한\s*(파일|자료))\s*(?:[:：]|$)/;
const REF_FILE = /\.(hwpx?|pdf|docx?|xlsx?|pptx?|txt|csv)(?![A-Za-z])|쪽지|공문|^\s*(출처|참고한)/i;
const AI_NOTE = /AI\s*(로|가)\s*만든\s*초안|AI 초안입니다/;
const CUT_NOTE = /출력 한도에서 멈췄습니다/;   // desk/docmeta.py CUT_NOTE·옛 문구
// 문서 앞뒤에 붙은 'AI 가 선생님께 하는 말' 가려내기 (12-24 3차 점검 A3: 낱말만 보니 실제 AI 답 4번 모두 첫 줄·파일 이름으로 남고, 진짜 끝 줄은 빠졌음).
// 낱말보다 자리로 봄: 제목(# 또는 굵은 글씨 한 줄) 앞의 문장, 제목처럼 짧은 줄 바로 앞의 문장. 틀릴 수 있으므로 첫 줄·끝 줄·뺀 줄은 카드에서 바로 넣고 뺄 수 있음.
const DOC = '(?:초안|문서|글|통신문|안내문|회의록|보고서|계획서|활동지|기안문|공지)';
const HELLO = new RegExp(`(?:요청|말씀|부탁)하신\\s.{0,40}(?:입니다|이에요|예요)[.!]?$|^(?:네|알겠습니다)[,.!]|^(?:아래는|다음은)\\s.{0,60}(?:입니다|이에요|예요)[.!:]?$`
    + `|${DOC}(?:은|는)\\s*(?:아래|다음)와\\s*같|초안(?:입니다|이에요|예요)[.!]?$|${DOC}(?:을|를)\\s.{0,15}(?:썼|써\\s*봤|만들었|작성했|정리했)\\S{0,3}[.!]?$`);
const BYE = new RegExp('도움이\\s*되(?:셨|었|시|길)|드릴(?:게요|까요)[.!?？]?$|(?:할|쓸|만들|바꿀|넣을)까요\\s*[?？]$|(?:고칠|수정할|바꿀|다듬을|보완할)\\s*(?:곳|부분|내용).{0,20}(?:말씀|알려)'
    + '|^※.*(?:(?:넣지|적지|쓰지|지어내지)\\s*않았|(?:판단해|결정해|정해|골라|봐)\\s*주세요)');
const SECTION = /^(\d+[.)]|[가-하][.)]|[ⅠⅡⅢⅣⅤ]|[■□○●◦•※<[(-])/;
const LETTER = /^(안녕|학부모|존경|귀\s*(댁|가정))/;   // 가정통신문의 인사는 문서 글
const heading = l => /^\s{0,3}#{1,6}\s+\S/.test(l);
const bold = l => /^\s*(\*\*|__)[^*_]+\1\s*$/.test(l);
const sentence = t => /(다|요|죠|음|함)[.!]?$|[.!:：]$/.test(t);
const item = l => text(l.replace(/^\s*[-*•]\s+/, ''));
const text = l => plain(l.replace(/^\s{0,3}#{1,6}\s+/, ''));
const titleLike = l => { const t = text(l); return !!t && t.length <= 40 && !row(l) && !SECTION.test(t) && !/^\s*[-*+]\s/.test(l) && !/[.!?？:：,]$/.test(t) && !/(니다|세요|어요|까)$/.test(t); };

/** AI 답 → { lines, off: 문서에서 뺄 줄 번호(기본값), cut } */
function splitAnswer(answer) {
    const all = markMath(cleanMd(answer)).split('\n'), lines = [], off = new Set();
    let cut = false;
    for (const l of all) if (CUT_NOTE.test(l)) cut = true; else lines.push(l);
    const full = lines.map((l, i) => i).filter(i => lines[i].trim() && !/^\s*-{3,}\s*$/.test(lines[i]));
    // 앞: 제목 앞의 말
    const title = full.find((i, n) => !SECTION.test(text(lines[i])) && (heading(lines[i]) || (n < 5 && bold(lines[i]))));
    const front = full.filter(i => i < title);
    if (front.length && !front.some(i => row(lines[i]))) {
        for (const i of front) if (!LETTER.test(text(lines[i])) && (heading(lines[title]) || sentence(text(lines[i])) || AI_NOTE.test(lines[i]))) off.add(i);
    } else if (title == null) {
        for (let n = 0; n < 3 && n + 1 < full.length; n++) {
            const t = text(lines[full[n]]);
            if (row(lines[full[n]]) || SECTION.test(t) || LETTER.test(t) || !(HELLO.test(t) || AI_NOTE.test(t) || (sentence(t) && titleLike(lines[full[n + 1]])))) break;
            off.add(full[n]);
        }
    }
    // 뒤: '---' 아래 '선생님께: …' (빈 문서일 때 AI 에게 이렇게 쓰라고 함, desk/sidechat.py BLANK_DOC), 그 밖의 맺는 말
    const mark = lines.findLastIndex((l, i) => /^선생님께\s*[:：]/.test(text(l)) && i > (full[0] ?? 0) && /^\s*-{3,}\s*$/.test(lines.slice(0, i).findLast(x => x.trim()) || ''));
    if (mark > 0) for (const i of full) if (i >= mark) off.add(i);
    const left = () => full.filter(i => !off.has(i)).slice(1).reverse();
    const bye = () => { for (const i of left()) { if (row(lines[i]) || !(BYE.test(text(lines[i])) || AI_NOTE.test(lines[i]))) break; off.add(i); } };
    bye();
    const tail = left(), at = tail.findIndex(i => !/^\s*([-*•]|\d+\.)\s+/.test(lines[i]) || REF.test(item(lines[i])));   // 끝 목록의 머리 줄
    const refs = at < 0 ? [] : tail.slice(0, at + 1);
    if (refs.length && REF.test(item(lines[tail[at]])) && refs.some(i => REF_FILE.test(item(lines[i])))) { refs.forEach(i => off.add(i)); bye(); }
    return { lines, off, cut };
}

/** AI 답 → { title, blocks: [{ text } | { rows: [[칸…]…] }], edges: 카드에 보일 첫 줄·끝 줄·뺀 줄 [{ i, text, on }], off, cut: 답이 끊겼는지 }
 *  off: 선생님이 카드에서 고른 '넣지 않을 줄' (없으면 여기서 고름) */
export function answerToDoc(answer, choice = null) {
    const { lines: all, off: auto, cut } = splitAnswer(answer);
    const off = choice || auto;
    const shown = all.map((l, i) => i).filter(i => all[i].trim() && !/^\s*(-{3,}|```.*)\s*$/.test(all[i]));
    const on = shown.filter(i => !off.has(i));
    const pick = new Set([...shown.filter(i => off.has(i)), on[0], on[on.length - 1]]);
    const edges = shown.filter(i => pick.has(i) && !row(all[i])).map(i => ({ i, text: readable(text(all[i])), on: !off.has(i) }));
    const lines = all.filter((l, i) => !off.has(i));
    const blocks = [];
    let title = '', fence = false;
    for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        if (/^\s*```/.test(raw)) { fence = !fence; continue; }
        const r = !fence && row(raw);
        if (r) {
            const rows = [];
            for (; i < lines.length && row(lines[i]); i++) { const c = row(lines[i]); if (!sep(c)) rows.push(c); }
            i--;
            if (rows.length) blocks.push({ rows });
            continue;
        }
        if (!fence && /^\s*-{3,}\s*$/.test(raw)) continue;
        const h = !fence && raw.match(/^\s{0,3}#{1,6}\s+(.*)$/);
        let t = h ? plain(h[1]) : fence ? raw : raw.replace(/^(\s*)[-*+]\s+/, (m, sp) => `${sp}• `);
        t = fence ? t : t.replace(/^(\s*)(\S.*)$/, (m, sp, rest) => sp + plain(rest));
        if (!title && t.trim()) title = t.trim().replace(/^•\s*/, '');
        blocks.push({ text: t });
    }
    // 빈 줄이 여럿이면 하나로, 앞뒤 빈 줄은 뺌
    const tidy = blocks.filter((b, i) => b.rows || b.text.trim() || (i > 0 && (blocks[i - 1].rows || blocks[i - 1].text.trim())));
    while (tidy.length && !tidy[tidy.length - 1].rows && !tidy[tidy.length - 1].text.trim()) tidy.pop();
    return { title: readable(title).slice(0, 60), blocks: tidy, edges, off, cut };
}

/** 본문 문단 s 부터 blocks 를 넣음: 글은 줄마다 문단, 표는 그 자리에 진짜 표 (아래 표부터 만들어 번호가 밀리지 않게) */
export function writeBlocks(doc, s, blocks) {
    const lines = blocks.map(b => (b.rows ? '' : b.text));
    writeSlot(doc, s, lines.join('\n'));
    place(doc, s, lines.join('\n'));   // 표를 만들기 전이라 문단 번호가 줄 차례 그대로
    const at = blocks.map((b, i) => (b.rows ? i : -1)).filter(i => i >= 0).reverse();
    for (const i of at) {
        const rows = blocks[i].rows;
        const cols = Math.max(...rows.map(r => r.length));
        const made = JSON.parse(doc.createTable(s.sec, s.para + i, 0, rows.length, cols));
        if (!made.ok) throw new Error('표를 만들지 못했어요');
        letSplit(doc, s.sec, made.paraIdx, made.controlIdx);   // 한 쪽보다 긴 표가 한컴에서 잘리지 않게
        rows.forEach((r, ri) => r.forEach((text, ci) => {
            if (!text) return;
            const path = [{ controlIndex: made.controlIdx, cellIndex: ri * cols + ci, cellParaIndex: 0 }];
            doc.insertTextInCellByPath(s.sec, made.paraIdx, JSON.stringify(path), 0, text);
            place(doc, { kind: 'cell', sec: s.sec, para: made.paraIdx, path }, text);
        }));
    }
}

/** 칸 하나에 AI 글: 수식은 진짜 수식으로 */
export function writeMath(doc, s, text) { const t = markMath(text); writeSlot(doc, s, t); place(doc, s, t); }

/** 여러 칸에 한 번에 넣기 [{ s, text }]: 여러 줄 글은 문단을 나눠 뒤 칸의 문단 번호가 밀리므로 아래 칸부터 (12-10 부장 점검 고-1) */
export function writeMany(doc, pairs) {
    const order = [...pairs].sort((a, b) => b.s.sec - a.s.sec || b.s.para - a.s.para);
    for (const { s, text } of order) writeMath(doc, s, text);
}
