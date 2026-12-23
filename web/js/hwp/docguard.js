// AI 가 양식을 채운 계획을 넣기 전에 살피기 (2026-12-24 학교 PC 점검 4·5·7번). DOM 없음 — tests/hwp_docguard.test.mjs.
// - lostLines·restore: 칸을 바꾸면서 없어지는 '지우면 안 되는 줄'(기본점수·미제출·성취기준 …)을 찾고 되살림
// - risky: 예시·작성 요령 표시가 없는 글을 통째로 지우려는 것 → 카드에서 꺼 둠
// - doubtful: 예시라고 바꾼 표에서 AI 가 안 고른 글 칸 → 다른 과목 예시가 말없이 남지 않게
// - nameOf·groupsOf·plainNote: 카드에 '#51'·예시 글 대신 머리글과 줄·칸, 제목별 묶음
import { isHeading, tableTitle } from './docparts.js';

const squash = t => String(t || '').replace(/\s+/g, '');
const flat = t => String(t || '').replace(/\s+/g, ' ').trim();
const KEEP = ['기본점수', '미제출', '미응시', '미참여', '결시', '장기결석', '학적변동', '성취기준', '배점', '유의사항', '동점자', '이의신청'];
const CODE = /\[\s*\d{1,2}[가-힣]{1,8}\d{0,2}(?:-\d{2}){1,2}\s*\]/g;
const SIGN = /예시|작성|요령|보기|※|삭제|안내|기재|입력|적는다|적어|[○◯〇]{2}|[*＊]|^\s*[<(（［[]/;

export const mustKeep = text => { const s = squash(text); return KEEP.filter(k => s.includes(k)); };

// 옛 칸 글 → 새 글에서 없어진 중요한 줄 { lines: [{ i, text }], codes: [옛 성취기준 수, 새 수] | null }
export function lostLines(old, now) {
    const next = squash(now);
    const lines = String(old || '').split('\n').map((text, i) => ({ i, text })).filter(l => { const k = mustKeep(l.text); return k.length && k.some(w => !next.includes(w)); });
    const a = (String(old || '').match(CODE) || []).length, b = (String(now || '').match(CODE) || []).length;
    return { lines, codes: a > b && a > 1 && String(now || '').trim() ? [a, b] : null };
}

// 없어진 줄을 원래 자리쯤에: 앞쪽 줄은 앞에서, 뒤쪽 줄은 뒤에서 센 자리
export function restore(old, now, lines) {
    const n = String(old || '').split('\n').length;
    if (n === 1 && lines.length) return lines[0].text;   // 한 줄짜리 이름 칸은 원래 글로
    const out = String(now || '').trim() ? String(now).split('\n') : [];
    for (const l of lines) {
        const at = l.i < n / 2 ? l.i : out.length - (n - 1 - l.i) + lines.filter(x => x.i > l.i).length;
        out.splice(Math.max(0, Math.min(out.length, at)), 0, l.text);
    }
    return out.join('\n');
}

export const risky = (kind, text, old) => kind === 'remove' && !String(text || '').trim() && !!flat(old) && (!SIGN.test(old) || mustKeep(old).length > 0);

// 표 줄·칸을 지우는 고치기에 글이 들어 있으면 그 글 (빈 줄만 지우면 '')
export function deletedText(map, op) {
    const row = op.op === 'delete_rows';
    if (!row && op.op !== 'delete_cols') return '';
    const a = Number(op.from ?? (row ? op.row : op.col)), b = Number(op.to ?? a);
    const [lo, hi] = [Math.min(a, b) - 1, Math.max(a, b) - 1];
    return map.entries.filter(e => e.table === op.table && (row ? e.row >= lo && e.row <= hi : e.col >= lo && e.col <= hi)).map(e => flat(e.text)).filter(Boolean).join(' / ');
}

// 같은 열(또는 같은 줄)에서 두 칸 넘게 예시라고 바꿨는데 AI 가 안 고른 글 칸. 기본점수·미제출 같은 줄과 숫자 칸은 뺌
// put: 실제로 넣은 것(체크를 끈 칸은 안 바뀌었으니 다시 봄)
export function doubtful(map, rows, put = rows) {
    const got = new Set(put.map(x => x.id)), n = new Map(), up = k => n.set(k, (n.get(k) || 0) + 1);
    for (const { kind, cell: c } of rows) if (kind === 'sample' && c?.table) { up(`${c.table}|c${c.col}`); up(`${c.table}|r${c.row}`); }
    const keep = new Set(map.entries.filter(e => e.table && mustKeep(e.text).length).map(e => `${e.table}|${e.row}`));
    return map.entries.filter(e => e.table && e.row > 0 && !got.has(e.id) && !keep.has(`${e.table}|${e.row}`) && /[가-힣A-Za-z]{2}/.test(e.text)
        && (n.get(`${e.table}|c${e.col}`) >= 2 || n.get(`${e.table}|r${e.row}`) >= 2));
}

// 카드에 보일 자리 이름. 예시 글(이번에 바꿀 칸)·긴 글·숫자는 머리글로 안 봄
export function nameOf(map, e, picked = new Set()) {
    if (!e) return '';
    if (!e.table) { const t = flat(e.text); return t ? `본문 「${t.length > 18 ? `${t.slice(0, 18)}…` : t}」` : '본문'; }
    const ok = o => { const t = flat(o.text); return t && t.length <= 16 && !picked.has(o.id) && !/^[\d.,%()\s~\-/]+$/.test(t); };
    const same = map.entries.filter(o => o.table === e.table && o !== e);
    // '성명 | 값 | 소속 | 값' 양식(첫 줄에 빈칸·바꿀 값이 있음)은 바로 왼쪽 이름으로 (12-24 C6: 전화번호 칸이 '성명'으로 나왔음)
    const row1 = map.entries.filter(o => o.table === e.table && o.row === 0);
    if (row1.length > 2 && row1.some(o => !flat(o.text) || picked.has(o.id))) {
        const near = same.filter(o => o.row === e.row && o.col < e.col).sort((a, b) => b.col - a.col)[0];
        if (near && near.col > 0 && ok(near)) return flat(near.text);
    }
    const head = same.filter(o => o.col < e.col && o.row <= e.row && e.row < o.row + (o.rowSpan || 1) && ok(o)).sort((a, b) => a.col - b.col)[0];
    const top = same.filter(o => o.row < e.row && o.col <= e.col && e.col < o.col + (o.colSpan || 1) && ok(o)).sort((a, b) => a.row - b.row)[0];
    if (head && top && flat(head.text) !== flat(top.text)) return `${flat(head.text)} · ${flat(top.text)}`;
    if (head) return `${flat(head.text)}${top ? '' : ` · ${e.col + 1}칸`}`;
    if (top) return `${flat(top.text)} · ${e.row + 1}줄`;
    return `${e.row + 1}줄 ${e.col + 1}칸`;
}

// rows([{ cell }]) → [{ title, rows }] 문서 차례대로, 제목(본문 줄 또는 한 칸짜리 표) 아래로 묶음. 제목이 하나뿐이면 표마다
export function groupsOf(map, rows) {
    const oneCell = new Set(map.tables.filter(t => t.rows * t.cols === 1).map(t => t.name));
    let now = '문서 첫머리';
    const under = new Map();
    for (const e of map.entries) {
        if ((!e.table || oneCell.has(e.table)) && isHeading(e.text)) now = flat(e.text);
        under.set(e.id, now);
    }
    const pack = key => { const by = new Map(); for (const x of rows) { const k = key(x); if (!by.has(k)) by.set(k, []); by.get(k).push(x); } return [...by].map(([title, list]) => ({ title, rows: list })); };
    const out = pack(x => under.get(x.cell.id));
    return out.length > 1 ? out : pack(x => (x.cell.table ? tableTitle(map, x.cell.table) : '본문'));
}

// 이름 칸을 바꿨는데 문서 다른 곳에 옛 이름이 그대로 남은 곳 (12-24 C2: 영역 이름이 앞 표만 바뀜) → [{ old, now, left: [칸…] }]
export function oldNames(map, rows) {
    const got = new Set(rows.map(x => x.id)), out = [];
    for (const { cell, text } of rows) {
        const old = flat(cell.text), now = flat(text);
        if (!cell.table || old.length < 4 || old.length > 24 || !/[가-힣]{2}/.test(old) || now === old || now.length < 2 || now.length > 40 || /확인 필요/.test(now) || out.some(x => x.old === old)) continue;
        const left = map.entries.filter(e => !got.has(e.id) && flat(e.text).includes(old) && !flat(e.text).includes(now));
        if (left.length) out.push({ old, now, left });
    }
    return out;
}

// AI 가 확인할 점에 적은 '#51' → 「평가 방법 · 배점」, 'T3' → 그 표 제목, items·ops 같은 안쪽 말은 우리말로
export const plainNote = (map, note, picked) => String(note || '')
    .replace(/\bT(\d{1,3})\b(?:\s*표)?/g, (all, n) => (map.tables.some(t => t.name === `T${n}`) ? tableTitle(map, `T${n}`) : all))
    .replace(/\bitems\b/gi, '넣을 글').replace(/\bops\b/gi, '표 고치기').replace(/\bJSON\b/g, '답')
    .replace(/#(\d{1,5})(?:번)?/g, (all, id) => { const e = map.entries[id - 1]; return e ? `「${nameOf(map, e, picked).replace(/[「」]/g, '')}」` : all; });
