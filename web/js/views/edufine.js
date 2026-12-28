// 🧾 에듀파인 화면 (EF0, 2026-12-11 선생님 "품의만 할게 아니라 에듀파인 연동 기능을 따로 만드는게 좋을거 같아",
// "편집을 우리가 만든 문서 편집 툴을 쓰는거지 문서편집에서 해야되는건 아니야", "품의와 공문 기안 두개로 나눠서 진행중인것 표시").
// 자리는 안 A(선생님 12-12 01:27 시안 보고 고름): 왼쪽 메뉴 문서 작성 다음 [에듀파인] → 이 화면.
// - 왼쪽 좁은 칸: 진행 중인 일 두 칸 '🧾 품의' [+ 새 품의] / '📝 공문 기안' [+ 새 기안]. 화면이 좁으면 위쪽 칩 줄.
// - 오른쪽: 고른 일 하나(지금은 품의 — pumui.js). 목록에서 누른 품의가 확장 담기·넣기 대상(EF1). 기안 칸은 EF3a.
// - 목록 아래 '끝낸 일 N ›': 끝낸 것·오래(30일) 안 바뀐 것. 누르면 펼치고, 하나를 누르면 다시 고름. ⋯ [이 품의처럼 새로].
// 나이스 일은 여기 모으지 않고 학생 자료가 있는 메뉴에 붙임(DESIGN '에듀파인 메뉴 화면'). 에듀파인 저장·결재는 늘 선생님이 누름.
import { api } from '../api.js';
import { el, clear, toast, guarded } from '../ui.js';
import { icon } from '../icons.js';
import { moreButton, rowMenu } from '../ctxmenu.js';
import { askText } from '../appdialog.js';
import { registerView, openTab } from '../shell.js';
import { mountPumui, reloadPumui, newPumui, pastePumui, selectPumui, copyPumui } from './pumui.js';

let parts = null;     // 화면이 그려져 있는 동안 { pane, list, unmount }
let board = null;     // 서버 일 목록 {pumui, done, done_count, gian}
let showDone = false; // '끝낸 일' 펼침
let boardT = 0;

const won = n => `${Number(n || 0).toLocaleString('ko-KR')}원`;
const md = at => (at ? at.slice(5, 10).replace('-', '/') : '');
const TAG = { write: 'now', inserted: 'ok', approval: 'wait', inspect: 'wait', done: 'off' };

async function loadBoard() {
    try { board = await api.get('/api/edufine/board'); } catch (e) { toast(e.message, 'error'); return; }
    drawList();
}
// 품의 칸이 바뀔 때마다(제목·물건·단계) 목록도 — 빨리 여러 번 오면 한 번만
const boardSoon = () => { clearTimeout(boardT); boardT = setTimeout(loadBoard, 400); };

function sub(r) {
    if (r.stage === 'write') return r.count ? `물건 ${r.count}개 · ${won(r.total)}` : '아직 물건 없음';
    if (r.stage === 'inserted') return `${md(r.edufine_at || r.stage_at)} 넣음 · ${won(r.total)}`;
    return `${md(r.stage_at)} · ${won(r.total)}`;
}

function pumuiRow(r, more = null) {
    const node = el(`li.ef-item${r.selected ? '.on' : ''}`, {
        tabIndex: 0, role: 'button', 'aria-current': r.selected ? 'true' : undefined,
        title: r.selected ? '고른 품의 — 쇼핑몰 Alt+클릭·넣기 카드도 이 품의에 담겨요' : '누르면 이 품의를 열어요(쇼핑몰 담기도 이 품의로)',
        onclick: guarded(async () => { if (!r.selected) { await selectPumui(r.id); await loadBoard(); } }),
        onkeydown: e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.currentTarget.click(); } },
    },
    el('div.ef-item-top', el('b.ef-item-t', r.title || '제목 없는 품의'), more && moreButton(more)),
    el('span.ef-item-sub', el(`span.ef-tag.${TAG[r.stage] || 'now'}`, r.stage_name), sub(r)));
    return more ? rowMenu(node, more) : node;
}

// 끝낸 일의 ⋯: 매년·매 학기 비슷한 품의는 지난 것을 본떠 시작
const doneRow = r => pumuiRow(r, () => [{ label: '이 품의처럼 새로', tip: '제목·개요·물건을 옮긴 새 품의를 만들어요. 이 품의는 그대로 있어요',
    onclick: async () => { await copyPumui(r.id); await loadBoard(); } }]);

function section(name, count, addLabel, addTitle, onAdd, rows, empty) {
    return el('section.ef-sec',
        el('div.ef-sec-head',
            el('h3', name, el('span.ef-count', String(count))),   // 칸 제목은 글자만 (디자인 개편 P3)
            el('button.btn.small.ghost', { type: 'button', title: addTitle, onclick: guarded(onAdd) }, addLabel)),
        rows.length ? el('ul.ef-items', ...rows) : el('p.ef-empty', empty));
}

// 고1: 예전에는 채팅 칸에 '기안문 만들어 줘' 글만 넣어 두었음 → 한 줄 묻고 바로 씀
async function writeGian() {
    const what = await askText({ title: 'AI 로 기안문', label: '무엇에 대한 기안문인가요?', ok: '쓰기', maxLength: 200 });
    if (!what) return;
    await (await import('../docmake.js')).writeDoc({ task: /기안/.test(what) ? what : `${what} 기안문`, label: `기안문 쓰기: ${what}` });
}

function drawList() {
    if (!parts || !board) return;
    const p = board.pumui.map(r => pumuiRow(r));
    const nDone = board.done_count;
    clear(parts.list,
        section('품의', p.length, [icon('plus'), '새 품의'], '지금 품의는 목록에 그대로 두고 빈 품의로 시작',
            async () => { await newPumui(); await loadBoard(); }, p, '진행 중인 품의가 없어요'),
        section('공문 기안', board.gian.length, [icon('spark'), 'AI 로 기안문'], "무엇에 대한 기안문인지 한 줄 적으면 AI 가 한글 문서로 써서 열어요 (에듀파인에 옮기는 일은 선생님이)",
            writeGian, [],
            '진행 중인 기안이 없어요. 기안 칸은 곧 여기서 한글 편집기로 써요'),
        nDone ? el('section.ef-done',
            el('button.ef-done-btn', { type: 'button', 'aria-expanded': String(showDone),
                onclick: () => { showDone = !showDone; drawList(); } }, `끝낸 일 ${nDone} ${showDone ? '⌄' : '›'}`),
            showDone ? el('ul.ef-items', ...board.done.map(doneRow)) : null) : null);
}

function render(pane) {
    pane.classList.add('ef-pane');
    const list = el('nav.ef-list', { 'aria-label': '진행 중인 에듀파인 일' });
    const work = el('div.ef-work');
    const head = el('div.ef-head.page-head',
        el('h1', '에듀파인'),
        el('span.ef-hint.sub', '모으고 준비하는 곳 · 에듀파인 저장·결재는 선생님이 직접 눌러요'));
    clear(pane, el('div.ef', head, el('div.ef-body', list, work)));
    const unmount = mountPumui(work, { changed: boardSoon });
    parts = { pane, list, unmount };
    loadBoard();
}

// 다른 길(찾기 Ctrl+K·쪽지 표 [🧾 품의로])도 여기로. paste: 쪽지 표 글 → 품의 칸 붙여 넣기 미리 보기
export function openEdufine(opts = {}) {
    const fresh = !parts;
    openTab({
        id: 'edufine', title: '에듀파인', menu: true, wide: true,
        onClose() { clearTimeout(boardT); parts?.unmount(); parts?.pane.classList.remove('ef-pane'); parts = null; },   // 메뉴 칸은 다음 메뉴가 다시 씀
        render,
    });
    if (!fresh) { reloadPumui().catch(e => toast(e.message, 'error')); loadBoard(); }
    if (opts.paste) pastePumui(opts.paste);
}

registerView({ id: 'edufine', icon: '에듀', label: '에듀파인', noSide: true, renderSide() {}, open: () => openEdufine() });
