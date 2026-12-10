// ✎ 한글 편집기 (0.6.46, 선생님 "경량 한글 편집 프로그램", "오른쪽에 편집 기능 막대"): hwp·hwpx 를 쪽 모양 그대로 보고
// 글·표 칸을 눌러 고친 뒤 새 이름으로 저장. 엔진은 rhwp(MIT, 브라우저 안 WASM) — 문서는 이 PC 밖으로 나가지 않음.
// - 여는 곳: 문서 작성의 [양식에서 시작]·[내 PC 파일]·만든 문서, 파일 탐색기·AI 채팅창의 업무 폴더 한글 파일.
// - 저장: 원본은 그대로. 업무 폴더 파일은 같은 폴더에 '이름_고침.hwp', 나머지는 '만든 문서' 에 (desk/api/hwpedit.py).
// - 오른쪽 AI 채팅창: 고른 칸을 같이 보고 다듬기·빈칸 채우기 → [칸에 넣기] 를 눌러야 문서에 들어감 (aidock.js setDockHelper).
import { api } from '../api.js';
import { el, clear, toast, guarded, download, makeDraggable, errorState, askConfirm } from '../ui.js';
import { openTab, closeTab, on, emit, activeTabInfo, showTabWhere } from '../shell.js';
import { setDockHelper } from '../aidock.js';
import * as C from '../hwp/caret.js';
import * as S from '../hwp/selection.js';
import * as CB from '../hwp/cellblock.js';
import * as BL from './hwpblock.js';
import * as MN from './hwpmenu.js';
import * as TT from './hwptext.js';
import * as PN from './hwppanel.js';
import * as TX from '../hwp/textops.js'; import * as RD from '../hwp/rowdel.js';
import { shrinkHwpx, SHRINK_SIDE } from '../hwp/shrink.js';
import { loadRhwp, scopeSvgIds, pageSlots, readSlot, writeSlot, slotLabel, charProps, paraProps, indentProps, rulerMarks, rulerProps, pxToPt, PARA_UNIT_PER_PT, applyChar, applyPara, hasMerged, TABLE, PIC, HU_PER_CM } from '../hwp/core.js';
import { cellMap } from '../hwp/docput.js';
import { tabSource } from '../memoctx.js';
import { patchSvg, sameLineYs } from '../hwp/svgpatch.js';
import { answerToDoc, writeBlocks, writeMany } from '../hwp/bodyput.js';
import { toSessionEntry, entryKey, entryToSrc, entryAfterSave, loadSession, saveSession } from '../hwp/session.js';
import { bindDropZone } from '../filedrag.js';
import { mountShelf } from './hwpstart.js';
import { placeButton, syncPlace } from './hwpplace.js';
import { viewKeyOk, viewHint, viewButton, drawViewButton } from '../hwp/viewmode.js';

const COLORS = [['#000000', '검정'], ['#c0392b', '빨강'], ['#1f4e79', '파랑'], ['#00875a', '초록'], ['#7f7f7f', '회색']];
// 사진 파일 → { bytes, ext, w, h, note }. 한글이 읽는 png·jpg·gif·bmp 는 그대로(줄이기를 켰고 큰 것만 jpg 로 줄임), 그 밖(webp 등)은 png 로 바꿈
async function readPicture(file, shrink) {
    const type = file.type || '';
    const raw = new Uint8Array(await file.arrayBuffer());
    let bmp;
    try { bmp = await createImageBitmap(file); } catch { throw new Error('사진을 읽지 못했어요. png·jpg·gif·bmp·webp 파일인지 확인하세요.'); }
    const w = bmp.width, h = bmp.height;
    const native = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/bmp': 'bmp' }[type];
    const big = Math.max(w, h) > 1600 || raw.length > 1.5 * 1024 * 1024;
    if (native && !(shrink && big && native !== 'gif')) { bmp.close?.(); return { bytes: raw, ext: native, w, h, note: `${w}×${h}` }; }
    const k = shrink ? Math.min(1, 1600 / Math.max(w, h)) : 1, cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    const g = c.getContext('2d');
    const asJpg = shrink && native !== 'png' || (shrink && big);
    if (asJpg) { g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch); }   // 투명한 곳은 흰색 (jpg 는 투명이 없음)
    g.drawImage(bmp, 0, 0, cw, ch);
    bmp.close?.();
    const blob = await new Promise(r => c.toBlob(r, asJpg ? 'image/jpeg' : 'image/png', 0.85));
    if (!blob) throw new Error('사진을 바꾸지 못했어요.');
    return { bytes: new Uint8Array(await blob.arrayBuffer()), ext: asJpg ? 'jpg' : 'png', w: cw, h: ch, note: `${cw}×${ch}${k < 1 ? ', 줄여서' : ''}` };
}

const editors = new Map();   // 탭 id → 편집기 (AI 채팅창이 지금 탭의 고른 칸을 알게)
let seq = 0;
const openIds = new Map();   // 파일 키 → 탭 id
const tabEntries = new Map();   // 탭 id → 다시 열 때 복원할 문서 정보 (0.6.77)
let lastActiveEditorId = null;
let restored = false;
let restoring = false;
const storage = () => { try { return window.localStorage; } catch { return null; } };
function persistSession() {
    if (!restored || restoring) return;
    const activeEntry = lastActiveEditorId ? tabEntries.get(lastActiveEditorId) : null;
    saveSession(storage(), [...tabEntries.values()], entryKey(activeEntry));
}
function updateTabEntry(id, entry) {
    const prevKey = entryKey(tabEntries.get(id));
    if (prevKey && openIds.get(prevKey) === id) openIds.delete(prevKey);
    const nextKey = entryKey(entry);
    if (entry && nextKey) {
        tabEntries.set(id, entry);
        openIds.set(nextKey, id);
    } else {
        tabEntries.delete(id);
    }
    persistSession();
}
// 편집 막대 자리: 'left'(문서 왼쪽, 기본 — 선생님 "왼쪽 배치가 더 나은 것 같다") | 'top'(문서 위, 한글 리본처럼) | 'right'
const BAR_KEY = 'desk.hwp.bar';
const PLACES = [['left', '왼쪽'], ['top', '위'], ['right', '오른쪽']];
const barPlace = () => { try { const v = localStorage.getItem(BAR_KEY); return v === 'top' || v === 'right' ? v : 'left'; } catch { return 'left'; } };

// 단추 그림 (한글 도구 상자와 비슷한 모양, 선 그림 SVG)
let uidSeq = 0;
const AUTO_KEY = 'hwpAutoSave';
const autoOn = () => { try { return localStorage.getItem(AUTO_KEY) !== 'off'; } catch { return true; } };
// 0.6.60 '그림 줄여서 저장' (기본 끔 = 원본 그림 그대로). hwpx 만
const SHRINK_KEY = 'hwpShrinkPictures';
const shrinkOn = () => { try { return localStorage.getItem(SHRINK_KEY) === 'on'; } catch { return false; } };
const mb = n => `${(n / 1024 / 1024).toFixed(1)}MB`;
// 판 기록에 보이는 때: 오늘이면 '오늘 14:32', 아니면 '12월 1일 14:32'
function whenText(iso) {
    const d = new Date(iso), now = new Date();
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (d.toDateString() === now.toDateString()) return `오늘 ${hm}`;
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return `어제 ${hm}`;
    return `${d.getMonth() + 1}월 ${d.getDate()}일 ${hm}`;
}
// 한글 '본문과의 배치' 이름 (0.6.116)
const WRAP_NAMES = [
    ['char', '글자처럼 취급', '글자 하나처럼 줄 안에 — 글을 쓰면 함께 움직여요'],
    ['Square', '어울림', '그림 둘레로 글이 비켜 흘러요'],
    ['TopAndBottom', '자리 차지', '그림 높이만큼 줄을 차지해 글이 위·아래로만'],
    ['BehindText', '글 뒤로', '글 밑에 깔려요 (배경·도장)'],
    ['InFrontOfText', '글 앞으로', '글 위에 자유롭게 겹쳐 놓아요'],
];

const SVG = {
    history: '<path d="M4 10a6 6 0 1 0 2-4.5"/><path d="M3 3v4h4"/><path d="M10 7v3.5l2.5 1.5"/>',
    save: '<path d="M4 3h10l3 3v11H4z"/><path d="M7 3v4h6V3M7 17v-5h7v5"/>',
    down: '<path d="M10 3v10M6 9l4 4 4-4M4 17h12"/>',
    undo: '<path d="M7 6H13a4 4 0 0 1 0 8H8"/><path d="M9 3 6 6l3 3"/>',
    redo: '<path d="M13 6H7a4 4 0 0 0 0 8h5"/><path d="M11 3l3 3-3 3"/>',
    open: '<path d="M3 6V4h5l2 2h7v10H3z"/>',
    edit: '<path d="M4 16l1-4 8-8 3 3-8 8z"/><path d="M11 6l3 3"/>',
    ai: '<path d="M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6z"/>',
    justify: '<path d="M3 5h14M3 9h14M3 13h14M3 17h14"/>',
    left: '<path d="M3 5h14M3 9h9M3 13h14M3 17h9"/>',
    center: '<path d="M3 5h14M5.5 9h9M3 13h14M5.5 17h9"/>',
    right: '<path d="M3 5h14M8 9h9M3 13h14M8 17h9"/>',
    table: '<rect x="3" y="4" width="14" height="12"/><path d="M3 8h14M3 12h14M8 4v12M12.5 4v12"/>',
    rowAdd: '<rect x="3" y="3" width="14" height="8"/><path d="M3 7h14M10 13v5M7.5 15.5h5"/>',
    rowDel: '<rect x="3" y="3" width="14" height="8"/><path d="M3 7h14M7.5 15.5h5"/>',
    colAdd: '<rect x="3" y="3" width="8" height="14"/><path d="M7 3v14M13 10h5M15.5 7.5v5"/>',
    colDel: '<rect x="3" y="3" width="8" height="14"/><path d="M7 3v14M13 10h5"/>',
    split: '<rect x="3" y="4" width="14" height="12"/><path d="M10 4v12M6.5 10H3M13.5 10H17"/>',
    eqw: '<rect x="3" y="5" width="14" height="10"/><path d="M8 5v10M12.5 5v10"/>',
    eqh: '<rect x="3" y="3" width="14" height="14"/><path d="M3 8h14M3 12.5h14"/>',
    fill: '<rect x="3" y="3" width="14" height="14" rx="1"/><path d="M3 11l8-8h6v6l-8 8" fill="currentColor" fill-opacity=".25"/>',
    vtop: '<rect x="3" y="3" width="14" height="14" rx="1"/><path d="M6 6.5h8M6 9.5h8"/>',
    vmid: '<rect x="3" y="3" width="14" height="14" rx="1"/><path d="M6 8.5h8M6 11.5h8"/>',
    vbot: '<rect x="3" y="3" width="14" height="14" rx="1"/><path d="M6 10.5h8M6 13.5h8"/>',
    merge: '<rect x="3" y="5" width="14" height="10"/><path d="M6 10h8M8 8l-2 2 2 2M12 8l2 2-2 2"/>',
    indent: '<path d="M8 4h9M3 8h14M3 12h14M3 16h14"/><path d="M3 2.5l2.5 1.5L3 5.5"/>',
    outdent: '<path d="M3 4h14M8 8h9M8 12h9M8 16h9"/><path d="M5.5 10.5 3 12l2.5 1.5"/>',
    marginMore: '<path d="M9 5h8M9 9h8M9 13h8M9 17h8"/><path d="M3 8l3 3-3 3"/>',
    marginLess: '<path d="M9 5h8M9 9h8M9 13h8M9 17h8"/><path d="M6 8l-3 3 3 3"/>',
    find: '<circle cx="9" cy="9" r="5"/><path d="M13 13l4 4"/>',
    replace: '<circle cx="8" cy="8" r="4.5"/><path d="M11.5 11.5l2.5 2.5"/><path d="M12 4h5M14.5 1.5V6.5"/>',
    brush: '<path d="M4 4h10v4H4z"/><path d="M14 6h2v4h-7v3"/><path d="M8 13h2v5H8z"/>',
    mark: '<path d="M5 13l7-8 3 3-8 7z"/><path d="M5 13l-1.5 3.5L7 15"/><path d="M3 18h14" stroke-width="2.5" stroke="#f5c400"/>',
    numList: '<path d="M8 5h9M8 10h9M8 15h9"/><path d="M3 4h1.5v3M2.8 7h2.4M2.7 12.2c.3-.8 2.2-.8 2.2.3 0 .9-2.3 1.4-2.3 2.5h2.4"/>',
    bulList: '<path d="M8 5h9M8 10h9M8 15h9"/><circle cx="3.8" cy="5" r="1.3" fill="currentColor"/><circle cx="3.8" cy="10" r="1.3" fill="currentColor"/><circle cx="3.8" cy="15" r="1.3" fill="currentColor"/>',
    pic: '<rect x="3" y="4" width="14" height="12" rx="1"/><circle cx="7.5" cy="8.5" r="1.5"/><path d="M3 14l4.5-4 3.5 3 2.5-2 3.5 3"/>',
    pageBreak: '<path d="M5 2v5h10V2M5 18v-5h10v5"/><path d="M2 10h3M7 10h2M11 10h2M15 10h3" />',
};
const icon = (name) => { const s = el('span.hwp-ico'); s.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true">${SVG[name]}</svg>`; return s; };

// 한글 기본 단축키 (e.code 로 봄 — 한글 입력 상태여도 같은 글쇠로 알아듣게)
const KEYS = [
    ['파일', [['Alt+S · Ctrl+S', '저장 (원본은 그대로, _고침 새 파일)'], ['Alt+V', '다른 이름으로 저장 (내 PC 로 받기)'], ['Alt+O', '내 PC 에서 불러오기']]],
    ['편집', [['드래그 · Shift+방향키', '글자 범위 고르기 (두 번 누르면 낱말, 세 번 누르면 문단)'], ['Ctrl+C · X · V', '고른 글 복사 · 잘라내기 · 붙여넣기'], ['Ctrl+A', '칸(또는 본문) 전체 고르기'], ['Ctrl+Z', '되돌리기'], ['Ctrl+Shift+Z', '다시 실행'], ['Enter · F2', '고른 칸 고치기'], ['Tab · Shift+Tab', '다음 칸 · 앞 칸'], ['Ctrl+F · Ctrl+F2', '찾기 (작은 창, Enter = 다음)'], ['Ctrl+H', '찾아 바꾸기'], ['Alt+C', '모양 복사 (고른 것 없으면 기억, 고르면 입힘)'], ['Esc', '닫기·고르기 풀기']]],
    ['글자', [['Alt+L', '글자 모양'], ['Ctrl+B', '진하게'], ['Ctrl+I', '기울임'], ['Ctrl+U', '밑줄'], ['Alt+Shift+E · Ctrl+]', '글자 크게'], ['Alt+Shift+R · Ctrl+[', '글자 작게'], ['Alt+Shift+N', '형광펜 (다시 누르면 지움)']]],
    ['문단', [['Alt+T', '문단 모양'], ['Ctrl+Shift+M', '양쪽 정렬'], ['Ctrl+Shift+L', '왼쪽 정렬'], ['Ctrl+Shift+C', '가운데 정렬'], ['Ctrl+Shift+R', '오른쪽 정렬'],
        ['Ctrl+F6', '첫 줄 들여쓰기'], ['Ctrl+F5', '첫 줄 내어쓰기'], ['Ctrl+Alt+F6', '왼쪽 여백 늘리기'], ['Ctrl+Alt+F5', '왼쪽 여백 줄이기'], ['Ctrl+Enter (본문)', '쪽 나누기'], ['Ctrl+Shift+Insert', '문단 번호'], ['Ctrl+Shift+Delete', '글머리표']]],
    ['표', [['Ctrl+M', '표 만들기'], ['Alt+Insert', '줄·칸 추가'], ['Alt+Delete', '줄·칸 지우기'], ['Ctrl+Enter (표 칸)', '아래에 줄 추가'],
        ['F5', '칸 블록 (두 번: 방향키로 넓히기, 세 번: 표 전체) · 칸을 끌어도 블록'], ['블록 → M · S', '셀 합치기 · 셀 나누기'], ['블록 → W · H', '셀 너비 · 높이를 같게'],
        ['블록 → C', '칸 배경색'], ['블록 → Delete', '고른 칸 글 지우기'], ['블록 → Ctrl+방향키', '칸 크기 (표도 커짐)'], ['블록 → Alt+방향키', '칸 크기 (표 크기 그대로)']]],
    ['빠른 메뉴', [['마우스 오른쪽', '누른 곳(글·표 칸·칸 블록·사진)에 맞는 메뉴']]],
    ['사진 (누른 뒤)', [['두 번 누르기 · Enter', '개체 속성 (크기·배치·자리·여백)'], ['사진 파일 끌어 놓기', '놓은 자리에 넣기'], ['끌기', '놓은 자리로 (다른 쪽으로도)'], ['방향키 · Shift+방향키', '조금씩 옮기기'], ['PageDown · PageUp', '다음·앞 쪽 같은 자리로'], ['Delete', '지우기'], ['Esc', '끄는 중 취소 · 고르기 풀기']]],
];

// 다시 열 때 이전에 열어 두었던 문서 탭을 순서대로 복원 (비활성 탭은 누를 때 불러와 시작이 느려지지 않게, 0.6.77)
export function restoreHwpTabs({ activate = true } = {}) {
    if (restored) return false;
    restored = true;
    const saved = loadSession(storage());
    if (!saved.tabs.length) return false;
    restoring = true;
    let activeId = null;
    try {
        for (const entry of saved.tabs) {
            const src = entryToSrc(entry);
            if (!src) continue;
            const k = entryKey(entry);
            openHwpEditor({ ...src, background: true, lazy: true, restored: true });
            const id = k ? openIds.get(k) : null;
            if (k && k === saved.active && id) activeId = id;
        }
    } finally {
        restoring = false;
    }
    if (activate && activeId) {
        showTabWhere(t => t.id === activeId);
    } else if (activeId) {
        lastActiveEditorId = activeId;
    }
    persistSession();
    return true;
}

// 업무 폴더 파일(path)·만든 문서(output)·이미 가진 바이트(bytes) 중 하나로 열기
export async function openHwpEditor(src) {
    if (!src.restored) restoreHwpTabs({ activate: false });
    const name = src.name || (src.path || src.output || '').split('/').pop();
    const entry = toSessionEntry({ ...src, name });
    // 탭 id 에는 파일 이름·경로를 넣지 않음 (사용 기록에 남지 않게, 리뷰 반영). 같은 파일은 열린 탭을 다시 씀
    const srcKey = entryKey(entry);
    const id = (srcKey && openIds.get(srcKey)) || `hwpedit-${++seq}`;
    if (srcKey) openIds.set(srcKey, id);
    if (entry && !tabEntries.has(id)) tabEntries.set(id, entry);
    const doc = src.path
        ? (src.copy ? { key: `copy:${src.path}`, path: src.path, title: `${name} (복사본)` } : { key: src.path, path: src.path, title: name })
        : src.output ? { key: `output:${src.output}`, path: '', title: name }
        : { key: `local:${name}`, path: '', title: name };
    // 0.6.136 src.float: 파일 화면에서 열면 떠 있는 문서 창 (docwin.js). 탭 머리 오른쪽 클릭으로도 창으로 띄울 수 있음
    const tab = openTab({ id, title: `✎ ${name}`, wide: true, view: 'documents', doc, background: !!src.background,
        float: !!src.float && !src.background, floatable: true, winMode: src.winMode,
        file: src.path && !src.copy ? { path: src.path, name, ext: (name.match(/\.[^.]+$/) || [''])[0] } : null,
        unsaved: () => { const ed = editors.get(id); return !!(ed && (ed.dirty || ed.pendingApply)); },
        save: () => editors.get(id)?.save(),   // 0.6.146 쪽지 [↩ 답장에 붙이기]·보내기 전에 고친 내용 저장 (views/msgattach.js)
        place: () => editors.get(id)?.placeRef() || null,   // D-a 저장된 자리 {path}·{output} — 만든 문서도 쪽지에 붙게
        // 12-09 미리보기([열기]로 띄운 창)면 머리에 [✎ 고치기] (hwp/viewmode.js). 처음부터 고치려고 연 문서는 단추 없음
        viewBtn: src.view ? viewButton(() => editors.get(id)) : null,
        headTool() { return this.viewBtn; },
        onUnfloat: () => { if (editors.get(id)?.viewing) editors.get(id).setViewing(false); },
        // B3: 브라우저 확인 상자 대신 앱 확인 창. 묻는 동안은 닫지 않고, [저장 안 하고 닫기]면 다시 닫음
        beforeClose: () => {
            const ed = editors.get(id);
            if (!ed || !(ed.dirty || ed.pendingApply) || ed.forceClose) return true;
            askConfirm(`'${ed.savedName || name}' 에 저장하지 않은 고침이 있습니다.\n닫으면 고친 내용이 사라집니다.`,
                { title: '저장하지 않은 고침이 있어요', ok: '저장 안 하고 닫기', cancel: '계속 고치기', danger: true })
                .then(yes => { if (yes) { ed.forceClose = true; closeTab(id); } });
            return false;
        },
        onClose: () => {
            editors.get(id)?.dispose();
            editors.delete(id);
            const curKey = entryKey(tabEntries.get(id));
            if (curKey && openIds.get(curKey) === id) openIds.delete(curKey);
            if (srcKey && openIds.get(srcKey) === id) openIds.delete(srcKey);
            tabEntries.delete(id);
            if (lastActiveEditorId === id) lastActiveEditorId = null;
            persistSession();
            syncDock();
        },
        render(pane, tab) { pane.classList.add('hwp-pane'); editors.get(id)?.dispose(); editors.set(id, new Editor(pane, tab, { ...src, name, id })); } });
    if (!src.background) {
        lastActiveEditorId = id;
        editors.get(id)?.ensureLoaded();
    }
    if (!src.view && editors.get(id)?.viewing) editors.get(id).setViewing(false);   // 미리보기로 열어 둔 문서를 고치려고 다시 열면
    persistSession();
    return tab;
}

// 빈 문서 (제목·내용 한 줄씩, 한글 글꼴이 든 hwpx — 저장은 만든 문서로)
export function openBlank() { return openHwpEditor({ blank: true, name: '새 문서.hwpx' }); }

// 0.6.149 문서 작성 메뉴에 들어가면: 이번에 처음이면 새 문서(손대지 않은 새 문서 탭이 있으면 그것), 그 뒤로는 보던 문서 탭
let startedNew = false;
export function openDocHome() {
    restoreHwpTabs({ activate: false });
    const fresh = [...editors.entries()].find(([, ed]) => ed.src.blank && !ed.dirty && !ed.savedName && !ed.tab.float);
    if (!startedNew) {
        startedNew = true;
        if (fresh && showTabWhere(t => t.id === fresh[0])) return;
        openBlank();
        return;
    }
    if (lastActiveEditorId && showTabWhere(t => t.id === lastActiveEditorId)) return;
    if (showTabWhere(t => editors.has(t.id) && !t.float)) return;
    openBlank();
}

// [양식에서 시작] (0.6.54 다시 짬, 선생님 "양식 폴더에 없다고만 나와 직관적이지 않음"):
// 빈 문서·내 PC 파일은 늘, '양식' 폴더(색인 없이 바로 읽음)·업무 폴더의 한글 파일(찾기)·만든 문서. 모두 복사본으로 엶
// 0.6.55 onPick(f) 을 주면 편집기 대신 그 함수로 (문서 작성 'AI 로 채울 서식' 도 같은 목록에서 고름: 빈 문서·만든 문서는 빼고)
export async function pickForm(anchor, { onPick, title } = {}) {
    const r = await api.get('/api/hwpedit/forms');
    if (onPick && !r.forms.length && !(r.recent || []).length) {
        toast(r.folder ? "업무 폴더에 서식으로 쓸 한글 파일이 아직 없어요. [내 PC 파일 올리기]로 골라 주세요."
            : '왼쪽 아래 📂 업무 폴더에서 업무 폴더를 먼저 고르거나 [내 PC 파일 올리기]로 골라 주세요.', 'error', 6000);
        return;
    }
    // 양식 폴더가 비었으면 고를 것 없이 바로 빈 문서에서 쓰기 시작 (선생님 "선택하면 빈 문서에 바로 작성할 수 있게")
    if (!onPick && !r.forms.length) {
        openBlank();
        toast("'양식' 폴더가 비어 있어 빈 문서로 시작했어요. 다 쓴 뒤 왼쪽 [★ 양식으로]를 누르면 다음부터 양식 목록에 나와요.", 'ok', 7000);
        return;
    }
    const close = () => { pop.remove(); document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', esc, true); };
    const outside = e => { if (!pop.contains(e.target)) close(); };
    const esc = e => { if (e.key === 'Escape') close(); };
    const open = src => { close(); openHwpEditor(src); };
    const item = (f, sub) => el('button.hwp-form', { type: 'button', title: f.path,
        onclick: () => { if (onPick) { close(); onPick(f); } else open({ path: f.path, name: f.name, copy: true }); } },
        el('b', f.name), sub ? el('span.small.muted', sub) : null);
    const formDirBtn = () => el('button.btn.small', { type: 'button', onclick: guarded(async () => {
        const x = await api.post('/api/hwpedit/form-dir', {});
        toast(x.opened ? "'양식' 폴더를 열었어요. 서식을 넣고 이 창을 다시 열면 맨 위에 나와요." : "업무 폴더에 '양식' 폴더를 만들었어요.", 'ok', 6000);
    }) }, r.can_open ? "📂 '양식' 폴더 열기" : "'양식' 폴더 만들기");
    const body = el('div.hwp-forms');
    const find = el('input.hwp-find', { type: 'search', placeholder: '업무 폴더의 한글 파일 이름으로 찾기' });
    const draw = () => {
        const q = find.value.trim();
        const hit = f => !q || `${f.name} ${f.dir || ''}`.includes(q);
        const forms = r.forms.filter(hit), recent = r.recent.filter(hit);
        const kids = [];
        if (!r.folder) kids.push(el('p.small.muted', '왼쪽 아래 📂 업무 폴더에서 업무 폴더를 정하면 그 안의 한글 파일도 여기서 바로 고를 수 있어요.'));
        else {
            kids.push(el('h4', `📁 양식 폴더 ${r.forms.length ? `(${r.forms.length})` : ''}`));
            if (forms.length) kids.push(...forms.slice(0, q ? 50 : 20).map(f => item(f, f.year ? `${f.year}학년도` : '')));
            else if (!q) kids.push(el('div.hwp-hint', el('p.small.muted', "아직 비어 있어요. 자주 쓰는 서식을 업무 폴더의 '양식' 폴더에 넣어 두거나, 편집기에서 [양식으로 보관]을 누르면 여기 맨 위에 나와요."), formDirBtn()));
            if (r.recent.length) {
                kids.push(el('h4', q ? `업무 폴더의 한글 파일 — '${q}' ${recent.length}개` : '업무 폴더의 한글 파일 (최근 고친 순)'));
                kids.push(...recent.slice(0, q ? 50 : 12).map(f => item(f, [f.dir, f.year ? `${f.year}학년도` : ''].filter(Boolean).join(' · '))));
                if (!q && r.recent.length > 12) kids.push(el('p.small.muted', `… ${r.recent.length - 12}개 더 — 위 찾기 칸에 이름을 적어 보세요`));
            } else if (!q) kids.push(el('p.small.muted', '업무 폴더에서 읽어 둔 한글 파일이 아직 없어요. 📂 업무 폴더에서 [업무 폴더 읽기 시작]을 누르면 나와요.'));
            if (q && !forms.length && !recent.length) kids.push(el('p.small.muted', `'${q}' 이(가) 이름에 든 한글 파일이 없어요.`));
        }
        if (r.outputs.length && !q && !onPick) {
            kids.push(el('h4', '만든 문서'));
            kids.push(...r.outputs.slice(0, 8).map(o => el('button.hwp-form', { type: 'button', onclick: () => open({ output: o.name }) }, el('b', o.name), el('span.small.muted', o.at))));
        }
        clear(body, ...kids);
    };
    find.addEventListener('input', draw);
    const popHead = el('h4', title || '무엇으로 시작할까요? (고른 파일은 복사본으로 열려 원본은 그대로)');
    const pop = el('div.hwp-pop',
        popHead,
        !onPick && el('div.hwp-start',
            el('button.btn.small.primary', { type: 'button', onclick: () => { close(); openBlank(); } }, '📄 빈 문서'),
            el('button.btn.small', { type: 'button', onclick: () => { close(); pickLocal(); } }, '💻 내 PC 파일')),
        r.folder && (r.forms.length + r.recent.length) > 8 ? find : null, body);
    makeDraggable(pop, popHead);
    draw();
    (anchor?.parentElement || document.body).append(pop);
    setTimeout(() => { document.addEventListener('mousedown', outside, true); document.addEventListener('keydown', esc, true); }, 0);
}

// 내 PC 에서 파일 고르기 (저장은 만든 문서로)
export function pickLocal() {
    const input = el('input', { type: 'file', accept: '.hwp,.hwpx', hidden: true });
    input.onchange = async () => {
        const f = input.files[0];
        input.remove();
        if (f) openHwpEditor({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    };
    document.body.append(input);
    input.click();
}

class Editor {
    constructor(pane, tab, src) {
        this.pane = pane; this.tab = tab; this.src = src;
        this.ext = src.name.toLowerCase().endsWith('.hwp') ? 'hwp' : 'hwpx';
        this.uid = `h${++uidSeq}`;
        this.scale = 1; this.cur = null; this.anchor = null; this.selPic = null; this.selPages = new Set();
        this.slots = []; this.history = []; this.future = []; this.rev = 0; this.revSeq = 0; this.savedRev = 0;
        this.viewing = !!src.view;   // 미리보기 (hwp/viewmode.js)
        this.build();
        this.loadStarted = false;
        if (!src.lazy) this.ensureLoaded();
        else clear(this.desk, el('div.hwp-empty', '탭을 누르면 문서를 불러옵니다…'));
    }

    ensureLoaded() {
        if (this.loadStarted) return;
        this.loadStarted = true;
        clear(this.desk, el('div.hwp-empty', '한글 엔진을 준비하는 중…'));
        this.load().catch(e => {
            const msg = e.message || String(e);
            // B2: 오류 한 줄 + 할 일 단추 하나. 엔진·연결 문제는 [다시 시도], 옮겨진 옛 파일은 [이 탭 닫기]
            clear(this.desk, this.src.restored
                ? errorState(msg, () => this.tab.close(), { label: '이 탭 닫기', hint: '예전에 열어 두었던 파일이 옮겨졌거나 지워졌을 수 있어요.' })
                : errorState(msg, () => { this.loadStarted = false; this.ensureLoaded(); }));
        });
    }

    get dirty() { return this.rev !== this.savedRev; }

    dispose() {
        this.shelf?.dispose();
        this.stopDrag?.();
        this.stopPicDrag?.();
        clearTimeout(this.autoTimer); clearTimeout(this.staleTimer); clearTimeout(this.listTimer);
        clearTimeout(this.typingTimer); clearTimeout(this.pumpTimer); clearTimeout(this.textTimer); cancelAnimationFrame(this.textRaf);
        for (const h of [...this.history, ...this.future]) try { this.doc?.discardSnapshot(h.snap); } catch { /* 이미 닫힘 */ }
        this.doc?.free?.(); this.doc = null;
    }

    // 한글처럼: 그림 단추 + 아래 이름, 묶음(파일·고른 곳·글자 모양·문단 모양·표) 이름을 늘 보이게. 못 쓰는 단추는 흐리게 + 까닭 풍선말
    build() {
        this.desk = el('div.hwp-desk', { tabIndex: 0, 'aria-label': '문서' }, el('div.hwp-empty', '한글 엔진을 준비하는 중…'));
        this.state = el('span.hwp-state');
        this.pages = el('span');
        // 한글 제목 표시줄처럼: 문서 그림 + 이름(확장자는 꼬리표) / 어디 파일인지 · 쪽 수 / 저장 상태
        const stem = this.src.name.replace(/\.hwpx?$/i, '');
        const dir = this.src.path ? this.src.path.split('/').slice(0, -1).join(' › ') : '';
        const where = this.src.blank ? '새 문서 — 저장하면 만든 문서에' : this.src.copy ? '복사본으로 열림 (원본 그대로)' : this.src.path ? `업무 폴더${dir ? ` › ${dir}` : ''}`
            : this.src.output ? '만든 문서' : '내 PC 에서 연 파일';
        this.fileHead = el('div.hwp-file', { title: this.src.path || this.src.name },
            el('span.hwp-file-ico', this.ext.toUpperCase()),
            el('div.hwp-file-text', this.headName = el('b', stem), el('span.hwp-file-where', this.headWhere = el('span', where), ' · ', this.pages), this.state,
                this.placeBtn = placeButton(this)));   // F2 만든 문서 → [📁 업무 폴더로] (hwpplace.js)
        this.tools = [];   // [단추, 쓸 수 있는지(s, ctx) → true | '까닭', 눌림 상태(s, ctx) → bool]
        const tile = (ico, label, keys, fn, opt = {}) => {
            const btn = el(`button.hwp-tool${opt.cls || ''}`, { type: 'button', 'aria-label': label, onclick: guarded(fn) },
                typeof ico === 'string' && SVG[ico] ? icon(ico) : el('span.hwp-ico.txt', ico), opt.mini ? null : el('small', label));
            btn.dataset.tip = keys ? `${opt.tip || label} (${keys})` : (opt.tip || label);
            btn.title = btn.dataset.tip;
            this.tools.push([btn, opt.need || (() => true), opt.on]);
            return btn;
        };
        const fmt = (ico, label, keys, fn, opt = {}) => tile(ico, label, keys, () => this.tool(fn), { need: needSlot, ...opt });
        const needSlot = s => !!(s || this.hasSel()) || '문서에서 글이나 표 칸을 먼저 누르세요';
        const needCell = s => this.cellBlock ? true : !s ? '표 칸을 먼저 누르세요' : s.table == null ? '표 안의 칸을 누르면 쓸 수 있어요' : true;
        // 0.6.117 칸 블록: 블록이 없으면 지금 칸을 블록으로 잡고 함 (한글처럼 F5 없이 단추만 눌러도)
        const cellB = s => this.cellBlock?.b || (s?.table != null && Number.isInteger(s.cellBox?.cellIdx) ? CB.blockOf(this.doc, s.table, s.cellBox.cellIdx) : null);
        const blk = (ico, label, keys, fn, opt = {}) => tile(ico, label, keys, () => {
            if (!this.cellBlock) { const b = cellB(this.curSlot()); if (!b) return toast('표 칸을 먼저 누르세요 (표 속 표는 아직 안 됩니다).'); BL.set(this, b, 1); }
            return opt.ui ? fn() : BL.act(this, fn);
        }, { need: needCell, ...opt });
        const needPlain = (s, ctx) => { const r = needCell(s); return r !== true ? r : (ctx ? ctx.merged : this.merged(s)) ? '칸이 합쳐진 표라 줄·칸 추가/지우기는 막아 두었어요 (표 모양이 틀어짐). 한글에서 해 주세요' : true; };
        const needPara = s => !s ? '본문 줄을 먼저 누르세요' : s.kind !== 'para' ? '표 밖 본문 줄을 누르면 그 줄 끝에 표가 생겨요' : true;

        this.saveBtn = tile('save', '저장', 'Alt+S', () => this.save(), { cls: '.main', tip: '저장 — 원본은 그대로 두고 새 파일(_고침)로, 그 뒤로는 그 파일에 이어 저장' });
        this.undoBtn = tile('undo', '되돌리기', 'Ctrl+Z', () => this.undo(), { need: () => this.history.length > 0 || '되돌릴 것이 없어요' });
        this.redoBtn = tile('redo', '다시 실행', 'Ctrl+Shift+Z', () => this.redo(), { need: () => this.future.length > 0 || '다시 할 것이 없어요' });
        const placeSel = el('div.hwp-seg', { role: 'group', 'aria-label': '막대 자리' }, ...PLACES.map(([v, n]) =>
            el('button', { type: 'button', dataset: { place: v }, title: `편집 막대를 문서 ${n}에`, onclick: () => this.place(v) }, n)));
        this.size = el('span.hwp-size-val', '–');
        // 0.6.119 글꼴 (한글 서식 막대의 글꼴 칸처럼). 문서에 쓰인 글꼴은 고를 때 맨 앞에 덧붙임
        this.fontSel = el('select.hwp-font', { 'aria-label': '글꼴', title: '글꼴 — 고른 글(없으면 고른 칸)에',
            onchange: guarded(() => { const f = this.fontSel.value; if (f) this.tool(s => this.applyCharTarget(s, TX.fontPatch(this.doc, f))); }) },
            ...TX.FONTS.map(f => el('option', { value: f }, f)));
        this.tools.push([this.fontSel, needSlot]);
        this.findBox = el('input.hwp-find', { type: 'search', placeholder: '글 찾기 (Ctrl+F)', oninput: () => this.renderList() });
        this.list = el('div.hwp-list');
        const grp = (name, keys, ...kids) => el('section.hwp-grp', el('h4', name, keys ? el('kbd', keys) : null), el('div.hwp-grp-body', ...kids));
        // 0.6.139 선생님 "왼쪽에 메뉴도 좀 더 한컴과 비슷하고 직관적이고 잘 보이게": 한글처럼
        // 늘 보이는 서식 도구 상자(저장·되돌리기·글꼴·크기·진하게…·정렬) + 메뉴 탭(파일·편집·서식·입력·표) 하나씩 + 아래 색인.
        // 긴 스크롤 없이 한 화면에, 표 칸을 누르면 [표] 탭이 저절로 열림 (한글의 표 탭처럼)
        const mini = (ico, label, keys, fn, opt = {}) => fmt(ico, label, keys, fn, { cls: '.hwp-q', mini: true, ...opt });
        this.colorBtn = tile(el('span.hwp-color-a', '가'), '글자 색', '', () => TT.colorMenu(this, this.colorBtn, COLORS), { cls: '.hwp-q', mini: true, need: needSlot, tip: '고른 글의 글자 색 — 누르면 색 고르기' });
        this.markBtn = tile('mark', '형광펜', 'Alt+Shift+N', () => TT.markMenu(this, this.markBtn), { cls: '.hwp-q', mini: true, need: needSlot, on: (s, ctx) => TX.hasMark(ctx.cp), tip: '고른 글에 형광펜 — 색 고르기·지우기' });
        const quick = el('div.hwp-quick', { role: 'toolbar', 'aria-label': '서식 도구 상자' },
            el('div.hwp-qrow.hwp-qmain', this.saveBtn, this.undoBtn, this.redoBtn,
                tile('find', '찾기', 'Ctrl+F', () => TT.findPanel(this, false), { tip: '문서 전체에서 찾기 (Ctrl+H 는 찾아 바꾸기, 표 칸 안도)' })),
            el('div.hwp-qrow', this.fontSel,
                fmt('－', '글자 작게', 'Alt+Shift+R', s => this.bump(s, -1), { cls: '.hwp-mini', mini: true }), this.size,
                fmt('＋', '글자 크게', 'Alt+Shift+E', s => this.bump(s, 1), { cls: '.hwp-mini', mini: true })),
            el('div.hwp-qrow',
                mini(el('b', '가'), '진하게', 'Ctrl+B', s => this.applyCharTarget(s, { bold: !this.curCharProps(s).bold }), { on: (s, ctx) => ctx.cp.bold }),
                mini(el('i', '가'), '기울임', 'Ctrl+I', s => this.applyCharTarget(s, { italic: !this.curCharProps(s).italic }), { on: (s, ctx) => ctx.cp.italic }),
                mini(el('u', '가'), '밑줄', 'Ctrl+U', s => this.applyCharTarget(s, { underline: !this.curCharProps(s).underline }), { on: (s, ctx) => ctx.cp.underline }),
                mini(el('s', '가'), '취소선', '', s => this.applyCharTarget(s, { strikethrough: !this.curCharProps(s).strikethrough }), { on: (s, ctx) => ctx.cp.strikethrough }),
                el('span.hwp-qsep'), this.colorBtn, this.markBtn),
            el('div.hwp-qrow',
                ...[['justify', '양쪽 정렬', 'Ctrl+Shift+M'], ['left', '왼쪽 정렬', 'Ctrl+Shift+L'], ['center', '가운데 정렬', 'Ctrl+Shift+C'], ['right', '오른쪽 정렬', 'Ctrl+Shift+R']].map(([a, n, k]) =>
                    mini(a, n, k, s => applyPara(this.doc, s, { alignment: a }), { on: (s, ctx) => ctx.pp.alignment === a })),
                el('span.hwp-qsep'),
                mini('numList', '문단 번호', 'Ctrl+Shift+Insert', s => TX.setHead(this.doc, s, 'Number'), { tip: '문단 앞에 1. 2. 3. (다시 누르면 없앰)', on: (s, ctx) => ctx.pp.headType === 'Number' }),
                mini('bulList', '글머리표', 'Ctrl+Shift+Delete', s => TX.setHead(this.doc, s, 'Bullet'), { tip: '문단 앞에 ● (다시 누르면 없앰)', on: (s, ctx) => ctx.pp.headType === 'Bullet' })));
        const tabs = [
            ['file', '파일', el('div.hwp-tabbody',
                el('div.hwp-tools',
                    tile('down', '받기', 'Alt+V', () => this.downloadCopy(), { tip: '지금 모양 그대로 내 PC 로 받기' }),
                    tile('open', '불러오기', 'Alt+O', () => pickLocal(), { tip: '내 PC 의 다른 한글 파일 열기' }),
                    this.verBtn = tile('history', '판 기록', '', () => this.versionsPop(this.verBtn), { tip: '저장할 때마다 남은 판 보기·되돌리기' }),
                    tile('★', '양식으로', '', () => this.saveForm(), { tip: "지금 문서를 업무 폴더 '양식' 폴더에 보관 — 다음부터 [양식에서 시작] 맨 위에 나와요" }),
                    // 0.6.147(D3b) 지금 모양 그대로 [평가] 로 — 방식(태블릿·종이) 고르면 AI 가 문항을 블록·채점 기준표로
                    tile('📤', '수행평가로', '', async () => { const { sendDocToEval } = await import('./exam.js'); sendDocToEval({ name: this.src.name, bytes: this.bytes() }); },
                        { tip: '이 문서를 수행평가로 보내기 — [평가] 에 새 평가가 열리고, AI 가 문항을 블록과 채점 기준표로 바꿔 오른쪽 AI 채팅창에 보여 줘요' })),
                el('label.hwp-line.hwp-auto', { title: '고치고 손을 멈추면 10초 뒤(계속 쳐도 1분마다) 저장 — 원본은 그대로' },
                    el('input', { type: 'checkbox', checked: autoOn(), onchange: e => {
                        try { localStorage.setItem(AUTO_KEY, e.target.checked ? 'on' : 'off'); } catch { /* 기억 못 해도 됨 */ }
                        this.status();
                    } }), '자동 저장'),
                el('label.hwp-line.hwp-auto', { title: this.ext === 'hwpx'
                    ? `저장할 때 큰 그림을 긴 변 ${SHRINK_SIDE}픽셀로 줄여 파일 용량을 낮춤 (그림 자리·크기는 그대로, 화질만 조금 낮아짐). 원본 파일은 그대로`
                    : 'hwp(옛 형식)는 그림 줄이기를 못 해요. hwpx 파일에서만 돼요' },
                    el('input', { type: 'checkbox', checked: shrinkOn() && this.ext === 'hwpx', disabled: this.ext !== 'hwpx', onchange: e => {
                        try { localStorage.setItem(SHRINK_KEY, e.target.checked ? 'on' : 'off'); } catch { /* 기억 못 해도 됨 */ }
                    } }), '그림 줄여서 저장'),
                el('div.hwp-line', el('span.muted', '막대 자리'), placeSel))],
            ['edit', '편집', el('div.hwp-tabbody', el('div.hwp-tools',
                tile('find', '찾기', 'Ctrl+F', () => TT.findPanel(this, false), { tip: '문서 전체에서 찾기 (표 칸 안도)' }),
                tile('replace', '찾아 바꾸기', 'Ctrl+H', () => TT.findPanel(this, true), { tip: '문서 전체에서 찾기·바꾸기 (표 칸 안도)' }),
                tile('brush', '모양 복사', 'Alt+C', () => TT.formatCopy(this), { need: () => !!this.caret || '글자를 먼저 누르세요', on: () => !!this.fmtClip,
                    tip: '고른 것 없이 누르면 커서 자리 모양을 기억, 글을 고르고 누르면 그 모양을 입힘' }),
                tile('ai', 'AI 도움', '', () => document.querySelector('#dock .dock-helper button')?.focus(), { need: needSlot, tip: '오른쪽 AI 채팅창에서 이 칸 다듬기·채우기' })))],
            ['format', '서식', el('div.hwp-tabbody',
                grp('글자', 'Alt+L', el('div.hwp-tools',
                    tile('가…', '글자 모양', 'Alt+L', () => this.charDialog(), { need: needSlot, tip: '글꼴·크기·색·형광펜 등 한 번에' }),
                    tile('brush', '모양 복사', 'Alt+C', () => TT.formatCopy(this), { need: () => !!this.caret || '글자를 먼저 누르세요', on: () => !!this.fmtClip,
                        tip: '고른 것 없이 누르면 커서 자리 모양을 기억, 글을 고르고 누르면 그 모양을 입힘' }))),
                grp('문단', 'Alt+T', el('div.hwp-tools',
                    tile('줄…', '문단 모양', 'Alt+T', () => this.paraDialog(), { need: needSlot, tip: '정렬·줄 간격·여백·들여쓰기' }),
                    fmt('indent', '들여쓰기', 'Ctrl+F6', s => applyPara(this.doc, s, indentProps(this.doc, s, 'in')), { tip: '첫 줄 들여쓰기 (10pt씩)' }),
                    fmt('outdent', '내어쓰기', 'Ctrl+F5', s => applyPara(this.doc, s, indentProps(this.doc, s, 'out')), { tip: '첫 줄 내어쓰기 — 둘째 줄부터 들어감 (10pt씩)' }),
                    fmt('marginMore', '여백 늘림', 'Ctrl+Alt+F6', s => applyPara(this.doc, s, indentProps(this.doc, s, 'more')), { tip: '문단 왼쪽 여백 늘리기 (10pt씩)' }),
                    fmt('marginLess', '여백 줄임', 'Ctrl+Alt+F5', s => applyPara(this.doc, s, indentProps(this.doc, s, 'less')), { tip: '문단 왼쪽 여백 줄이기 (10pt씩)' }))))],
            ['insert', '입력', el('div.hwp-tabbody', el('div.hwp-tools',
                tile('table', '표 만들기', 'Ctrl+M', () => this.tableDialog(), { need: needPara, tip: '고른 본문 줄 끝에 새 표' }),
                tile('pic', '그림', '', () => this.pictureDialog(), { need: needSlot, tip: '고른 본문 줄 끝 또는 고른 표 칸 안에 사진 넣기 (png·jpg·gif·bmp) — 캡처는 Ctrl+V, 파일은 문서로 끌어 놓기도 돼요' }),
                tile('pageBreak', '쪽 나누기', 'Ctrl+Enter', () => TT.pageBreak(this), { need: () => (this.caret && !this.caret.cell) || '표 밖 본문에 커서를 두세요', tip: '커서 뒤 글을 다음 쪽으로' })))],
            ['table', '표', el('div.hwp-tabbody', el('div.hwp-tools.t3',
                fmt('rowAdd', '줄 추가', 'Ctrl+Enter', s => TABLE.rowBelow(this.doc, s), { need: needPlain, tip: '고른 칸 아래에 줄 추가' }),
                fmt('rowDel', '줄 지우기', 'Alt+Delete', s => TABLE.deleteRow(this.doc, s), { need: needPlain, tip: '고른 칸이 있는 줄 지우기' }),
                fmt('colAdd', '칸 추가', 'Alt+Insert', s => TABLE.colRight(this.doc, s), { need: needPlain, tip: '고른 칸 오른쪽에 칸 추가 (표 너비는 그대로)' }),
                fmt('colDel', '칸 지우기', 'Alt+Delete', s => TABLE.deleteCol(this.doc, s), { need: needPlain, tip: '고른 칸이 있는 세로 칸 지우기' }),
                tile('merge', '셀 합치기', 'M', () => (this.cellBlock ? BL.act(this, (d, b) => CB.merge(d, b)) : this.tool(s => TABLE.mergeRight(this.doc, s))),
                    { need: needCell, tip: '칸 블록(F5·끌기)을 하나로 — 블록이 없으면 고른 칸과 오른쪽 칸을' }),
                blk('split', '셀 나누기', 'S', () => BL.splitDialog(this), { ui: true, tip: '고른 칸을 줄·칸 수만큼 나누기 (합친 칸은 풀기)' }),
                blk('eqw', '너비 같게', 'W', (d, b) => CB.equalize(d, b, 'width'), { tip: '칸 블록의 셀 너비를 같게' }),
                blk('eqh', '높이 같게', 'H', (d, b) => CB.equalize(d, b, 'height'), { tip: '칸 블록의 셀 높이를 같게' }),
                blk('fill', '칸 배경', 'C', () => BL.fillMenu(this), { ui: true, tip: '고른 칸 배경색' }),
                // 0.6.116 선생님 "셀 내부 세로정렬을 위 가운데 아래로 정할 수 있게해"
                ...[['vtop', '위', 0], ['vmid', '가운데', 1], ['vbot', '아래', 2]].map(([ico, n, v]) =>
                    tile(ico, `세로 ${n}`, '', () => (this.cellBlock ? BL.act(this, (d, b) => CB.vAlign(d, b, v)) : this.tool(s => TABLE.setVAlign(this.doc, s, v))),
                        { need: needCell, tip: `고른 칸(블록) 안 글을 칸의 ${n}쪽에 (세로 정렬)`, on: (s, ctx) => ctx.va === v }))),
                this.tableNote = el('p.hwp-note'))],
        ];
        this.menuTabs = PN.menuTabs(tabs);
        const panel = el('aside.hwp-panel',
            this.fileHead, quick, this.menuTabs.el,
            el('details.hwp-keys', el('summary', '⌨ 한글 단축키'), ...KEYS.map(([g, rows]) => el('div', el('b', g),
                el('dl', ...rows.flatMap(([k, d]) => [el('dt', el('kbd', k)), el('dd', d)]))))));
        this.wrap = el(`div.hwp-wrap.${barPlace()}`, panel, this.desk);
        this.panel = panel;
        clear(this.pane, this.wrap);
        this.place(barPlace(), true);
        this.shelf = mountShelf(this);   // 0.6.149 쪽 오른쪽 빈 자리: 새로 시작·AI 로 쓰기·문서 목록 (hwpstart.js)
        this.desk.addEventListener('click', e => { if (e.target === this.desk) { this.closeBox(); this.selectPic(null); } });
        // Ctrl+마우스 휠 = 문서만 확대·축소 (브라우저 전체 확대는 막음)
        this.desk.addEventListener('wheel', e => {
            if (!(e.ctrlKey || e.metaKey) || !this.doc) return;
            e.preventDefault();
            this.wheelAcc = (this.wheelAcc || 0) + e.deltaY;
            if (Math.abs(this.wheelAcc) >= 60) { this.zoom(this.wheelAcc < 0 ? 0.1 : -0.1); this.wheelAcc = 0; }
        }, { passive: false });
        let spyQueued = false;
        this.desk.addEventListener('scroll', () => {
            if (!spyQueued) { spyQueued = true; requestAnimationFrame(() => { spyQueued = false; this.ensureVisiblePages(); this.spy(); }); }
        }, { passive: true });
        this.pane.addEventListener('keydown', e => this.key(e));
        // 0.6.118 오른쪽 클릭 빠른 메뉴 · 사진 파일 끌어 놓기 (한글처럼)
        this.desk.addEventListener('contextmenu', e => { if (!this.viewing) MN.contextMenu(this, e); });
        this.desk.addEventListener('dblclick', e => { if (this.viewing && e.target.closest('.hwp-page')) this.setViewing(false); });
        MN.bindPictureDrop(this);
        this.dropZone = bindDropZone(this.pane, {
            accept: '.hwp,.hwpx', acceptDesk: true,
            onOsFiles: guarded(async ([file]) => {
                openHwpEditor({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
            }),
            onDeskFile: f => openHwpEditor({ path: f.path, name: f.name }),
            onReject: msg => toast(msg, 'error'),
        });
        this.setupIme();
        this.refreshTools();
        this.setViewing(this.viewing);
    }

    // 미리보기 ↔ 고치기: 왼쪽 편집 칸·눈금자·커서는 CSS(.hwp-wrap.viewing)로 숨기고, 글 넣는 칸은 읽기만
    setViewing(v) {
        this.viewing = !!v;
        this.wrap.classList.toggle('viewing', this.viewing);
        this.ime.readOnly = this.viewing;
        if (this.viewing) this.selectPic(null);
        drawViewButton(this.tab.spec?.viewBtn, this.viewing);
        if (!this.viewing && this.caret) this.ime.focus({ preventScroll: true });
    }

    place(v, quiet) {
        if (!quiet) try { localStorage.setItem(BAR_KEY, v); } catch { /* 기억 못 해도 됨 */ }
        for (const [p] of PLACES) this.wrap.classList.toggle(p, p === v);
        for (const b of this.panel.querySelectorAll('.hwp-seg button')) b.classList.toggle('on', b.dataset.place === v);
        this.shelf?.layout();
    }

    merged(s) {
        if (!s || s.table == null) return false;
        try { return hasMerged(this.doc, ...s.table.split('|').map(Number)); } catch { return false; }
    }

    // 단추를 지금 고른 곳에 맞게: 못 쓰면 흐리게(풍선말에 까닭), 켜진 서식은 눌린 모양
    // ---- 눈금줄 (한글 위쪽 눈금자처럼): 고른 문단의 첫 줄 ▽ · 왼쪽 △ · 오른쪽 ◁ 를 끌어 여백·들여쓰기 (선생님 "눈금줄로 정렬") ----
    drawRuler(cachedP) {
        const r = this.ruler;
        if (!r || !this.doc) return;
        const s = this.curSlot();
        const page = s ? s.page : 0;
        const info = this.pageCache?.[page]?.info || JSON.parse(this.doc.getPageInfo(page));
        const k = this.scale;
        const x1 = s?.colX1 ?? info.bodyLeft, x2 = s?.colX2 ?? info.bodyRight;
        clear(r);
        r.append(el('div.hwp-ruler-in', { style: `left:${x1 * k}px;width:${(x2 - x1) * k}px` }));
        // 한글 눈금자처럼: 2.5mm 짧은 눈금, 5mm 중간 눈금, 1cm 마다 숫자만 (글 폭 왼쪽이 0)
        const q = 96 / 2.54 / 4;
        for (let i = -Math.floor(x1 / q); x1 + i * q <= info.width; i++) {
            const x = (x1 + i * q) * k;
            if (x < 0) continue;
            if (i % 4 === 0) { if (i !== 0) r.append(el('span.hwp-num', { style: `left:${x}px` }, String(Math.abs(i / 4)))); }
            else r.append(el(`span.hwp-tick${i % 2 === 0 ? '.half' : ''}`, { style: `left:${x}px` }));
        }
        if (!s) { r.title = '문서에서 문단이나 칸을 누르면 여백·들여쓰기 표시가 나와요'; return; }
        r.title = '';
        let p = cachedP && cachedP.marginLeft != null ? cachedP : null;
        if (!p) try { p = paraProps(this.doc, s); } catch { return; }
        const m = rulerMarks(p);
        const tip = el('span.hwp-ruler-tip');
        const mark = (kind, label) => {
            const pos = () => (kind === 'right' ? x2 - m.right : x1 + m[kind]) * k;
            const h = el(`span.hwp-mark-${kind}`, { title: `${label} — 끌어서 맞추기`, role: 'slider', 'aria-label': label, style: `left:${pos()}px` });
            h.addEventListener('pointerdown', e => {
                e.preventDefault();
                h.setPointerCapture(e.pointerId);
                const base = r.getBoundingClientRect().left;
                const move = ev => {
                    const x = Math.min(x2, Math.max(x1, (ev.clientX - base) / k));
                    if (kind === 'right') m.right = Math.max(0, x2 - x); else m[kind] = x - x1;
                    if (kind !== 'right' && m[kind] > x2 - x1 - m.right - 20) m[kind] = x2 - x1 - m.right - 20;   // 오른쪽 여백을 넘지 않게
                    h.style.left = `${pos()}px`;
                    tip.style.left = h.style.left;
                    tip.textContent = `${label} ${pxToPt(kind === 'right' ? m.right : m[kind]).toFixed(0)}pt`;
                    this.guide(ev.clientX);
                };
                const up = () => {
                    h.removeEventListener('pointermove', move);
                    h.removeEventListener('pointerup', up);
                    this.guide(null);
                    tip.textContent = '';
                    const props = rulerProps(m), now = rulerProps(rulerMarks(p));
                    const diff = Object.fromEntries(Object.entries(props).filter(([kk, v]) => v !== now[kk]));
                    if (Object.keys(diff).length) guarded(() => this.tool(x => applyPara(this.doc, x, diff)))();
                };
                h.addEventListener('pointermove', move);
                h.addEventListener('pointerup', up);
            });
            return h;
        };
        r.append(mark('first', '첫 줄 시작'), mark('rest', '왼쪽 여백(둘째 줄부터)'), mark('right', '오른쪽 여백'), tip);
    }

    // 끄는 동안 문서 위에 세로 안내선
    guide(clientX) {
        this.guideEl?.remove();
        this.guideEl = null;
        if (clientX == null) return;
        const d = this.desk.getBoundingClientRect();
        this.guideEl = el('div.hwp-guide', { style: `left:${clientX - d.left + this.desk.scrollLeft}px;top:${this.desk.scrollTop}px;height:${this.desk.clientHeight}px` });
        this.desk.append(this.guideEl);
    }

    // 고른 칸이 든 표의 세로 경계선마다 끌 손잡이 (한글처럼 선을 끌어 칸 너비 바꾸기)
    drawGrips() {
        for (const g of this.pane.querySelectorAll('.hwp-colgrip')) g.remove();
        const s = this.doc && this.curSlot();
        if (!s || s.table == null) return;
        const [a, b, c] = s.table.split('|').map(Number);
        let cells;
        try { cells = JSON.parse(this.doc.getTableCellBboxesAtPage(a, b, c, s.page)); } catch { return; }
        if (!cells.length) return;
        const inner = this.pane.querySelectorAll('.hwp-inner')[s.page];
        const x1 = Math.min(...cells.map(k => k.x)), y1 = Math.min(...cells.map(k => k.y)), y2 = Math.max(...cells.map(k => k.y + k.h));
        const xs = [...new Set(cells.map(k => Math.round((k.x + k.w) * 10) / 10))].filter(x => x > x1 + 1).sort((p, q) => p - q);
        for (const x of xs) {
            const g = el('div.hwp-colgrip', { title: '끌어서 칸 너비 바꾸기', style: `left:${x - 4}px;top:${y1}px;height:${y2 - y1}px` });
            g.addEventListener('pointerdown', e => {
                e.preventDefault(); e.stopPropagation();
                g.setPointerCapture(e.pointerId);
                const start = e.clientX;
                const move = ev => { g.style.left = `${x - 4 + (ev.clientX - start) / this.scale}px`; g.classList.add('drag'); this.guide(ev.clientX); };
                const up = ev => {
                    g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up);
                    this.guide(null);
                    const dx = (ev.clientX - start) / this.scale;
                    if (Math.abs(dx) < 1) { g.style.left = `${x - 4}px`; g.classList.remove('drag'); return; }
                    guarded(() => this.tool(() => TABLE.resizeBorder(this.doc, s.table, x, dx)))();
                };
                g.addEventListener('pointermove', move); g.addEventListener('pointerup', up);
            });
            inner.append(g);
        }
    }

    hasSel() { return !!(this.doc && S.normalize(this.anchor, this.caret)); }

    curCharProps(s) {
        try {
            const rng = S.normalize(this.anchor, this.caret);
            if (rng) {
                const p = rng.start;
                const r = p.cell
                    ? this.doc.getCellCharPropertiesAtByPath(p.sec, p.cell.pp, JSON.stringify(p.cell.path), p.off)
                    : this.doc.getCharPropertiesAt(p.sec, p.para, p.off);
                return JSON.parse(r);
            }
            return s ? charProps(this.doc, s) : {};
        } catch { return {}; }
    }

    applyCharTarget(s, props) {
        if (this.hasSel()) return S.applyCharRange(this.doc, this.anchor, this.caret, props);
        if (s) return applyChar(this.doc, s, props);
    }

    refreshTools() {
        const s = this.doc ? this.curSlot() : null;
        const cp = this.doc ? this.curCharProps(s) : {};
        let pp = {};
        if (this.doc && s) try { pp = paraProps(this.doc, s); } catch { pp = {}; }
        const merged = !!(this.doc && s && s.table != null && this.merged(s));
        const ctx = { cp, pp, merged, va: !this.doc ? null : this.cellBlock ? CB.props(this.doc, this.cellBlock.b).verticalAlign ?? null : s ? TABLE.cellVAlign(this.doc, s) : null };
        this.drawRuler(pp);
        this.drawGrips();
        for (const [btn, need, on] of this.tools) {
            const ok = this.doc ? need(s, ctx) : '문서를 여는 중';
            btn.disabled = ok !== true;
            btn.title = ok === true ? btn.dataset.tip : `${btn.dataset.tip}\n— ${ok}`;
            btn.classList.toggle('on', ok === true && !!on && !!on(s, ctx));
        }
        if (cp.fontFamily && this.fontSel.value !== cp.fontFamily) {
            if (![...this.fontSel.options].some(o => o.value === cp.fontFamily)) this.fontSel.prepend(el('option', { value: cp.fontFamily }, cp.fontFamily));
            this.fontSel.value = cp.fontFamily;
        }
        this.size.textContent = cp.fontSize ? `${(cp.fontSize / 100).toFixed(1).replace(/\.0$/, '')}pt` : '–';
        if (this.caret && cp.fontSize) this.composeProps = cp;
        this.menuTabs?.inTable(!!this.doc && (!!this.cellBlock || s?.table != null));
        if (this.colorBtn) this.colorBtn.style.setProperty('--c', /^#[0-9a-f]{6}$/i.test(cp.textColor || '') ? cp.textColor : '#000000');
        this.tableNote.textContent = merged ? '이 표는 합쳐진 칸이 있어 줄·칸 추가/지우기를 막았어요. 셀 합치기·글 고치기는 됩니다.' : '';
    }

    bump(s, d) {
        const now = this.curCharProps(s).fontSize || 1000;
        return this.applyCharTarget(s, { fontSize: Math.max(500, Math.min(12700, now + d * 100)) });
    }

    // 작은 대화 상자 (한글의 글자 모양·문단 모양·표 만들기 창처럼). Enter = 설정, Esc = 취소
    dialog(title, body, ok) {
        this.pane.querySelector('.hwp-dlg')?.remove();
        const close = () => { box.remove(); this.desk.focus({ preventScroll: true }); };
        const run = guarded(async () => { if ((await ok()) !== false) close(); });
        const box = el('div.hwp-dlg', { role: 'dialog', 'aria-label': title },
            el('form', { onsubmit: e => { e.preventDefault(); run(); } },
                el('h3', title), body,
                el('div.hwp-dlg-row', el('button.btn.small', { type: 'button', onclick: close }, '취소'), el('button.btn.small.primary', { type: 'submit' }, '설정'))));
        box.addEventListener('keydown', e => {
            if (e.key === 'Escape') { e.stopPropagation(); close(); }
            else if (e.key === 'Enter' && e.target.tagName === 'SELECT') { e.preventDefault(); run(); }   // 고르는 칸에서도 Enter = 설정
        });
        this.wrap.append(box);
        box.querySelector('input,select')?.focus();
    }

    charDialog() {
        this.flushTyping();
        const s = this.curSlot();
        if (!s && !this.hasSel()) return toast('먼저 문서에서 글이나 표 칸을 누르세요.');
        const c = this.curCharProps(s);
        const size = el('input', { type: 'number', min: 5, max: 127, step: 0.5, value: (c.fontSize || 1000) / 100 });
        const chk = (k, n) => el('label', el('input', { type: 'checkbox', checked: !!c[k], dataset: { k } }), n);
        const boxes = [chk('bold', '진하게'), chk('italic', '기울임'), chk('underline', '밑줄'), chk('strikethrough', '취소선')];
        const color = el('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(c.textColor) ? c.textColor : '#000000' });
        const fonts = [...new Set([c.fontFamily, ...TX.FONTS].filter(Boolean))];
        const font = el('select', ...fonts.map(f => el('option', { value: f, selected: f === c.fontFamily }, f)));
        const mark0 = TX.hasMark(c) ? String(c.shadeColor).toLowerCase() : TX.NO_MARK;
        const marks = [[TX.NO_MARK, '없음'], ...TX.MARKS];
        if (!marks.some(([v]) => v === mark0)) marks.push([mark0, '지금 색']);
        const mark = el('select', ...marks.map(([v, n]) => el('option', { value: v, selected: v === mark0 }, n)));
        this.dialog(`글자 모양 — ${this.hasSel() ? '고른 글' : slotLabel(s)}`, el('div.hwp-dlg-body',
            el('label.hwp-field', el('span', '글꼴'), font),
            el('label.hwp-field', el('span', '기준 크기 (pt)'), size),
            el('div.hwp-field', el('span', '속성'), el('div.hwp-checks', ...boxes)),
            el('label.hwp-field', el('span', '글자 색'), color),
            el('label.hwp-field', el('span', '형광펜'), mark)), () => {
            const props = { fontSize: Math.round(Math.max(5, Math.min(127, +size.value || (c.fontSize || 1000) / 100)) * 100) };
            for (const b of boxes) { const i = b.querySelector('input'); if (i.checked !== !!c[i.dataset.k]) props[i.dataset.k] = i.checked; }
            if (color.value.toLowerCase() !== String(c.textColor).toLowerCase()) props.textColor = color.value;
            if (mark.value !== mark0) props.shadeColor = mark.value;
            if (font.value && font.value !== c.fontFamily) props.fontFamily = font.value;
            this.tool(x => this.applyCharTarget(x, TX.charPatch(this.doc, props)));
        });
    }

    paraDialog() {
        const s = this.curSlot();
        if (!s) return toast('먼저 문서에서 글이나 표 칸을 누르세요.');
        const p = paraProps(this.doc, s);
        const align = el('select', ...[['justify', '양쪽 정렬'], ['left', '왼쪽 정렬'], ['center', '가운데 정렬'], ['right', '오른쪽 정렬'], ['distribute', '배분 정렬']]
            .map(([v, n]) => el('option', { value: v, selected: p.alignment === v }, n)));
        const pct = p.lineSpacingType === 'Percent';
        const line = el('input', { type: 'number', min: 50, max: 500, step: 10, value: pct ? Math.round(p.lineSpacing) : 160, disabled: !pct });
        // 한글 문단 모양 창처럼: 왼쪽 여백, 첫 줄 (보통·들여쓰기·내어쓰기) + 값
        const left0 = pxToPt(p.marginLeft), ind0 = pxToPt(p.indent);
        const left = el('input', { type: 'number', min: 0, max: 200, step: 1, value: left0 });
        const first = el('select', ...[['normal', '보통'], ['in', '들여쓰기'], ['out', '내어쓰기']]
            .map(([v, n]) => el('option', { value: v, selected: v === (ind0 > 0 ? 'in' : ind0 < 0 ? 'out' : 'normal') }, n)));
        const firstPt = el('input', { type: 'number', min: 0, max: 200, step: 1, value: Math.abs(ind0) || 10 });
        this.dialog(`문단 모양 — ${slotLabel(s)}`, el('div.hwp-dlg-body',
            el('label.hwp-field', el('span', '정렬'), align),
            el('label.hwp-field', el('span', '줄 간격 (%)'), line),
            pct ? null : el('p.small.muted', '이 문단은 줄 간격이 % 가 아니라 고정값이라 그대로 둡니다.'),
            el('label.hwp-field', el('span', '왼쪽 여백 (pt)'), left),
            el('div.hwp-field', el('span', '첫 줄'), el('div.hwp-checks', first, firstPt, el('span', 'pt')))), () => {
            const props = {};
            if (align.value !== p.alignment) props.alignment = align.value;
            if (+left.value !== left0) props.marginLeft = Math.round(Math.max(0, +left.value || 0) * PARA_UNIT_PER_PT);
            const ind = first.value === 'normal' ? 0 : (first.value === 'in' ? 1 : -1) * Math.abs(+firstPt.value || 0);
            if (ind !== ind0) props.indent = Math.round(ind * PARA_UNIT_PER_PT);
            if (pct && +line.value && +line.value !== Math.round(p.lineSpacing)) props.lineSpacing = +line.value;
            if (Object.keys(props).length) this.tool(x => applyPara(this.doc, x, props));
        });
    }

    // 사진 넣기 (0.6.91): 파일 고르기 + 가로 크기(cm). 큰 사진은 줄여서(긴 변 1600px) 넣어 파일 용량이 커지지 않게
    pictureDialog() {
        this.flushTyping();
        const s = this.curSlot();
        if (!s) return toast('먼저 문서에서 사진 넣을 본문 줄이나 표 칸을 누르세요.');
        if (s.kind !== 'para' && s.kind !== 'cell') return toast('이 자리에는 사진을 넣을 수 없어요. 본문 줄이나 표 칸을 누르세요.');
        const cap = PIC.cellMaxWidth(s);
        const maxCm = cap ? Math.max(1, Math.floor(cap / HU_PER_CM * 10) / 10) : 16;
        const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/bmp,image/webp' });
        const width = el('input', { type: 'number', min: 1, max: maxCm, step: 0.5, value: Math.min(8, maxCm) });
        const small = el('input', { type: 'checkbox', checked: true });
        this.dialog('사진 넣기', el('div.hwp-dlg-body',
            el('label.hwp-field', el('span', '사진 파일'), file),
            el('label.hwp-field', el('span', '가로 (cm)'), width),
            el('label.hwp-field', el('span', '용량 줄이기'), el('span', small, ' 큰 사진은 긴 변 1600픽셀로 줄여서 넣기')),
            el('p.hwp-note', s.kind === 'cell' ? `표 칸 안에 넣어요 (칸 너비 안으로 줄어듭니다, 최대 약 ${maxCm}cm).` : '고른 본문 줄 끝에 글자처럼 들어가요. 세로는 비율대로 정해져요.')),
            async () => {
                const f = file.files[0];
                if (!f) { toast('사진 파일을 고르세요.'); return false; }
                if (f.size > 30 * 1024 * 1024) { toast('사진이 너무 커요 (30MB 까지).'); return false; }
                const img = await readPicture(f, small.checked);
                const cm = Math.min(maxCm, Math.max(1, +width.value || 8));
                this.tool(x => PIC.insert(this.doc, x, img.bytes, img.ext, img.w, img.h, cm * HU_PER_CM, f.name.replace(/\.[^.]+$/, '')));
                toast(`사진을 넣었어요 (${img.note}). 그림을 눌러 끌면 위치를 옮길 수 있어요.`, 'ok');
            });
    }

    tableDialog() {
        const s = this.curSlot();
        if (!s || s.kind !== 'para') return toast('표 밖 본문 줄을 누른 뒤 표를 만드세요 (그 줄 끝에 생깁니다).');
        const rows = el('input', { type: 'number', min: 1, max: 30, value: 3 });
        const cols = el('input', { type: 'number', min: 1, max: 12, value: 3 });
        this.dialog('표 만들기', el('div.hwp-dlg-body',
            el('label.hwp-field', el('span', '줄 개수'), rows), el('label.hwp-field', el('span', '칸 개수'), cols)),
            () => this.tool(x => TABLE.newTable(this.doc, x, Math.min(30, +rows.value || 3), Math.min(12, +cols.value || 3))));
    }

    // 줄·칸 추가/지우기 고르기 (한글 Alt+Insert / Alt+Delete 처럼)
    rowColDialog(add) {
        const s = this.curSlot();
        const why = !s || s.table == null ? '표 안의 칸을 먼저 누르세요.' : this.merged(s) ? '칸이 합쳐진 표라 줄·칸 추가/지우기는 막아 두었어요.' : '';
        if (why) return toast(why);
        const pick = el('select', ...(add ? [['row', '아래쪽에 줄 추가'], ['col', '오른쪽에 칸 추가']] : [['row', '줄 지우기'], ['col', '칸 지우기']])
            .map(([v, n]) => el('option', { value: v }, n)));
        this.dialog(add ? '줄/칸 추가하기' : '줄/칸 지우기', el('div.hwp-dlg-body', el('label.hwp-field', el('span', '할 일'), pick)),
            () => this.tool(x => (add ? (pick.value === 'row' ? TABLE.rowBelow : TABLE.colRight) : (pick.value === 'row' ? TABLE.deleteRow : TABLE.deleteCol))(this.doc, x)));
    }

    // 방향키: 지금 칸에서 그 쪽으로 가장 가까운 칸 (같은 쪽 안)
    nearest(dir) {
        const s = this.curSlot();
        const vis = this.slots.filter(x => x.kind !== 'frame');
        if (!s) return vis[0];
        const cx = (s.x1 + s.x2) / 2, cy = (s.y1 + s.y2) / 2;
        let best = null, bd = Infinity;
        for (const x of vis) {
            if (x.key === s.key) continue;
            const page = x.page - s.page;
            const xx = (x.x1 + x.x2) / 2, xy = (x.y1 + x.y2) / 2 + page * 5000;
            const dx = xx - cx, dy = xy - cy;
            const ok = dir === 'down' ? x.y1 + page * 5000 >= s.y2 - 3 : dir === 'up' ? x.y2 + page * 5000 <= s.y1 + 3
                : dir === 'right' ? page === 0 && x.x1 >= s.x2 - 3 && x.y1 < s.y2 && x.y2 > s.y1
                    : page === 0 && x.x2 <= s.x1 + 3 && x.y1 < s.y2 && x.y2 > s.y1;
            if (!ok) continue;
            const d = dir === 'down' || dir === 'up' ? Math.abs(dy) * 1 + Math.abs(dx) * 0.3 : Math.abs(dx) + Math.abs(dy) * 2;
            if (d < bd) { bd = d; best = x; }
        }
        return best;
    }

    // 한글 기본 단축키
    key(e) {
        const c = e.code, ctrl = e.ctrlKey || e.metaKey, alt = e.altKey, shift = e.shiftKey;
        const ime = e.target === this.ime;
        const typing = !ime && e.target.closest('textarea, input, select');
        const go = (fn) => { e.preventDefault(); e.stopPropagation(); guarded(fn)(); };
        if (this.viewing && !typing && !viewKeyOk(e)) return viewHint(e);   // 미리보기: 고르기·복사·찾기·쪽 넘기기만
        if (ime && (e.isComposing || e.keyCode === 229)) return;   // 한글 조합 중인 글쇠는 입력기에 맡김
        if (this.pendingText && !(e.key?.length === 1 && !ctrl && !alt)) this.flushText();   // 지우기·방향키·단축키 전에 모아 둔 글자 먼저
        if (ime && this.caret && !ctrl && !alt && this.caretKey(e, go)) return;
        // 어디서든 (글 고치는 칸 안에서도)
        if ((ctrl && !alt && c === 'KeyS') || (alt && !ctrl && !shift && c === 'KeyS')) return go(() => this.save());
        if (typing) return;
        if (this.cellBlock && BL.key(this, e, go)) return;   // 0.6.117 칸 블록 글쇠 (M·S·W·H·C·Delete·방향키·Ctrl/Alt+방향키·F5·Esc)
        if (this.chord && Date.now() - this.chord < 1500 && c === 'KeyT') { this.chord = 0; return go(() => this.tableDialog()); }
        this.chord = 0;
        if (alt && !ctrl && !shift) {
            const m = { KeyV: () => this.downloadCopy(), KeyO: () => pickLocal(), KeyL: () => this.charDialog(), KeyT: () => this.paraDialog(), KeyC: () => TT.formatCopy(this),
                Insert: () => this.rowColDialog(true), Delete: () => this.rowColDialog(false) }[c];
            if (m) return go(m);
        }
        if (alt && shift && !ctrl && c === 'KeyN') return go(() => TT.highlight(this));
        if (alt && shift && !ctrl && (c === 'KeyE' || c === 'KeyR')) return go(() => this.tool(s => this.bump(s, c === 'KeyE' ? 1 : -1)));
        if (ctrl && !shift && (c === 'F6' || c === 'F5')) {   // 한글: Ctrl+F6/F5 첫 줄 들여·내어쓰기, Ctrl+Alt+F6/F5 왼쪽 여백 늘리기·줄이기
            const what = alt ? (c === 'F6' ? 'more' : 'less') : (c === 'F6' ? 'in' : 'out');
            return go(() => this.tool(s => applyPara(this.doc, s, indentProps(this.doc, s, what))));
        }
        if (ctrl && !alt) {
            if (c === 'KeyA' && !shift && this.caret) return go(() => this.selectAll());
            if (c === 'KeyC' && !shift && this.hasSel()) return go(() => this.copySelection(false));
            if (c === 'KeyX' && !shift && this.hasSel()) return go(() => this.copySelection(true));
            if (c === 'KeyZ') return go(() => (shift ? this.redo() : this.undo()));
            if (c === 'KeyN' && !shift) { e.preventDefault(); this.chord = Date.now(); return; }
            if (c === 'KeyM' && !shift) return go(() => this.tableDialog());   // 선생님 한글: 표 만들기 = Ctrl+M
            if ((c === 'KeyF' || c === 'F2') && !shift) return go(() => TT.findPanel(this, false));   // 0.6.119 한글: Ctrl+F2·Ctrl+F 찾기, Ctrl+H 찾아 바꾸기
            if (c === 'KeyH' && !shift) return go(() => TT.findPanel(this, true));
            if (shift && (c === 'Insert' || c === 'Delete')) return go(() => this.tool(s => TX.setHead(this.doc, s, c === 'Insert' ? 'Number' : 'Bullet')));
            if (!shift) {
                const k = { KeyB: 'bold', KeyI: 'italic', KeyU: 'underline' }[c];
                if (k) return go(() => this.tool(s => this.applyCharTarget(s, { [k]: !this.curCharProps(s)[k] })));
                if (c === 'BracketRight' || c === 'BracketLeft') return go(() => this.tool(s => this.bump(s, c === 'BracketRight' ? 1 : -1)));
                if (c === 'Enter' && this.curSlot()?.table != null) return go(() => this.tool(s => TABLE.rowBelow(this.doc, s)));
                if ((c === 'Enter' || c === 'NumpadEnter') && this.caret && !this.caret.cell) return go(() => TT.pageBreak(this));   // 0.6.119 한글: 본문 Ctrl+Enter = 쪽 나누기
            } else {
                const a = { KeyM: 'justify', KeyL: 'left', KeyC: 'center', KeyR: 'right' }[c];
                if (a) return go(() => this.tool(s => applyPara(this.doc, s, { alignment: a })));
            }
        }
        if (ctrl || alt) return;
        if (this.selPic && this.curPic()) {
            if (c === 'Escape') { this.selectPic(null); return; }
            if (c === 'Enter' || c === 'NumpadEnter') return go(() => MN.picDialog(this));   // 한글: 개체 고르고 Enter = 개체 속성
            if (c === 'Delete' || c === 'Backspace') {
                return go(() => { this.picEdit(p => PIC.remove(this.doc, p), false); toast('사진을 지웠어요 (Ctrl+Z 로 되돌릴 수 있어요).', 'ok'); });
            }
            const step = shift ? 28 : 6;
            const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[c];
            if (mv) return go(() => this.movePic(mv[0], mv[1]));
            // 0.6.104: PageDown·PageUp = 그림을 다음·앞 쪽의 같은 자리로
            if (c === 'PageDown' || c === 'PageUp') {
                return go(() => {
                    const p = this.curPic(), to = p.page + (c === 'PageDown' ? 1 : -1);
                    if (to < 0 || to >= this.pageCache.length) return toast(to < 0 ? '첫 쪽이에요.' : '마지막 쪽이에요.');
                    const r = this.movePicToPage(to, p.x, p.y);
                    if (r?.picKey) this.pane.querySelector(`.hwp-pic-hit[data-pic="${CSS.escape(r.picKey)}"]`)?.scrollIntoView({ block: 'center' });
                });
            }
        }
        if (c === 'F5') return go(() => BL.start(this, 1));
        if (c === 'Escape') { this.closeBox(); this.mark(); return; }
        if (c === 'Enter' || c === 'F2' || c === 'NumpadEnter') { if (this.cur) return go(() => this.caretToSlot(this.curSlot())); return; }
        if (c === 'Tab') {
            const vis = this.slots.filter(x => x.kind !== 'frame' && !x.isLabel);
            const i = vis.findIndex(x => x.key === this.cur);
            const n = vis[(i + (shift ? -1 : 1) + vis.length) % vis.length];
            if (n) return go(() => this.select(n.key, true));
        }
        const dir = { ArrowDown: 'down', ArrowUp: 'up', ArrowLeft: 'left', ArrowRight: 'right' }[c];
        if (dir) { const n = this.nearest(dir); if (n) go(() => this.select(n.key, true)); }
    }

    async load() {
        const mod = await loadRhwp(m => { this.desk.firstChild && (this.desk.firstChild.textContent = m); });
        let bytes = this.src.bytes;
        if (!bytes && this.src.blank) bytes = new Uint8Array(await (await api.get('/api/hwpedit/blank')).arrayBuffer());
        if (!bytes) {
            const q = this.src.path ? `path=${encodeURIComponent(this.src.path)}` : `output=${encodeURIComponent(this.src.output)}`;
            bytes = new Uint8Array(await (await api.get(`/api/hwpedit/file?${q}`)).arrayBuffer());
            if (this.src.path) emit('file-opened', this.src.path);
        }
        this.mod = mod;
        // 편집기가 전에 만든 파일이면 그 판 기록에 이어서 저장 (0.6.57)
        if ((this.src.path && !this.src.copy) || this.src.output) {
            const q = this.src.output ? `output=${encodeURIComponent(this.src.output)}` : `path=${encodeURIComponent(this.src.path)}`;
            try { this.docId = (await api.get(`/api/hwpedit/versions?${q}`)).doc || null; } catch { this.docId = null; }
        }
        try {
            this.doc = new mod.HwpDocument(bytes);
        } catch (e) {
            throw new Error(`이 파일은 열 수 없습니다 (${e.message || e}). 암호가 걸렸거나 배포용 문서일 수 있어요.`);
        }
        this.original = new Map();
        // 노트북처럼 좁은 화면이면 쪽 너비에 맞춰 처음 크기를 줄임
        const w = JSON.parse(this.doc.getPageInfo(0)).width;
        const room = this.desk.clientWidth - 28;
        if (room > 200 && room < w) this.scale = Math.max(0.6, Math.floor((room / w) * 20) / 20);
        this.render();
        for (const s of this.slots) this.original.set(s.key, s.text);
        this.renderList();
        this.status();
        // 빈 문서는 열자마자 첫 줄에 커서 (한글처럼 바로 치면 됨, 0.6.56)
        if (this.src.blank) this.setCaret({ sec: 0, para: 0, off: 0, cell: null });
    }

    curSlot() { return this.slots.find(x => x.key === this.cur); }

    // 쪽마다 SVG·칸 자리·선택 영역을 따로 둠 (0.6.67 속도: 타이핑 중 SVG 만 바꾸고 칸 자리는 손을 멈출 때)
    render() {
        clearTimeout(this.pumpTimer); clearTimeout(this.staleTimer); clearTimeout(this.typingTimer);
        this.pendingApply = null;
        const y = this.desk.scrollTop;
        const viewH = this.desk.clientHeight || 800;
        clear(this.desk);
        this.ruler = null;
        this.pageCache = [];
        this.selPages = new Set();
        const total = this.doc.pageCount();
        let topY = 0;
        for (let p = 0; p < total; p++) {
            const info = JSON.parse(this.doc.getPageInfo(p));
            const svgWrap = el('div.hwp-svg');
            const hitWrap = el('div.hwp-hits');
            const selWrap = el('div.hwp-sels');
            const inner = el('div.hwp-inner', { style: `width:${info.width}px;height:${info.height}px;transform:scale(${this.scale})` }, svgWrap, hitWrap, selWrap);
            const page = p;
            inner.addEventListener('mousedown', e => { if (e.button === 0) { this.flushText(); this.clickAt(e, page, inner); } });
            const pageEl = el('div.hwp-page', { style: `width:${info.width * this.scale}px;height:${info.height * this.scale}px` }, inner);
            if (!this.ruler) this.desk.append(this.ruler = el('div.hwp-ruler', { style: `width:${info.width * this.scale}px` }));
            this.desk.append(pageEl);
            const h = info.height * this.scale + 16;
            const visible = p < 2 || (topY + h >= y - viewH && topY <= y + viewH * 1.5);
            topY += h;
            const entry = { inner, pageEl, svgWrap, hitWrap, selWrap, info, slots: [], pics: [], unrendered: !visible };
            this.pageCache.push(entry);
            if (visible) this.fillPage(p, this.doc.renderPageSvg(p));
        }
        this.slots = this.pageCache.flatMap(c => c.slots);
        // 아래쪽 배율 막대 (문서 오른쪽 아래에 늘 보임)
        this.zoomBar = el('div.hwp-zoombar',
            el('button', { type: 'button', title: '쪽 맞춤 — 한 쪽이 화면에 다 보이게', onclick: () => this.fit('page') }, '쪽 맞춤'),
            el('button', { type: 'button', title: '폭 맞춤 — 쪽 너비를 화면 폭에', onclick: () => this.fit('width') }, '폭 맞춤'),
            el('span.sep'),
            el('button', { type: 'button', title: '작게 (Ctrl+마우스 휠 아래)', 'aria-label': '작게', onclick: () => this.zoom(-0.1) }, '－'),
            el('button.pct', { type: 'button', title: '100% 로', onclick: () => this.zoomTo(1) }, `${Math.round(this.scale * 100)}%`),
            el('button', { type: 'button', title: '크게 (Ctrl+마우스 휠 위)', 'aria-label': '크게', onclick: () => this.zoom(0.1) }, '＋'));
        this.desk.append(this.zoomBar);
        this.desk.scrollTop = y;
        this.mark();
        this.drawSelection();
        this.drawCaret();
        BL.draw(this);
        if (this.pageCache.some(c => c.unrendered)) this.pumpPages();
        else syncDock();   // 다 그렸으면 AI 채팅창에도 알림 (열자마자 [🪄 빈칸 모두 채우기]·문서 같이 보내기)
    }

    // 한 쪽 그리기: SVG 만 갈아끼우고, skipHits 면 칸 자리는 손을 멈춘 뒤 한 번에
    fillPage(p, svg, skipHits = false) {
        const c = this.pageCache[p];
        c.svg = svg;
        c.unrendered = false;
        // 쪽·탭마다 id 를 따로 (겹치면 표 칸 글이 잘림). 이미 그린 쪽은 바뀐 글자만 바꿔 넣음 (svgpatch.js)
        patchSvg(c.svgWrap, scopeSvgIds(svg, `${this.uid}p${p}-`));
        if (skipHits) { c.hitsDirty = true; return; }
        this.fillHits(p);
    }

    fillHits(p) {
        const c = this.pageCache[p];
        c.hitsDirty = false;
        c.slots = pageSlots(this.doc, p);
        c.pics = PIC.listOnPage(this.doc, p);
        const frag = document.createDocumentFragment();
        for (const s of c.slots) {
            if (this.original && !this.original.has(s.key)) this.original.set(s.key, s.text);
            frag.append(el('div.hwp-hit', {
                dataset: { key: s.key }, title: slotLabel(s),
                style: `left:${s.x1 - 2}px;top:${s.y1 - 2}px;width:${Math.min(s.x2, c.info.width) - s.x1 + 4}px;height:${s.y2 - s.y1 + 4}px`,
            }));
        }
        for (const pic of c.pics) frag.append(this.makePicHit(pic, c.info));
        clear(c.hitWrap, frag);
    }

    // 0.6.96: 문서 위 그림 선택·끌어 옮기기·모서리 크기 조절·삭제
    curPic() {
        if (!this.selPic || !this.pageCache) return null;
        for (const c of this.pageCache) {
            const p = c.pics?.find(x => x.key === this.selPic);
            if (p) return p;
        }
        return null;
    }

    syncPicBar(box, pic) {
        const btn = box?.querySelector('.hwp-pic-mode');
        if (!btn || !this.doc || !pic) return;
        const now = WRAP_NAMES.find(([v]) => v === PIC.wrapOf(this.doc, pic));
        btn.textContent = `배치: ${now ? now[1] : '고르기'} ▾`;
    }

    // 그림 배치 메뉴 (한글 '개체 속성 › 본문과의 배치' 와 같은 다섯 가지, 표 칸 안은 셋)
    picWrapMenu(anchor, pic) {
        const old = this.pane.querySelector('.hwp-pic-menu');
        old?.remove();
        if (old?.dataset.pic === pic.key) return;   // 한 번 더 누르면 닫힘
        const cur = PIC.wrapOf(this.doc, pic);
        const can = PIC.wrapChoices(pic);
        const close = () => { menu.remove(); document.removeEventListener('pointerdown', away, true); };
        const away = e => { if (!menu.contains(e.target) && e.target !== anchor) close(); };
        const menu = el('div.hwp-pic-menu', { role: 'menu', dataset: { pic: pic.key } },
            ...WRAP_NAMES.filter(([v]) => can.includes(v)).map(([v, name, tip]) => el(`button${v === cur ? '.on' : ''}`, {
                type: 'button', role: 'menuitemradio', 'aria-checked': String(v === cur), title: tip,
                onclick: e => {
                    e.stopPropagation(); close();
                    const r = this.picEdit(p => PIC.setWrap(this.doc, p, v), true);
                    if (r) toast(`'${name}'(으)로 바꿨어요. Ctrl+Z 로 되돌릴 수 있어요.`, 'ok');
                },
            }, el('b', name), el('small', tip))),
            pic.inCell ? el('p.hwp-pic-menu-note', '표 칸 안에서는 어울림·자리 차지를 아직 못 해요. 칸 밖으로 끌어 내면 다섯 가지 모두 돼요.') : null);
        menu.addEventListener('pointerdown', e => e.stopPropagation());
        menu.addEventListener('mousedown', e => e.stopPropagation());
        anchor.closest('.hwp-pic-bar').append(menu);
        document.addEventListener('pointerdown', away, true);
    }

    markPics() {
        if (!this.pane) return;
        for (const box of this.pane.querySelectorAll('.hwp-pic-hit')) {
            const on = !!this.selPic && box.dataset.pic === this.selPic;
            box.classList.toggle('on', on);
            if (on) {
                const p = this.curPic();
                if (p) this.syncPicBar(box, p);
            }
        }
    }

    selectPic(key, focusDesk = false) {
        if (this.viewing && key) return;   // 미리보기에선 그림 옮기기·크기 바꾸기 없음
        this.selPic = key || null;
        if (this.selPic) {
            this.closeBox();
            if (this.caret || this.anchor) {
                this.caret = null; this.anchor = null;
                this.drawSelection(); this.drawCaret();
            }
        }
        this.markPics();
        if (this.selPic && focusDesk) this.desk?.focus({ preventScroll: true });
    }

    // 그림 고치기 한 번 = 되돌리기 한 번. fn 이 { picKey } 를 돌려 주면(표 칸 밖으로 꺼냄 등 그림 열쇠가 바뀜) 그 그림을 계속 고른 채로
    picEdit(fn, keepKey = true) {
        const key = this.selPic;
        if (!keepKey) this.selPic = null;
        let res = null;
        guarded(() => this.change(() => {
            const p = this.findPic(key);
            if (!p) return null;
            res = fn(p);
            return res;
        }))();
        const next = res?.picKey || key;
        // 다른 쪽으로 옮겼는데 그 쪽이 아직 안 그려졌으면(화면 밖 쪽은 나중에 그림) 지금 그려야 그림을 계속 고를 수 있음
        const pc = Number.isInteger(res?.page) ? this.pageCache?.[res.page] : null;
        if (pc?.unrendered && this.doc) {
            this.fillPage(res.page, this.doc.renderPageSvg(res.page));
            this.slots = this.pageCache.flatMap(c => c.slots);
        }
        this.selPic = keepKey && this.findPic(next) ? next : null;
        this.markPics();
        if (this.selPic) this.desk?.focus({ preventScroll: true });
        return res;
    }

    findPic(key) {
        for (const c of this.pageCache || []) {
            const hit = key && c.pics?.find(x => x.key === key);
            if (hit) return hit;
        }
        return null;
    }

    // 그림 옮기기 (끌기·화살표 공통): 표 칸 밖·다른 칸으로 옮겨졌으면 알려 줌
    movePic(dx, dy) {
        const r = this.picEdit(p => PIC.move(this.doc, p, dx, dy, this.pageCache?.[p.page]?.info), true);
        if (r?.where === 'out') toast('표 칸 밖으로 꺼내 쪽 위에 놓았어요 (글 앞으로). Ctrl+Z 로 되돌릴 수 있어요.', 'ok');
        else if (r?.where === 'other-cell') toast('다른 표 칸으로 옮겼어요.', 'ok');
    }

    // 0.6.104 선생님 "한글 편집기에서 다른 페이지로 이동하는 것도 구현해": 그림을 다른 쪽 (x, y) 로.
    // 한 번에 되돌리기 한 번 (picEdit → change 스냅숏). 엔진 쪽 일은 PIC.moveToPage
    movePicToPage(page, x, y) {
        let from = null;
        const r = this.picEdit(p => { from = p.page; return PIC.moveToPage(this.doc, p, page, x, y, this.pageCache?.[page]?.info); }, true);
        if (!r) return null;
        const n = (r.page ?? page) + 1;
        if (r.where === 'cell-fallback') toast(`${n}쪽은 표로 꽉 차 있어 붙일 본문 줄이 없어서, 놓은 곳의 표 칸 안에 넣었어요. Ctrl+Z 로 되돌릴 수 있어요.`, 'ok', 6000);
        else if (r.where === 'other-cell') toast(`${n}쪽 표 칸으로 옮겼어요. Ctrl+Z 로 되돌릴 수 있어요.`, 'ok');
        else if (r.where === 'out') toast('표 칸 밖으로 꺼내 쪽 위에 놓았어요 (글 앞으로). Ctrl+Z 로 되돌릴 수 있어요.', 'ok');
        else if (r.page !== from) toast(`${n}쪽으로 옮겼어요 (글 앞으로). Ctrl+Z 로 되돌릴 수 있어요.`, 'ok');
        return r;
    }

    // 끄는 동안 마우스를 따라다니는 그림자: 쪽 밖(화면 전체 기준)에 두어 쪽 경계를 넘어도 잘리거나 가려지지 않음.
    // 쪽 그림(SVG)에서 같은 자리 사진을 찾아 흐리게 보여 줌 (못 찾으면 점선 상자만)
    picGhost(pic, box) {
        const g = el('div.hwp-pic-ghost');
        const svgWrap = box.closest('.hwp-inner')?.querySelector('.hwp-svg');
        const near = (a, b) => Math.abs(Number(a) - b) < 1.5;
        for (const im of svgWrap?.querySelectorAll('image') || []) {
            const g0 = n => im.getAttribute(n);
            if (near(g0('x'), pic.x) && near(g0('y'), pic.y) && near(g0('width'), pic.w) && near(g0('height'), pic.h)) {
                const src = g0('href') || im.getAttribute('xlink:href');
                if (src) g.style.backgroundImage = `url("${src.replace(/"/g, '%22')}")`;
                break;
            }
        }
        document.body.append(g);
        return g;
    }

    makePicHit(pic, pageInfo) {
        const isOn = this.selPic === pic.key;
        const box = el(`div.hwp-pic-hit${isOn ? '.on' : ''}`, {
            dataset: { pic: pic.key },
            title: pic.inCell
                ? '끌어서 이동 (표 칸 밖에 놓으면 쪽 위로 꺼냄, 다른 쪽으로도) · PageDown·PageUp 다음·앞 쪽으로 · 오른쪽 아래 모서리 끌어 크기 조절 · Delete 삭제'
                : '끌어서 이동 (놓은 자리 그대로, 글 앞으로, 다른 쪽으로도) · PageDown·PageUp 다음·앞 쪽으로 · 오른쪽 아래 모서리 끌어 크기 조절 · Delete 삭제',
            style: `left:${pic.x}px;top:${pic.y}px;width:${pic.w}px;height:${pic.h}px`,
        });
        const bar = el('div.hwp-pic-bar', { style: pic.y < 36 ? `top:${pic.h + 6}px` : '' });
        // 0.6.116 선생님 "사진 넣는 위치가 너무 제한적이야 원래 한컴 오피스처럼": 한글의 '본문과의 배치' 를 누르면 펼쳐지는 작은 메뉴로
        bar.append(el('button.hwp-pic-mode', {
            type: 'button',
            title: '본문과의 배치 — 글자처럼 취급·어울림·자리 차지·글 뒤로·글 앞으로',
            onclick: e => { e.stopPropagation(); this.picWrapMenu(e.currentTarget, pic); },
        }, '배치 ▾'));
        bar.append(el('button.danger', {
            type: 'button',
            title: '이 사진 지우기 (Delete)',
            onclick: e => {
                e.stopPropagation();
                this.picEdit(p => PIC.remove(this.doc, p), false);
                toast('사진을 지웠어요 (Ctrl+Z 로 되돌릴 수 있어요).', 'ok');
            },
        }, '삭제'));
        bar.addEventListener('mousedown', e => e.stopPropagation());
        bar.addEventListener('pointerdown', e => e.stopPropagation());

        const rz = el('div.hwp-pic-rz', { title: '끌어서 크기 조절 (비율 유지)' });
        rz.addEventListener('mousedown', e => e.stopPropagation());
        rz.addEventListener('pointerdown', e => {
            if (e.button !== 0 || !this.doc) return;
            e.preventDefault(); e.stopPropagation();
            this.stopPicDrag?.();
            this.selectPic(pic.key, true);
            const sx = e.clientX, sy = e.clientY;
            const aspect = pic.h / Math.max(1, pic.w);
            const maxW = pageInfo?.width ? pageInfo.width * 0.95 : 1200;
            let curW = pic.w, curH = pic.h;
            box.classList.add('drag');
            const move = ev => {
                const dx = (ev.clientX - sx) / this.scale, dy = (ev.clientY - sy) / this.scale;
                const rawW = Math.abs(dx) >= Math.abs(dy) ? pic.w + dx : (pic.h + dy) / aspect;
                curW = Math.max(24, Math.min(maxW, rawW));
                curH = Math.max(12, curW * aspect);
                box.style.width = `${curW}px`;
                box.style.height = `${curH}px`;
            };
            const finish = commit => {
                this.stopPicDrag?.();
                box.classList.remove('drag');
                if (commit && (Math.abs(curW - pic.w) >= 2 || Math.abs(curH - pic.h) >= 2)) {
                    this.picEdit(p => PIC.resize(this.doc, p, curW, curH), true);
                } else {
                    box.style.width = `${pic.w}px`;
                    box.style.height = `${pic.h}px`;
                }
            };
            const up = () => finish(true);
            const cancel = () => finish(false);
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
            window.addEventListener('pointercancel', cancel);
            this.stopPicDrag = () => {
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', up);
                window.removeEventListener('pointercancel', cancel);
                this.stopPicDrag = null;
            };
        });

        box.addEventListener('mousedown', e => e.stopPropagation());
        box.addEventListener('dblclick', e => { e.stopPropagation(); this.selectPic(pic.key); MN.picDialog(this, pic); });   // 0.6.118 개체 속성
        box.addEventListener('pointerdown', e => {
            if (e.button !== 0 || !this.doc || e.target.closest('.hwp-pic-bar, .hwp-pic-rz')) return;
            e.preventDefault(); e.stopPropagation();
            this.stopPicDrag?.();
            this.selectPic(pic.key, true);
            // 0.6.104: 끄는 동안 보이는 그림자(ghost)는 쪽 밖(화면 전체 기준)에 띄워 다른 쪽 위로도 따라감.
            // 그림 왼쪽 위를 누른 곳에서 얼마나 떨어졌는지(off)를 기억해, 놓을 때 그림자 왼쪽 위 = 그림의 새 자리
            const start = box.getBoundingClientRect();
            const offX = e.clientX - start.left, offY = e.clientY - start.top;
            let lastX = e.clientX, lastY = e.clientY, moved = false, ghost = null, scrollRaf = 0;
            const target = () => {
                const s = this.scale, w = pic.w * s, h = pic.h * s;
                const gx = lastX - offX, gy = lastY - offY;
                const at = this.pageAtClient(gx + w / 2, gy + h / 2);   // 그림 가운데가 있는 쪽 (마지막 쪽 뒤면 마지막 쪽)
                if (!at) return null;
                const r = this.pageCache[at.page].inner.getBoundingClientRect();
                return { page: at.page, x: (gx - r.left) / s, y: (gy - r.top) / s };
            };
            const paint = () => {
                if (!ghost) return;
                const s = this.scale;
                Object.assign(ghost.style, { left: `${lastX - offX}px`, top: `${lastY - offY}px`, width: `${pic.w * s}px`, height: `${pic.h * s}px` });
                const t = target();
                const other = t && t.page !== pic.page;
                ghost.classList.toggle('other', !!other);
                ghost.dataset.page = other ? `${t.page + 1}쪽으로` : '';
            };
            // 화면 위·아래 끝 가까이 끌면 문서를 저절로 굴림 (먼 쪽까지 끌고 가도록)
            const autoScroll = () => {
                scrollRaf = 0;
                if (!ghost || !this.desk) return;
                const d = this.desk.getBoundingClientRect(), edge = 48;
                const v = lastY < d.top + edge ? -Math.ceil((d.top + edge - lastY) / 3)
                    : lastY > d.bottom - edge ? Math.ceil((lastY - d.bottom + edge) / 3) : 0;
                if (!v) return;
                this.desk.scrollTop += v;
                paint();
                scrollRaf = requestAnimationFrame(autoScroll);
            };
            const move = ev => {
                lastX = ev.clientX; lastY = ev.clientY;
                if (!moved && Math.hypot(lastX - e.clientX, lastY - e.clientY) >= 3 * this.scale) {
                    moved = true;
                    box.classList.add('drag');
                    ghost = this.picGhost(pic, box);
                }
                if (!moved) return;
                paint();
                if (!scrollRaf) scrollRaf = requestAnimationFrame(autoScroll);
            };
            const finish = commit => {
                this.stopPicDrag?.();
                const t = commit && moved ? target() : null;
                if (scrollRaf) cancelAnimationFrame(scrollRaf);
                ghost?.remove();
                box.classList.remove('drag');
                if (!t) return;
                if (t.page === pic.page) this.movePic(t.x - pic.x, t.y - pic.y);
                else this.movePicToPage(t.page, t.x, t.y);
            };
            const up = () => finish(true);
            const cancel = () => finish(false);
            const esc = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); cancel(); } };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
            window.addEventListener('pointercancel', cancel);
            window.addEventListener('keydown', esc, true);
            this.stopPicDrag = () => {
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', up);
                window.removeEventListener('pointercancel', cancel);
                window.removeEventListener('keydown', esc, true);
                this.stopPicDrag = null;
            };
        });

        box.append(bar, rz);
        if (isOn) this.syncPicBar(box, pic);
        return box;
    }

    // 스크롤 시 화면에 들어온 미렌더 쪽을 즉시 그림
    ensureVisiblePages() {
        if (!this.doc || !this.pageCache) return;
        const d = this.desk.getBoundingClientRect();
        let drew = false;
        for (let p = 0; p < this.pageCache.length; p++) {
            const c = this.pageCache[p];
            if (!c.unrendered && !c.stale) continue;
            const r = c.pageEl.getBoundingClientRect();
            if (r.bottom > d.top - 300 && r.top < d.bottom + 300) {
                c.stale = false;
                this.fillPage(p, this.doc.renderPageSvg(p));
                drew = true;
            }
        }
        if (drew) { this.slots = this.pageCache.flatMap(x => x.slots); this.mark(); }
    }

    // 처음 열 때 화면 밖 쪽을 멈추지 않게 한 쪽씩 천천히 채움
    pumpPages() {
        clearTimeout(this.pumpTimer);
        this.pumpTimer = setTimeout(() => {
            if (!this.doc || !this.pageCache) return;
            if (Date.now() - (this.editAt || 0) < 350) return this.pumpPages();
            const p = this.pageCache.findIndex(c => c.unrendered);
            if (p < 0) { this.renderList(); syncDock(); return; }   // 다 읽으면 AI 채팅창에도 알림
            this.fillPage(p, this.doc.renderPageSvg(p));
            this.slots = this.pageCache.flatMap(x => x.slots);
            this.pumpPages();
        }, 35);
    }

    // 글자 하나 칠 때는 바뀐 쪽의 SVG 만 다시 그림 (0.6.67: 치는 중엔 칸 자리·도구막대·색인 갱신을 손을 멈출 때로 미룸)
    renderFrom(hint, skipHits = false) {
        const n = this.doc.pageCount();
        let paras = -1;
        try { paras = this.doc.getParagraphCount(hint.sec); } catch { /* 모름 */ }
        if (!this.pageCache || this.pageCache.length !== n || paras < 0) return this.render();
        const shifted = paras !== hint.paras;
        this.pendingApply = null;
        const ar = C.rect(this.doc, this.caret);
        this.lastRect = { caret: this.caret, r: ar };   // 바로 뒤 drawCaret 가 엔진에 다시 묻지 않게 (2026-12-08)
        const after = ar?.pageIndex ?? hint.page;
        const d = this.desk.getBoundingClientRect();
        const seen = p => { const r = this.pageCache[p].pageEl.getBoundingClientRect(); return r.bottom > d.top - 100 && r.top < d.bottom + 100; };
        for (let p = Math.max(0, Math.min(hint.page, after) - (shifted ? 1 : 0)); p < n; p++) {
            const c = this.pageCache[p];
            if (p > after + 1 && !seen(p)) { c.stale = true; continue; }
            const svg = this.doc.renderPageSvg(p);
            if (svg !== c.svg) {
                // 치는 중 이 쪽 줄 자리(y)가 그대로면 다음 쪽으로 밀린 글이 없음 → 다음 쪽은 손을 멈춘 뒤 확인 (2026-12-08: 글자마다 두 쪽 그리던 것)
                const sameLines = skipHits && !shifted && p >= after && p + 1 < n && sameLineYs(c.svg, svg);
                this.fillPage(p, svg, skipHits && !shifted);
                c.stale = false;
                if (sameLines) { this.pageCache[p + 1].stale = true; break; }
                continue;
            }
            if (shifted) { if (skipHits) c.hitsDirty = true; else this.fillHits(p); c.stale = false; continue; }
            if (p > after) break;
        }
        if (this.pageCache.some(c => c.stale)) this.laterPages();
        if (!skipHits || shifted) {
            this.slots = this.pageCache.flatMap(c => c.slots);
            this.mark();
        }
    }

    // 손을 멈추면 지연 페이지네이션·칸 자리·고른 곳·도구 막대·색인을 한 번에 맞춤
    scheduleAfterTyping() {
        clearTimeout(this.typingTimer);
        this.typingTimer = setTimeout(() => this.flushTyping(true), 260);
    }

    // 조합 없는 글자(영어·숫자·기호)는 모았다가 화면을 한 번 그릴 때 한꺼번에 넣음 (2026-12-08 선생님 "영어로 치면 여러 단어가
    // 한꺼번에 들어와": 글자마다 넣고 그리느라 밀린 글쇠를 브라우저가 먼저 처리해 화면이 1초 넘게 멈췄다가 한꺼번에 바뀜)
    queueText(t) {
        this.pendingText = (this.pendingText || '') + t;
        if (this.textRaf) return;
        this.textRaf = requestAnimationFrame(() => this.flushText());
        this.textTimer = setTimeout(() => this.flushText(), 120);   // 창이 가려져 그리기가 멈춰도
    }

    flushText() {
        cancelAnimationFrame(this.textRaf);
        clearTimeout(this.textTimer);
        this.textRaf = 0;
        const t = this.pendingText;
        this.pendingText = '';
        if (t) this.typeText(t);
    }

    flushTyping(updateUi = false) {
        this.flushText();
        clearTimeout(this.typingTimer);
        if (this.composing) { this.scheduleAfterTyping(); return; }
        if (!this.doc || !this.pageCache) return;
        let dirty = false;
        if (this.hasDeferred) {
            this.hasDeferred = false;
            const beforeN = this.pageCache.length;
            C.flushPagination(this.doc);
            if (this.doc.pageCount() !== beforeN) { this.render(); this.renderList(); this.status(); return; }
            const pg = C.rect(this.doc, this.caret)?.pageIndex ?? 0;
            const c = this.pageCache[pg];
            if (c) {
                const svg = this.doc.renderPageSvg(pg);
                if (svg !== c.svg) { this.fillPage(pg, svg, false); dirty = true; }
            }
        }
        for (let p = 0; p < this.pageCache.length; p++) {
            if (this.pageCache[p].hitsDirty) { this.fillHits(p); dirty = true; }
        }
        if (!dirty && !updateUi) return;
        if (dirty) this.slots = this.pageCache.flatMap(c => c.slots);
        const s = this.caret ? this.slotOf(this.caret) : this.curSlot();
        if (s) this.cur = s.key;
        if (updateUi) {
            this.mark();
            this.status();
            this.renderList();
            syncDock();
        }
    }

    laterPages() {
        clearTimeout(this.staleTimer);
        this.staleTimer = setTimeout(() => {
            if (!this.doc || !this.pageCache) return;
            if (this.composing || Date.now() - (this.editAt || 0) < 300) return this.laterPages();   // 아직 치는 중·조합 중
            const p = this.pageCache.findIndex(c => c.stale);
            if (p < 0) return;
            const c = this.pageCache[p];
            c.stale = false;
            const svg = this.doc.renderPageSvg(p);
            if (svg !== c.svg) this.fillPage(p, svg); else this.fillHits(p);
            this.slots = this.pageCache.flatMap(x => x.slots);
            this.mark();
            this.laterPages();
        }, 60);
    }

    changed(s) { return this.original?.has(s.key) && this.original.get(s.key) !== s.text; }

    mark() {
        // 칸 자리를 한 번에 훑음 (칸마다 찾으면 쪽이 많을 때 아주 느림, 0.6.56)
        const byKey = new Map(this.slots.map(s => [s.key, s]));
        for (const n of this.pane.querySelectorAll('[data-key]')) {
            const s = byKey.get(n.dataset.key);
            n.classList.toggle('changed', !!s && this.changed(s));
            n.classList.toggle('on', !!s && s.key === this.cur);
        }
    }

    // 색인 (선생님 "차라리 색인이면"): 모든 칸 대신 문서의 제목·번호 항목·표 칸 이름만 차례대로. 글 찾기에 쓰면 찾은 곳 모두
    indexEntries() {
        const NUM = /^\s*(\d{1,2}|[가-하]|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]|[IVX]{1,4}|[①-⑳])[.)．]\s*\S|^\s*[□■◇◆○●▶▷※]\s*\S/;
        const out = [];
        const seenLabel = new Set(), seenTable = new Set();
        // 서식 표 = 이름 칸(값 칸 왼쪽의 짧은 글) 가운데 절반 이상이 굵은 글씨
        const formCache = new Map();
        const isForm = t => {
            if (!formCache.has(t)) {
                const labs = this.slots.filter(o => o.isLabel && o.table === t);
                const bold = labs.filter(o => { try { return charProps(this.doc, o).bold; } catch { return false; } }).length;
                formCache.set(t, labs.length > 0 && bold * 2 >= labs.length);
            }
            return formCache.get(t);
        };
        let bodySize = 0;
        const sizeOf = s => { try { return charProps(this.doc, s).fontSize || 0; } catch { return 0; } };
        for (const s of this.slots) if (s.kind === 'para' && s.text.trim().length > 40) { bodySize = sizeOf(s); break; }
        for (const s of this.slots) {
            if (s.isLabel) continue;
            const first = s.text.trim().split('\n')[0].trim();
            if (s.label && s.table != null) {
                // 표 칸 이름은 서식 칸(이름 칸이 굵은 글씨, 예: 안건·일시·장소)만 — 내용을 적은 표(기능|설명 등)는 표 하나로 한 줄
                const base = s.label.replace(/ · 문단 \d+$/, '');
                if (isForm(s.table)) {
                    if (!seenLabel.has(base)) { seenLabel.add(base); out.push({ s, name: base, level: 1, kind: '표' }); }
                } else if (!seenTable.has(s.table)) {
                    seenTable.add(s.table);
                    const head = this.slots.find(o => o.table === s.table && o.text.trim());
                    out.push({ s: head || s, name: `표 · ${(head?.text || '').trim().split('\n')[0].slice(0, 20)}`, level: 1, kind: '표' });
                }
                if (s.kind !== 'cellpara' || !first || !NUM.test(first)) continue;
            }
            if (s.table != null && !s.label && !NUM.test(first)) continue;   // 이름 없는 표 칸 글은 색인에 안 넣음
            if (!first || first.length > 40) continue;
            if (NUM.test(first)) out.push({ s, name: first, level: s.table != null ? 2 : 1, kind: '항목' });
            else if (s.kind === 'para' && (out.length === 0 || (bodySize && sizeOf(s) >= bodySize + 200))) out.push({ s, name: first, level: 0, kind: '제목' });
        }
        return out;
    }

    renderList() {
        if (!this.list.isConnected) { this.mark(); return; }   // 12-09 선생님 "색인 없애기" — 왼쪽 색인 목록은 그리지 않음 (findBox·list 는 다른 데서 쓸 때를 위해 남김)
        const q = (this.findBox.value || '').trim();
        const row = (s, name, text, level = 1) => el(`button.hwp-slot.lv${level}`, { type: 'button', dataset: { key: s.key },
            onclick: () => { this.select(s.key, true); this.caretToSlot(s); } },
            el('b', name), text != null ? el('span', text) : null);   // 고친 곳은 문서 위 연한 색으로만 표시
        if (q) {
            const hits = this.slots.filter(s => !s.isLabel && `${slotLabel(s)} ${s.text}`.includes(q));
            clear(this.list, el('p.small.muted', hits.length ? `'${q}' 찾은 곳 ${hits.length}군데` : `'${q}' 는 문서에 없어요`),
                ...hits.map(s => row(s, slotLabel(s), s.text.replace(/\n/g, ' / ').trim() || '(빈칸)')));
        } else {
            const idx = this.indexEntries();
            this.index = idx;
            clear(this.list, ...(idx.length ? idx.map(e => row(e.s, e.name, null, e.level))
                : [el('p.small.muted', '제목·번호 항목·표 칸 이름이 없는 문서예요. 문서를 직접 눌러 고치세요.')]));
        }
        this.mark();
        this.spy();
    }

    // 지금 보고 있는 자리의 색인 항목에 표시 (스크롤할 때마다)
    spy() {
        if (!this.index?.length || (this.findBox.value || '').trim()) return;
        const pages = this.desk.querySelectorAll('.hwp-page');
        const top = this.desk.scrollTop + 60;
        let here = this.index[0];
        for (const e of this.index) {
            const pg = pages[e.s.page];
            if (pg && pg.offsetTop + e.s.y1 * this.scale <= top) here = e; else if (pg) break;
        }
        for (const b of this.list.querySelectorAll('.hwp-slot')) b.classList.toggle('here', b.dataset.key === here.s.key);
    }

    status(light = false) {
        const at = this.savedAt && `${String(this.savedAt.time.getHours()).padStart(2, '0')}:${String(this.savedAt.time.getMinutes()).padStart(2, '0')}`;
        this.state.textContent = this.autoErr ? `⚠ 자동 저장 못 함 — ${this.autoErr}`
            : this.saving ? '저장하는 중…'
            : this.dirty ? (autoOn() ? '● 고침 — 잠시 뒤 자동 저장' : '● 저장하지 않은 고침')
            : at ? `✓ ${this.savedAt.auto ? '자동 저장됨' : '저장됨'} ${at}` : '고친 것 없음';
        if (this.savedName) this.state.title = `저장한 파일: ${this.savedName}`;
        this.scheduleAuto();
        this.pages.textContent = `${this.doc.pageCount()}쪽`;
        this.state.classList.toggle('dirty', !!this.dirty);
        if (!light) this.refreshTools();
        this.tab.setTitle(`${this.dirty ? '● ' : '✎ '}${this.savedName || this.src.name}`);
    }

    select(key, scroll) {
        this.cur = key;
        this.mark();
        const s = this.curSlot();
        if (!s) return;
        if (scroll) this.pane.querySelector(`.hwp-hit[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        this.refreshTools();
        if (!this.pane.contains(document.activeElement) || document.activeElement === document.body || document.activeElement.classList.contains('hwp-slot')
            || document.activeElement.classList.contains('hwp-desk')) (this.caret ? this.ime : this.desk).focus({ preventScroll: true });
        syncDock();
    }

    closeBox() { this.pendingApply = null; this.pane.querySelector('.hwp-box')?.remove(); }

    // 고치기 한 번 = 스냅숏 하나 (되돌리기)
    change(fn, opt = {}) {
        if (!opt.fast) this.flushTyping();
        // 이어 치는 글자는 되돌리기 한 번으로 묶음 (1.5초 안에 계속 치면 같은 스냅숏)
        const now = Date.now();
        if (opt.typing && this.typingAt && now - this.typingAt < 1500 && this.history.at(-1)?.typing) {
            if (fn() === null) return;
            this.typingAt = now;
            for (const f of this.future.splice(0)) this.doc.discardSnapshot(f.snap);
            this.rev = ++this.revSeq;
            this.redraw(opt);
            return;
        }
        const snap = this.doc.saveSnapshot();
        const caret = this.caret;
        let r;
        try {
            r = fn();
        } catch (e) {
            this.doc.restoreSnapshot(snap);
            this.doc.discardSnapshot(snap);
            throw e;
        }
        if (r === null) { this.doc.discardSnapshot(snap); return; }   // 바뀐 것 없음 (문서 맨 앞에서 지우기 등)
        this.typingAt = opt.typing ? now : 0;
        // 문서 상태마다 번호: 저장한 번호와 다르면 '저장 전' (저장 중에 고친 것도 바르게, 리뷰 반영)
        this.history.push({ snap, rev: this.rev, caret, typing: !!opt.typing });
        if (this.history.length > 50) this.doc.discardSnapshot(this.history.shift().snap);
        for (const f of this.future.splice(0)) this.doc.discardSnapshot(f.snap);
        this.rev = ++this.revSeq;
        this.redraw(opt);
    }

    // 다시 그린 뒤 고른 칸을 새 내용으로 (0.6.67: 치는 중 fast 면 SVG·커서만 바로 갱신하고 나머지는 손을 멈출 때)
    redraw(opt = {}) {
        if (opt.fast && opt.hint) {
            this.renderFrom(opt.hint, true);
            this.status(true);
            this.scheduleAfterTyping();
            return;
        }
        const keep = this.cur;
        if (opt.hint) {
            this.renderFrom(opt.hint, false);
            clearTimeout(this.listTimer);
            this.listTimer = setTimeout(() => this.doc && this.renderList(), 450);
        } else {
            this.render();
            this.renderList();
        }
        let refreshed = false;
        if (keep && this.slots.some(x => x.key === keep)) { this.select(keep); refreshed = true; }
        else if (keep) {
            this.cur = null;
            syncDock();
        }
        this.status(refreshed);
    }

    setText(key, text) {
        this.flushTyping();
        const s = this.slots.find(x => x.key === key);
        if (!s || s.text === text) return false;
        try { this.change(() => writeSlot(this.doc, s, text)); } catch (e) { toast(`고치지 못했습니다: ${e.message}`, 'error'); return false; }
        return true;
    }

    // 0.6.171 여러 칸을 한 번에 (되돌리기 한 번에 모두 돌아감). items: [{ key, text }] → { done, missing, rev }
    putMany(items) {
        this.flushTyping();
        const todo = items.map(it => ({ it, s: this.slots.find(x => x.key === it.key) }));
        const missing = todo.filter(x => !x.s).length;
        const real = todo.filter(x => x.s && x.s.text !== x.it.text);
        if (!real.length) return { done: 0, missing, rev: null };
        try { this.change(() => writeMany(this.doc, real.map(({ it, s }) => ({ s, text: it.text })))); }   // 아래 칸부터 (줄 밀림 막기)
        catch (e) { toast(`넣지 못했습니다: ${e.message}`, 'error'); return { done: 0, missing, rev: null, error: e.message }; }
        return { done: real.length, missing, rev: this.rev };
    }

    // 빈 새 문서에 AI 답을 통째로 (가상 교사 점검 어-8, 선생님 12-08 '정할 것 C'): 맨 앞 본문 줄부터, 줄마다 문단 하나(그 문단 모양 그대로)
    putBody(text) {
        this.flushTyping();
        const s = (this.slots || []).filter(x => x.kind === 'para').sort((a, b) => a.sec - b.sec || a.para - b.para)[0];
        const { blocks } = answerToDoc(text);   // 12-10 점검 정할 것 마: 제목·본문만, 표는 진짜 표 (hwp/bodyput.js)
        if (!s || !blocks.length) return { done: 0, rev: null };
        try { this.change(() => writeBlocks(this.doc, s, blocks)); }
        catch (e) { toast(`넣지 못했습니다: ${e.message}`, 'error'); return { done: 0, rev: null, error: e.message }; }
        return { done: 1, rev: this.rev, key: s.key };
    }

    tool(fn) {
        this.flushTyping();
        const s = this.curSlot();
        if (!s && !this.hasSel()) { toast('먼저 문서에서 글이나 표 칸을 누르세요.'); return; }
        this.change(() => fn(s));
    }

    // 되돌리기·다시 실행: 지금 모양을 반대쪽 더미에 찍어 두고 스냅숏으로 돌아감
    undo() { this.step(this.history, this.future); }
    redo() { this.step(this.future, this.history); }
    step(from, to) {
        this.flushTyping();
        const h = from.pop();
        if (h == null) return;
        to.push({ snap: this.doc.saveSnapshot(), rev: this.rev, caret: this.caret });
        this.doc.restoreSnapshot(h.snap);
        this.doc.discardSnapshot(h.snap);
        this.rev = h.rev;
        this.typingAt = 0;
        this.anchor = null;
        if (h.caret !== undefined) this.caret = h.caret;
        this.redraw();
        if (this.caret) this.setCaret(this.caret);
    }

    // 화면 배율 (0.6.67 속도: WASM 다시 그리지 않고 CSS scale 만 즉시 바꿈)
    zoom(d) { this.zoomTo(Math.round((this.scale + d) * 10) / 10); }
    zoomTo(v) {
        v = Math.min(3, Math.max(0.3, Math.round(v * 100) / 100));
        if (v === this.scale || !this.doc) return;
        const dk = this.desk;
        const fy = (dk.scrollTop + dk.clientHeight / 2) / Math.max(1, dk.scrollHeight), fx = (dk.scrollLeft + dk.clientWidth / 2) / Math.max(1, dk.scrollWidth);
        this.scale = v;
        if (this.pageCache?.length) {
            if (this.ruler) this.ruler.style.width = `${this.pageCache[0].info.width * v}px`;
            for (const c of this.pageCache) {
                c.pageEl.style.width = `${c.info.width * v}px`;
                c.pageEl.style.height = `${c.info.height * v}px`;
                c.inner.style.transform = `scale(${v})`;
            }
            const pct = this.zoomBar?.querySelector('.pct');
            if (pct) pct.textContent = `${Math.round(v * 100)}%`;
            dk.scrollTop = fy * dk.scrollHeight - dk.clientHeight / 2;
            dk.scrollLeft = fx * dk.scrollWidth - dk.clientWidth / 2;
            this.ensureVisiblePages();
            this.drawRuler();
            this.drawSelection();
            this.drawCaret();
        } else {
            this.render();
            dk.scrollTop = fy * dk.scrollHeight - dk.clientHeight / 2;
            dk.scrollLeft = fx * dk.scrollWidth - dk.clientWidth / 2;
            this.refreshTools();
        }
    }
    fit(kind) {
        const info = this.pageCache?.[this.curSlot()?.page || 0]?.info || JSON.parse(this.doc.getPageInfo(this.curSlot()?.page || 0));
        const w = (this.desk.clientWidth - 32) / info.width, h = (this.desk.clientHeight - 60) / info.height;
        this.zoomTo(kind === 'page' ? Math.min(w, h) : w);
    }

    // 고치는 상자가 열려 있으면 그 글을 먼저 넣고 내보냄 (적용을 안 눌러도 빠지지 않게, 리뷰 반영)
    bytes() {
        this.flushTyping();
        this.pendingApply?.();
        return this.ext === 'hwp' ? this.doc.exportHwp() : this.doc.exportHwpx();
    }

    // 저장: 처음엔 새 파일(원본은 그대로), 그 뒤로는 그 파일에 이어 저장하고 판을 하나씩 남김 (0.6.57)
    async save(auto = false, note) {
        if (this.saving) { if (!auto) this.saveAgain = true; return this.saving; }
        const rev = this.rev;   // 이 내용이 저장됨 — 응답 오기 전에 고친 것은 계속 '저장 전'
        const first = !this.docId;
        let shrunk = null;
        const fields = { name: this.saveName(), new: this.src.blank || undefined, doc: this.docId || undefined,
            auto: auto || undefined, note: note || undefined, path: this.src.path && !this.src.copy ? this.src.path : undefined };
        // 0.6.60 파일 그대로 보냄 (예전 base64 JSON 은 15MB 까지만 됐음). '그림 줄여서 저장'을 켰으면 큰 그림만 줄여서
        this.saving = (async () => {
            let data = this.bytes();
            if (shrinkOn() && this.ext === 'hwpx') {
                shrunk = await shrinkHwpx(data);
                data = shrunk.bytes;
            }
            return api.postBytes('/api/hwpedit/save', fields, data);
        })();
        try {
            const r = await this.saving;
            if (shrunk?.count && !auto) toast(`그림 ${shrunk.count}개를 줄여 ${mb(shrunk.before)} → ${mb(shrunk.after)} 로 저장했어요.`, 'ok', 6000);
            if (r.doc) this.docId = r.doc;
            this.applySaved(r, !auto);   // 사람이 누른 저장에서만 묻기 (자동 저장 중에 창이 끼어들지 않게)
            this.savedRev = rev;
            this.savedAt = { time: new Date(), auto };
            this.autoErr = null;
            this.dirtySince = 0;
            if (!auto || first) {
                toast(r.where === 'folder' ? `업무 폴더에 '${r.name}' 로 저장했어요 (원본은 그대로). 이제부터 이 파일에 이어 저장돼요.`
                    : `'${r.name}' 로 저장했어요. 문서 작성 → 만든 문서에서 받을 수 있어요.`, 'ok', 6000);
            }
        } catch (e) {
            if (!auto) throw e;
            this.autoErr = e.message || String(e);
        } finally {
            this.saving = null;
            this.status();
        }
        if (this.saveAgain) { this.saveAgain = false; return this.save(); }
    }

    // 저장한 자리를 제목줄·탭에 (저장한 뒤, 또는 만든 문서를 업무 폴더로 옮긴 뒤 hwpplace.js 가 부름)
    applySaved(r, ask = false) {
        this.savedName = r.name;
        this.headName.textContent = r.name.replace(/\.hwpx?$/i, '');   // 제목줄·탭에 저장한 파일 이름
        this.tab.setTitle(`✎ ${r.name}`);
        this.headWhere.textContent = r.where === 'folder' ? `업무 폴더${r.path.includes('/') ? ` › ${r.path.split('/').slice(0, -1).join(' › ')}` : ''}` : '만든 문서';
        const nextEntry = entryAfterSave(r);
        if (nextEntry) updateTabEntry(this.src.id, nextEntry);
        this.savedPlace = r.where === 'folder' && r.path ? { path: r.path, name: r.name } : { output: r.name, name: r.name };
        if (r.where === 'folder' && r.path) this.tab.setFile?.({ path: r.path, name: r.name, ext: (r.name.match(/\.[^.]+$/) || [''])[0] });   // 쪽지로 보낼 때 저장한 파일이 가게
        syncPlace(this, r, ask);   // F2 만든 문서면 [📁 업무 폴더로], 처음 저장 때 한 번 물어봄
    }

    // D-a 이 문서가 지금 저장된 자리: 업무 폴더 {path} · 만든 문서 {output} · 아직 한 번도 저장 안 한 새 문서면 null
    placeRef() {
        if (this.savedPlace) return this.savedPlace;
        if (this.src.path && !this.src.copy) return { path: this.src.path, name: this.src.name };
        return this.src.output ? { output: this.src.output, name: this.src.name } : null;
    }

    // 자동 저장: 손을 멈추고 10초 뒤, 계속 치고 있어도 1분에 한 번은
    scheduleAuto() {
        clearTimeout(this.autoTimer);
        if (!this.dirty || !autoOn() || !this.doc) { this.dirtySince = 0; return; }
        const now = Date.now();
        this.dirtySince ||= now;
        const wait = Math.max(1000, Math.min(10000, 60000 - (now - this.dirtySince)));
        this.autoTimer = setTimeout(() => { if (this.doc && this.dirty && autoOn()) this.save(true); }, wait);
    }

    // [판 기록]: 저장할 때마다 남은 판 — 보기(새 탭)·이 판으로 되돌리기·받기
    async versionsPop(anchor) {
        this.pane.querySelector('.hwp-pop')?.remove();
        if (!this.docId) {
            toast(autoOn() ? '아직 저장한 적이 없어요. 고치면 잠시 뒤 자동 저장되고, 그때부터 판이 남아요.' : '아직 저장한 적이 없어요. 저장하면 그때부터 판이 남아요.', 'ok', 6000);
            return;
        }
        if (this.saving) await this.saving.catch(() => {});
        const r = await api.get(`/api/hwpedit/versions?doc=${this.docId}`);
        const close = () => { pop.remove(); document.removeEventListener('mousedown', outside, true); };
        const outside = e => { if (!pop.contains(e.target)) close(); };
        const ext = this.ext;
        const fetchV = async v => new Uint8Array(await (await api.get(`/api/hwpedit/version?doc=${this.docId}&n=${v.n}`)).arrayBuffer());
        const stem = (r.name || this.src.name).replace(/\.hwpx?$/i, '');
        const row = (v, i) => el('div.hwp-ver',
            el('div', el('b', whenText(v.time)), el('span.small.muted', ` ${i === 0 ? '지금 판 · ' : ''}${v.note || (v.auto ? '자동 저장' : '직접 저장')} · ${Math.max(1, Math.round(v.size / 1024))}KB`)),
            el('div.hwp-ver-btns',
                el('button.btn.small', { type: 'button', title: '이 판을 새 탭에서 열어 보기 (지금 문서는 그대로)', onclick: guarded(async () => {
                    close(); openHwpEditor({ bytes: await fetchV(v), name: `${stem} (${whenText(v.time).replace(':', '시 ')}분 판).${ext}` }); }) }, '보기'),
                i === 0 ? null : el('button.btn.small', { type: 'button', title: '지금 문서를 이 판 내용으로 (지금 내용도 판으로 남아요)', onclick: guarded(async () => {
                    close(); await this.restoreVersion(v, await fetchV(v)); }) }, '되돌리기'),
                el('button.btn.small', { type: 'button', title: '이 판을 내 PC 로 받기', onclick: guarded(async () => {
                    download(new Blob([await fetchV(v)]), `${stem}_${v.time.slice(0, 16).replace(/[-:T]/g, '')}.${ext}`); }) }, '받기')));
        const verHead = el('h4', `판 기록 — ${r.name} (${r.versions.length}개)`);
        const pop = el('div.hwp-pop.hwp-vers',
            verHead,
            el('p.small.muted', autoOn() ? '저장할 때마다 판이 남아요. 자동 저장은 최근 30개만 두고, 직접 저장(Ctrl+S)한 판은 계속 둬요.' : '저장할 때마다 판이 남아요. 자동 저장이 꺼져 있어요.'),
            ...r.versions.map(row));
        makeDraggable(pop, verHead);
        (anchor?.parentElement || this.panel).append(pop);
        setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
    }

    async restoreVersion(v, bytes) {
        if (this.dirty) await this.save(true);   // 되돌리기 전 지금 내용도 판으로
        const doc = new this.mod.HwpDocument(bytes);
        for (const h of [...this.history, ...this.future]) try { this.doc.discardSnapshot(h.snap); } catch { /* 이미 닫힘 */ }
        this.doc.free?.();
        this.doc = doc;
        this.history = []; this.future = [];
        this.caret = null; this.cur = null;
        this.rev = ++this.revSeq;
        this.render();
        this.renderList();
        this.status();
        await this.save(true, `${whenText(v.time)} 판으로 되돌림`);
        toast(`${whenText(v.time)} 판으로 되돌렸어요. 되돌리기 전 내용도 [판 기록]에 남아 있어요.`, 'ok', 7000);
    }

    // 빈 문서는 첫 줄 글을 파일 이름으로 (_고침 안 붙임)
    saveName() {
        if (!this.src.blank) return this.src.name;
        const title = (this.slots.find(x => x.kind === 'para' && x.text.trim())?.text.trim() || '').replace(/[\\/:*?"<>|]/g, ' ').trim();
        return `${title ? title.slice(0, 40) : '새 문서'}.hwpx`;
    }

    async saveForm() {
        let data = this.bytes();
        if (shrinkOn() && this.ext === 'hwpx') data = (await shrinkHwpx(data)).bytes;
        const r = await api.postBytes('/api/hwpedit/save', { name: this.saveName(), as_form: true }, data);
        toast(`'양식' 폴더에 '${r.name}' 로 보관했어요. 다음부터 [양식에서 시작] 맨 위에 나와요.`, 'ok', 6000);
    }

    downloadCopy() { download(new Blob([this.bytes()]), this.src.name.replace(/(\.hwpx?)$/i, '_고침$1')); }

    // ---- 커서로 바로 쓰기 + 드래그 범위 고르기 (0.6.56 · 0.6.67 · 0.6.84) ----
    setupIme() {
        const ime = this.ime = el('textarea.hwp-ime', { 'aria-label': '문서에 글 쓰기', spellcheck: false, autocomplete: 'off' });
        this.composing = false;
        const clearLater = () => setTimeout(() => { if (!this.composing) ime.value = ''; }, 0);
        ime.addEventListener('compositionstart', () => {
            this.flushText();
            if (this.hasSel() && !this.viewing) this.deleteSel();
            this.composing = true; this.live = null;
            clearTimeout(this.typingTimer);
            this.readComposeStyle();
        });
        ime.addEventListener('compositionupdate', e => this.applyCompose(e.data || ''));
        ime.addEventListener('compositionend', e => {
            if (this.live) this.applyCompose(e.data || '');
            else if (e.data) this.typeText(e.data);
            this.live = null; this.composing = false;
            this.showCompose(''); this.scheduleAfterTyping();
            ime.value = '';
            clearLater();
        });
        ime.addEventListener('input', e => {
            if (e.isComposing || this.composing) return;
            if (e.inputType === 'insertText' && e.data) this.queueText(e.data);
            clearLater();
        });
        ime.addEventListener('paste', e => {
            if (this.viewing) { e.preventDefault(); return; }
            const t = e.clipboardData?.getData('text/plain');
            const img = [...(e.clipboardData?.files || [])].find(f => /^image\//.test(f.type));
            e.preventDefault();
            if (t) this.typeText(t);
            else if (img) guarded(() => this.pastePicture(img))();   // 캡처·복사한 그림만 있을 때 (글도 같이 있으면 글이 먼저)
        });
        ime.addEventListener('copy', e => {
            if (!this.hasSel()) return;
            const txt = S.selectedText(this.doc, this.anchor, this.caret);
            if (!txt) return;
            e.preventDefault();
            e.clipboardData?.setData('text/plain', txt);
        });
        ime.addEventListener('cut', e => {
            if (!this.hasSel()) return;
            const txt = S.selectedText(this.doc, this.anchor, this.caret);
            e.preventDefault();
            if (txt) e.clipboardData?.setData('text/plain', txt);
            if (!this.viewing) this.deleteSel();   // 미리보기에선 복사만
        });
        ime.addEventListener('blur', () => { this.composing = false; this.showCompose(''); this.flushTyping(true); this.pane.querySelector('.hwp-caret')?.classList.add('off'); });
        ime.addEventListener('focus', () => this.pane.querySelector('.hwp-caret')?.classList.remove('off'));
        this.pane.append(ime);
    }

    // 마우스 좌표 (clientX, clientY) 에 가장 가까운 쪽과 쪽 안 좌표
    pageAtClient(clientX, clientY) {
        if (!this.pageCache?.length) return null;
        let best = null, bd = Infinity;
        for (let p = 0; p < this.pageCache.length; p++) {
            const r = this.pageCache[p].inner.getBoundingClientRect();
            const dy = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0;
            if (dy === 0) return { page: p, x: (clientX - r.left) / this.scale, y: (clientY - r.top) / this.scale };
            if (dy < bd) { bd = dy; best = { page: p, x: (clientX - r.left) / this.scale, y: Math.max(0, Math.min(this.pageCache[p].info.height, (clientY - r.top) / this.scale)) }; }
        }
        return best;
    }

    clickAt(e, page, inner) {
        if (!this.doc || e.target.closest('.hwp-box, .hwp-pic-hit, button, input, textarea')) return;
        if (this.selPic) this.selectPic(null);
        this.flushTyping();
        const shiftFrom = e.shiftKey ? this.caret : null;
        if (this.cellBlock) BL.clear(this);
        const r = inner.getBoundingClientRect();
        const pos = C.hit(this.doc, page, (e.clientX - r.left) / this.scale, (e.clientY - r.top) / this.scale);
        if (!pos) {   // 표 칸 안 글상자 등 아직 고칠 수 없는 자리
            if (this.caret || this.anchor) { this.caret = null; this.anchor = null; this.drawSelection(); this.drawCaret(); }
            return;
        }
        e.preventDefault();   // 초점이 입력 칸에 남게
        this.closeBox();
        if (e.detail >= 3) {
            const rng = S.paraRange(this.doc, pos);
            this.anchor = rng.anchor;
            this.setCaret(rng.caret, false, true);
            return;
        }
        if (e.detail === 2) {
            const rng = S.wordRange(this.doc, pos);
            this.anchor = rng.anchor;
            this.setCaret(rng.caret, false, true);
            return;
        }
        if (shiftFrom && BL.dragTo(this, shiftFrom, pos)) { this.desk.focus({ preventScroll: true }); this.refreshTools(); return; }   // Shift+다른 칸 = 칸 블록
        if (e.shiftKey && this.caret && S.sameContainer(this.anchor || this.caret, pos)) {
            if (!this.anchor) this.anchor = this.caret;
            this.setCaret(pos, false, true);
            return;
        }
        this.anchor = pos;
        this.setCaret(pos, false, true);
        this.startDrag();
    }

    // 마우스 끌기로 글자 범위 고르기 (requestAnimationFrame 으로 부드럽게, 쪽 경계 자동 스크롤)
    startDrag() {
        this.stopDrag?.();
        let raf = 0, lastEv = null;
        const step = () => {
            raf = 0;
            if (!lastEv || !this.doc || !this.anchor) return;
            const d = this.desk.getBoundingClientRect();
            if (lastEv.clientY < d.top + 36) this.desk.scrollTop -= 24;
            else if (lastEv.clientY > d.bottom - 36) this.desk.scrollTop += 24;
            const hit = this.pageAtClient(lastEv.clientX, lastEv.clientY);
            if (!hit) return;
            const pos = C.hit(this.doc, hit.page, hit.x, hit.y);
            if (pos && BL.dragTo(this, this.anchor, pos)) return;   // 0.6.117 다른 칸으로 끌면 칸 블록 (한글처럼)
            if (this.cellBlock) { this.cellBlock = null; BL.draw(this); }
            if (!pos || !S.sameContainer(this.anchor, pos) || C.same(this.caret, pos)) return;
            this.caret = pos;
            this.drawSelection();
            this.drawCaret(false);
        };
        const move = ev => { lastEv = ev; if (!raf) raf = requestAnimationFrame(step); };
        const up = () => {
            this.stopDrag?.();
            if (this.cellBlock) { this.anchor = null; this.refreshTools(); this.desk.focus({ preventScroll: true }); return; }
            if (this.anchor && this.caret && C.same(this.anchor, this.caret)) this.anchor = null;
            this.drawSelection();
            this.refreshTools();
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
        this.stopDrag = () => {
            if (raf) cancelAnimationFrame(raf);
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', up);
            this.stopDrag = null;
        };
    }

    drawSelection() {
        if (!this.pageCache) return;
        for (const p of this.selPages) {
            const c = this.pageCache[p];
            if (c) clear(c.selWrap);
        }
        this.selPages.clear();
        if (!this.hasSel()) return;
        const boxes = S.rects(this.doc, this.anchor, this.caret);
        const byPage = new Map();
        for (const b of boxes) {
            const c = this.pageCache[b.pageIndex];
            if (!c) continue;
            let frag = byPage.get(b.pageIndex);
            if (!frag) byPage.set(b.pageIndex, frag = document.createDocumentFragment());
            frag.append(el('div.hwp-sel', { style: `left:${b.x}px;top:${b.y}px;width:${Math.max(2, b.width)}px;height:${Math.max(10, b.height)}px` }));
        }
        for (const [p, frag] of byPage) {
            this.pageCache[p].selWrap.append(frag);
            this.selPages.add(p);
        }
    }

    selectAll() {
        if (!this.caret || !this.doc) return;
        this.flushTyping();
        const rng = S.allRange(this.doc, this.caret);
        this.anchor = rng.anchor;
        this.setCaret(rng.caret, false, true);
    }

    async copySelection(cut = false) {
        if (!this.hasSel()) return;
        const txt = S.selectedText(this.doc, this.anchor, this.caret);
        if (txt) {
            try { await navigator.clipboard.writeText(txt); } catch { /* 클립보드 권한 없을 때 무시 */ }
            toast(cut ? '고른 글을 잘라냈어요.' : '고른 글을 복사했어요.', 'ok', 1800);
        }
        if (cut) this.deleteSel();
    }

    deleteSel() {
        if (!this.hasSel()) return;
        const a = this.anchor, b = this.caret;
        this.anchor = null;
        this.drawSelection();
        this.caretEdit(() => S.deleteSelection(this.doc, a, b), false, false);
    }

    // 커서가 든 칸(본문 문단·표 칸) → '고른 곳' (서식 단추·AI 도움이 그 칸에)
    slotOf(pos) {
        if (!pos) return null;
        if (!pos.cell) return this.slots.find(x => x.kind === 'para' && x.sec === pos.sec && x.para === pos.para);
        const path = pos.cell.path, i = path[path.length - 1].cellParaIndex;
        const key = `c|${pos.sec}|${pos.cell.pp}|${JSON.stringify(path.map((c, k) => k === path.length - 1 ? { ...c, cellParaIndex: 0 } : c))}`;
        return this.slots.find(x => x.key === `${key}|${i}`) || this.slots.find(x => x.key === key);
    }

    // 커서 자리의 글자 모양을 캐시해 한글 조합 미리 보기(.hwp-compose)에도 같은 서식을 즉시 반영 (0.6.70)
    readComposeStyle() {
        this.composeProps = null;
        if (!this.caret || !this.doc) return;
        try {
            const p = this.caret;
            const off = Math.max(0, p.off > 0 ? p.off - 1 : 0);
            const r = p.cell
                ? this.doc.getCellCharPropertiesAtByPath(p.sec, p.cell.pp, JSON.stringify(p.cell.path), off)
                : this.doc.getCharPropertiesAt(p.sec, p.para, off);
            this.composeProps = JSON.parse(r);
        } catch { this.composeProps = null; }
    }

    setCaret(pos, keepX = false, extend = false) {
        this.flushText();   // 커서를 옮기기 전에 모아 둔 글자는 옛 자리에
        if (this.selPic) this.selectPic(null);
        if (extend) {
            if (!this.anchor) this.anchor = this.caret;
            if (this.anchor && !S.sameContainer(this.anchor, pos)) this.anchor = null;
        } else {
            this.anchor = null;
        }
        this.caret = pos;
        this.typingAt = 0;   // 커서를 옮기면 되돌리기 묶음도 끊김
        if (!keepX) this.prefX = -1;
        const s = this.slotOf(pos);
        if (s && s.key !== this.cur) this.select(s.key);
        this.readComposeStyle();
        this.drawSelection();
        this.drawCaret(true);
        this.ime.focus({ preventScroll: true });
    }

    // 칸 목록·Tab·[글 고치기] → 그 칸 끝에 커서
    caretToSlot(s) {
        if (!s || !this.doc) return;
        this.flushTyping();
        const pos = C.hit(this.doc, s.page, s.x2 - 2, s.y2 - 4);
        if (pos) this.setCaret(C.lineEdge(this.doc, pos, true));
        else this.select(s.key, true);
    }

    drawCaret(scroll) {
        this.caretEl?.remove();
        this.caretEl = null;
        this.wrap?.classList.toggle('typing', !!this.caret);
        const last = this.lastRect;
        this.lastRect = null;
        if (!this.caret || !this.doc) return;
        const r = last?.caret === this.caret ? last.r : C.rect(this.doc, this.caret);
        const cEntry = r && this.pageCache?.[r.pageIndex];
        const inner = cEntry?.inner;
        if (!inner) return;
        const hasRange = this.hasSel();
        const c = this.caretEl = el(`div.hwp-caret${document.activeElement === this.ime ? '' : '.off'}${hasRange ? '.in-sel' : ''}`,
            { style: `left:${r.x}px;top:${r.y}px;height:${r.height || 14}px` });
        inner.append(c);
        const b = c.getBoundingClientRect();
        Object.assign(this.ime.style, { left: `${b.left}px`, top: `${b.top}px`, height: `${Math.max(12, b.height)}px` });
        if (scroll) {
            const d = this.desk.getBoundingClientRect();
            if (b.top < d.top + 20 || b.bottom > d.bottom - 40) c.scrollIntoView({ block: 'nearest' });
        }
    }

    // 한글 조합 중 글자를 문서에 바로 넣고 조합마다 바꿈 (2026-12-10 "겹쳐서 보여": 끼워 칠 때 미리 보기가 뒤 글자에 겹쳤음)
    applyCompose(t) {
        if (this.viewing || !this.caret || !this.doc) return this.showCompose(t);
        const live = this.live ||= { pos: this.caret, len: 0 }; if (live.len === 0 && !t) return;
        const keep = this.caret !== live.pos ? this.caret : null;   // 조합 중 커서를 딴 곳으로 옮겼으면 그대로 둠
        this.caret = live.pos;
        this.caretEdit(p => {
            const base = { ...p, off: p.off - live.len }; C.delRange(this.doc, base, live.len);
            live.len = t.length; return t ? C.insert(this.doc, base, t) : base;
        }, true, true);
        live.pos = this.caret; if (keep) this.caret = keep;
    }

    // 한글 조합 중인 글자 미리 보기 (커서 자리의 글자 모양 + 바로 옆 SVG 글꼴·굵기·크기·색 그대로, 0.6.84)
    showCompose(t) {
        this.pane.querySelector('.hwp-compose')?.remove();
        if (!t || !this.caretEl) return;
        const c = this.caretEl;
        const x = parseFloat(c.style.left) || 0;
        const y = parseFloat(c.style.top) || 0;
        const h = parseFloat(c.style.height) || 14;
        // 옆 글자 모양은 조합 하나(한 글자)에 한 번만 찾음: 자모마다 쪽의 모든 글자를 재면 느림 (2026-12-08)
        const at = `${x},${y},${h}`;
        if (this.composeSample?.at !== at) this.composeSample = { at, v: C.sampleNearestSvgStyle(c.parentElement, x, y, h) };
        const svgSample = this.composeSample.v;
        const st = C.composeStyleCss({
            left: c.style.left, top: c.style.top, height: h,
            cp: this.composeProps, svgSample,
        });
        c.parentElement.append(el('span.hwp-compose', { style: st }, t));
    }

    caretEdit(fn, typing = false, fast = typing) {
        this.editAt = Date.now();
        let hint;
        try { hint = { page: C.rect(this.doc, this.caret)?.pageIndex ?? 0, sec: this.caret.sec, paras: this.doc.getParagraphCount(this.caret.sec) }; } catch { hint = undefined; }
        guarded(() => this.change(() => {
            const p = fn(this.caret);
            if (!p) return null;
            if (p._deferred) { this.hasDeferred = true; delete p._deferred; }
            this.caret = p;
        }, { typing, hint, fast }))();
        if (!fast) {
            const s = this.slotOf(this.caret);   // Enter 로 새 문단에 오면 '고른 곳'도 그 문단으로
            if (s && s.key !== this.cur) this.select(s.key);
        }
        this.readComposeStyle();
        this.drawSelection();
        this.drawCaret(true);
    }

    // 붙여넣기(Ctrl+V)로 사진 넣기 (0.6.91): 커서가 있는 그 자리에. 크기는 가로 8cm 안(칸이면 칸 안으로), 큰 사진은 줄여서
    async pastePicture(file) {
        if (!this.caret || !this.doc) return toast('먼저 문서에서 사진 넣을 자리를 누르세요.');
        const img = await readPicture(file, true);
        const hadSel = this.hasSel();
        const a = this.anchor, b = this.caret;
        if (hadSel) { this.anchor = null; this.drawSelection(); }
        const cellW = this.caret.cell ? (this.slotOf(this.caret)?.cellBox?.w ?? null) : null;
        this.caretEdit(p => {
            if (hadSel) p = S.deleteSelection(this.doc, a, b) || p;
            return PIC.insertAt(this.doc, p, img.bytes, img.ext, img.w, img.h, Math.min(8 * HU_PER_CM, img.w * 75), file.name?.replace(/\.[^.]+$/, '') || '붙여넣은 사진', cellW);
        });
        toast(`사진을 붙여넣었어요 (${img.note}). 그림을 눌러 끌면 위치를 옮길 수 있어요.`, 'ok');
    }

    typeText(t) {
        if (!this.caret || !this.doc) return;
        const lines = t.replace(/\r\n?/g, '\n').split('\n');
        const hadSel = this.hasSel();
        const a = this.anchor, b = this.caret;
        if (hadSel) { this.anchor = null; this.drawSelection(); }
        const fast = !hadSel && lines.length === 1;
        this.caretEdit(p => {
            if (hadSel) p = S.deleteSelection(this.doc, a, b) || p;
            lines.forEach((line, i) => {
                if (i) p = C.split(this.doc, p);
                if (line) p = C.insert(this.doc, p, line);
            });
            return p;
        }, !hadSel && lines.length === 1, fast);
    }

    // 커서 글쇠: 지우기·Enter·방향키(Shift=선택)·Home/End·Tab(다음 칸)·Esc. 처리하면 true
    caretKey(e, go) {
        const d = this.doc, k = e.key, sh = e.shiftKey;
        const move = (p, keepX) => go(() => this.setCaret(p, keepX, sh));
        if (k === 'Backspace') {
            if (this.hasSel()) { go(() => this.deleteSel()); return true; }
            const emp = RD.emptyRow(d, this.caret);   // 줄 전체가 빈 표 칸이면 줄 지우기를 물음
            if (emp) { go(() => RD.ask(this, () => this.caretEdit(() => RD.deleteRow(d, emp)))); return true; }
            const fast = this.caret.off > 0;
            go(() => this.caretEdit(p => C.backspace(d, p), fast, fast));
            return true;
        }
        if (k === 'Delete') {
            if (this.hasSel()) { go(() => this.deleteSel()); return true; }
            const fast = this.caret.off < C.paraLen(d, this.caret);
            go(() => this.caretEdit(p => C.del(d, p), fast, fast));
            return true;
        }
        if (k === 'Enter') {
            const hadSel = this.hasSel(), a = this.anchor, b = this.caret;
            if (hadSel) { this.anchor = null; this.drawSelection(); }
            go(() => this.caretEdit(p => { if (hadSel) p = S.deleteSelection(d, a, b) || p; return C.split(d, p); }, false, false));
            return true;
        }
        if (k === 'ArrowLeft' || k === 'ArrowRight') {
            if (!sh && this.hasSel()) {
                const rng = S.normalize(this.anchor, this.caret);
                go(() => this.setCaret(k === 'ArrowLeft' ? rng.start : rng.end, false, false));
                return true;
            }
            move(C.moveH(d, this.caret, k === 'ArrowLeft' ? -1 : 1));
            return true;
        }
        if (k === 'ArrowUp' || k === 'ArrowDown') {
            const base = !sh && this.hasSel() ? (k === 'ArrowUp' ? S.normalize(this.anchor, this.caret).start : S.normalize(this.anchor, this.caret).end) : this.caret;
            const r = C.moveV(d, base, k === 'ArrowUp' ? -1 : 1, this.prefX ?? -1);
            this.prefX = r.prefX;
            move(r.pos, true);
            return true;
        }
        if (k === 'Home' || k === 'End') { move(C.lineEdge(d, this.caret, k === 'End')); return true; }
        if (k === 'Tab' && this.caret.cell) {   // 표 칸 안: 다음·앞 칸 (한글처럼)
            this.flushTyping();
            const vis = this.slots.filter(x => x.kind === 'cell' && x.para === this.caret.cell.pp);
            const i = vis.findIndex(x => x.key === this.cur);
            const n = vis[i + (sh ? -1 : 1)];
            if (n) go(() => this.caretToSlot(n)); else e.preventDefault();
            return true;
        }
        if (k === 'Tab') { go(() => this.typeText('\t')); return true; }
        if (k === 'Escape') {
            if (this.hasSel()) { go(() => { this.anchor = null; this.drawSelection(); this.drawCaret(false); }); return true; }
            go(() => { this.flushTyping(true); this.caret = null; this.anchor = null; this.drawSelection(); this.drawCaret(); this.desk.focus({ preventScroll: true }); });
            return true;
        }
        return false;
    }

    // ---- 오른쪽 AI 채팅창에 줄 것: 고른 칸 + 문서 칸 목록 + 전체 문서 글, [칸에 넣기] ----
    dockHelper() {
        if (!this.doc) return null;
        const s = this.curSlot();
        const docText = () => {
            const parts = [];
            for (const x of this.slots || []) {
                const txt = (x.text || '').trim();
                if (!txt) continue;
                const lbl = x.label && !x.isLabel ? `[${x.label}] ` : '';
                parts.push(lbl + txt);
                if (parts.join('\n').length > 11500) break;
            }
            return parts.join('\n').slice(0, 12000);
        };
        // 0.6.171 AI 답을 문서 칸에 바로 넣기 (aidock-docput.js): 칸 지도 · 여러 칸 한 번에 넣기(되돌리기 한 번) · 그 칸 보여 주기
        const put = {
            cells: () => cellMap(this.slots || [], slotLabel),
            putMany: items => this.putMany(items),
            isEmpty: () => !!this.slots?.length && !this.slots.some(x => String(x.text || '').trim()),   // 글이 하나도 없는 새 문서
            putBody: text => this.putBody(text),
            tabId: this.src.id, source: tabSource(this.src.id),   // 쪽지 등에서 열었으면 그 자료 (memoctx.js)
            undoPut: rev => { if (this.rev !== rev || !this.history.length) return false; this.undo(); return true; },
            showCell: key => { if (this.slots.some(x => x.key === key)) { showTabWhere(t => editors.get(t.id) === this); this.select(key, true); } },
        };
        if (!s) {
            return {
                docName: this.src.name,
                docText, ...put,
                label: '', key: '', text: '', empty: [],
                title: `한글 편집기 · ${this.src.name}`,
                context: '',
                insert: () => false,
                insertByLabel: () => false,
            };
        }
        const lines = this.slots.filter(x => !x.isLabel && (x.label || x.text.trim()))
            .map(x => `${x.key === s.key ? '▶ ' : ''}[${slotLabel(x)}] ${x.text.replace(/\n/g, ' / ') || '(빈칸)'}`);
        const empty = this.slots.filter(x => x.label && !x.text.trim());
        return {
            docName: this.src.name,
            docText, ...put,
            label: slotLabel(s), key: s.key, text: s.text, empty: empty.map(x => x.label),
            title: `한글 편집기 · ${this.src.name}`,
            context: `[문서] ${this.src.name}\n[고른 칸] ${slotLabel(s)}\n[고른 칸 지금 글]\n${s.text || '(빈칸)'}\n[문서의 칸들 (▶ 가 고른 칸)]\n${lines.join('\n')}`,
            insert: (text, key = s.key) => { const ok = this.setText(key, text); if (ok) this.select(key, true); return ok; },
            insertByLabel: (label, text) => {
                const t = this.slots.find(x => x.label === label && !x.text.trim());   // 같은 이름이어도 빈칸만 (채운 칸 덮지 않게)
                return t ? this.setText(t.key, text) : false;
            },
        };
    }
}

// AI 채팅창: 지금 앞에 있는 탭이 편집기면 그 고른 칸을 알려 줌
function syncDock() {
    const id = activeTabInfo()?.id;
    const ed = id && editors.get(id);
    setDockHelper(ed ? ed.dockHelper() : null);
}
on('tab', id => {
    const ed = id && editors.get(id);
    if (ed) {
        ed.ensureLoaded();
        lastActiveEditorId = id;
        persistSession();
    } else if (id === 'menu' && activeTabInfo()?.view === 'documents') {
        lastActiveEditorId = null;
        persistSession();
    }
    syncDock();
});
window.addEventListener('beforeunload', e => {
    for (const ed of editors.values()) {
        if (ed.dirty || ed.pendingApply) {
            e.preventDefault();
            e.returnValue = '';
            return;
        }
    }
});
