// 화면 부품 도우미 (요소 만들기, 알림, 날짜 표시)
import { logUse } from './uselog.js';
import { dateRanges } from './datemarks.js';
import { makeResizable } from './winsize.js';

// el('div.card#id', {onclick, title}, 자식...) — 글자는 textContent 로만 넣어 안전하게
export function el(spec, attrs, ...children) {
    const m = spec.match(/^([a-z0-9]+)?((?:[.#][^.#]+)*)$/i);
    const node = document.createElement(m[1] || 'div');
    for (const part of (m[2] || '').match(/[.#][^.#]+/g) || []) {
        if (part[0] === '.') node.classList.add(part.slice(1));
        else node.id = part.slice(1);
    }
    if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
        children.unshift(attrs);
        attrs = null;
    }
    for (const [k, v] of Object.entries(attrs || {})) {
        if (v == null || v === false) continue;
        if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
        else if (k === 'dataset') Object.assign(node.dataset, v);
        else if (k in node && k !== 'list' && k !== 'form') node[k] = v;
        else node.setAttribute(k, v === true ? '' : v);
    }
    append(node, children);
    return node;
}

function append(node, children) {
    for (const c of children) {
        if (c == null || c === false) continue;
        if (Array.isArray(c)) append(node, c);
        else node.append(c instanceof Node ? c : String(c));
    }
}

export function clear(node, ...children) {
    node.textContent = '';
    append(node, children);
    return node;
}

const ACTION_MS = 8000;   // [되돌리기]처럼 단추가 붙은 알림이 떠 있는 시간 (UI 규칙 '업무 흐름' 5)

// '⚙ 설정 → AI 에서 켜세요' 같은 글이 가리키는 설정 이름 (setrows.js 의 줄·예전 묶음). 없으면 '' (12-25: 알림에 [설정 열기]가 저절로 붙음)
const SET_IDS = { AI: 'ai', '업무 폴더': 'folder', '자료 정리': 'tidy', '평가 클라우드': 'evalcloud', '텔레그램': 'telegram', '드라이브': 'cloud', '내 자료': 'mydata',
    '학생 태블릿 평가': 'tablet', '여러 PC 이어 쓰기': 'multi', '내 자료와 백업': 'backup', '밖으로 보내는 자료': 'out' };
export function settingsIn(text) {
    const m = /(?<!쿨메신저 )설정\s*[→›]\s*(?:📂\s*)?(AI|업무 폴더|자료 정리|평가 클라우드|텔레그램|드라이브|내 자료와 백업|내 자료|학생 태블릿 평가|여러 PC 이어 쓰기|밖으로 보내는 자료)/u.exec(text || '');
    return m ? SET_IDS[m[1]] : '';
}

// toast(글, 'info'|'error', 보이는 시간, { action: { label: '되돌리기', onClick } }) — 되돌릴 수 있는 일은 묻지 않고 하고 여기에 [되돌리기](UI 규칙 13)
// log: 사용 기록에 대신 남길 글 (알림에 이름이 들어 있을 때)
// key: 같은 일을 이어서 누르는 곳은 앞 알림을 새것으로 바꿈 (이미 지난 [되돌리기]가 쌓이지 않게)
export function toast(message, type = 'info', ms = 3500, { action = null, log = message, key = '' } = {}) {
    const box = document.getElementById('toasts');
    if (key) [...box.children].filter(x => x.dataset.key === key).forEach(x => x.remove());
    if (!action?.label) {   // 같은 알림이 떠 있으면 쌓지 않고 새것 하나만 (12-22 같은 오류 다섯 개가 쌓임)
        [...box.children].filter(x => x.toastKey === `${type}|${message}`).forEach(x => x.remove());
    }
    const t = el('div.toast', message);
    if (key) t.dataset.key = key;
    if (!action?.label) t.toastKey = `${type}|${message}`;
    const set = !action?.label && settingsIn(message);
    if (set) action = { label: '설정 열기', onClick: () => import('./gosettings.js').then(m => m.goSettings(set)) };
    if (action?.label) {
        t.classList.add('has-action');
        t.append(el('button.toast-act', { type: 'button', onclick: () => { t.remove(); action.onClick?.(); } }, action.label));
        ms = ACTION_MS;   // 단추를 누를 시간은 어디서나 같게
    }
    if (type === 'error') {
        t.classList.add('error');
        logUse('toast', log);   // 사용 기록: 화면에 뜬 오류 알림 (이름은 서버가 가림)
    }
    box.append(t);
    setTimeout(() => t.remove(), ms);
}

// 오류를 알림으로 보여 주는 감싸기
export function guarded(fn) {
    return async (...args) => {
        try {
            return await fn(...args);
        } catch (e) {
            toast(e.message || String(e), 'error', 6000);
            return undefined;
        }
    };
}

// 저장 단추를 연달아 눌러도 한 번만: 앞 일이 끝날 때까지 다시 부르면 아무것도 하지 않음.
// 단추 여러 개가 같은 일을 하면([저장]·[저장하고 인쇄]) 한 번 감싼 함수를 같이 씀 (리포트 ⑤: 두 번 누르면 두 장)
export function oneAtATime(fn) {
    let busy = false;
    return async (...args) => {
        if (busy) return undefined;
        busy = true;
        try {
            return await fn(...args);
        } finally {
            busy = false;
        }
    };
}

export const WD = '일월화수목금토';

// 떠난 학생과 번호·이름이 같은 학생을 화면에서 나누려고 붙인 '(전출)'(desk/rosterchange.py)을 뗀 원래 이름.
// 인쇄·내려받기·학생에게 주는 링크처럼 밖으로 나가는 곳에서만 씀
export const plainName = name => String(name ?? '').replace(/\(전출\)$/, '');

export function pad(n) {
    return String(n).padStart(2, '0');
}

export function isoDate(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseIso(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
}

export function todayIso() {
    return isoDate(new Date());
}

// 주 단위 화면(주간 계획·시간표)이 처음 보여 줄 날: 토·일이면 이미 끝난 주 대신 다가오는 월요일 (0.6.20)
export function planDay() {
    const t = todayIso(), wd = parseIso(t).getDay();
    return wd === 6 ? addDays(t, 2) : wd === 0 ? addDays(t, 1) : t;
}
// [할 일로] 뒤 알림: 받은 자료에서 옮긴 할 일에 마감이 따라왔으면 그 날짜도 (서버 itemdone.next_deadline)
export const movedText = t => `할 일로 옮겼습니다${t?.origin === 'item' && t.date ? ` · 마감 ${dayLabel(t.date)}` : ''}`;
export const thisWeekLabel = () => (planDay() === todayIso() ? '이번 주' : '다가오는 주');

export function addDays(iso, n) {
    const d = parseIso(iso);
    d.setDate(d.getDate() + n);
    return isoDate(d);
}

// ---- 월별 목록 (조퇴·외출, 결석계 왼쪽 목록) ----
export function monthKey(iso) {
    return iso.slice(0, 7);
}

// 'YYYY-MM' 을 열 때 기준 날짜: 이번 달이면 오늘, 다른 달이면 그 달 1일 (새 증·결석계의 기본 날짜로도 씀)
export function dateForMonth(key) {
    const today = todayIso();
    return monthKey(today) === key ? today : `${key}-01`;
}

export function shiftMonth(iso, n) {
    const [y, m] = monthKey(iso).split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    return dateForMonth(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
}

// ◀ [2026-10] ▶ [이번 달]  — onPick(기준 날짜)
export function monthNav(iso, onPick) {
    const input = el('input', { type: 'month', value: monthKey(iso), 'aria-label': '월 고르기',
        onchange: e => onPick(dateForMonth(e.target.value || monthKey(todayIso()))) });
    return el('div.filters',
        el('button.icon-btn', { title: '이전 달', onclick: () => onPick(shiftMonth(iso, -1)) }, '◀'),
        input,
        el('button.icon-btn', { title: '다음 달', onclick: () => onPick(shiftMonth(iso, 1)) }, '▶'),
        monthKey(iso) !== monthKey(todayIso()) && el('button.chip', { onclick: () => onPick(todayIso()) }, '이번 달'));
}

// 날짜 묶음 제목 줄: '10/30(금) · 2건'
export function dayHead(label, count) {
    return el('li.day-head', el('span', label), el('span.cnt', `${count}건`));
}

// '11/3(화)' + 오늘/내일/모레
export function dayLabel(iso, withRel = true) {
    const d = parseIso(iso);
    const base = `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})`;
    if (!withRel) return base;
    const diff = Math.round((d - parseIso(todayIso())) / 86400000);
    const rel = { '-1': '어제', 0: '오늘', 1: '내일', 2: '모레' }[diff];
    return rel ? `${base} ${rel}` : base;
}

// 날짜·시각 글 한 규칙 (디자인 B3, UI 규칙 9): 오늘·어제·내일은 그 말로, 올해는 '12/4(금) 09:12', 다른 해는 '2025. 12. 4.'
// at: 'YYYY-MM-DD', 'YYYY-MM-DD HH:MM(:SS)', 'YYYY-MM-DDTHH:MM…' — 시각이 있으면 붙임(다른 해는 날짜만)
export function whenLabel(at) {
    const s = String(at || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return s;
    const iso = s.slice(0, 10);
    const hm = /^\d{2}:\d{2}/.test(s.slice(11, 16)) ? s.slice(11, 16) : '';
    const d = parseIso(iso);
    const today = todayIso();
    if (iso.slice(0, 4) !== today.slice(0, 4)) return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
    const diff = Math.round((d - parseIso(today)) / 86400000);
    const rel = { '-1': '어제', 0: '오늘', 1: '내일' }[diff];
    return [rel || dayLabel(iso, false), hm].filter(Boolean).join(' ');
}

export function longDate(iso) {
    const d = parseIso(iso);
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})`;
}

export function nowHm() {
    const d = new Date();
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// 출처 칩 이름·모양 한 가지 (디자인 B3, UI 규칙 10): 쿨메신저 · 공문 · 직접 · 텔레그램
export const SOURCE_NAMES = { cool: '쿨메신저', cool_sent: '쿨메신저(보냄)', edufine: '공문', paste: '직접', telegram: '텔레그램', school: '학사일정' };
export const CATEGORIES = ['제출·마감', '회의', '연수', '행사', '수업·평가', '학사', '경조사', '참고'];
export const CAT_VARS = {
    '제출·마감': '--c-deadline', '회의': '--c-meeting', '연수': '--c-training',
    '행사': '--c-event', '수업·평가': '--c-class', '학사': '--c-school', '경조사': '--c-family', '참고': '--c-ref',
};

export function catBadge(cat) {
    return el('span.badge.cat', { className: `badge cat cat-${cat || '참고'}` }, cat || '참고');
}

export function srcBadge(src) {
    return el('span', { className: `src-chip src-${src}` }, SOURCE_NAMES[src] || src);
}

// 일정 한 줄
export function eventLine(e, onOpen) {
    const when = e.end_date ? `${dayLabel(e.date, false)}~${dayLabel(e.end_date, false)}` : dayLabel(e.date)
        + (e.time ? ` ${e.time}` : '');
    const title = e.item_title || e.text;
    return el('div', { className: `ev ${e.kind}${e.done ? ' done' : ''}` },
        el('span.when', when),
        catBadge(e.category),
        onOpen ? el('a', { onclick: () => onOpen(e), title: e.text }, title) : el('span', { title: e.text }, title));
}

// 'D-3'·'오늘'·'지남' (날짜 칸 옆 작은 표시)
export function ddayInfo(iso) {
    const n = Math.round((parseIso(iso) - parseIso(todayIso())) / 86400000);
    if (n < 0) return { label: '지남', cls: 'past', n };
    if (n === 0) return { label: '오늘', cls: 'soon', n };
    if (n === 1) return { label: '내일', cls: 'soon', n };
    return { label: `D-${n}`, cls: n <= 3 ? 'soon' : '', n };
}

// 글 속 날짜·시각을 굵게 (눈에 띄게). 글자는 textContent 로만 넣음. 답장 머리줄의 날짜는 빼고 (datemarks.js)
export function markDates(text) {
    const out = [];
    let last = 0;
    for (const [a, b] of dateRanges(text)) {
        if (a > last) out.push(text.slice(last, a));
        out.push(el('span.dt', text.slice(a, b)));
        last = b;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
}

// 팝업 창을 머리줄(handle)로 끌어 옮기기 (0.6.95): 화면 밖으로 사라지지 않게 경계 제한, 두 번 누르면 제자리
export function makeDraggable(box, handle, opts = {}) {
    if (!box || !handle) return { reset() {}, destroy() {} };
    let ox = 0, oy = 0;
    let dragging = false;
    let sx = 0, sy = 0, baseX = 0, baseY = 0;
    let minDx = -Infinity, maxDx = Infinity, minDy = -Infinity, maxDy = Infinity;
    handle.classList.add('drag-handle');
    if (!handle.title) handle.title = '끌어서 옮기기 (두 번 누르면 제자리)';

    const apply = (x, y) => {
        ox = x;
        oy = y;
        box.style.transform = (ox || oy) ? `translate3d(${Math.round(ox)}px, ${Math.round(oy)}px, 0)` : '';
    };
    const onMove = e => {
        if (!dragging) return;
        const dx = Math.min(maxDx, Math.max(minDx, e.clientX - sx));
        const dy = Math.min(maxDy, Math.max(minDy, e.clientY - sy));
        apply(baseX + dx, baseY + dy);
    };
    const stop = () => {
        if (!dragging) return;
        dragging = false;
        box.classList.remove('dragging');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', stop);
        window.removeEventListener('pointercancel', stop);
    };
    const onDown = e => {
        if (e.button !== 0) return;
        if (e.target?.closest?.('button, a, input, select, textarea, label, [contenteditable="true"]')) return;
        const rect = box.getBoundingClientRect ? box.getBoundingClientRect() : { left: 0, top: 0, width: 400, height: 300 };
        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 800;
        const keepX = Math.min(120, Math.max(60, rect.width * 0.3));
        minDx = keepX - (rect.left + rect.width);
        maxDx = (vw - keepX) - rect.left;
        minDy = 4 - rect.top;
        maxDy = (vh - 44) - rect.top;
        dragging = true;
        sx = e.clientX;
        sy = e.clientY;
        baseX = ox;
        baseY = oy;
        box.classList.add('dragging');
        try { handle.setPointerCapture?.(e.pointerId); } catch {}
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', stop);
        window.addEventListener('pointercancel', stop);
        opts.onDragStart?.();
    };
    const onDbl = e => {
        if (e.target?.closest?.('button, a, input, select, textarea, label')) return;
        apply(0, 0);
        opts.onReset?.();   // 크기도 처음대로 (팝업 크기 바꾸기, 12-16)
    };
    handle.addEventListener('pointerdown', onDown);
    handle.addEventListener('dblclick', onDbl);
    return {
        reset: () => apply(0, 0),
        destroy: () => {
            stop();
            handle.removeEventListener('pointerdown', onDown);
            handle.removeEventListener('dblclick', onDbl);
        },
    };
}

// 열린 팝업 목록 (B2, 2026-12-07): 맨 위 팝업만 Esc 를 받고, 메뉴를 바꾸면 closeModals() 로 닫음
const openModals = [];
export const modalCount = () => openModals.length;

// 층은 두 겹까지 (디자인 개편 P2, DESIGN.md '높낮이'): 보이는 것은 맨 위 창 하나 + 그 위에 뜬 작은 창(확인 창·짧은 양식).
// 창 위에서 다른 창을 열면 아래 창은 닫지 않고(쓰던 글·굴린 자리 그대로) 숨김 → 위 창 머리 [‹ 아래 창 이름] 이나 Esc 로 돌아감.
// 맨 위부터 내려가며 작은 창은 보이게 두고, 처음 만나는 큰 창까지 보이고, 그 아래는 숨김
// Esc 한 번은 팝업 하나만 닫음: 앞으로 불러온 창(front)은 키 듣기 차례가 바뀌어 다음 창까지 닫힐 수 있어 표시해 둠
const escDone = new WeakSet();
function restack() {
    let shown = true;
    for (let i = openModals.length - 1; i >= 0; i--) {
        const m = openModals[i];
        m.back.classList[shown ? 'remove' : 'add']('under');
        if (!m.small) shown = false;
        m.setUp(i > 0 && !m.small ? openModals[i - 1].titleText() : '');
    }
}

// 메뉴를 바꿀 때 열린 팝업 닫기 (UI 규칙 3). 입력 중인 팝업(dirty)과 keep 팝업은 남겨 둠 — 쓰던 글을 잃지 않게
export function closeModals({ keepDirty = true } = {}) {
    for (const m of [...openModals].reverse()) {
        if (m.keep || (keepDirty && m.isDirty())) continue;
        m.close();
    }
}

// 팝업을 닫지 않고 저장했을 때: 그 팝업의 '입력한 내용이 있어요' 물음을 지움 (12-28 점검 20)
export const markSaved = node => node.closest('.modal')?.dispatchEvent(new Event('saved'));

// 팝업 창: modal({ title, body, actions, foot }) → { close, box, setFoot }. 화면 가운데에 뜸. Esc·바깥을 누르면 닫힘, 머리줄로 끌어 옮기기·가장자리로 크기 바꾸기
// actions: 머리 오른쪽 작은 단추(예전 방식). foot: 아래 단추 줄 — 내용이 길어도 늘 보임(UI 규칙 3, 주 단추는 오른쪽 끝)
// backdropClose: 바깥(어두운 곳)을 누르면 닫기 — 입력 중인 양식은 false (잘못 눌러 쓴 내용을 잃지 않게)
// size: 'small'(확인 창) · 'wide' · 'big'(학사 시간표·달력처럼 화면 거의 다) / keep: 메뉴를 바꿔도 닫지 않음
// guard=false: 입력 보호 끔(편집기 설정 창처럼 Esc = 바로 취소, D3) · focusBack: 닫은 뒤 초점 줄 곳(요소나 함수, 없으면 열기 전 자리)
export function modal({ title, body, actions = [], foot = null, wide = false, size = '', onClose, backdropClose = true, keep = false, guard = true, focusBack = null }) {
    const prev = document.activeElement;
    let drag = null;
    let sizer = null;
    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        drag?.destroy();
        sizer?.destroy();
        back.remove();
        const i = openModals.indexOf(entry);
        if (i >= 0) openModals.splice(i, 1);
        restack();   // 숨겨 둔 아래 창을 다시 보이게 (초점을 돌려주기 전에)
        document.removeEventListener('keydown', onKey);
        onClose?.();
        const to = typeof focusBack === 'function' ? focusBack() : focusBack;
        if (to?.isConnected) to.focus({ preventScroll: true }); else prev?.focus?.();
    };
    // 입력 보호 (0.5.68): 사용자가 직접 입력·선택을 바꾼 팝업은 Esc·✕·바깥으로 닫을 때 한 번 확인(B2: 앱 확인 창).
    // 저장 뒤 프로그램이 부르는 close() 와 입력 없는 조회 팝업은 그대로. 입력 내용은 어디에도 저장하지 않음
    let dirty = false;
    let asking = false;
    const requestClose = async () => {
        if (asking) return;
        if (dirty) {
            asking = true;
            const ok = await askConfirm({ title: '입력한 내용이 있어요', message: '저장하지 않고 닫으면 입력한 내용이 사라집니다.',
                ok: '저장 안 하고 닫기', cancel: '계속 쓰기', danger: true });
            asking = false;
            if (!ok) return;
        }
        close();
    };
    const onKey = e => {
        if (e.key !== 'Escape' || openModals[openModals.length - 1] !== entry || escDone.has(e)) return;   // 맨 위 팝업만, 한 번만
        escDone.add(e);
        e.stopPropagation?.();
        requestClose();
    };
    const h2 = el('h2', title);
    // 아래에 숨긴 창이 있으면 [‹ 그 창 이름] — 누르면 이 창을 닫고 돌아감 (Esc 와 같음, 입력 보호도 같음)
    const up = el('button.btn.small.modal-up', { type: 'button', hidden: true, title: '앞 창으로 돌아가기 (Esc)', onclick: () => requestClose() });
    const head = el('header.modal-head', up, h2, el('div.modal-actions', actions,
        el('button.icon-btn', { title: '닫기 (Esc)', 'aria-label': '닫기', onclick: () => requestClose() }, '✕')));
    const footEl = el('footer.modal-foot');
    const setFoot = (...nodes) => {
        clear(footEl, ...nodes);
        footEl.hidden = !footEl.children.length;
    };
    const cls = ['modal', wide || size === 'wide' ? 'wide' : '', size === 'small' ? 'small' : '', size === 'big' ? 'big' : ''].filter(Boolean).join(' ');
    const box = el('div.modal', { role: 'dialog', ariaModal: 'true', tabIndex: -1, className: cls },
        head,
        el('div.modal-body', body),
        footEl);
    setFoot(foot);
    // 화면 가운데에 뜨고, 머리를 끌어 옮기고, 가장자리·아래 모서리를 끌어 크기 바꾸기 (선생님 12-16). 머리 두 번 누르면 처음 자리·크기
    sizer = makeResizable(box, { minW: size === 'small' ? 300 : 360 });
    drag = makeDraggable(box, head, { onReset: () => sizer.reset() });
    // 2026-12-21 학교 PC 원격 확인: 팝업 오른쪽 가장자리를 끌어 크기를 바꾸다 마우스가 팝업 밖에서 떨어지면 팝업이 닫혔음
    // (누른 곳과 뗀 곳이 다르면 click 이 둘을 감싼 바깥 막에서 일어남. 글을 끌어 고르다 밖에서 떼도 같음)
    // → 바깥 막에서 누르고 바깥 막에서 뗀 때만 닫음
    let downOnBack = false;
    const back = el('div.modal-back', { onclick: e => { if (backdropClose && e.target === back && downOnBack) requestClose(); downOnBack = false; } }, box);
    back.addEventListener('pointerdown', e => { downOnBack = e.target === back; });
    // data-autosave 칸(고치면 바로 저장되는 칸)은 닫을 때 묻지 않음 (12-10 점검 고-9: 진도표 차시 이름)
    const markDirty = e => { if (guard && e.isTrusted && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !e.target.closest('[data-autosave]')) dirty = true; };
    box.addEventListener('input', markDirty);
    box.addEventListener('change', markDirty);
    box.addEventListener('saved', () => { dirty = false; });
    const entry = { close, keep, isDirty: () => dirty, box, back, small: size === 'small',
        titleText: () => h2.textContent || (typeof title === 'string' ? title : ''),
        setUp(t) { up.hidden = !t; up.textContent = t ? `‹ ${t}` : ''; } };
    // 이미 열린 창을 다시 부르면(같은 팝업 id) 맨 위로 — 그 위에 있던 창은 숨김
    const front = () => {
        const i = openModals.indexOf(entry);
        if (closed || i < 0 || i === openModals.length - 1) return;
        openModals.splice(i, 1);
        openModals.push(entry);
        document.body.append(back);   // 같은 겹침 순서 안에서는 뒤에 붙은 것이 위
        restack();
    };
    openModals.push(entry);
    document.body.append(back);
    restack();
    document.addEventListener('keydown', onKey);
    box.focus();
    return { close, box, setFoot, front };
}

// 앱 확인 창 (B2, 2026-12-07) — 브라우저 기본 confirm 대신. await askConfirm({...}) → true(하기) / false(그만두기·Esc·✕)
// ok: 하는 일 이름 그대로('지우기', '발급 취소'), danger: 되돌릴 수 없는 일이면 빨간 단추.
// 처음 초점(Enter): 보통은 ok 단추, danger 면 그만두는 단추 — 무심코 Enter 를 쳐서 지워지지 않게 (2026-12-24)
// 짧게: await askConfirm('이 메모를 지울까요?', { title: '메모 지우기', ok: '지우기', danger: true }) (B3, 예전 브라우저 확인 상자 자리)
export function askConfirm(opts = {}, more = {}) {
    if (typeof opts === 'string') opts = { ...more, message: opts };
    const { title = '확인', message = '', ok = '확인', cancel = '취소', danger = false } = opts;
    return new Promise(resolve => {
        let answered = false;
        let m = null;
        const done = v => {
            if (answered) return;
            answered = true;
            m?.close();
            resolve(v);
        };
        const okBtn = el(`button.btn.${danger ? 'danger-fill' : 'primary'}`, { type: 'button', onclick: () => done(true) }, ok);
        const noBtn = el('button.btn', { type: 'button', onclick: () => done(false) }, cancel);
        const lines = String(message || '').split('\n').filter(Boolean);
        m = modal({
            title, size: 'small', backdropClose: true,
            body: lines.length ? el('div.modal-pad.confirm-body', lines.map(t => el('p', t))) : null,
            foot: [noBtn, okBtn],
            onClose: () => { if (!answered) { answered = true; resolve(false); } },
        });
        (danger ? noBtn : okBtn).focus();
    });
}

// 빈 화면 (B2, UI 규칙 11): 한 줄 설명 + 다음 할 일 단추 하나. emptyState('아직 조퇴증이 없어요', { label: '+ 조퇴증', onClick })
export function emptyState(text, { label = '', onClick = null, hint = '' } = {}) {
    return el('div.empty-state', el('p', text), hint ? el('p.empty-hint', hint) : null,
        label && onClick ? el('button.btn', { type: 'button', onclick: onClick }, label) : null);
}

// 오류 한 줄 + [다시 시도] (B2). retry 가 없으면 단추 없이 글만
export function errorState(message, retry = null, { label = '다시 시도', hint = '' } = {}) {
    return el('div.empty-state.err', { role: 'alert' }, el('p', `! ${message}`), hint ? el('p.empty-hint', hint) : null,
        retry ? el('button.btn', { type: 'button', onclick: retry }, label) : null);
}

// 불러오는 중 한 줄 (B2)
export function loadingState(text = '불러오는 중…') {
    return el('div.empty-state.loading', { role: 'status' }, el('span.spin', { 'aria-hidden': 'true' }), el('p', text));
}

// 날짜 이동 한 모양 (B2): ◀ [이름] ▶ [오늘로]. 달·주·날 모두 이 부품으로(출결 머리 줄 모양)
// stepNav({ label: '2026년 12월', onStep: d => …(-1|1), onToday, atToday, todayLabel: '이번 달', prevTitle: '이전 달', nextTitle: '다음 달' })
export function stepNav({ label, onStep, onToday = null, atToday = true, todayLabel = '오늘', prevTitle = '앞으로', nextTitle = '다음으로' }) {
    return el('div.step-nav',
        el('button.icon-btn', { type: 'button', title: prevTitle, 'aria-label': prevTitle, onclick: () => onStep(-1) }, '◀'),
        el('b', label),
        el('button.icon-btn', { type: 'button', title: nextTitle, 'aria-label': nextTitle, onclick: () => onStep(1) }, '▶'),
        !atToday && onToday ? el('button.chip', { type: 'button', onclick: onToday }, todayLabel) : null);
}

export function debounce(fn, ms = 300) {
    let t;
    return (...a) => {
        clearTimeout(t);
        t = setTimeout(() => fn(...a), ms);
    };
}

export function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
