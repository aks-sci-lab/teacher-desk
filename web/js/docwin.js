// 떠 있는 문서 창 (0.6.136, 선생님 2026-12-04 "문서가 여러 개 팝업되어 있는데 안드로이드처럼 위쪽 가운데에 아이콘을 표시하고 …
// 그냥 클릭하면 체크 … 드래그해서 메신저에 갖다 두면 메시지 보내기 창이 뜨도록"):
// - 창은 앱 화면 위에 여러 개 떠 있고, 뒤 화면도 그대로 눌러짐 (팝업처럼 막지 않음).
// - 머리를 끌어 옮기기 · 가장자리·모서리를 끌어 크기 조절 · 머리를 화면 왼쪽/오른쪽 끝에 대면 반쪽(화면 분할), 위 끝이면 전체.
//   머리를 두 번 누르면 전체 ↔ 보통. 오른쪽 위 단추: 전체/보통 · 접기 · 닫기 (12-11 선생님: 왼쪽 반·오른쪽 반 단추는 없애고
//   끌어서 화면 끝에 붙이기만 남김 — 같은 일을 두 가지로 하지 않게).
// - 위 가운데 아이콘(파일 종류 그림): 한 번 누르면 체크 ✓ (picks.js), 다시 누르면 풀림. 오른쪽 클릭 = 메뉴.
//   아이콘을 끌어 💬 메신저(위쪽 메뉴·놓을 곳)에 놓으면 쪽지 보내기 창. 체크한 파일이 여럿이면 함께 감.
// - 탭(한글 편집기·파일 보기)을 창으로 띄우는 일은 shell.js 의 float 탭이 이 파일의 setFloatHost 로 부탁함.
// - 열린 창 목록은 위쪽 탭 막대(sendbar.js, 2026-12-09 선생님 고른 안 A: 창은 떠 있는 그대로, 탭 = 창 모으기).
import { el, clear, toast } from './ui.js';
import { fileIcon } from './fileicon.js';
import { showMenu, moreButton } from './ctxmenu.js';
import { makeDeskFileDraggable } from './filedrag.js';
import { isPicked, togglePick, onPicks, filesToCarry } from './picks.js';
import { setFloatHost, closeTab, dockTab, floatTab, focusFloatTab, blurFloatTabs, isNarrow } from './shell.js';

const MIN_W = 380;
const MIN_H = 240;
const STEP = 28;      // 새 창을 조금씩 비껴 엶
const SNAP = 24;      // 화면 끝에서 이만큼 안이면 반쪽·전체로 붙음 (12-11 단추를 빼며 12 → 24, 터치패드로도 쉽게)

const wins = new Map();   // id → 창
const listeners = new Set();
let zTop = 0;
let focused = null;
let seq = 0;
let layer = null;
let snapBox = null;

const changed = () => { for (const fn of listeners) { try { fn(); } catch (e) { /* 한 곳 오류가 다른 곳을 막지 않게 */ } } };
export const onWins = fn => { listeners.add(fn); return () => listeners.delete(fn); };
export const listWins = () => [...wins.values()];

function getLayer() {
    if (!layer) {
        layer = el('div#dw-layer');
        snapBox = el('div.dw-snap', { hidden: true });
        layer.append(snapBox);
        document.body.append(layer);
    }
    return layer;
}

// 창이 놓일 수 있는 곳: 위쪽 탭 막대 아래부터 오른쪽 AI 채팅 막대 앞까지, 아래 파란 상태 줄 위까지
export function bounds() {
    const main = document.getElementById('main')?.getBoundingClientRect();
    // 탭 막대를 가리지 않게(탭을 눌러 창을 앞으로). 첫 창을 열 때는 막대가 아직 숨어 있어 그 높이만큼 미리 비움
    const tabsH = document.getElementById('tabs')?.offsetHeight || 46;
    const top = Math.round((main?.top || 0) + tabsH);
    const right = Math.round(main && main.right > 300 ? main.right : window.innerWidth);
    const bar = document.getElementById('statusbar')?.getBoundingClientRect();
    const bottom = Math.round(bar && bar.height > 0 ? bar.top : window.innerHeight) - 4;
    // 왼쪽 💬 메신저 띠(·고정한 칸)는 가리지 않게 일하는 칸(#main) 왼쪽부터 (0.6.145, 오른쪽 AI 띠와 같음)
    const left = Math.round(main && main.right > 300 ? Math.max(0, main.left) : 0);
    return { left, top, right, bottom, w: right - left, h: bottom - top };
}

function clampRect(r) {
    const b = bounds();
    const w = Math.max(MIN_W, Math.min(r.w, b.w - 8));
    const h = Math.max(MIN_H, Math.min(r.h, b.h - 8));
    const x = Math.min(Math.max(r.x, b.left - w + 140), b.right - 140);   // 머리가 늘 조금은 보이게
    const y = Math.min(Math.max(r.y, b.top + 2), Math.max(b.top + 2, b.bottom - h));   // 아래로는 화면 밖으로 안 나가게 (크기 손잡이가 늘 보이게)
    return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

function defaultRect(o) {
    const b = bounds();
    const dock = document.querySelector('#mdock.slid')?.getBoundingClientRect().right || 0;   // 밀려나온 메신저 칸 밑에 깔리지 않게 (12-28 점검 M12)
    if (dock > b.left && b.right - dock >= MIN_W + 24) Object.assign(b, { left: dock, w: b.right - dock });
    const n = [...wins.values()].filter(x => !x.min && x.mode === 'normal').length % 6;
    const w = Math.min(b.w - 24, Math.max(Math.min(560, b.w - 24), Math.round(b.w * (o.wide ? 0.68 : 0.58))));
    const h = b.h - 20 - n * STEP;
    return clampRect({ x: b.left + (b.w - w) / 2 + (n - 2) * STEP, y: b.top + 10 + n * STEP, w, h });
}

function rectOf(w) {
    const b = bounds();
    const half = Math.round(b.w / 2);
    if (w.mode === 'max') return { x: b.left + 4, y: b.top + 4, w: b.w - 8, h: b.h - 6 };
    if (w.mode === 'left') return { x: b.left + 4, y: b.top + 4, w: half - 6, h: b.h - 6 };
    if (w.mode === 'right') return { x: b.left + half + 2, y: b.top + 4, w: b.w - half - 6, h: b.h - 6 };
    w.rect = clampRect(w.rect || defaultRect(w.o));
    return w.rect;
}

const place = (box, r) => Object.assign(box.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });

// 창 모양 단추 그림 (글꼴에 없는 기호 대신 작은 SVG)
const SVG = {
    max: '<path d="M2 6V2.5h3.5M12.5 2.5H16V6M16 12v3.5h-3.5M5.5 15.5H2V12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    normal: '<rect x="2" y="5" width="10.5" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 5V3h10v9.5h-3" fill="none" stroke="currentColor" stroke-width="1.5"/>',
    min: '<path d="M4 13.5h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    close: '<path d="M4.5 4.5l9 9M13.5 4.5l-9 9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
};
function svgBtn(kind, title, onclick) {
    const b = el(`button.dw-btn.dw-btn-${kind}`, { type: 'button', title, 'aria-label': title, onclick });
    b.innerHTML = `<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">${SVG[kind]}</svg>`;   // 고정 그림만
    return b;
}

// 쪽지·AI 로 보내기 (필요할 때만 불러 처음 화면이 무거워지지 않게). 쪽지는 💬 메신저의 '✉ 새 쪽지' 칸에 붙여 둠 (0.6.136)
export async function sendFiles(files, opts = {}) {
    if (!files.length) return;
    (await import('./views/messenger.js')).writeWithFiles(files, opts.people || []);
}
export async function attachFiles(files) {
    const { attachDeskFile } = await import('./aidock.js');
    for (const f of files) attachDeskFile({ path: f.path, name: f.name });
}

const unsavedNote = w => { if (w.o.unsaved?.()) toast('저장하지 않은 고침은 쪽지·AI 에 들어가지 않아요. 먼저 저장해 주세요.', 'info', 6000); };

// 위 가운데 아이콘·위쪽 탭의 오른쪽 클릭 메뉴
export function winMenu(w, e) {
    e.preventDefault();
    showMenu(e.clientX, e.clientY, menuItems(w));
}
function menuItems(w) {
    const f = w.file;
    const carry = f ? filesToCarry(f) : [];
    const items = [];
    if (f) {
        items.push({ label: isPicked(f.path) ? '✓ 체크 풀기' : '✓ 체크하기', onclick: () => { if (togglePick(f)) unsavedNote(w); } });
        items.push({ label: carry.length > 1 ? `✉ 쪽지로 보내기 (체크한 ${carry.length}개)` : '✉ 쪽지로 보내기…', onclick: () => { unsavedNote(w); sendFiles(carry); } });
        items.push({ label: carry.length > 1 ? `📎 AI 채팅에 첨부 (${carry.length}개)` : '📎 AI 채팅에 첨부', onclick: () => attachFiles(carry) });
        items.push('-');
    }
    for (const it of w.o.menu?.() || []) items.push(it);
    items.push({ label: w.min ? '창 다시 보기' : '접기 (위쪽 탭에 남음)', onclick: () => { if (w.min) { w.restore(); w.focus(); } else w.minimize(); } });
    items.push({ label: '창 닫기', onclick: () => w.requestClose() });
    return items;
}

// openWin({ id?, title, body(요소), file?, kind?('doc'|'folder'), wide?, mode?, modeKey?, menu?(), unsaved?(),
//           onFocus?(), onMode?(mode|'min'), onRequestClose?(), onDestroy?(), send?() })
// tool: 머리 오른쪽 [✉ 보내기] 앞에 둘 단추 하나 (한글 미리보기 [✎ 고치기], hwp/viewmode.js)
// toEval: 수행평가로 보내기 (이름이 평가·활동지 같으면 단추, 아니면 ⋯ 메뉴)
// send: 머리 오른쪽 [✉ 보내기] (선생님 12-09 "그냥 보내기는 항상") — 어떤 문서 창에서나 새 쪽지 칸에 붙여 엶
// 창.setAction(요소|null): 머리 아래 한 줄 (쪽지 첨부·쪽지로 만든 문서면 [↩ 쪽지로] [↩ 답장에 첨부], docback.js)
export function openWin(o) {
    const id = o.id || `w${++seq}`;
    const old = wins.get(id);
    if (old) { old.restore(); old.focus(); return old; }
    let mode = o.mode || 'normal';
    try { if (o.modeKey) mode = localStorage.getItem(o.modeKey) || mode; } catch (e) { /* 기본 */ }
    if (!['normal', 'left', 'right', 'max'].includes(mode)) mode = 'normal';
    if (isNarrow() || bounds().w < 900) mode = 'max';

    const titleEl = el('span.dw-title');
    const handle = el('button.dw-handle', { type: 'button' });
    const modeBtns = el('div.dw-btns');
    const sendBtn = o.send ? el('button.dw-send', { type: 'button', title: '이 문서를 붙여 쪽지 쓰기 — 고친 내용은 먼저 저장, 받는 분·다른 첨부를 더한 뒤 [보내기]', onclick: () => o.send() }, '✉ 보내기') : null;
    // [수행평가로] (12-28): 이름이 평가·활동지 같은 문서에만 단추로, 나머지는 ⋯ 메뉴에 (단추가 늘지 않게)
    const evalBtn = o.toEval && EVAL_NAME.test(o.iconName || '') ? el('button.dw-send', { type: 'button', title: '이 문서로 수행평가 만들기 — 과목과 평가를 골라 두고, AI 가 문항을 학생 답 칸과 채점 기준표로 바꿔요', onclick: () => o.toEval() }, '수행평가로') : null;
    const more = o.kind && o.kind !== 'doc' ? null : moreButton(() => menuItems(w), '이 문서로 할 일 더 보기', '.dw-more');
    const head = el('div.dw-head', el('div.dw-left', titleEl), handle, modeBtns);
    const bodyBox = el('div.dw-body');
    const actBar = el('div.dw-act', { hidden: true });   // 0.6.146 머리 아래 한 줄 (쪽지 첨부·쪽지로 만든 문서면 [↩ 쪽지로] [↩ 답장에 첨부])
    const grips = ['e', 's', 'w', 'se', 'sw'].map(d => el(`div.dw-grip.dw-grip-${d}`, { dataset: { dir: d }, 'aria-hidden': 'true' }));
    const box = el(`div.dw.dw-${o.kind || 'doc'}`, { role: 'dialog', tabIndex: -1 }, head, actBar, bodyBox, ...grips);
    bodyBox.append(o.body);

    const w = {
        id, o, box, mode, rect: null, min: false, file: o.file || null, title: '',
        setTitle(t) { w.title = String(t || ''); titleEl.textContent = w.title; titleEl.title = w.title; box.setAttribute('aria-label', w.title); changed(); },
        setFile(f) { w.file = f && f.path ? f : null; drawHandle(); changed(); },
        setAction(node) { clear(actBar, node || null); actBar.hidden = !node; },
        apply() { if (!w.min) { place(box, rectOf(w)); drawBtns(); } },
        setMode(m, remember = true) {   // remember=false: 잠깐 옆으로 비킬 때 (F3 정리 팝업) 다음에 열 모양은 그대로
            w.mode = m;
            try { if (o.modeKey && remember) localStorage.setItem(o.modeKey, m); } catch (e) { /* 무시 */ }
            w.apply();
            o.onMode?.(m);
            changed();
        },
        focus() {
            if (w.min) return;
            box.style.zIndex = String(++zTop);
            if (focused !== w) {
                focused?.box.classList.remove('focus');
                focused = w;
            }
            box.classList.add('focus');
            changed();
        },
        minimize() {
            if (w.min) return;
            w.min = true;
            box.hidden = true;
            box.classList.remove('focus');
            if (focused === w) { focused = null; blurFloatTabs(); }
            o.onMode?.('min');
            changed();
        },
        restore() {
            if (!w.min) return;
            w.min = false;
            box.hidden = false;
            w.apply();
            o.onMode?.(w.mode);
            changed();
            o.onRestore?.();
        },
        requestClose() { if (o.onRequestClose) o.onRequestClose(); else w.destroy(); },
        destroy() {
            if (!wins.has(id)) return;
            wins.delete(id);
            offPicks();
            box.remove();
            if (focused === w) focused = null;
            o.onDestroy?.();
            changed();
        },
    };

    // 위 가운데 아이콘: 한 번 누르면 체크, 오른쪽 클릭 메뉴, 끌면 쪽지·AI 로
    const drawHandle = () => {
        const f = w.file;
        const on = !!f && isPicked(f.path);
        handle.classList.toggle('on', on);
        handle.classList.toggle('no-file', !f);
        handle.setAttribute('aria-pressed', String(on));
        const tip = o.kind === 'folder' ? '업무 폴더 찾기 창'
            : f ? `${on ? '체크됨 ✓ — 다시 누르면 풀기' : '누르면 체크 ✓ (여러 개 가능)'}\n끌어서 💬 메신저에 놓으면 쪽지 보내기 · 오른쪽 클릭 = 메뉴`
            : '업무 폴더에 저장한 뒤에 체크·보내기를 할 수 있어요';
        handle.title = tip;
        handle.setAttribute('aria-label', tip);
        clear(handle, o.kind === 'folder' ? el('span.dw-folder-ico', '📂') : fileIcon(f?.ext || f?.name || o.iconName || w.title),
            el('span.dw-check', { 'aria-hidden': 'true' }, '✓'));
    };
    const offPicks = onPicks(drawHandle);
    handle.addEventListener('click', e => {
        e.stopPropagation();
        if (o.kind === 'folder') return;
        if (!w.file) { toast('업무 폴더 파일만 체크할 수 있어요. 만든 문서는 창 오른쪽 위 [✉ 보내기]로 쪽지에 붙여요', 'info', 6000); return; }
        if (togglePick(w.file)) unsavedNote(w);
    });
    handle.addEventListener('contextmenu', e => { if (o.kind !== 'folder') winMenu(w, e); });
    if (o.kind !== 'folder') {
        makeDeskFileDraggable(handle, { getFile: () => w.file, getFiles: () => (w.file ? filesToCarry(w.file) : []), onStart: () => unsavedNote(w) });
    }

    const drawBtns = () => {
        const isMax = w.mode === 'max';
        clear(modeBtns, o.tool || null, sendBtn, evalBtn, more,
            svgBtn(isMax ? 'normal' : 'max', isMax ? '원래 크기로' : '전체 화면', () => w.setMode(isMax ? 'normal' : 'max')),
            svgBtn('min', '접기 (위쪽 탭에 남음)', () => w.minimize()),
            svgBtn('close', '닫기', () => w.requestClose()));
        box.classList.toggle('dw-snapped', w.mode !== 'normal');
    };

    // 머리 끌어 옮기기 (화면 끝에 대면 반쪽·전체)
    head.addEventListener('pointerdown', e => {
        if (e.button !== 0 || e.target.closest('button')) return;
        e.preventDefault();
        const sx = e.clientX, sy = e.clientY;
        let r0 = rectOf(w);
        const before = w.mode === 'normal' ? { ...r0 } : w.rect;   // 반쪽·전체에 붙였다 풀면 끌기 전 자리·크기로
        let moved = false;
        let snap = null;
        const move = ev => {
            const dx = ev.clientX - sx, dy = ev.clientY - sy;
            if (!moved && Math.abs(dx) + Math.abs(dy) < 5) return;
            if (!moved) {
                moved = true;
                document.body.classList.add('dw-moving');
                if (w.mode !== 'normal') {   // 붙어 있던 창을 끌면 보통 크기로 풀며 마우스 밑에
                    const nr = w.rect || defaultRect(o);
                    const ratio = (sx - r0.x) / Math.max(1, r0.w);
                    r0 = { ...nr, x: sx - nr.w * ratio, y: sy - 18 };
                    w.mode = 'normal';
                    drawBtns();
                    o.onMode?.('normal');
                }
            }
            w.rect = clampRect({ ...r0, x: r0.x + dx, y: r0.y + dy });
            place(box, w.rect);
            const b = bounds();
            snap = ev.clientX <= b.left + SNAP ? 'left' : ev.clientX >= b.right - SNAP ? 'right' : ev.clientY <= b.top + SNAP ? 'max' : null;
            showSnap(snap);
        };
        const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            document.body.classList.remove('dw-moving');
            showSnap(null);
            if (snap) { if (before) w.rect = before; w.setMode(snap); }
            else if (moved) { try { if (o.modeKey) localStorage.setItem(o.modeKey, 'normal'); } catch (err) { /* 무시 */ } changed(); }
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
    });
    head.addEventListener('dblclick', e => { if (!e.target.closest('button')) w.setMode(w.mode === 'max' ? 'normal' : 'max'); });

    // 가장자리·모서리 끌어 크기 조절
    for (const g of grips) {
        g.addEventListener('pointerdown', e => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            const dir = g.dataset.dir;
            const sx = e.clientX, sy = e.clientY;
            const r0 = { ...rectOf(w) };
            document.body.classList.add('dw-moving');
            if (w.mode !== 'normal') { w.mode = 'normal'; drawBtns(); o.onMode?.('normal'); }
            const move = ev => {
                const dx = ev.clientX - sx, dy = ev.clientY - sy;
                const r = { ...r0 };
                if (dir.includes('e')) r.w = Math.max(MIN_W, r0.w + dx);
                if (dir.includes('s')) r.h = Math.max(MIN_H, r0.h + dy);
                if (dir.includes('w')) { r.w = Math.max(MIN_W, r0.w - dx); r.x = r0.x + r0.w - r.w; }
                w.rect = clampRect(r);
                place(box, w.rect);
            };
            const up = () => {
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', up);
                window.removeEventListener('pointercancel', up);
                document.body.classList.remove('dw-moving');
                changed();
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
            window.addEventListener('pointercancel', up);
        });
    }

    // 창 안을 누르면 맨 앞으로 (AI 채팅창·한글 편집기 도우미도 이 문서를 봄)
    box.addEventListener('pointerdown', () => {
        w.focus();
        o.onFocus?.();
    }, true);

    wins.set(id, w);
    getLayer().append(box);
    w.setTitle(o.title);
    drawHandle();
    w.apply();
    w.focus();
    o.onMode?.(w.mode);
    return w;
}

function showSnap(mode) {
    if (!snapBox) return;
    if (!mode) { snapBox.hidden = true; return; }
    place(snapBox, rectOf({ mode, o: {} }));
    snapBox.hidden = false;
}

// 창 밖(아래 탭 화면)을 누르면 창 강조를 풂 — AI 채팅창·위쪽 탭·메뉴·팝업은 그대로
document.addEventListener('pointerdown', e => {
    const t = e.target;
    if (!focused || !t?.closest || t.closest('.dw, #dw-strip, #tabs, #drop-bar, #dock, #dock-rail, .ctx-menu, .modal-back, #toasts')) return;
    focused.box.classList.remove('focus');
    focused = null;
    blurFloatTabs();
    changed();
}, true);

// 화면 크기·AI 채팅창이 바뀌면 붙은 창·보통 창을 다시 맞춤
let fitTimer = null;
const refit = () => { clearTimeout(fitTimer); fitTimer = setTimeout(() => { for (const w of wins.values()) w.apply(); }, 60); };
window.addEventListener('resize', refit);
const mainEl = document.getElementById('main');
if (mainEl && 'ResizeObserver' in window) new ResizeObserver(refit).observe(mainEl);

// ---------------------------------------------------------------- 탭 → 떠 있는 창 (shell.js float 탭)
const guardedSend = tab => async () => {
    try { await (await import('./docback.js')).sendTab(tab); } catch (e) { toast(e.message || String(e), 'error', 6000); }
};
const EVAL_NAME = /수행|평가|활동지|학습지|탐구/;
const canEval = tab => /\.(hwpx?|docx|pdf|txt)$/i.test(tab.file?.name || tab.head.title || '') && (!!tab.file || typeof tab.spec.place === 'function');
const evalSend = tab => async () => {
    try { await (await import('./views/exam.js')).sendTabToEval(tab); } catch (e) { toast(e.message || String(e), 'error', 6000); }
};
setFloatHost({
    attach(tab) {
        tab.win = openWin({
            title: tab.head.title || '',
            file: tab.file,
            body: tab.pane,
            mode: tab.spec.winMode,   // 폴더 찾기 창이 반쪽이면 문서는 남은 반쪽에 (files.js)
            wide: tab.view === 'documents',
            iconName: tab.file?.name || tab.head.title,
            unsaved: () => !!tab.spec.unsaved?.(),
            onFocus: () => focusFloatTab(tab.id),
            onRequestClose: () => closeTab(tab.id),
            toEval: canEval(tab) ? evalSend(tab) : null,
            menu: () => [...(canEval(tab) ? [{ label: '수행평가로 보내기…', onclick: evalSend(tab) }] : []), { label: tab.view === 'documents' ? '⇲ 문서 작성 탭으로 옮기기' : '⇲ 탭으로 옮기기', onclick: () => dockTab(tab.id) }],
            // 업무 폴더 파일이거나 저장 자리를 아는 편집기(만든 문서 포함)면 늘 [✉ 보내기] (docback.js)
            send: tab.file || typeof tab.spec.place === 'function' ? guardedSend(tab) : null,
            tool: tab.spec.headTool?.() || null,
        });
        if (tab.winAction) tab.win.setAction(tab.winAction());   // 탭으로 옮겼다 다시 띄워도 (msgattach.js)
    },
    detach(tab) {
        const w = tab.win;
        tab.win = null;
        tab.spec.onUnfloat?.();   // 창 머리 단추가 사라지므로 (한글 미리보기는 고치기 상태로)
        w?.destroy();
    },
    focus(tab) {
        tab.win?.restore();
        tab.win?.focus();
    },
}, (e, tab) => {
    if (isNarrow()) return;
    e.preventDefault();
    showMenu(e.clientX, e.clientY, [
        { label: '⧉ 떠 있는 창으로 보기', onclick: () => floatTab(tab.id) },
        { label: '탭 닫기', onclick: () => closeTab(tab.id) },
    ]);
});
