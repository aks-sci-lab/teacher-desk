// 12-10 가상 교사 점검(담임 고-5·교과 고-7·부장 고-12, 정할 것 마): AI 답을 [빈 문서에 넣기] 할 때
// 제목과 본문만 넣는다 — AI 의 머리말("…초안을 썼어요")·맺음말("필요하면 말씀해 주세요")·'참고:' 줄은 빼고,
// 문서 이름은 제목 줄에서 따고(편집기가 첫 줄로 이름을 지음), 마크다운 표는 진짜 한글 표로.
import { writeSlot } from './core.js';
import { cleanMd } from './cleantext.js';
import { letSplit } from './fitpages.js';

const INLINE = /(\*\*|__)(?=\S)([\s\S]*?\S)\1|`([^`\n]+)`/g;
const plain = s => String(s || '').replace(INLINE, (m, a, b, c) => b ?? c ?? m).replace(/\*([^*\n]+)\*/g, '$1').trim();
const row = line => /^\s*\|.*\|\s*$/.test(line) ? line.trim().slice(1, -1).split('|').map(c => plain(c)) : null;
const sep = cells => cells.every(c => /^:?-{2,}:?$/.test(c));
const REF = /^\s*[-*•]?\s*(\*\*)?\s*(참고|출처|참고한 (파일|자료)|근거)\s*(\*\*)?\s*[:：]/;
const AI_NOTE = /AI\s*(로|가)\s*만든\s*초안|AI 초안입니다/;
const CHATTY = /(필요하(시)?면|원하시면|말씀해\s*주세요|알려\s*주세요|드릴게요|드릴까요|해\s*드릴|도와\s*드릴|바꿔\s*드릴|확인해\s*보세요)/;
// 2차 점검 B4: '결론: … 작성했습니다. … 확인이 필요합니다.' · '요청하신 가정통신문입니다.' · 끝 줄 '※ … 넣지 않았습니다.' 도 AI 의 말
const HELLO = /^\s*(\*\*)?결론(\*\*)?\s*[:：]|(요청|말씀|부탁)하신\s.{0,40}(입니다|이에요|예요)[.!]?\s*$/;
const WORK_NOTE = /^\s*[-*•]?\s*※.*(넣지|적지|쓰지|지어내지)\s*않았|도움이\s*되(셨|었|시|길)/;
const CUT_NOTE = /출력 한도에서 멈췄습니다/;
const PREAMBLE = /(초안|정리|만들|썼|작성했|바탕으로|참고해|살려).*(요|습니다)[.!]?\s*$/;

/** AI 답 → { title, blocks: [{ text } | { rows: [[칸…]…] }], said: 문서에서 뺀 알림 말, cut: 답이 끊겼는지 } */
export function answerToDoc(answer) {
    let lines = cleanMd(answer).split('\n');
    // '참고:' 줄과 그 아래 목록(참고한 파일 묶음)은 문서 밖
    const out = [], said = [];
    let cut = false;
    for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (REF.test(l) || /^#{1,6}\s*참고/.test(l)) {
            while (i + 1 < lines.length && /^\s*([-*•]|\d+\.)\s+/.test(lines[i + 1])) i++;
            continue;
        }
        if (AI_NOTE.test(l)) continue;
        if (CUT_NOTE.test(l)) { cut = true; continue; }
        out.push(l);
    }
    lines = out;
    // 뺀 말 가운데 알아야 할 것('확인이 필요합니다', '계획서에 없어 넣지 않았습니다')은 채팅에 보임
    const keep = ls => said.push(...ls.map(l => plain(l).replace(/^(결론\s*[:：]|※)\s*/, '')).filter(l => /확인|없어|않았/.test(l)));
    // 머리말: 첫 제목(#) 앞의 말, 제목이 없으면 맨 앞 한 줄이 '…초안을 썼어요' 같은 말일 때
    const firstHead = lines.findIndex(l => /^\s{0,3}#{1,6}\s+\S/.test(l));
    if (firstHead > 0 && lines.slice(0, firstHead).every(l => !row(l))) { keep(lines.slice(0, firstHead)); lines = lines.slice(firstHead); }
    else if (firstHead < 0) {
        for (let n = 0; n < 3; n++) {
            const i = lines.findIndex(l => l.trim());
            if (i < 0 || row(lines[i]) || !(PREAMBLE.test(lines[i]) || HELLO.test(lines[i])) || !lines.slice(i + 1).some(l => l.trim())) break;
            keep([lines[i]]); lines = lines.slice(i + 1);
        }
    }
    // 맺음말: 끝에서부터 '필요하면 말씀해 주세요' 같은 줄·물음
    for (let i = lines.length - 1; i >= 0; i--) {
        const t = lines[i].trim();
        if (!t || /^-{3,}$/.test(t)) { lines.pop(); continue; }
        if (!row(t) && WORK_NOTE.test(t)) { keep([t]); lines.pop(); continue; }
        if (!row(t) && !/^([-*•]|\d+\.)\s/.test(t) && (CHATTY.test(t) || /[?？]\s*$/.test(t))) { lines.pop(); continue; }
        break;
    }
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
        let text = h ? plain(h[1]) : fence ? raw : raw.replace(/^(\s*)[-*+]\s+/, (m, sp) => `${sp}• `);
        text = fence ? text : text.replace(/^(\s*)(\S.*)$/, (m, sp, rest) => sp + plain(rest));
        if (!title && text.trim()) title = text.trim().replace(/^•\s*/, '');
        blocks.push({ text });
    }
    // 빈 줄이 여럿이면 하나로, 앞뒤 빈 줄은 뺌
    const tidy = blocks.filter((b, i) => b.rows || b.text.trim() || (i > 0 && (blocks[i - 1].rows || blocks[i - 1].text.trim())));
    while (tidy.length && tidy[tidy.length - 1].text === '') tidy.pop();
    return { title: title.slice(0, 60), blocks: tidy, said, cut };
}

/** 본문 문단 s 부터 blocks 를 넣음: 글은 줄마다 문단, 표는 그 자리에 진짜 표 (아래 표부터 만들어 번호가 밀리지 않게) */
export function writeBlocks(doc, s, blocks) {
    const lines = blocks.map(b => (b.rows ? '' : b.text));
    writeSlot(doc, s, lines.join('\n'));
    const at = blocks.map((b, i) => (b.rows ? i : -1)).filter(i => i >= 0).reverse();
    for (const i of at) {
        const rows = blocks[i].rows;
        const cols = Math.max(...rows.map(r => r.length));
        const made = JSON.parse(doc.createTable(s.sec, s.para + i, 0, rows.length, cols));
        if (!made.ok) throw new Error('표를 만들지 못했어요');
        letSplit(doc, s.sec, made.paraIdx, made.controlIdx);   // 한 쪽보다 긴 표가 한컴에서 잘리지 않게
        rows.forEach((r, ri) => r.forEach((text, ci) => {
            if (text) doc.insertTextInCellByPath(s.sec, made.paraIdx, JSON.stringify([{ controlIndex: made.controlIdx, cellIndex: ri * cols + ci, cellParaIndex: 0 }]), 0, text);
        }));
    }
}

/** 여러 칸에 한 번에 넣기 [{ s, text }]: 여러 줄 글은 문단을 나눠 뒤 칸의 문단 번호가 밀리므로 아래 칸부터 (12-10 부장 점검 고-1) */
export function writeMany(doc, pairs) {
    const order = [...pairs].sort((a, b) => b.s.sec - a.s.sec || b.s.para - a.s.para);
    for (const { s, text } of order) writeSlot(doc, s, text);
}
