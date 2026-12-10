// 0.6.171 AI 답의 마크다운(**굵게**, - 목록, # 제목, `코드`)을 글처럼 보여 주기 (선생님 "마크다운 문법에 따른 특수문자가 많이 나와").
// innerHTML 을 쓰지 않고 요소를 하나씩 만들어서 AI 답에 든 꺾쇠 글자가 화면 코드로 바뀌지 않음.
// mdPlain: 복사·문서에 넣을 때 쓰는 평문 (기호 없이, 목록은 '•' 처럼 보이는 글머리 그대로).

const INLINE = /(\*\*|__)(?=\S)([\s\S]*?\S)\1|`([^`\n]+)`|(?<![\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])/g;

// 한 줄 안의 굵게·기울임·코드 → [{ t, b, i, code }]
function inlineParts(line) {
    const out = [];
    let last = 0;
    for (const m of line.matchAll(INLINE)) {
        if (m.index > last) out.push({ t: line.slice(last, m.index) });
        if (m[2] != null) out.push(...inlineParts(m[2]).map(p => ({ ...p, b: true })));
        else if (m[3] != null) out.push({ t: m[3], code: true });
        else out.push({ t: m[4], i: true });
        last = m.index + m[0].length;
    }
    if (last < line.length) out.push({ t: line.slice(last) });
    return out;
}

const plainInline = line => inlineParts(line).map(p => p.t).join('');

// 줄 하나의 모양: { kind: 'h'|'li'|'ol'|'quote'|'hr'|'p'|'fence', depth, mark, text }
function lineKind(raw) {
    const line = raw.replace(/\s+$/, '');
    if (/^\s*```/.test(line)) return { kind: 'fence' };
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) return { kind: 'hr' };
    let m = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (m) return { kind: 'h', level: m[1].length, text: m[2] };
    m = line.match(/^(\s*)[-*+]\s+(.*)$/);
    if (m) return { kind: 'li', depth: Math.floor(m[1].replace(/\t/g, '  ').length / 2), text: m[2] };
    m = line.match(/^(\s*)(\d{1,3})[.)]\s+(.*)$/);
    if (m) return { kind: 'ol', depth: Math.floor(m[1].replace(/\t/g, '  ').length / 2), mark: `${m[2]}.`, text: m[3] };
    m = line.match(/^\s*>\s?(.*)$/);
    if (m) return { kind: 'quote', text: m[1] };
    return { kind: 'p', text: line };
}

// 표 줄 (| a | b |) — 구분 줄(|---|)은 빼고 칸만
const tableRow = line => /^\s*\|.*\|\s*$/.test(line) ? line.trim().slice(1, -1).split('|').map(c => c.trim()) : null;
const tableSep = cells => cells.every(c => /^:?-{2,}:?$/.test(c));

// 평문: 복사·문서 칸에 넣을 글 (굵게 기호·# 없이, 목록 '-' 는 '•', 번호는 그대로)
export function mdPlain(text) {
    const out = [];
    let fence = false;
    for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
        const k = lineKind(raw);
        if (k.kind === 'fence') { fence = !fence; continue; }
        if (fence) { out.push(raw); continue; }
        const row = tableRow(raw);
        if (row) { if (!tableSep(row)) out.push(row.map(plainInline).join('\t')); continue; }
        if (k.kind === 'hr') continue;
        const pad = '  '.repeat(k.depth || 0);
        if (k.kind === 'li') out.push(`${pad}• ${plainInline(k.text)}`);
        else if (k.kind === 'ol') out.push(`${pad}${k.mark} ${plainInline(k.text)}`);
        else out.push(plainInline(k.text ?? ''));
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// 마크다운 기호가 있는지 (없으면 예전처럼 글만)
export function looksMd(text) {
    return /\*\*[^*\n]+\*\*|^\s{0,3}#{1,6}\s|^\s*[-*+]\s+\S|^\s*```|`[^`\n]+`|^\s*\|.*\|\s*$/m.test(String(text || ''));
}

function inlineNodes(line) {
    return inlineParts(line).map(p => {
        if (p.code) return Object.assign(document.createElement('code'), { textContent: p.t });
        if (!p.b && !p.i) return document.createTextNode(p.t);
        const n = document.createElement(p.b ? 'b' : 'i');
        if (p.b && p.i) n.style.fontStyle = 'italic';
        n.textContent = p.t;
        return n;
    });
}

// 화면에 보일 요소들 (div.md 안에 문단·목록·제목)
export function renderMd(text) {
    const root = document.createElement('div');
    root.className = 'md';
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    let list = null, listTag = '', para = null, fence = null, table = null;
    const end = () => { list = null; para = null; table = null; };
    const add = (tag, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; root.append(n); return n; };
    for (const raw of lines) {
        const k = lineKind(raw);
        if (fence) {
            if (k.kind === 'fence') { fence = null; continue; }
            fence.textContent += (fence.textContent ? '\n' : '') + raw;
            continue;
        }
        if (k.kind === 'fence') { end(); fence = add('pre', 'md-pre'); continue; }
        const row = tableRow(raw);
        if (row) {
            list = null; para = null;
            if (tableSep(row)) continue;
            if (!table) table = add('table', 'md-table');
            const tr = document.createElement('tr');
            for (const c of row) { const td = document.createElement('td'); td.append(...inlineNodes(c)); tr.append(td); }
            table.append(tr);
            continue;
        }
        if (!raw.trim()) { end(); continue; }
        if (k.kind === 'hr') { end(); add('hr'); continue; }
        if (k.kind === 'h') { end(); add('div', `md-h md-h${Math.min(k.level, 3)}`).append(...inlineNodes(k.text)); continue; }
        if (k.kind === 'li' || k.kind === 'ol') {
            para = null; table = null;
            const tag = k.kind === 'li' ? 'ul' : 'ol';
            if (!list || listTag !== tag) {
                list = add(tag, 'md-list'); listTag = tag;
                if (tag === 'ol' && parseInt(k.mark, 10) > 1) list.start = parseInt(k.mark, 10);   // 12-10 점검 고-14: 5번부터면 5부터
            }
            const li = document.createElement('li');
            if (k.depth) li.style.marginLeft = `${k.depth}em`;
            if (k.kind === 'ol') li.dataset.mark = k.mark;
            li.append(...inlineNodes(k.text));
            list.append(li);
            continue;
        }
        if (k.kind === 'quote') { end(); add('div', 'md-quote').append(...inlineNodes(k.text)); continue; }
        list = null; table = null;
        if (para) para.append(document.createElement('br'));
        else para = add('p');
        para.append(...inlineNodes(k.text));
    }
    return root;
}

export const plainOf = body => body?.dataset.plain ?? body?.textContent ?? '';

// 말풍선 글 칸에 답 넣기: 마크다운이면 글처럼, 아니면 예전처럼 글만
export function setAnswer(body, text) {
    body.textContent = '';
    body.dataset.plain = mdPlain(text);   // 끌어 놓기·기억하기는 기호 없는 글로 (aidock-memo·aidock-relay)
    if (looksMd(text)) { body.classList.add('dock-md'); body.append(renderMd(text)); }
    else { body.classList.remove('dock-md'); body.textContent = String(text ?? ''); }
}

// 복사: 평문 + (붙여 넣는 곳이 서식을 받으면) 굵게·목록 서식
export async function copyAnswer(text) {
    const plain = mdPlain(text);
    try {
        if (window.ClipboardItem && looksMd(text)) {
            const html = renderMd(text).outerHTML;
            await navigator.clipboard.write([new ClipboardItem({
                'text/plain': new Blob([plain], { type: 'text/plain' }),
                'text/html': new Blob([html], { type: 'text/html' }),
            })]);
            return true;
        }
    } catch { /* 서식 복사가 안 되면 평문만 */ }
    await navigator.clipboard.writeText(plain);
    return true;
}
