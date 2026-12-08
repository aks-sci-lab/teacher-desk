// 받은 자료를 읽기 좋게 (선생님 12-08 "AI 요약도 그냥 텍스트만 나열", "첨부파일 미리 읽는 경우에도 서식을 만들어서 잘 읽히도록").
// - readableText(text): 뽑은 글자를 줄 모양대로 — 번호 제목(1. / 가. / □), 글머리(- ○ ·), 이름표 줄(참석자·안건),
//   한 글자씩 세로로 쪼개진 줄(회/의/내/용 → 회의내용), 탭으로 나뉜 줄은 표.
// - readableBlocks(blocks): 서버가 원본(.hwp·.hwpx·.odt)에서 읽은 문단·표(desk/docshape.py)를 그대로 표로.
// - aiSummary(text): AI 요약('칸 이름: 내용' 줄) → 핵심 한 줄(크게) → 할 일·마감 칸(이름표 + 내용) → 세부 글머리.
// 모두 innerHTML 없이 요소를 하나씩 만들고, 날짜는 markDates 로 강조. 글자 크기는 본문 그대로(작게 줄이지 않음).
import { el, markDates } from './ui.js';
import { renderMd, looksMd } from './aidock-md.js';
import { api } from './api.js';
import { joinVertical, lineKind, parseSummary } from './readable-parse.js';

// 글자 → 읽기 좋은 요소들 (compact: 표 칸 안처럼 좁은 곳)
export function readableText(text, { compact = false } = {}) {
    const box = el(compact ? 'div.rd.rd-compact' : 'div.rd');
    const lines = joinVertical(String(text || '').replace(/\r/g, '').split('\n'));
    let list = null, table = null;
    for (let i = 0; i < lines.length; i++) {
        let next = null;
        for (let j = i + 1; j < lines.length; j++) if (lines[j].trim()) { next = lines[j]; break; }
        const k = lineKind(lines[i], next);
        if (k.k !== 'li') list = null;
        if (k.k !== 'row') table = null;
        if (k.k === 'blank') continue;
        if (k.k === 'row') {
            if (!table) box.append(table = el('table.rd-tbl'));
            table.append(el('tr', k.cells.map(c => el('td', markDates(c)))));
            continue;
        }
        if (k.k === 'li') {
            if (!list) box.append(list = el('ul.rd-list'));
            list.append(el('li', { dataset: { mark: k.mark } }, markDates(k.t)));
            continue;
        }
        const tag = { h1: 'div.rd-h1', h2: 'div.rd-h2', label: 'div.rd-label', p: 'p.rd-p' }[k.k];
        box.append(el(tag, markDates(k.t)));
    }
    // 탭 줄이 한 줄뿐이면 표 대신 글로 (표 머리만 있는 경우가 많음)
    box.querySelectorAll('table.rd-tbl').forEach(t => {
        if (t.rows.length < 2) t.replaceWith(el('p.rd-p', [...t.rows[0].cells].map(c => c.textContent).join('  ')));
    });
    return box;
}

// 서버 blocks → 요소 (표는 합친 칸까지)
export function readableBlocks(blocks) {
    const box = el('div.rd');
    let para = [];
    const flush = () => {
        if (!para.length) return;
        box.append(...readableText(para.join('\n')).childNodes);
        para = [];
    };
    for (const b of blocks || []) {
        if (b.t === 'p') { para.push(b.x); continue; }
        flush();
        box.append(blockTable(b.rows));
    }
    flush();
    return box;
}

function blockTable(rows) {
    // 두 칸짜리 표에 왼쪽 칸이 짧은 이름(참석자·안건·회의내용)이면 이름표 칸으로 (흐린 바탕·굵게)
    const two = rows.every(r => r.length <= 2) && rows.filter(r => r.length === 2).length >= Math.max(1, rows.length / 2);
    const kv = two && rows.every(r => r.length < 2 || r[0].x.replace(/\s/g, '').length <= 10);
    return el(kv ? 'table.rd-tbl.rd-kv' : 'table.rd-tbl',
        rows.map(r => el('tr', r.map((c, i) => {
            const short = !c.x.includes('\n');
            const cell = el(kv && i === 0 && r.length === 2 ? 'th' : 'td',
                { colSpan: c.c > 1 ? c.c : undefined, rowSpan: c.r > 1 ? c.r : undefined },
                short ? markDates(c.x) : readableText(c.x, { compact: true }));
            return cell;
        }))));
}

export function aiSummary(text) {
    const s = parseSummary(text);
    // 칸 모양이 아니면(자유 글) 마크다운으로
    if (!s.head && s.rows.length < 2) {
        return looksMd(text) ? renderMd(text) : readableText(text);
    }
    return el('div.ais',
        (s.head || s.urgent || s.reply) && el('div.ais-head',
            s.urgent && el('span.ais-pill.urgent', '긴급'),
            s.reply && el('span.ais-pill.reply', '↩ 답장 필요'),
            el('span.ais-headtxt', markDates(s.head))),
        s.rows.length > 0 && el('dl.ais-rows', s.rows.map(r => [
            el('dt', r.k), el(r.due ? 'dd.due' : 'dd', markDates(r.v))]).flat()),
        s.details.length > 0 && el('ul.ais-details', s.details.map(d => el('li', markDates(d)))),
        s.rest.length > 0 && el('div.ais-rest', s.rest.map(r => el('p', markDates(r)))),
        s.tail && el('p.ais-tail', s.tail));
}

// ---- 받은 자료 본문 칸: 원본이 한글·ODT 면 서버에서 표 모양을 받아 바꿔 끼움, 아니면 글자를 다듬어서.
// 길면 접어 두고 [전체 보기] (한 화면에 다른 칸도 보이게)
export function itemReader(it, text) {
    const body = el('div.rd-body');
    const fold = el('div.rd-fold', body);
    const more = el('button.btn.small.link.rd-more', { hidden: true, onclick: () => {
        const open = fold.classList.toggle('open');
        more.textContent = open ? '접기' : '… 전체 보기';
    } }, '… 전체 보기');
    const show = node => {
        body.replaceChildren(node);
        requestAnimationFrame(() => { more.hidden = fold.classList.contains('open') || fold.scrollHeight <= fold.clientHeight + 4; });
    };
    show(readableText(text));
    const ext = (it.file && it.file.ext) || '';
    if (['.hwp', '.hwpx', '.odt'].includes(ext)) {
        api.get(`/api/items/${it.id}/shape`).then(r => {
            if (r && Array.isArray(r.blocks) && r.blocks.length && fold.isConnected) show(readableBlocks(r.blocks));
        }).catch(() => {});
    }
    return el('div.item-body.rd-wrap', fold, more);
}
