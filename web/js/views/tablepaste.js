// 붙여 넣은 HTML 속 표를 탭으로 나뉜 글로 (수업 진도표 lesson-paste.js). 표 밖의 글은 차례대로 줄로 남긴다.
import { htmlTableToRows } from './xlsxref.js';

const SKIP = /^(STYLE|SCRIPT|HEAD|TITLE|TEMPLATE)$/;
const BLOCK = /^(P|DIV|LI|UL|OL|H[1-6]|TABLE|TBODY|THEAD|TFOOT|TR|TD|TH|SECTION|ARTICLE|BLOCKQUOTE|PRE)$/;

const linesOf = t => t.split('\n').map(x => x.replace(/[ \t]+/g, ' ').trim()).filter(Boolean);

// 한 칸 안에서 줄만 바뀐 글 → 한 줄 (desk/lessoncells.py join 과 같게)
export const joinLines = lines => lines.reduce((a, b) => (a ? a + (/[,·(/]$/.test(a) || b.startsWith('(') ? ' ' : ' / ') + b : b), '');

const cellText = td => joinLines(linesOf(walk(td, () => null)));

// 줄·칸이 둘 이상인 표만 표로 봄(글을 두르기만 한 한 칸짜리 상자는 그냥 글)
function realTable(table) {
    const rows = htmlTableToRows(null, table, cellText).filter(r => r.some(Boolean));
    return rows.length > 1 && rows.some(r => r.filter(Boolean).length > 1) ? rows : null;
}

function walk(node, onTable) {
    if (node.nodeType === 3) return node.data.replace(/[\s\u00a0]+/g, ' ');
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toUpperCase();
    if (SKIP.test(tag)) return '';
    if (tag === 'BR') return '\n';
    const table = tag === 'TABLE' && onTable(node);
    if (table) return `\n${table}\n`;
    const text = [...node.childNodes].map(n => walk(n, onTable)).join('');
    return BLOCK.test(tag) ? `\n${text}\n` : text;
}

// 표가 없으면 '' (브라우저가 원래대로 붙이게)
export function htmlToTabbed(doc) {
    const tables = [];
    const text = walk(doc.body, t => {
        const rows = realTable(t);
        return rows && `\u0000${tables.push(rows.map(r => r.join('\t')).join('\n')) - 1}`;
    });
    return tables.length ? linesOf(text).map(x => (x[0] === '\u0000' ? tables[x.slice(1)] : x)).join('\n') : '';
}
