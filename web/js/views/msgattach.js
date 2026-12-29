// 📎 받은 쪽지 첨부 열기 · 그 파일을 붙여 답장 (0.6.146, 선생님 2026-12-04 "메신저에서 첨부파일 열면 팝업으로 첨부파일이 열리고
// 첨부한 상태로 답장하는 기능", 앞서 "메신저의 첨부파일을 문서 편집기로 열면 문서 편집기에 답장하기로 보내는 기능")
// - 쪽지 창의 첨부를 누르면: 업무 폴더에 받아 둔 파일은 바로, 아직이면 쿨메신저가 받아 업무 폴더(자동 분류 자리)에 둔 뒤
//   떠 있는 문서 창으로 엶 (한글은 한글 편집기, PDF·엑셀은 보기). 앱 안에서 못 보는 종류는 이 PC 의 원래 프로그램으로.
// - 문서 창 머리 아래 [↩ 쪽지로] [↩ 답장에 첨부] (docback.js, D-a 에서 이름 맞춤 — 예전 [↩ 이 파일 붙여 답장]): 고친 내용이
//   있으면 먼저 저장(원본은 그대로, '_고침' 새 파일)하고 그 파일을 그 쪽지의 답장 칸에 붙인 뒤 쪽지 창을 앞으로 → [보내기].
// - D-a: 문서 작성 '만든 문서'(업무 폴더 밖)도 붙음, 쪽지 쓰기 칸 위 '📎 열린 문서 첨부' 칩(openDocRow).
// - [보내기] 때(prepareFiles) 열린 문서에서 붙인 파일은 마지막으로 저장한 내용으로 다시 붙임 (붙인 뒤에 더 고쳤어도).
// - 첨부 옆 '📁 저장 [수행평가] [행사·체험학습] [다른 곳…]' 폴더 칩 (F2 12-08, 예전 0.6.181 [📁 ○○에 저장][▾] 을 바꿈):
//   칩을 누르면 그 폴더에 바로 저장. 추천은 desk/attachsuggest.py → 정하는 법 하나, 폴더 고르기 창은 web/js/folderpick.js.
// - 첨부를 끌어 폴더에 놓아 저장하기도 그대로 됩니다 (attachdrag.js, 0.6.145).
import { api } from '../api.js';
import { el, clear, toast, guarded } from '../ui.js';
import { icon } from '../icons.js';
import { fileMark, setOpenDocs } from './msgcompose.js';
import { holding } from './msgdraft.js';
import { listTabs } from '../shell.js';
import { offerBack } from '../docback.js';
import { openDocument } from './fileview.js';
import { dragAttach, saveAttach } from '../attachdrag.js';
import { pickFolder, dirChips } from '../folderpick.js';
import { setTabSource, memoSource } from '../memoctx.js';
import { folderOn } from '../store.js';

const VIEWABLE = /\.(hwpx?|pdf|xlsx|txt|html?|odt|docx)$/i;   // 앱 안에서 여는 종류 (desk/folderdoc.py SUPPORTED 와 같게)
export const MAX_FILES = 20;   // 서버 _upload_paths 와 같게
const DOC_NOTE = '열린 문서 · 보낼 때 저장한 내용으로';

// messenger.js 가 줌: { draftFor(key), openReply(memo), beforeOpen(), onFetched(itemId) }
let ctx = {};
export function setupAttach(c) { ctx = c; }

// 받아 둔 첨부 기록 중 업무 폴더 안에 지금 있는 것의 업무 폴더 기준 경로 (없으면 '')
export const workRel = rec => (rec?.exists && rec.where && !/^([A-Za-z]:|[\\/])/.test(rec.where) ? rec.where : '');

// 같은 이름 기록이 여럿이면(옮겼다 다시 받음 등) 지금 있는 마지막 것
export function recFor(recs, name) {
    const same = (recs || []).filter(r => r.name === name);
    return [...same].reverse().find(r => r.exists) || same[0] || null;
}

const extOf = name => (name.match(/\.[^.]+$/) || [''])[0].toLowerCase();

// 받은 첨부 한 개 (쪽지 창): 누르면 열기, 끌면 폴더에 저장. sender 가 있으면 연 창에 [↩ 쪽지로] [↩ 답장에 첨부]
export function attachChip(name, rec, it, sender = '') {
    const rel = workRel(rec);
    const cool = it.source === 'cool';
    if (!rel && !cool) {
        return el('span.md-file', { title: `${name}\n${rec?.where ? `받아 둔 곳: ${rec.where}` : '아직 받지 않은 첨부'}` },
            fileMark(name), ' ', name, rec?.where ? el('span.muted.small', ' · 받음') : null);
    }
    const view = VIEWABLE.test(name);
    const bar = cool && folderOn();   // F4 업무 폴더 쓰기 끔: 저장 칩 없음
    const openLabel = rel ? '열기' : '받아서 열기';
    const tip = [
        name,   // 12-21 선생님 "첨부 칩에 마우스 올리면 파일 이름 전체 보이게" (긴 이름은 칩에서 … 로 잘림)
        rel ? `열기 — 업무 폴더 ${rel}` : '받아서 열기 — 쿨메신저가 받아 업무 폴더에 둔 뒤 엽니다 (1분쯤, 쿨메신저에서 이 쪽지가 읽음으로 바뀜)',
        view ? (sender ? '떠 있는 문서 창으로 열리고, 창 위 [↩ 답장에 첨부]로 고친 파일을 붙여 답장합니다' : '떠 있는 문서 창으로 엽니다')
            : '이 PC 의 원래 프로그램으로 엽니다',
        bar ? '마우스를 올리면 [열기]와 저장할 폴더가 나옵니다 (끌어서 폴더에 놓아도 됩니다)' : '',
    ].filter(Boolean).join('\n');
    const chip = el('button.md-file.open', { type: 'button', title: bar ? name : tip, onclick: () => openAttach(it, name, rec, sender) },
        fileMark(name), ' ', name, bar ? null : el('span.muted.small', ` · ${openLabel}`));
    const one = cool ? dragAttach(chip, { item: it.id, name, received: !!rec?.exists }) : chip;
    if (!bar) return one;
    // F2(선생님 2026-12-08 "칩을 바로 표시하지 말고 파일에 마우스를 올리면 열기 저장하기 나오게"): 첨부 줄은 이름만,
    // 마우스를 올리거나(키보드로 오면) 바로 아래에 [열기] + 📁 저장 폴더 칩이 떠 있는 작은 줄로. 추천은 그때 처음 물어봄.
    // 마우스가 없는 화면(터치)은 늘 보임 (messenger.css @media (hover: none)).
    const save = saveButtons(it, name, rec);
    const acts = el('span.md-act', { role: 'group', 'aria-label': `${name} 열기·저장` },
        el('span.md-act-name', name),   // 12-21 마우스를 올리면 잘리지 않은 파일 이름 전체를 떠 있는 줄 맨 앞에
        el('button.md-act-open', { type: 'button', onclick: () => openAttach(it, name, rec, sender) }, '열기'),
        save.box,
        // 설명은 마우스 풍선(title) 대신 저장 폴더 칩 옆 줄에 (선생님 12-11 "메모를 저장폴더 칩 옆에 두고": 풍선이 파일 이름을 가렸음)
        el('span.md-act-tip.small.muted', tip.split('\n').slice(1).filter(l => !l.startsWith('마우스를 올리면')).join(' · ')));
    const wrap = el('span.md-chipwrap', one, acts);
    // 추천을 받은 뒤에야(.ready) 줄이 뜸 → 뜬 다음에 칩이 더해지거나 자리가 바뀌어 마우스 밑에서 움직이지 않게
    const show = () => {
        if (wrap.classList.contains('ready')) {
            if (getComputedStyle(acts).visibility !== 'visible') fitAct(wrap, acts);
            return;
        }
        save.load().finally(() => { fitAct(wrap, acts); wrap.classList.add('ready'); });
    };
    wrap.addEventListener('mouseenter', show);
    wrap.addEventListener('focusin', show);
    if (matchMedia('(hover: none)').matches) save.load();
    return wrap;
}

// 떠 있는 줄 자리 (줄이 안 보일 때만 부름):
// - 늘 위로(.up) 띄움: 아래로 띄우면 첨부 칸 바로 아래 [새 쪽지·쪽지로 문서 만들기·끝냄] 줄을 덮어
//   마우스를 올린 동안 끝냄을 못 누름 (가상 교사 점검 378-4, 노트북). 위는 '📎 첨부' 머리·윗줄 첨부라 잠깐 가려도 됨
// - 위에 자리가 없을 때만(쪽지 글을 내려 첨부가 칸 맨 위에 붙음) 아래로
// - 쪽지 스크롤 칸 밖으로 넘치지 않게: 폭은 첨부 칸 왼쪽 ~ 스크롤 칸 오른쪽까지(짧은 쪽지는 말풍선이 좁아
//   칸 너비로 막으면 칩이 두 줄로 꺾여 글을 더 가림), 오른쪽으로 넘치면 왼쪽으로 당김
function fitAct(wrap, acts) {
    const box = wrap.closest('.md-files') || wrap.parentElement;
    if (!box) return;
    const view = scrollBox(wrap);
    const b = box.getBoundingClientRect(), w = wrap.getBoundingClientRect();
    const lim = view ? view.getBoundingClientRect() : b;
    const right = Math.max(b.right, lim.right - 8);
    acts.style.maxWidth = `${Math.max(160, Math.floor(right - b.left))}px`;   // 높이는 이 폭으로 줄이 꺾인 뒤에 잼
    wrap.classList.toggle('up', w.top - (view ? lim.top : 0) >= acts.offsetHeight + 6);
    // 너비는 offsetWidth 로 (getBoundingClientRect 는 숨은 동안 작게(scale) 줄인 크기라 덜 당겨짐)
    const over = w.left + acts.offsetWidth - right;
    acts.style.left = over > 0 ? `${-Math.min(over, w.left - b.left)}px` : '0px';
}

// 첨부 줄을 담은 스크롤 칸 (넘치면 잘리는 곳). 없으면 null (화면 맨 위 기준)
function scrollBox(node) {
    for (let p = node.parentElement; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p).overflowY;
        if (o === 'auto' || o === 'scroll' || o === 'hidden') return p;
    }
    return null;
}

// 저장할 폴더 칩 (F2, 선생님 2026-12-08 "너무 이질적인대", "유사도를 측정해서"): 추천 폴더 2~3개를 작은 칩으로,
// 누르면 그 폴더에 저장, [다른 곳…] 은 폴더 고르기 창. 추천은 정하는 법 하나(desk/tidydecide.py rank — 전에 둔 곳·같은
// 보낸 사람·쪽지 글·비슷한 파일). 칩 모양·이름은 folderpick.js dirChips (한글 편집기 '업무 폴더로'와 같음).
// 이미 업무 폴더의 제자리에 있으면 어디에 있는지만 보여 주고 [옮기기] 로 바꿀 수 있게 합니다
// ('받은 파일' 은 아직 분류 전이라 칩). { box, load } — load() 는 처음 한 번만 추천을 물어보고, 칩을 넣은 뒤 끝나는 약속(Promise)을 돌려줌.

function saveButtons(it, name, rec) {
    const dir = dirOf(workRel(rec));
    const sorted = dir && !rec?.incoming && !dir.split('/').includes(INBOX_DIR);   // incoming: 업무 폴더 안 쿨메신저 받은 파일 폴더 (서버가 알려 줌)
    const box = el('span.md-save');
    if (sorted) {
        clear(box, el('span.md-where.small', `✓ 📁 ${dir.replace(/\//g, ' › ')}`),
            el('button.dirchip.other', { type: 'button', title: '다른 폴더로 옮기기',
                onclick: e => openPick(e.currentTarget, it, name, rec, '어디로 옮길까요?') }, '옮기기'));
        return { box, load: () => Promise.resolve() };
    }
    const other = el('button.dirchip.other', {
        type: 'button', title: '다른 폴더 고르기 · 새 폴더 만들기',
        onclick: e => openPick(e.currentTarget, it, name, rec),
    }, '다른 곳…');
    clear(box, el('span.md-save-lbl', '📁 저장'), other);
    let asked = null;
    const load = () => (asked ||= ask(it, name).then(info => {
            other.before(...dirChips(info.suggest, (d, s) => saveAttach({ item: it.id, name, received: !!rec?.exists }, { dir: d, make: !!s?.new }), { now: dir }));
        }).catch(() => { /* 추천을 못 받으면 [다른 곳…] 만 (누르면 폴더 고르기 창) */ }));
    return { box, load };
}

const INBOX_DIR = '받은 파일';   // desk/attachfile.py INBOX_DIR (아직 분류하지 않은 자리)
const dirOf = rel => (rel && rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '');
const cache = new Map();   // 첨부마다 한 번만 추천을 물어봄

async function ask(it, name) {
    const key = `${it.id}\u0000${name}`;
    if (!cache.has(key)) cache.set(key, await api.post('/api/messenger/attach-suggest', { item_id: it.id, name }));
    return cache.get(key);
}

const openPick = guarded(async (anchor, it, name, rec, title) => {
    const info = await ask(it, name);
    pickFolder(anchor, info, choice => saveAttach({ item: it.id, name, received: !!rec?.exists }, choice), title ? { title } : {});
});

const opening = new Set();   // 같은 첨부를 두 번 눌러 쿨메신저가 두 번 받지 않게
export const openAttach = guarded(async (it, name, rec, sender = '') => {
    const key = `${it.id}\u0000${name}`;
    let busy = null;
    if (opening.has(key)) { toast('그 첨부를 여는 중이에요…', 'info', 2500); return; }
    opening.add(key);
    try {
        const memo = sender ? { id: it.id, sender, status: it.status } : null;
        if (it.source !== 'cool') { await openWin({ path: workRel(rec), name, ext: extOf(name) }, null, it); return; }
        if (!workRel(rec)) busy = centerBusy(`📥 쿨메신저에서 '${name}' 받는 중…`, '1분쯤 걸릴 수 있어요. 다른 일을 하셔도 돼요.');
        const r = await api.post('/api/messenger/open-attach', { item_id: it.id, name, original: !VIEWABLE.test(name) });
        if (r.fetched) ctx.onFetched?.(it.id);   // 쪽지 창의 첨부 칸을 '열기'로
        if (r.opened) { toast(`'${r.name}' 을 이 PC 의 원래 프로그램으로 열었어요 (작업 표시줄의 새 창). 업무 폴더 ${r.path}`, 'info', 7000); return; }
        busy?.remove();
        busy = null;
        await openWin(r, memo, it);
    } finally {
        busy?.remove();
        opening.delete(key);
    }
});

// 받는 중 안내: 화면 구석 알림 대신 화면 가운데 작은 카드 (누르면 닫힘, 받기는 계속)
function centerBusy(text, sub) {
    const card = el('div.center-busy', { role: 'status', title: '눌러서 닫기 (받기는 계속돼요)', onclick: () => card.remove() },
        el('span.center-busy-spin'), el('div', el('b', text), el('div.center-busy-sub', sub)));
    document.body.append(card);
    return card;
}

async function openWin(f, memo, it = null) {
    ctx.beforeOpen?.();   // 쪽지 창은 문서 창 뒤로 (누르면 다시 앞으로)
    // 선생님 2026-12-08 "팝업을 띄울거면 화면 가운데에 잘 보이도록": 오른쪽 반쪽 대신 가운데 큰 창 (창 단추로 반쪽에 붙일 수 있음)
    const tab = await openDocument({ path: f.path, name: f.name, ext: f.ext }, { canOpen: true });
    if (it && tab?.id) setTabSource(tab.id, memoSource(it));   // AI 채팅창 [🪄 쪽지 내용으로 빈칸 채우기] (memoctx.js)
    if (memo && tab) offerBack(tab, { ...memoSource(it), from: memo.sender, source: 'cool' }, { note: `📎 ${memo.sender} 선생님 쪽지의 첨부` });
}

// 고친 내용이 있으면 저장하고 그 문서가 저장된 자리 {path}(업무 폴더) · {output}(만든 문서, D-a)
// (한글 편집기는 처음 저장 때 '_고침' 새 파일 → 자리가 그 파일로 바뀜)
export async function savedPlace(tab) {
    if (tab.spec.unsaved?.()) {
        if (!tab.spec.save) throw new Error('저장하지 않은 고침이 있어요. 저장한 뒤 다시 눌러 주세요.');
        toast('고친 내용을 먼저 저장하는 중…', 'info', 3000);
        await tab.spec.save();
        if (tab.spec.unsaved?.()) throw new Error('고친 내용을 저장하지 못해 붙이지 않았어요. 저장한 뒤 다시 눌러 주세요.');
    }
    const p = tab.spec.place?.() || (tab.file?.path ? { path: tab.file.path, name: tab.file.name } : null);
    if (!p) throw new Error('아직 한 번도 저장하지 않은 빈 문서예요. 내용을 쓰고 저장한 뒤 다시 눌러 주세요.');
    return p;
}
const attachPlace = p => api.post('/api/messenger/attach-work', p.output ? { output: p.output } : { path: p.path });

// 열린 문서 하나를 쓰던 쪽지에 붙임 (같은 창에서 붙인 것은 바꿈). 붙였으면 true
export const attachDocTo = (draft, tab) => holding(draft, async () => {
    const got = await attachPlace(await savedPlace(tab));
    draft.files = draft.files.filter(x => x.tab !== tab && !(got.path && x.path === got.path));
    if (draft.files.length >= MAX_FILES) { toast(`쪽지 하나에 파일은 ${MAX_FILES}개까지 붙일 수 있어요`, 'error'); return false; }
    draft.files.push({ ...got, tab, note: DOC_NOTE });
    return true;
});

// [↩ 답장에 첨부] (docback.js): 그 쪽지 답장 칸에 붙이고 쪽지 창을 앞으로
export async function attachOpenDoc(tab, memo) {
    const draft = ctx.draftFor(`reply:${memo.id}`);
    if (!(await attachDocTo(draft, tab))) return;
    toast(`📎 '${draft.files.at(-1).name}' 을 답장 칸에 붙였어요. 내용을 쓰고 [보내기]를 누르세요.`, 'ok', 5000);
    await ctx.openReply(memo);
}

// [✉ 다른 분께] (docback.js, 선생님 12-09 "쪽지에서 연 문서는 … 다른사람에게 전송도 가능하게 / 전송 하기 전에 첨부파일 추가"):
// 고친 내용을 저장하고 '✉ 새 쪽지' 칸에 붙여 둠 → 받는 사람·다른 첨부 더하기·[보내기]는 쓰기 칸에서 선생님이
export async function attachToNew(tab) {
    const draft = ctx.draftFor('new');
    if (!(await attachDocTo(draft, tab))) return false;
    toast(`📎 '${draft.files.at(-1).name}' 을 새 쪽지에 붙였어요. 받는 분을 더하고 [보내기]를 누르세요.`, 'ok', 5000);
    return true;
}

// 쪽지 쓰기 칸 위 '📎 열린 문서 첨부' 칩 줄 (D-a, 흐름 검토 '쪽지 쓰기 칸에서는 열린 문서 첨부 칩'):
// 지금 열려 있는 한글 문서(업무 폴더 문서·만든 문서·쪽지로 만든 새 문서)를 한 번 눌러 붙임. 열린 문서가 없으면 줄이 안 보임.
const DOC_CHIPS = 4;
const docName = t => (t.head?.title || '').replace(/^✎\s*/, '') || '열린 문서';
// 아무것도 안 쓴 빈 새 문서(문서 작성 첫 화면)는 붙일 것이 없어 빼고, 저장한 적 있거나 쓰고 있는 문서만
const openDocTabs = () => listTabs().filter(t => t.view === 'documents' && typeof t.spec?.place === 'function' && (t.spec.place() || t.spec.unsaved?.()));
export function openDocRow(draft, repaint) {
    const row = el('div.mc-opendocs', { hidden: true });
    let last = null;
    const refresh = () => {
        const docs = openDocTabs().filter(t => !draft.files.some(f => f.tab === t));
        const key = docs.map(t => `${t.id}\u0000${docName(t)}`).join('\u0001');
        if (key === last) return;   // 같으면 다시 그리지 않음 (누르는 중인 칩이 바뀌지 않게)
        last = key;
        row.hidden = !docs.length;
        if (!docs.length) return clear(row);
        clear(row, el('span.mc-opendocs-lbl', icon('clip'), '열린 문서 첨부'),
            docs.slice(0, DOC_CHIPS).map(t => el('button.mc-opendoc', {
                type: 'button', title: `'${docName(t)}' 을 이 쪽지에 붙입니다 (고친 내용은 먼저 저장, 보낼 때 마지막으로 저장한 내용으로)`,
                onclick: guarded(async () => { if (await attachDocTo(draft, t)) toast(`📎 '${docName(t)}' 을 붙였어요`, 'ok', 3000); repaint(); }),
            }, fileMark(docName(t)), ' ', docName(t))),
            docs.length > DOC_CHIPS ? el('span.muted.small', `외 ${docs.length - DOC_CHIPS}개`) : null);
    };
    return { node: row, refresh };
}
setOpenDocs(openDocRow);

// [보내기] 바로 전 (msgcompose.js prepare): 열린 문서에서 붙인 파일은 저장하고 마지막으로 저장한 내용으로 다시 붙임
export async function prepareFiles(draft) {
    for (let i = 0; i < draft.files.length; i++) {
        const f = draft.files[i];
        if (!f.tab) continue;   // 올린 파일·끌어 놓은 파일은 붙인 그대로
        const got = await attachPlace(await savedPlace(f.tab));
        draft.files[i] = { ...got, tab: f.tab, note: f.note };
    }
}
