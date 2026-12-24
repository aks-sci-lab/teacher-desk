// 긴 한글 문서를 AI 에게 나눠 보내기 (고5, 선생님 2026-12-22 '문서 만들기 창 하나로' 첫 단계).
// 예전에는 칸 지도를 16,000자에서 말없이 잘라, 17쪽 양식은 뒤쪽이 통째로 빠져도 아무 말이 없었음.
// 여기서 제목이 바뀌는 자리·표 단위로 나누고(큰 표는 줄 묶음으로, 머리글 줄을 다시 붙여서) 화면이 차례로 부른 뒤
// 답을 모두 모아 한 번에 넣음(aidock-docput.js, 되돌리기 한 번). DOM 없음 — tests/hwp_docparts.test.mjs.
import { mapLines } from './tableplan.js';

export const LIMITS = { cli: { chars: 12000, blanks: 45 }, local: { chars: 5000, blanks: 20 } };   // local = 이 PC 의 LM Studio
export const CELL_MAX = 600;      // 칸 글은 여기까지 보냄. 더 긴 칸은 뒤를 못 봤으니 카드에서 꺼 둠(tooLong)
const HEADING = /^(?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+[.\s]|제?\s*\d{1,2}\s*[장절]\b|\d{1,2}\s*[.)]\s*\S|[가-하]\s*[.)]\s*\S|[□■◆▣◎]\s*\S|\[?(?:붙임|별첨|서식)\s*\d*)/;

const oneLine = t => String(t || '').replace(/\s+/g, ' ').trim();
export function isHeading(text) {
    const s = oneLine(text);
    return s.length > 1 && s.length <= 50 && HEADING.test(s);
}
export const tooLong = e => oneLine(String(e?.text || '').replace(/\n/g, ' ⏎ ')).length > CELL_MAX;

// → [{ title, cells: 지도 글, ids: [이 부분에서 고를 #번호], tables: [표 이름] }] (짧으면 하나)
export function splitParts(map, { chars, blanks } = LIMITS.cli) {
    const units = [];   // 나누면 안 되는 묶음: 본문 한 줄 또는 표 하나(크면 줄 묶음)
    const lines = mapLines(map, CELL_MAX);
    for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (!l.table) { units.push(unit([l], isHeading(l.raw) ? oneLine(l.raw) : '')); continue; }
        const body = [];
        while (lines[i + 1]?.table === l.table && !lines[i + 1].head) body.push(lines[++i]);
        units.push(...tableUnits(l, body, chars, blanks));
    }
    const parts = [];
    let cur = [], size = 0, gaps = 0;
    const total = list => list.reduce((n, u) => n + u.size, 0);
    const take = list => { cur = list; size = total(list); gaps = list.reduce((n, u) => n + u.blanks, 0); };
    for (const u of units) {
        if (cur.length && (size + u.size > chars || gaps + u.blanks > blanks)) {
            // 마지막 제목에서 끊음 (그 앞이 너무 짧아지지 않을 때만) — 제목과 그 아래 표가 다른 부분으로 갈리지 않게
            let cut = cur.length;
            for (let k = cur.length - 1; k > 0; k--) if (cur[k].title) { if (total(cur.slice(0, k)) >= size * 0.4 || k === cur.length - 1) cut = k; break; }
            parts.push(cur.slice(0, cut));
            take(cur.slice(cut));
            if (cur.length && (size + u.size > chars || gaps + u.blanks > blanks)) { parts.push(cur); take([]); }
        }
        cur.push(u); size += u.size; gaps += u.blanks;
    }
    if (cur.length) parts.push(cur);
    let last = '', n = 1;
    return parts.map(p => {
        const own = p.find(u => u.title)?.title || '';
        const title = own || last;
        n = title && title === last ? n + 1 : 1;   // 같은 제목이 이어지면 '…' 이어서 2 (12-24 D1: 여러 부분이 같은 이름으로 보임)
        last = p.filter(u => u.title).pop()?.title || last;
        return { title: title.slice(0, 60), label: title.slice(0, 60) + (n > 1 ? ` 이어서 ${n}` : ''), cells: p.map(u => u.text).join('\n'), ids: p.flatMap(u => u.ids), tables: [...new Set(p.map(u => u.table).filter(Boolean))] };
    });
}

function unit(lines, title = '', table = '', skip = 0) {   // skip: 다시 붙인 머리글 줄 수 (그 칸은 앞부분 몫)
    const text = lines.map(l => l.text).join('\n');
    return { text, title, table, size: text.length + 1, ids: lines.slice(skip).flatMap(l => l.ids), blanks: lines.slice(skip).reduce((n, l) => n + l.blanks, 0) };
}

function tableUnits(head, rows, chars, blanks) {
    const whole = unit([head, ...rows], '', head.table);
    if ((whole.size <= chars && whole.blanks <= blanks) || rows.length < 3) return [whole];
    const again = { ...head, text: `${head.text} (이어서)` };
    const out = [];
    let cur = [], size = 0, gaps = 0;
    const flush = () => { if (cur.length) out.push(out.length ? unit([again, rows[0], ...cur], '', head.table, 2) : unit([head, ...cur], '', head.table)); cur = []; size = 0; gaps = 0; };
    const extra = head.text.length + rows[0].text.length + 8;
    for (const r of rows) {
        if (cur.length > 1 && (size + r.text.length + extra > chars || gaps + r.blanks > blanks)) flush();
        cur.push(r); size += r.text.length + 1; gaps += r.blanks;
    }
    flush();
    return out;
}

// 문서 전체 글 (어느 부분을 부르든 AI 가 앞뒤를 다 보게). 표 칸은 탭 대신 ' | '
export function wholeText(map, limit = 20000) {
    const out = [];
    let row = '';
    for (const e of map.entries) {
        const t = oneLine(e.text), key = e.table ? `${e.table}|${e.row}` : '';
        if (!t) continue;
        if (key && key === row) out[out.length - 1] += ` | ${t}`; else out.push(t);
        row = key;
    }
    return out.join('\n').slice(0, limit);
}

// 이 PC 의 작은 AI 에게는 전체 글 대신 짧은 개요: 앞머리 글 조금 + 큰 흐름(제목들)
export function outline(map) {
    const paras = map.entries.filter(e => !e.table && oneLine(e.text));
    const head = paras.slice(0, 8).map(e => oneLine(e.text).slice(0, 200)).join('\n');
    const titles = paras.filter(e => isHeading(e.text)).map(e => oneLine(e.text)).slice(0, 60).join('\n');
    return `${head}${titles ? `\n[이 문서의 제목들]\n${titles}` : ''}`.slice(0, 3000);
}

// 앞부분에서 정한 것 요약 (날짜·이름·숫자가 뒤와 어긋나지 않게)
export function settled(map, items) {
    const out = [];
    let n = 0;
    for (const it of items) {
        const t = oneLine(it.text);
        if (!t || t === '(확인 필요)') continue;
        const line = `- ${placeOf(map, map.entries[it.id - 1])}: ${t.slice(0, 120)}`;
        if ((n += line.length + 1) > 2800) break;
        out.push(line);
    }
    return out.join('\n');
}

// 카드에 보일 '어디': 표면 줄·열 머리글, 본문이면 바로 위 제목 ('T1 3줄 2칸'·'칸 7' 대신)
export function placeOf(map, e) {
    if (!e) return '';
    const names = e.table ? [e.head, e.top].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i) : [];
    if (names.length) return names.join(' · ');
    const near = above(map, e);
    if (!near) return e.table && e.row + e.col ? `첫머리 표 ${e.row + 1}줄 ${e.col + 1}칸` : '문서 첫머리';
    return e.table ? `${near} 아래 표 ${e.row + 1}줄 ${e.col + 1}칸` : `${near} 아래`;
}

// 바로 위 제목 (없으면 바로 위 본문 줄)
function above(map, e) {
    let line = '';
    for (let i = map.entries.indexOf(e) - 1; i >= 0; i--) {
        const o = map.entries[i], t = o.table ? '' : oneLine(o.text);
        if (!t) continue;
        line ||= t;
        if (isHeading(t)) { line = t; break; }
    }
    return line.length > 30 ? `${line.slice(0, 29)}…` : line;
}

// 'T4' 대신 '「□ 공개 현황」 표'
export function tableTitle(map, name) {
    const first = map.entries.find(e => e.table === name);
    const near = first && above(map, first);
    return near ? `「${near}」 표` : `표 ${name}`;
}

// 부분마다 온 답 → 계획 하나. 표 고치기는 뒤 부분 것부터 해야 앞에서 줄을 늘려도 뒤 줄 번호가 안 밀림
export function joinPlans(results) {
    const seen = new Set();
    const items = results.flatMap(r => r?.items || []).filter(it => !seen.has(it.id) && seen.add(it.id));
    return { items, ops: [...results].reverse().flatMap(r => r?.ops || []),
        note: results.map(r => r?.note).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(' / '), cut: results.some(r => r?.cut) };
}

// 채우는 몇 분 사이에 선생님이 문서를 고쳤을 때: 앞 지도의 #번호 → 지금 지도의 #번호. 글이 그대로인 칸만(고치신 칸은 빠짐).
// 앞뒤로 같은 곳까지 맞추고 그 사이는 자리(표·줄·칸)가 같으면 맞춤 → 줄 하나를 더 쓰셔도 나머지는 살아남음.
export function follow(old, now) {
    const same = (a, b) => a.kind === b.kind && a.row === b.row && a.col === b.col && a.idx === b.idx;
    const a = old.entries, b = now.entries;
    const equal = (x, y) => same(x, y) && x.text === y.text;
    let i = 0;
    while (i < a.length && i < b.length && equal(a[i], b[i])) i++;
    let k = 0;
    while (k < a.length - i && k < b.length - i && equal(a[a.length - 1 - k], b[b.length - 1 - k])) k++;
    const ids = new Map();
    const link = (x, y) => { if (equal(x, y)) ids.set(x.id, y.id); };
    for (let n = 0; n < i; n++) link(a[n], b[n]);
    for (let n = 1; n <= k; n++) link(a[a.length - n], b[b.length - n]);
    if (a.length === b.length) for (let n = i; n < a.length - k; n++) link(a[n], b[n]);
    // 표 고치기는 줄·칸 수가 그대로인 표에만
    const tables = new Map();
    for (const e of a) {
        const y = ids.get(e.id);
        if (!e.table || tables.has(e.table) || !y) continue;
        const name = b[y - 1].table, p = old.tables.find(t => t.name === e.table), q = now.tables.find(t => t.name === name);
        if (p && q && p.rows === q.rows && p.cols === q.cols) tables.set(e.table, name);
    }
    return { ids, tables };
}

// 다 쓴 문서에 남으면 안 되는 표시(○○·○명·(예시)·20  .  .)가 있는데 AI 가 고르지 않은 자리 — 말없이 빠지지 않게 카드에 알림
const MARK = /[○◯〇△]{2,}|(?<=\S\s?)[○◯](?=[가-힣.)])|^[○◯](?=학년|반|명|회|월|일)|(?<![A-Za-z])[OX]{2,}(?![A-Za-z])|[([（［]\s*(?:작성\s*)?예시?\s*[)\]）］]|20\s*\d{0,2}\s*\.\s{2,}\.|_{3,}/;
export function leftovers(map, items) {
    const got = new Set(items.map(x => x.id));
    return map.entries.filter(e => !got.has(e.id) && MARK.test(String(e.text || '')));
}
