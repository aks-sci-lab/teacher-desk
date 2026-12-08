// 🔗 쪽지 창 '관련 자료' 줄 (선생님 2026-12-07 "관련 문서나 파일이 나오게")
// - 쪽지 낱말로 업무 폴더에서 고른 파일 2~3개 (서버 desk/memorelated.py: 올해 먼저, 학생 개인 자료·오래된 문서 빼고).
// - 쪽지 글 위에 접힌 한 줄('▸ 🔗 관련 자료 2개 · 파일 이름…'), 누르면 펼침 (선생님 2026-12-08 "펼쳤다 접었다", 글이 길어도 보이게).
// - 배우기(12-08 "관련도를 평가하게 해서 학습"): 열어 봄·붙임·쪽지로 = 맞음, 줄 끝 ✕ = 관련 없음 → 이 PC 에만 적고 다음 추천 순서에 반영
//   (desk/filefeedback.py). 따로 평가를 묻지 않음.
// - 맞는 파일이 없으면 줄 자체를 보이지 않음 ("필요하면 추천, 필요 없으면 추천하지 않음").
// - 파일 이름을 누르면 떠 있는 문서 창으로 열림. 옆 [📎 답장에 붙이기](답장할 수 있는 쪽지)·[✉ 쪽지로](다른 분께).
//   끌어서 답장 칸·폴더에 놓아도 됨(보조).
import { api } from '../api.js';
import { el, clear, guarded, toast } from '../ui.js';
import { fileMark } from './msgcompose.js';
import { openDocument } from './fileview.js';
import { makeDeskFileDraggable } from '../filedrag.js';
import { sendToPopup } from '../sendto.js';

const OPEN_KEY = 'td-mrel-open';   // 펼침/접힘 기억 (처음엔 접힘 — 쪽지 글이 먼저)
const isOpen = () => { try { return localStorage.getItem(OPEN_KEY) === '1'; } catch { return false; } };
const cache = new Map();   // 쪽지마다 한 번만 물어봄 (창을 다시 그려도)

async function ask(id) {
    if (!cache.has(id)) cache.set(id, api.post('/api/messenger/related', { item_id: id }).catch(() => ({ files: [] })));
    return cache.get(id);
}

// it: 쪽지, onAttach(file): 답장 칸에 붙이기 (없으면 단추 없음), beforeOpen(): 문서 창을 열기 전 (쪽지 창을 뒤로)
export function relatedRow(it, { onAttach = null, beforeOpen = null } = {}) {
    const box = el('div.md-rel', { hidden: true });
    if (!it?.id || !['cool', 'cool_sent'].includes(it.source)) return box;
    ask(it.id).then(r => {
        const files = r?.files || [];
        if (!files.length) return;
        const list = el('div.md-rel-list');
        const tell = (f, how) => api.post('/api/messenger/related-feedback', { item_id: it.id, path: f.path, how }).catch(() => { /* 못 적어도 쪽지 창은 그대로 */ });
        const drop = (f, row) => {
            tell(f, 'dismiss');
            files.splice(files.indexOf(f), 1);
            cache.set(it.id, Promise.resolve({ files: [...files] }));
            row.remove();
            toast('관련 없는 파일로 기억했어요. 비슷한 쪽지에서 덜 보여 드릴게요.', 'info', 3000);
            if (!files.length) { box.hidden = true; return; }
            draw(!list.hidden);
        };
        for (const f of files) list.append(fileLine(f, { onAttach, beforeOpen, tell, drop }));
        const head = el('button.md-rel-head', { type: 'button', 'aria-expanded': 'false',
            title: '누르면 펼치고, 한 번 더 누르면 접어요 (고른 것은 기억해요)' });
        const draw = open => {
            box.classList.toggle('open', open);
            list.hidden = !open;
            head.setAttribute('aria-expanded', String(open));
            clear(head, el('span.md-rel-arrow', open ? '▾' : '▸'), ' 🔗 관련 자료 ', el('b', `${files.length}개`),
                open ? null : el('span.muted.small.md-rel-peek', ` · ${files.map(f => f.name).join(', ')}`));
        };
        head.addEventListener('click', () => {
            const open = list.hidden;
            try { localStorage.setItem(OPEN_KEY, open ? '1' : '0'); } catch { /* 기억 못 해도 이번엔 그대로 */ }
            draw(open);
        });
        draw(isOpen());
        clear(box, head, list);
        box.hidden = false;
    });
    return box;
}

function fileLine(f, { onAttach, beforeOpen, tell, drop }) {
    const file = { path: f.path, name: f.name, ext: f.ext };
    const open = el('button.md-file.open.md-rel-file', {
        type: 'button',
        title: `${f.dir ? `📁 ${f.dir.replace(/\//g, ' › ')}\n` : ''}${f.why}\n누르면 떠 있는 문서 창으로 엽니다 (끌어서 답장 칸에 놓아도 붙어요)`,
        onclick: guarded(async () => { tell(f, 'open'); beforeOpen?.(); await openDocument(file, { winMode: 'right', canOpen: true }); }),
    }, fileMark(f.name), ' ', el('span.md-rel-name', f.name), el('span.muted.small.md-rel-why', ` · ${f.why}`));
    makeDeskFileDraggable(open, file);
    const row = el('div.md-rel-row', open,
        onAttach ? el('button.btn.small', {
            type: 'button', title: '이 파일을 아래 답장 칸에 붙입니다 (답장에 붙이기)', onclick: guarded(() => { tell(f, 'attach'); return onAttach(file); }),
        }, '📎 붙이기') : null,
        el('button.btn.small', {
            type: 'button', title: '이 파일을 다른 분께 새 쪽지로 보냅니다 (누구에게 고르기)',
            onclick: e => { tell(f, 'send'); sendToPopup(e.currentTarget, [file]); },
        }, '✉ 쪽지로'),
        el('button.icon-btn.md-rel-x', {
            type: 'button', 'aria-label': '관련 없음', title: '관련 없는 파일이에요 — 이 쪽지에서 빼고, 비슷한 쪽지에서 덜 보여 줍니다',
            onclick: () => drop(f, row),
        }, '✕'));
    return row;
}
