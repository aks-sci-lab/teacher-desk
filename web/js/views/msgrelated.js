// 🔗 쪽지 창 '관련 자료' 줄 (선생님 2026-12-07 "관련 문서나 파일이 나오게")
// - 쪽지 낱말로 업무 폴더에서 고른 파일 2~3개 (서버 desk/memorelated.py: 올해 먼저, 학생 개인 자료·오래된 문서 빼고).
// - 쪽지 창 위 [💬 메시지 | 🔗 자료 N] 탭의 '자료' 칸 (12-08, 전에는 글 위 접힌 한 줄).
// - 배우기(12-08 "관련도를 평가하게 해서 학습"): 열어 봄·붙임·쪽지로 = 맞음, 줄 끝 ✕ = 관련 없음 → 이 PC 에만 적고 다음 추천 순서에 반영
//   (desk/filefeedback.py). 따로 평가를 묻지 않음.
// - 맞는 파일이 없으면 자료 탭을 흐리게 ("필요하면 추천, 필요 없으면 추천하지 않음").
// - 파일 이름을 누르면 떠 있는 문서 창으로 열림. 옆 [📎 답장에 첨부](답장할 수 있는 쪽지)·[✉ 쪽지로](다른 분께).
//   끌어서 답장 칸·폴더에 놓아도 됨(보조).
import { api } from '../api.js';
import { el, clear, guarded, toast } from '../ui.js';
import { icon } from '../icons.js';
import { fileMark } from './msgcompose.js';
import { openDocument } from './fileview.js';
import { folderOn } from '../store.js';
import { makeDeskFileDraggable } from '../filedrag.js';
import { sendToPopup } from '../sendto.js';
import { fileActs } from '../filerow.js';

const cache = new Map();   // 쪽지마다 한 번만 물어봄 (창을 다시 그려도)

async function ask(id) {
    if (!cache.has(id)) cache.set(id, api.post('/api/messenger/related', { item_id: id }).catch(() => ({ files: [] })));
    return cache.get(id);
}

// 쪽지 창 [메시지 | 자료 N] 탭 (선생님 2026-12-08 "메시지 탭과 자료 탭 중 골라서 하나만 표시")
// - 메시지 = 쪽지 글 + 받은 첨부 (msgPane, 부르는 쪽이 만든 .md-scroll), 자료 = 업무 폴더에서 찾은 관련 자료만.
// - 열 때는 늘 메시지 탭. 자료 개수는 탭에, 없으면 탭을 흐리게(누를 수 없음).
// it: 쪽지, onAttach(file): 답장 칸에 붙이기 (없으면 단추 없음), beforeOpen(): 문서 창을 열기 전 (쪽지 창을 뒤로)
// 돌려줌: [탭 줄, 메시지 칸, 자료 칸] — 쿨메신저 쪽지가 아니면 [메시지 칸] 만.
// extra: 탭 줄 오른쪽 끝에 둘 단추 (쪽지로/채팅으로 보기)
export function memoTabs(it, msgPane, { onAttach = null, beforeOpen = null, extra = null } = {}) {
    if (!it?.id || !['cool', 'cool_sent'].includes(it.source) || !folderOn()) return [msgPane];   // F4 업무 폴더 쓰기 끔: 자료 탭 없음
    const dataPane = el('div.md-scroll.md-data', { hidden: true }, el('p.small.muted.md-data-tip', '업무 폴더에서 찾는 중…'));
    const count = el('b.md-tab-n', '…');
    const msgTab = el('button.md-tab.on', { type: 'button', role: 'tab', 'aria-selected': 'true' }, icon('messenger'), '메시지');
    const dataTab = el('button.md-tab', { type: 'button', role: 'tab', 'aria-selected': 'false', disabled: true,
        title: '업무 폴더에서 이 쪽지와 관련된 파일을 찾고 있어요' }, icon('link'), '자료 ', count);
    const show = data => {
        // 탭을 바꿔도 창 높이가 출렁이지 않게 메시지 칸 높이만큼은 자리 둠
        if (data && !msgPane.hidden) dataPane.style.minHeight = `${msgPane.offsetHeight}px`;
        msgPane.hidden = data; dataPane.hidden = !data;
        msgTab.classList.toggle('on', !data); dataTab.classList.toggle('on', data);
        msgTab.setAttribute('aria-selected', String(!data)); dataTab.setAttribute('aria-selected', String(data));
    };
    msgTab.addEventListener('click', () => show(false));
    dataTab.addEventListener('click', () => show(true));
    const bar = el('div.md-tabs', { role: 'tablist' }, msgTab, dataTab, extra);
    const empty = () => {
        count.textContent = '0';
        dataTab.disabled = true; dataTab.classList.add('none');
        dataTab.title = '이 쪽지와 맞는 업무 폴더 자료가 없어요';
        show(false);
    };
    ask(it.id).then(r => {
        const files = r?.files || [];
        if (!files.length) return empty();
        const tell = (f, how) => api.post('/api/messenger/related-feedback', { item_id: it.id, path: f.path, how }).catch(() => { /* 못 적어도 쪽지 창은 그대로 */ });
        const drop = (f, row) => {
            tell(f, 'dismiss');
            files.splice(files.indexOf(f), 1);
            cache.set(it.id, Promise.resolve({ files: [...files] }));
            row.remove();
            toast('관련 없는 파일로 기억했어요. 비슷한 쪽지에서 덜 보여 드릴게요.', 'info', 3000);
            if (!files.length) empty(); else count.textContent = String(files.length);
        };
        count.textContent = String(files.length);
        dataTab.disabled = false;
        dataTab.title = `업무 폴더에서 찾은 관련 자료 ${files.length}개: ${files.map(f => f.name).join(', ')}`;
        clear(dataPane,
            el('div.md-rel-list', files.map(f => fileLine(f, { onAttach, beforeOpen, tell, drop }))),
            el('p.small.muted.md-data-tip', '쪽지 낱말로 업무 폴더(올해 자료)에서 찾은 파일이에요. 이름을 누르면 열리고, 관련 없으면 ✕ — 다음부터 덜 보여 드려요.'));
    });
    return [bar, msgPane, dataPane];
}

function fileLine(f, { onAttach, beforeOpen, tell, drop }) {
    const file = { path: f.path, name: f.name, ext: f.ext };
    const open = el('button.md-file.open.md-rel-file', {
        type: 'button',
        title: `${f.dir ? `📁 ${f.dir.replace(/\//g, ' › ')}\n` : ''}${f.why}\n누르면 떠 있는 문서 창으로 엽니다 (끌어서 답장 칸에 놓아도 붙어요)`,
        onclick: guarded(async () => { tell(f, 'open'); beforeOpen?.(); await openDocument(file, { canOpen: true }); }),
    }, fileMark(f.name), ' ', el('span.md-rel-name', f.name), el('span.muted.small.md-rel-why', ` · ${f.why}`));
    makeDeskFileDraggable(open, file);
    // 오른쪽 클릭 메뉴는 모든 파일 목록과 같은 '파일 줄' 메뉴 (열기·쪽지로·AI 채팅에·폴더에서 보기·경로 복사, 12-09)
    const acts = fileActs(file, { open: () => open.click() });
    const row = el('div.md-rel-row', { oncontextmenu: acts.menu }, open,
        onAttach ? el('button.btn.small', {
            type: 'button', title: '이 파일을 아래 답장 칸에 첨부합니다 (답장에 첨부)', onclick: guarded(() => { tell(f, 'attach'); return onAttach(file); }),
        }, icon('clip'), '첨부') : null,
        el('button.btn.small', {
            type: 'button', title: '이 파일을 다른 분께 새 쪽지로 보냅니다 (누구에게 고르기)',
            onclick: e => { tell(f, 'send'); sendToPopup(e.currentTarget, [file]); },
        }, icon('send'), '쪽지로'),
        el('button.icon-btn.md-rel-x', {
            type: 'button', 'aria-label': '관련 없음', title: '관련 없는 파일이에요 — 이 쪽지에서 빼고, 비슷한 쪽지에서 덜 보여 줍니다',
            onclick: () => drop(f, row),
        }, '✕'));
    return row;
}
