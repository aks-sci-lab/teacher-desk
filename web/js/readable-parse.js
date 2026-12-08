// 받은 자료 읽기 좋게 — 화면 없이 도는 부분(줄 종류 가르기·AI 요약 칸 읽기). 요소 만들기는 readable.js.
// node 시험(tests/readable.test.mjs)이 바로 불러 쓰므로 다른 모듈을 불러오지 않는다.

const H1 = /^(?:\d{1,2}\.(?!\s*\d)|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ][.)]?|제\s*\d+\s*[장절조항]|[□■◆◇▣▶►])\s*\S/;
const H2 = /^(?:[가-하][.)]|\(\d{1,2}\)|\d{1,2}\)|[①-⑳])\s*\S/;
const BULLET = /^([-–·•○◦∘●※*>])\s*(.*)$/;
// 이름표 줄: 짧은 한글 낱말만(숫자·문장부호 없음) — '참석자', '안건', '회의 내용'
const LABEL = /^[가-힣][가-힣 ]{0,8}[가-힣]$/;

// 한 글자 줄이 둘 이상 이어지면 한 줄로 (표 칸 글이 세로로 쪼개진 것)
export function joinVertical(lines) {
    const out = [];
    for (let i = 0; i < lines.length; i++) {
        const t = lines[i].trim();
        if (t.length === 1 && /[가-힣A-Za-z]/.test(t)) {
            let j = i, word = '';
            while (j < lines.length && lines[j].trim().length === 1 && /[가-힣A-Za-z]/.test(lines[j].trim())) word += lines[j++].trim();
            if (j - i >= 2) { out.push(word); i = j - 1; continue; }
        }
        out.push(lines[i]);
    }
    return out;
}

// 줄 하나의 종류 (다음 줄을 보고 이름표인지 정함)
export function lineKind(line, next) {
    const t = line.trim();
    if (!t) return { k: 'blank' };
    if (t.includes('\t')) return { k: 'row', cells: t.split('\t').map(s => s.trim()) };
    if (H1.test(t)) return { k: 'h1', t };
    if (H2.test(t)) return { k: 'h2', t };
    const b = t.match(BULLET);
    if (b && b[2]) return { k: 'li', mark: b[1] === '※' ? '※' : b[1] === '○' || b[1] === '◦' || b[1] === '∘' ? '○' : '•', t: b[2] };
    if (LABEL.test(t) && next != null && next.trim() && next.trim().length > t.length) return { k: 'label', t };
    return { k: 'p', t };
}

// ---- AI 요약
const NONE = /^(없음|없다|모름|해당\s*없음|-|—|아니오|보통|n\/a)\.?$/i;
const KEYLINE = /^\s*(?:[-*•·]\s*)?\**\s*([가-힣·\s]{2,12}?)\s*\**\s*[:：]\s*(.*)$/;
const HEAD_KEYS = /^(한\s*줄\s*요약|업무\s*내용|핵심)$/;
const DUE_KEYS = /(마감|기한|날짜|일시|시간)/;

// AI 요약 → {head, urgent, reply, rows:[{k,v}], details:[], tail, rest}
export function parseSummary(text) {
    const out = { head: '', urgent: false, reply: false, rows: [], details: [], tail: '', rest: [] };
    let inDetail = false;
    for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        if (/^\(긴 자료라 /.test(line)) { out.tail = line; continue; }
        const m = line.match(KEYLINE);
        if (m) {
            const k = m[1].replace(/\s+/g, ' ').trim(), v = m[2].replace(/^\*+|\*+$/g, '').trim();
            const key = k.replace(/\s/g, '');
            if (HEAD_KEYS.test(k) && !out.head) { out.head = v; inDetail = false; continue; }
            if (key === '긴급여부') { out.urgent = /긴급/.test(v); continue; }
            if (key === '답장필요') { out.reply = /^예/.test(v); continue; }
            if (/^(세부|세부\s*항목|자세히|알아\s*둘\s*것)$/.test(k)) { inDetail = true; if (v && !NONE.test(v)) out.details.push(v); continue; }
            inDetail = false;
            if (!v || NONE.test(v)) continue;
            out.rows.push({ k, v, due: DUE_KEYS.test(k) });
            continue;
        }
        const b = line.match(/^[-*•·]\s*(.*)$/);
        if (b) { if (!NONE.test(b[1])) out.details.push(b[1].replace(/\*\*/g, '')); continue; }
        if (inDetail) { out.details.push(line); continue; }
        out.rest.push(line);
    }
    return out;
}

