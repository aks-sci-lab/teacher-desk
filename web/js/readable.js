// 받은 자료를 읽기 좋게 (선생님 12-08 "AI 요약도 그냥 텍스트만 나열", "첨부파일 미리 읽는 경우에도 서식을 만들어서 잘 읽히도록").
// - readableText(text): 뽑은 글자를 줄 모양대로 — 번호 제목(1. / 가. / □), 글머리(- ○ ·), 이름표 줄(참석자·안건),
//   한 글자씩 세로로 쪼개진 줄(회/의/내/용 → 회의내용), 탭으로 나뉜 줄은 표.
// - itemReader: 원본 파일이 있으면 글 대신 파일 칩(누르면 원본 모양), 없으면 글을 다듬어서.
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

// ---- 받은 자료 본문 칸 (선생님 12-08 "첨부파일 누르면 미리보기가 되는데 읽을 필요가 있을까"):
// 원본 파일이 있는 자료(공문 본문·첨부)는 뽑은 글을 펼치지 않고 파일 칩 하나 → 누르면 원본 모양으로 엶.
// 뽑은 글은 찾기·AI 참고용으로 뒤에서만 씀(오른쪽 [추출한 글자]로는 볼 수 있음). 파일 없는 글(붙여 넣은 글)만 글로 보여 줌.
const HWP = ['.hwp', '.hwpx'];
// 원본 모양으로 열 수 있는 파일만 칩으로 (ODT·글 파일은 원본 보기가 없어 지금처럼 글로)
const XLSX = '.xlsx';
export const opensInApp = it => !!it.file && (HWP.includes(it.file.ext) || it.file.ext === XLSX);
const showsFile = it => !!it.file && (opensInApp(it) || it.file.pdf || it.file.preview);

// 원본 열기: 한글·엑셀은 앱 안 창(가운데 떠 있는 창, 엑셀은 보기 상태 — 엑셀 프로그램을 켜지 않아 '게시 중' 창이 안 뜸 12-28), PDF 는 fallback(원문 창의 원본 모양)
// beforeWin: 한글 창을 띄우기 직전(자료 팝업은 화면을 덮으므로 닫음 — 창 뒤에 가려지지 않게)
export async function openItemFile(it, fallback, beforeWin = null) {
    const ext = (it.file && it.file.ext) || '';
    if (!opensInApp(it)) return fallback(it);
    const res = await api.get(`/api/items/${it.id}/raw`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (ext === XLSX) {
        const { openXlsxBytes } = await import('./views/xlsxedit.js');
        return openXlsxBytes(it.file.name, bytes, { float: true, view: true, itemId: it.id }, beforeWin);
    }
    const { openHwpEditor } = await import('./views/hwpedit.js');
    beforeWin?.();
    return openHwpEditor({ name: it.file.name, bytes, float: true });
}

export function itemReader(it, text, { openOriginal, beforeWin } = {}) {
    if (showsFile(it)) {
        return el('div.item-body.rd-wrap.rd-file',
            el('button.btn.rd-filechip', { type: 'button', title: '누르면 원본 모양으로 엽니다',
                onclick: () => openItemFile(it, openOriginal, beforeWin).catch(e => openOriginal(it, { error: e.message })) },
            el('span.rd-fileicon', HWP.includes(it.file.ext) ? '📝' : it.file.ext === XLSX ? '📊' : '📄'),
            el('span.rd-filename', { title: it.file.name }, it.file.name),
            el('span.rd-fileopen', '원본 보기 ›')));
    }
    const body = el('div.rd-body');
    const fold = el('div.rd-fold', body);
    const more = el('button.btn.small.link.rd-more', { hidden: true, onclick: () => {
        const open = fold.classList.toggle('open');
        more.textContent = open ? '접기' : '… 전체 보기';
    } }, '… 전체 보기');
    body.replaceChildren(readableText(text));
    requestAnimationFrame(() => { more.hidden = fold.scrollHeight <= fold.clientHeight + 4; });
    return el('div.item-body.rd-wrap', fold, more);
}
