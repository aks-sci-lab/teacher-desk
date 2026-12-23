// AI 표 고치기 미리보기 (2026-12-15 선생님 "AI가 표 양식도 수정할 수 있게해"): 미리보기 카드 안 '표 고치기' 칸.
// 고치기마다 체크(끄면 안 함)·새 칸 글은 그 자리에서 고침 → 편집기가 스냅숏 위에서 해 본 '고친 뒤 표 모양'을 작은 표로.
// 안 되는 고치기(표 모양이 틀어짐·없는 줄)는 까닭을 적고 체크를 꺼 둠. 계획은 web/js/hwp/tableplan.js, 카드는 aidock-docput.js.
import { el, clear } from './ui.js';
import { describe } from './hwp/tableplan.js';
import { tableTitle } from './hwp/docparts.js';

const MAX_ROWS = 14, MAX_COLS = 8;

function fit(area) { area.style.height = 'auto'; area.style.height = `${Math.min(area.scrollHeight + 2, 200)}px`; }

// 고친 뒤 표 하나 (줄이 많으면 앞쪽만)
function miniTable(t) {
    const body = [];
    for (let r = 0; r < Math.min(t.rows, MAX_ROWS); r++) {
        const tds = t.cells.filter(k => k.row === r && k.col < MAX_COLS).sort((a, b) => a.col - b.col)
            .map(k => el('td', { colSpan: k.colSpan, rowSpan: Math.min(k.rowSpan, MAX_ROWS - r), title: k.text }, String(k.text || '').split('\n').find(x => x.trim())?.slice(0, 24) || ''));
        body.push(el('tr', tds));
    }
    const more = [t.rows > MAX_ROWS && `${t.rows - MAX_ROWS}줄 더`, t.cols > MAX_COLS && `${t.cols - MAX_COLS}칸 더`].filter(Boolean).join(' · ');
    return el('div.dock-grid',
        el('div.small.muted', `${t.name} 고친 뒤 · ${t.rows}줄 × ${t.cols}칸${more ? ` (${more} 있음)` : ''}`),
        el('table', el('tbody', body)));
}

// ops: [{ table, op, …, on }] (on 을 이 칸이 바꿈). getPlan(): 지금 카드의 계획 전체(칸 글 포함). onCount(): 넣기 단추 숫자 다시 셈
export function opsSection(helper, map, ops, { getPlan, onCount }) {
    const status = new Map();   // 고치기 번호 → 안 되는 까닭 줄
    const rows = ops.map((op, i) => {
        const chk = el('input', { type: 'checkbox', checked: op.on !== false, onchange: () => { op.on = chk.checked; item.classList.toggle('off', !op.on); onCount(); later(); } });
        const why = el(`div.dock-put-old${op.why ? '.err' : ''}`, op.why || '');
        status.set(i, { why, chk, item: null });
        const area = op.op === 'write' ? el('textarea.dock-put-text', { rows: 1, value: op.text, oninput: () => { op.text = area.value; fit(area); later(); } }) : null;
        if (area) requestAnimationFrame(() => fit(area));
        const item = el(`div.dock-put-item${op.on === false ? '.off' : ''}`, el('div.dock-put-head', el('label.check', chk, el('b', `${tableTitle(map, op.table)} · ${describe(op)}`))), why, area);
        status.get(i).item = item;
        return item;
    });
    const grids = el('div.dock-grids');
    let timer = 0;
    const refresh = () => {
        let pv;
        try { pv = helper.previewPlan(map, getPlan()); } catch (e) { clear(grids, el('div.dock-note.err', `미리보기를 못 했어요: ${e.message || e}`)); return; }
        ops.forEach((op, i) => {
            const s = status.get(i), err = pv.errors[i];
            if (err) s.why.textContent = `⚠ ${err}`;
            else if (op.on !== false) s.why.textContent = '';   // 꺼 둔 고치기는 앞서 본 까닭을 그대로
            s.why.classList.toggle('err', !!s.why.textContent);
            if (err && op.on !== false) { op.on = false; s.chk.checked = false; s.item.classList.add('off'); onCount(); }
        });
        clear(grids, ...pv.tables.filter(t => ops.some(o => o.table === t.name)).map(t => miniTable({ ...t, name: tableTitle(map, t.name) })));   // 글만 바뀌는 표는 위 목록으로 충분
    };
    function later() { clearTimeout(timer); timer = setTimeout(refresh, 250); }
    const node = el('div.dock-put-ops',
        el('div.dock-put-title', `🧩 표 고치기 ${ops.length}가지`, el('span.small.muted', ' · 끄면 안 해요')),
        el('div.dock-put-list', rows), grids);
    requestAnimationFrame(refresh);
    return { node, refresh: later };
}
