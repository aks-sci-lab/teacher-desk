// 쪽지를 원문처럼 (선생님 2026-12-09 "원문처럼 보이게", "링크도 깨졌어"): 표는 표로, 굵게·밑줄·색·링크 그대로.
// - 서버가 쿨메신저 원문 HTML 을 허용 목록으로 걸러 둔 것(`items.body_html`, desk/memohtml.py)을 여기서 한 번 더 같은
//   허용 목록으로 옮겨 그림 (innerHTML 로 바로 넣지 않음, 스크립트·그림·폼·동작 속성은 못 들어옴).
// - 링크는 바깥 브라우저 새 창으로, 마우스를 올리면 주소, 글자 옆에 작은 주소(사이트 이름).
// - 날짜 점선 밑줄(일정 넣기)은 글 보기와 같은 것(msgdates.markDatesIn).
// - 답장 속 겹겹 인용('…님이 보낸글 >>' 아래)은 글 보기처럼 잘라 냄(접어 둔 '앞서 주고받은 글'은 글로).
import { el } from '../ui.js';
import { icon } from '../icons.js';
import { markDatesIn, linkify } from './msgdates.js';

const TAGS = new Set(['p', 'div', 'span', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'ins', 'font', 'small', 'big',
    'sub', 'sup', 'mark', 'center', 'pre', 'blockquote', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col', 'ul', 'ol', 'li', 'a', 'nobr']);
const DROP = new Set(['script', 'style', 'head', 'title', 'iframe', 'object', 'embed', 'noscript', 'template', 'svg', 'math',
    'select', 'textarea', 'button', 'img', 'input', 'link', 'meta', 'base', 'form']);
const COMMON = ['style', 'align', 'valign'];
const MORE = {
    a: ['href'], font: ['color', 'size'], table: ['border', 'cellpadding', 'cellspacing', 'width', 'bgcolor'],
    td: ['colspan', 'rowspan', 'width', 'height', 'bgcolor'], th: ['colspan', 'rowspan', 'width', 'height', 'bgcolor'],
    tr: ['bgcolor'], col: ['width'], colgroup: ['width'],
};
const BAD_STYLE = /url\s*\(|expression|javascript|behavior|@import|position\s*:|<|>/i;
export const safeHref = v => (/^(https?:\/\/|mailto:)/i.test(String(v || '').trim()) ? String(v).trim() : null);

function copy(src, dst) {
    for (const n of src.childNodes) {
        if (n.nodeType === Node.TEXT_NODE) { dst.append(document.createTextNode(n.data)); continue; }
        if (n.nodeType !== Node.ELEMENT_NODE) continue;
        const tag = n.tagName.toLowerCase();
        if (DROP.has(tag)) continue;
        if (!TAGS.has(tag)) { copy(n, dst); continue; }   // 모르는 태그는 벗기고 안의 글만
        const e = document.createElement(tag);
        for (const name of [...COMMON, ...(MORE[tag] || [])]) {
            const v = n.getAttribute(name);
            if (v == null || (name === 'style' && BAD_STYLE.test(v))) continue;
            if (name === 'href') {
                const href = safeHref(v);
                if (!href) continue;
                e.setAttribute('href', href);
                continue;
            }
            e.setAttribute(name, v);
        }
        copy(n, e);
        if (tag === 'a' && e.hasAttribute('href')) linkify(e);
        dst.append(tag === 'table' ? el('div.md-tbl', e) : e);   // 넓은 표는 그 칸 안에서만 옆으로 밀기
    }
}

// 답장 속 '…님이 보낸글 >>' 줄부터 끝까지 잘라 냄 (그 줄 앞 같은 줄의 이름 글자까지)
function trimQuotes(root) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
        const n = w.currentNode;
        const m = n.data.match(/님이\s*보낸\s*글\s*>>/);
        if (!m) continue;
        const range = document.createRange();
        const lineStart = n.data.lastIndexOf('\n', m.index) + 1;
        range.setStart(n, lineStart);
        let prev = lineStart === 0 ? n.previousSibling : null;   // <b>홍길동</b>님이 보낸글 >> 처럼 이름이 앞 칸에
        while (prev && !(prev.nodeType === Node.ELEMENT_NODE && /^(br|p|div|table|tr|li|hr)$/i.test(prev.tagName))) {
            range.setStartBefore(prev);
            prev = prev.previousSibling;
        }
        range.setEndAfter(root.lastChild);
        range.deleteContents();
        return true;
    }
    return false;
}

// 걸러 둔 원문 → DOM 조각 (시험·다른 칸에서도 씀)
export function htmlNodes(html) {
    const doc = new DOMParser().parseFromString(`<!doctype html><body>${html || ''}</body>`, 'text/html');
    const frag = document.createDocumentFragment();
    copy(doc.body, frag);
    return frag;
}

// 쪽지 본문 칸: 원문 모양이 있으면 그것, 없으면 null (부르는 쪽이 글 보기로)
// quoted: 글 보기에서 겹친 인용이 있었는지 (있으면 원문에서도 잘라 냄, 못 자르면 null → 글 보기)
export function htmlBody(it, { quoted = false } = {}) {
    if (!it?.body_html) return null;
    const box = el('div.md-body.md-html');
    box.append(htmlNodes(it.body_html));
    if (quoted && !trimQuotes(box)) return null;
    if (!box.textContent.trim()) return null;
    markDatesIn(it, box);
    for (const t of box.querySelectorAll('table')) pumuiButton(t);
    return box;
}

// 물품 표(머리에 품명·도서명 + 수량·단가)가 든 쪽지: 표 위에 [🧾 품의로] — 누르면 품의 창 붙여 넣기 미리 보기로
// (12-10 가상 부장 점검 '사'·어-17: 쪽지의 도서 목록을 품의 창으로 옮길 길이 없었음). 담기는 미리 보기에서 선생님이.
const NAME_HEAD = /품\s*명|품\s*목|물품|상품명|도서명|책\s*이름/;
const NUM_HEAD = /수\s*량|단\s*가|가\s*격|금\s*액/;
export function tableTsv(table) {
    return [...table.rows].map(r => [...r.cells].map(c => c.textContent.replace(/\s+/g, ' ').trim()).join('\t')).join('\n');
}
export function isItemTable(table) {
    const head = [...table.rows].slice(0, 2).map(r => [...r.cells].map(c => c.textContent.trim()).join(' ')).join(' ');
    return NAME_HEAD.test(head) && NUM_HEAD.test(head) && table.rows.length >= 2;
}
function pumuiButton(table) {
    if (!isItemTable(table)) return;
    const wrap = table.closest('.md-tbl') || table;
    const btn = el('button.btn.small.md-pumui', { type: 'button', title: '이 표의 물건을 에듀파인 화면 품의에 담기(미리 보고 담아요)',
        onclick: () => import('./pumui.js').then(m => m.openPumuiPaste(tableTsv(table))) }, icon('edufine'), '품의로');
    wrap.before(btn);
}
