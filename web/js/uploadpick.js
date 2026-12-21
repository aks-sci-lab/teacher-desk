// 📎 파일 올리는 곳에 업무 폴더 파일 추천 (선생님 2026-12-07 "업로드할 파일이 있으면 자동으로 파일 추천 되서
// 그중에 선택할 수 있거나 탐색기로 바로 검색 가능하게", "모든 메뉴는 아니고 필요하다고 판단되는 메뉴에서").
// - 원래 '파일 올리기' 칸(<input type=file>)은 그대로 두고, 그 칸이 열리려 할 때 이 작은 창이 먼저 뜹니다.
//   줄의 [📎 고르기]를 누르면 그 파일을 원래 칸에 넣어 주므로 각 화면의 올리기 코드는 바꿀 것이 없습니다.
// - 파일 이름을 누르면 오른쪽에 원본이 떠 있는 문서 창으로 뜸(선생님 2026-12-07 "첨부하기전에 열어볼 수 있도록",
//   "누르면 오른쪽에 원본이 팝업으로"). 다른 줄을 누르면 미리 보기만 바뀌고, 창 머리 아래 [📎 이 파일로 올리기]로도 고름.
//   추천 창은 미리 보기 왼쪽으로 비켜 가리지 않게 하고, 추천 창을 닫으면 미리 보기도 닫힘(원래 열려 있던 창은 그대로).
// - 쓰는 곳: 칸에 suggestUpload(input, 'timetable', '제목') 으로 표시 (data-suggest). 교육과정(같은 주소의 iframe)은
//   hookUploads(그 문서, 칸 → 종류) 로 칸 id 를 보고 붙입니다.
// - 쪽지 답장 칸(data-suggest-item=쪽지 번호)은 그 쪽지에 맞는 파일(쪽지 창 '자료' 탭과 같은 목록)을 맨 위에. 쪽지가 적은 해
//   파일이 없으면 가장 가까운 해 것이 위로, 안내 줄은 없음 (선생님 12-08 "답장 관련 파일 보내는게 많이 미흡", "멘트도 필요 없어").
//   같은 파일·여러 판은 서버가 한 줄로 묶고, 다른 판은 [다른 판 N개 ▸] 로 접어 둠.
// - [💻 내 PC 에서 고르기] 는 원래 파일 고르기 창을 엽니다. 업무 폴더가 없으면 이 창 없이 바로 원래 창.
import { api } from './api.js';
import { el, clear, toast } from './ui.js';
import { icon } from './icons.js';
import { openPopover, closePopover, replacePopover } from './popover.js';
import { fileIcon } from './fileicon.js';
import { folderOn } from './store.js';

let bypass = null;          // [내 PC 에서 고르기] 로 원래 창을 열 때는 가로채지 않음
let noIndexUntil = 0;       // 업무 폴더 색인이 없으면 잠시 이 창을 건너뜀

export function suggestUpload(input, kind, title = '') {
    input.dataset.suggest = kind;
    if (title) input.dataset.suggestTitle = title;
    return input;
}

// doc 안의 '파일 올리기' 칸을 누르면 추천 창 (kindOf(칸) → 종류, 없으면 원래대로)
export function hookUploads(doc = document, kindOf = inp => inp.dataset.suggest || '') {
    if (!doc || doc.__tdUploadHook) return;
    doc.__tdUploadHook = true;
    let pointer = null;
    doc.addEventListener('pointerdown', e => { pointer = e.target; }, true);
    doc.addEventListener('click', e => {
        const inp = e.target;
        if (inp?.tagName !== 'INPUT' || inp.type !== 'file' || inp.disabled) return;
        if (bypass === inp) { bypass = null; return; }
        const kind = kindOf(inp);
        if (!kind || Date.now() < noIndexUntil || !folderOn()) return;   // F4 업무 폴더 쓰기를 끄면 원래 고르기 창 그대로
        e.preventDefault();
        openUploadPick(anchorOf(doc, pointer, inp), inp, kind);
    }, true);
}

function anchorOf(doc, pointer, inp) {
    const target = [pointer, inp].find(n => n?.isConnected && n.getBoundingClientRect().width > 0);
    if (!target) return null;
    const frame = doc.defaultView?.frameElement;
    if (!frame) return target;
    // 교육과정 iframe 안 단추: 바깥 화면 좌표로 옮김
    const f = frame.getBoundingClientRect(), r = target.getBoundingClientRect();
    return {
        getBoundingClientRect: () => ({ left: f.left + r.left, right: f.left + r.right, top: f.top + r.top, bottom: f.top + r.bottom }),
        contains: () => false,
        focus: () => target.focus?.(),
    };
}

const dateOf = t => { if (!t) return ''; const d = new Date(t * 1000); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };
const dirLabel = d => (d ? d.replace(/\//g, ' › ') : '업무 폴더');

export function openUploadPick(anchor, input, kind) {
    const accept = input.accept || '';
    const title = input.dataset.suggestTitle || '어떤 파일을 올릴까요?';
    const item = input.dataset.suggestItem || '';   // 답장하는 쪽지 번호 (msgcompose.js)
    const verb = ['msg', 'ai'].includes(kind) ? '첨부' : '올리기';   // 쪽지·AI 첨부는 '관련 자료'처럼 [📎 첨부]
    const list = el('div.upk-list', el('p.small.muted.fp-none', '업무 폴더에서 찾는 중…'));
    const search = el('input.fp-find', { type: 'search', placeholder: '업무 폴더에서 찾기 (파일 이름)', 'aria-label': '업무 폴더에서 파일 이름으로 찾기' });
    // 오른쪽 원본 미리 보기 (한 번에 하나)
    let preview = null;   // { path, tab, mine }
    const endPreview = async () => {
        const p = preview;
        preview = null;
        list.querySelectorAll('.upk-row.on').forEach(r => r.classList.remove('on'));
        document.getElementById('dw-layer')?.classList.remove('dw-front');
        if (p?.mine && p.tab?.id) (await import('./shell.js')).closeTab(p.tab.id);
    };
    const showPreview = async (f, row) => {
        if (preview?.path === f.path) { preview.tab?.win?.focus?.(); return; }
        await endPreview();
        row.classList.add('on');
        const { listWins } = await import('./docwin.js');
        const wasOpen = listWins().some(w => w.file?.path === f.path);
        const me = { path: f.path, tab: null, mine: !wasOpen };
        preview = me;
        try {
            const { openDocument } = await import('./views/fileview.js');
            // ext 는 점까지 ('.pdf'): 점이 빠지면 문서 창이 PDF·엑셀 '원본 모양'을 못 알아보고 읽은 글자만 보여 줌 (12-08 학교 PC 확인)
            const ext = (f.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
            const tab = await openDocument({ path: f.path, name: f.name, ext }, { winMode: 'right', canOpen: true });
            if (preview !== me) { if (me.mine && tab?.id) (await import('./shell.js')).closeTab(tab.id); return; }
            me.tab = tab;
            // 쪽지 창·가운데 팝업 안에서 연 추천이면 미리 보기 창이 그 뒤에 가려지지 않게 잠깐 앞으로 (추천 창보다는 뒤)
            document.getElementById('dw-layer')?.classList.add('dw-front');
            if (tab) {
                tab.winAction = () => el('div.dw-act-in', { style: 'display: contents' },
                    el('span.dw-act-text', `👀 ${verb === '첨부' ? '첨부할' : '올릴'} 파일 미리 보기`),
                    el('button.btn.small.primary', { type: 'button', title: '이 파일을 원래 올리기 칸에 넣습니다', onclick: () => pick(f) }, icon('clip'), `이 파일 ${verb}`));
                tab.win?.setAction(tab.winAction());
                sideStep(tab.win?.box);
            }
        } catch (e) {
            toast(e.message || '파일을 열지 못했습니다', 'error');
            if (preview === me) { preview = null; row.classList.remove('on'); }
        }
    };
    // 미리 보기 창과 겹치면 추천 창을 그 왼쪽으로 (자리가 모자라면 그대로)
    const sideStep = winBox => {
        const card = document.querySelector('.pop-card');
        if (!card || !winBox) return;
        const w = winBox.getBoundingClientRect(), c = card.getBoundingClientRect();
        if (c.right <= w.left - 8 || c.left >= w.right + 8) return;
        const left = w.left - c.width - 8;
        if (left >= 8) card.style.left = `${Math.round(left)}px`;
    };
    const fromPc = () => {
        closePopover();
        bypass = input;
        input.click();
    };
    const pick = async f => {
        clear(list, el('p.small.muted.fp-none', `${f.name} 가져오는 중…`));
        try {
            const res = await api.get(`/api/uploadpick/file?${new URLSearchParams({ path: f.path, kind: kind || '' })}`);   // kind: 고른 것을 배우기에 적음
            const blob = await res.blob();
            const W = input.ownerDocument.defaultView || window;   // iframe 칸이면 그 창의 File 로
            const file = new W.File([blob], f.name, { lastModified: Math.round((f.mtime || 0) * 1000) || Date.now() });
            const dt = new W.DataTransfer();
            dt.items.add(file);
            input.files = dt.files;
            closePopover();
            input.dispatchEvent(new W.Event('input', { bubbles: true }));
            input.dispatchEvent(new W.Event('change', { bubbles: true }));
        } catch (e) {
            toast(e.message || '파일을 가져오지 못했습니다', 'error');
            load('');
        }
    };
    // 한 줄. 같은 문서의 다른 판(f.others, 서버 desk/filegroup.py)은 [다른 판 N개 ▸] 로 접어 둠 (12-08)
    const row = f => {
        const line = el('div.upk-row');
        const why = Array.isArray(f.why) ? f.why : (f.why ? [f.why] : []);
        line.append(
            el('button.upk-open', { type: 'button', title: `${dirLabel(f.dir)} › ${f.name}\n누르면 오른쪽에 원본을 띄워 봅니다`, onclick: () => showPreview(f, line) },
                fileIcon(f.name),
                el('span.upk-main',
                    el('b.upk-name', f.name),
                    el('span.small.muted.upk-sub', [...why, dirLabel(f.dir), dateOf(f.mtime)].filter(Boolean).join(' · ')))),
            el('button.btn.small.upk-pick', { type: 'button', title: `이 파일을 ${verb === '첨부' ? '첨부합' : '올립'}니다`, onclick: () => pick(f) }, icon('clip'), verb));
        const others = f.others || [];
        if (!others.length) return line;
        const more = el('div.upk-more', { hidden: true }, others.map(o => row({ ...o, why: [] })));
        const tog = el('button.upk-ver', { type: 'button', 'aria-expanded': 'false', title: '이름만 조금 다른 같은 문서 (예전 판·배부본 등)',
            onclick: () => {
                more.hidden = !more.hidden;
                tog.setAttribute('aria-expanded', String(!more.hidden));
                tog.textContent = `다른 판 ${others.length}개 ${more.hidden ? '▸' : '▾'}`;
            } }, `다른 판 ${others.length}개 ▸`);
        return el('div.upk-grp', line, tog, more);
    };
    // 답장 칸이면 그 쪽지에 맞는 파일을 맨 위에 (쪽지 창 '자료' 탭과 같은 목록). 쪽지가 적은 해 파일이 없으면 가장 가까운 해 것이
    // 그 자리에 옴 — 그 해 파일이 없다는 안내 줄은 두지 않음 (선생님 12-08 "그런 멘트도 필요 없어")
    const memoBox = el('div.upk-memo', { hidden: true });
    const paintMemo = memo => {
        const files = memo?.files || [];
        memoBox.hidden = !files.length;
        if (!files.length) return clear(memoBox);
        clear(memoBox,
            el('div.fp-sec.small.upk-memo-head', '이 쪽지에 맞는 파일'),
            el('div.upk-list', files.map(row)));
    };
    // 목록 정렬 (선생님 12-08 "검색한 파일 정렬할 수 있게"): 추천순(서버 점수) · 최신순(고친 날) · 이름순. 목록 위 작은 칩 셋
    const SORTS = [['rec', '추천순'], ['new', '최신순'], ['name', '이름순']];
    let sortBy = 'rec', shown = [];
    const sorted = files => sortBy === 'new' ? [...files].sort((a, b) => (b.mtime || 0) - (a.mtime || 0))
        : sortBy === 'name' ? [...files].sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }))
        : files;
    const chips = el('span.upk-sort', { role: 'group', 'aria-label': '정렬' }, SORTS.map(([k, label]) =>
        el(`button.upk-sort-b${k === sortBy ? '.on' : ''}`, { type: 'button', dataset: { k }, 'aria-pressed': String(k === sortBy),
            onclick: () => {
                sortBy = k;
                chips.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.k === k); b.setAttribute('aria-pressed', String(b.dataset.k === k)); });
                if (shown.length) clear(list, sorted(shown).map(row));
            } }, label)));
    let seq = 0;
    const load = async q => {
        const my = ++seq;
        let data;
        try {
            data = await api.get(`/api/uploadpick/suggest?${new URLSearchParams({ kind, accept, q, item })}`);
        } catch (e) {
            if (my === seq) clear(list, el('p.small.muted.fp-none', e.message));
            return;
        }
        if (my !== seq) return;
        paintMemo(data.memo);
        head.textContent = q ? `'${q}' 찾은 파일` : data.matched ? '업무 폴더 추천'
            : data.words ? '이름이 맞는 파일이 없어 최근·올해 파일을 보여 드려요' : '최근 연 파일 · 올해 파일';
        if (!data.indexed) {
            noIndexUntil = Date.now() + 60_000;
            clear(list, el('p.small.muted.fp-none', '업무 폴더를 아직 정하지 않아 추천할 파일이 없어요. 내 PC 에서 골라 주세요.'));
            return;
        }
        shown = data.files;
        chips.hidden = shown.length < 2;
        clear(list, shown.length
            ? sorted(shown).map(row)
            : el('p.small.muted.fp-none', q ? `'${q}' 가 든 파일이 없어요.` : '맞는 파일을 못 찾았어요. 아래 칸에 이름으로 찾아 보세요.'));
        if (!q) replacePopover();
    };
    let timer = 0;
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => load(search.value.trim()), 250); });
    const head = el('span', '업무 폴더 추천');
    const body = el('div.fp-body',
        memoBox,
        el('div.fp-sec.small.muted.upk-head', head, chips),
        list,
        search,
        el('div.upk-foot',
            el('button.btn.small', { type: 'button', onclick: fromPc }, icon('pc'), '내 PC 에서 고르기')));
    openPopover(anchor, { title, body, width: 440, keepIn: ['#dw-layer'], onClose: endPreview });
    load('');
}

// 데스크 화면의 표시된 칸 (교육과정 iframe 은 views/curriculum.js 가 따로 붙임)
hookUploads(document);
