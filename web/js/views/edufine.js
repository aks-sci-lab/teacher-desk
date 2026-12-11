// 🧾 에듀파인 화면 (EF0, 2026-12-11 선생님 "품의만 할게 아니라 에듀파인 연동 기능을 따로 만드는게 좋을거 같아",
// "편집을 우리가 만든 문서 편집 툴을 쓰는거지 문서편집에서 해야되는건 아니야", "품의와 공문 기안 두개로 나눠서 진행중인것 표시").
// 자리는 안 A(선생님 12-12 01:27 시안 보고 고름): 왼쪽 메뉴 문서 작성 다음 [에듀파인] → 이 화면.
// - 왼쪽 좁은 칸: 진행 중인 일 두 칸 '🧾 품의' [+ 새 품의] / '📝 공문 기안' [+ 새 기안]. 화면이 좁으면 위쪽 칩 줄.
// - 오른쪽: 고른 일 하나(지금은 품의 — pumui.js). 기안 칸·목록 상태는 다음 판(EF1·EF3a)에서 채움.
// 나이스 일은 여기 모으지 않고 학생 자료가 있는 메뉴에 붙임(DESIGN '에듀파인 메뉴 화면'). 에듀파인 저장·결재는 늘 선생님이 누름.
import { el, clear, toast, guarded } from '../ui.js';
import { registerView, openTab } from '../shell.js';
import { mountPumui, reloadPumui, newPumui, pastePumui } from './pumui.js';

let parts = null;     // 화면이 그려져 있는 동안 { pane, list, unmount }
let last = null;      // 품의 칸이 알려 준 지금 품의 {draft, items, sum}

const won = n => `${Number(n || 0).toLocaleString('ko-KR')}원`;

// 품의 상태 글씨: 지금은 넣은 시각만 알 수 있음(결재 올림·검수는 EF1 에서 선생님이 눌러 옮김)
function pumuiState(d) {
    if (d.edufine_at) return { cls: 'ok', text: '에듀파인에 넣음' };
    return { cls: 'now', text: '쓰는 중' };
}

function pumuiRow(s) {
    const d = s.draft;
    const stt = pumuiState(d);
    const n = s.items.length;
    return el('li.ef-item.on', { 'aria-current': 'true', title: '고른 품의 — 쇼핑몰 Alt+클릭·넣기 카드도 이 품의에 담겨요' },
        el('b.ef-item-t', d.title || '제목 없는 품의'),
        el('span.ef-item-sub', el(`span.ef-tag.${stt.cls}`, stt.text), n ? `물건 ${n}개 · ${won(s.sum.total)}` : '아직 물건 없음'));
}

function section(icon, name, count, addLabel, addTitle, onAdd, rows, empty) {
    return el('section.ef-sec',
        el('div.ef-sec-head',
            el('h3', `${icon} ${name}`, el('span.ef-count', String(count))),
            el('button.btn.small.ghost', { type: 'button', title: addTitle, onclick: guarded(onAdd) }, addLabel)),
        rows.length ? el('ul.ef-items', ...rows) : el('p.ef-empty', empty));
}

function drawList() {
    if (!parts) return;
    const p = last ? [pumuiRow(last)] : [];
    clear(parts.list,
        section('🧾', '품의', p.length, '＋ 새 품의', '지금 품의는 보관하고 빈 품의로 시작', newPumui, p, '진행 중인 품의가 없어요'),
        section('📝', '공문 기안', 0, '✦ AI 로 기안문', "오른쪽 AI 채팅에 '기안문 만들어 줘'로 시작 — 한글 문서로 만들어 줘요",
            async () => (await import('../aidock.js')).startFormChat({ prompt: '기안문 만들어 줘' }), [],
            '진행 중인 기안이 없어요. 기안 칸은 곧 여기서 한글 편집기로 써요'));
}

function render(pane) {
    pane.classList.add('ef-pane');
    const list = el('nav.ef-list', { 'aria-label': '진행 중인 에듀파인 일' });
    const work = el('div.ef-work');
    const head = el('div.ef-head',
        el('h2', '에듀파인'),
        el('span.ef-hint', '모으고 준비하는 곳 · 에듀파인 저장·결재는 선생님이 직접 눌러요'));
    clear(pane, el('div.ef', head, el('div.ef-body', list, work)));
    const unmount = mountPumui(work, { changed: s => { last = s; drawList(); } });
    parts = { pane, list, unmount };
    drawList();
}

// 다른 길(찾기 Ctrl+K·쪽지 표 [🧾 품의로])도 여기로. paste: 쪽지 표 글 → 품의 칸 붙여 넣기 미리 보기
export function openEdufine(opts = {}) {
    const fresh = !parts;
    openTab({
        id: 'edufine', title: '에듀파인', menu: true, wide: true,
        onClose() { parts?.unmount(); parts?.pane.classList.remove('ef-pane'); parts = null; },   // 메뉴 칸은 다음 메뉴가 다시 씀
        render,
    });
    if (!fresh) reloadPumui().catch(e => toast(e.message, 'error'));
    if (opts.paste) pastePumui(opts.paste);
}

registerView({ id: 'edufine', icon: '에듀', label: '에듀파인', noSide: true, renderSide() {}, open: () => openEdufine() });
