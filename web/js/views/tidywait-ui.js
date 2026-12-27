// 🧹 정리 기다리는 파일 (F3 '🧹 정리' 팝업 첫 칸, 2026-12-09 파일 정리 한 곳 안 A — 검토 12 '이름은 정리 기다리는 파일로')
// - 묻는 파일: AI·비슷한 파일로만 정해 승인을 기다리는 것 → [옮기기]·[다른 곳…]·[그대로 두기]
// - 새로 들어온 파일: 업무 폴더 맨 위·'받은 파일'·쿨메신저 받은 파일 폴더 → 줄마다 추천 폴더 칩 2개(같은 정하는 법, AI 없이)
// - 줄을 왼쪽 📂 업무 폴더 창의 폴더에 끌어 놓아도 옮김 (tidydrag.js). 놓은 자리는 다음 추천이 배움
// - 예전부터 있던 파일(자료 정리를 켤 때 이미 있던 것)은 숫자에 세지 않고 접힌 한 줄
import { api } from '../api.js';
import { el, clear, guarded, toast, askConfirm } from '../ui.js';
import { on, emit } from '../shell.js';
import { fileIcon } from '../fileicon.js';
import { dirChips, pickFolder } from '../folderpick.js';
import { dragTidy, movedToast, placeText as place } from '../tidydrag.js';
import { openDocument } from './fileview.js';

const dateText = ts => { const d = new Date(ts * 1000); return `${d.getMonth() + 1}/${d.getDate()}`; };
const sizeText = n => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round((n || 0) / 1024))}KB`);

// 돌려주는 칸의 reload() 로 읽음. onCount(n): 숫자가 바뀌면 (팝업 칸 이름·[🧹 정리 N])
export function waitPanel({ onCount } = {}) {
    let info = null;
    let oldOpen = false;
    let busy = false;
    const box = el('div.tw');
    const changed = () => { emit('tidy-changed', {}); };

    // before: 바로 앞에 승인해 옮긴 묻는 파일의 되돌리기 번호 — 알림 하나의 [되돌리기]로 함께 돌아오게
    const moveFiles = guarded(async (moves, label, before = []) => {
        if (busy || !moves.length) return;
        busy = true;
        try {
            const r = await api.post('/api/tidy/waiting/move', { moves });
            const ids = [...before, ...r.done.map(x => x.undo)];
            if (!r.failed.length) movedToast(`📁 ${label || `${ids.length}개를 옮겼어요`}`, ids);
            else if (ids.length) movedToast(`${ids.length}개 옮김 · ${r.failed.length}개는 못 옮김 (${r.failed[0].why})`, ids);
            else toast(`못 옮겼어요 (${r.failed[0].why})`, 'error', 6000);
        } finally { busy = false; changed(); }
    });
    const decide = (path, ids, label) => guarded(async () => {
        if (busy) return;
        busy = true;
        try {
            const r = await api.post(path, { ids });
            if (r.undo?.length) movedToast(label(r), r.undo);
            else if (r.skipped && !r.done) toast('옮기지 못했어요. 파일이 열려 있거나 그 사이 바뀌었어요', 'error', 6000);
            else toast(label(r), 'ok', 4000);
        } finally { busy = false; changed(); }
    });
    const keep = f => guarded(async () => {
        if (busy) return;
        busy = true;
        try {
            await api.post('/api/tidy/waiting/keep', { paths: [f.path] });
            toast(`${f.name} 는 그 자리에 둘게요`, 'ok', 3000);
        } finally { busy = false; changed(); }
    });
    const other = (anchor, f, pendingId) => pickFolder(anchor, { suggest: f.chips || [], recent: [], dirs: info?.dirs || [] }, guarded(async choice => {
        if (pendingId && choice.dir != null && !choice.newName) {
            const r = await api.post('/api/tidy/auto/move', { id: pendingId, dir: choice.dir });
            movedToast(`📁 ${f.name} → ${place(choice.dir)}`, [r.undo]);
            changed();
            return;
        }
        moveFiles([{ path: f.path, dir: choice.dir || '', new_name: choice.newName || '' }], `${f.name} 를 옮겼어요`);
    }), { title: '📁 어디로 옮길까요?' });
    const name = f => el('button.tw-name', { type: 'button', title: `${f.path}\n누르면 미리 보기 · 끌어서 왼쪽 폴더에 놓으면 그 폴더로`,
        onclick: () => openDocument({ path: f.path, name: f.name }) }, f.name);

    const pendRow = p => dragTidy(el('div.tw-row', fileIcon(p.name),
        el('div.tw-body',
            el('div.tw-top', name(p), el('span.tw-how', p.new_dir ? '＋ 새 폴더' : p.how.includes('비슷') ? '🔎 비슷한 파일' : p.how.startsWith('AI') ? '🤖 AI 가 고름' : `📐 규칙: ${p.how}`)),
            // F-c (선생님 12-09 '있는 폴더로만'): 들어갈 폴더가 아직 없으면 자동으로 만들지 않고 여기서 물음
            el('div.tw-meta', p.new_dir ? `지금 ${p.where} · 새 폴더 '${place(p.dst)}' 를 만들까요?` : `지금 ${p.where} → 📁 ${place(p.dst)}`)),
        el('div.tw-acts',
            el('button.btn.small.primary', { type: 'button', title: p.new_dir ? `'${place(p.dst)}' 폴더를 새로 만들고 옮깁니다` : '',
                onclick: decide('/api/tidy/auto/approve', [p.id], () => `📁 ${p.name} → ${place(p.dst)}${p.new_dir ? ' (새 폴더)' : ''}`) }, p.new_dir ? '새 폴더 만들고 옮기기' : '옮기기'),
            el('button.dirchip.other', { type: 'button', onclick: e => other(e.currentTarget, p, p.id) }, '다른 곳…'),
            el('button.btn.small.ghost', { type: 'button', title: '제자리에 두고 다시 묻지 않음',
                onclick: decide('/api/tidy/auto/reject', [p.id], () => `${p.name} 는 그대로 둘게요`) }, '그대로'))), { id: p.id, path: p.path, name: p.name });

    const fileRow = f => dragTidy(el('div.tw-row', fileIcon(f.name),
        el('div.tw-body',
            el('div.tw-top', name(f)),
            el('div.tw-meta', [`지금 ${f.where}`, `${dateText(f.at)} 들어옴`, sizeText(f.size)].join(' · '))),
        el('div.tw-acts', ...dirChips(f.chips, d => moveFiles([{ path: f.path, dir: d }], `${f.name} → ${place(d)}`), { max: 2, verb: '옮기기', now: f.where }),
            el('button.dirchip.other', { type: 'button', title: '다른 폴더 고르기 · 새 폴더 만들기', onclick: e => other(e.currentTarget, f) }, '다른 곳…'),
            el('button.btn.small.ghost', { type: 'button', title: '이 자리에 두고 다시 세지 않음',
                onclick: keep(f) }, '그대로'))),
    { path: f.path, name: f.name });

    const allMoves = () => (info?.files || []).filter(f => f.chips?.length).map(f => ({ path: f.path, dir: f.chips[0].dir }));
    const newDirs = () => new Set((info?.pending || []).filter(p => p.new_dir).map(p => p.dst)).size;   // F-c 새로 만들 폴더 수
    const moveAll = guarded(async () => {
        const moves = allMoves(), ids = (info?.pending || []).map(p => p.id);
        const n = moves.length + ids.length;
        if (!n || !(await askConfirm({ title: '추천대로 모두 옮기기', ok: `${n}개 옮기기`,
            message: `줄마다 첫 번째 추천 폴더로 ${n}개를 옮겨요.${newDirs() ? ` 아직 없는 폴더 ${newDirs()}개는 새로 만들어요.` : ''} 마음에 안 들면 '되돌리기' 칸에서 되돌릴 수 있어요.` }))) return;
        const r = ids.length ? await api.post('/api/tidy/auto/approve', { ids }) : { undo: [], skipped: 0 };
        const all = r.skipped ? `${n - r.skipped}개를 추천 폴더로 옮겼어요 · 묻던 파일 ${r.skipped}개는 못 옮겼어요` : `${n}개를 추천 폴더로 옮겼어요`;
        if (moves.length) await moveFiles(moves, all, r.undo);
        else {
            if (r.undo.length) movedToast(`📁 ${all}`, r.undo);
            else toast('옮기지 못했어요. 파일이 열려 있거나 그 사이 바뀌었어요', 'error', 6000);
            changed();
        }
    });

    const loadOld = guarded(async () => {
        oldOpen = !oldOpen;
        if (oldOpen && !info.old_files?.length) info = await api.get('/api/tidy/waiting?old=1');
        draw();
    });

    const draw = () => {
        if (!info) { clear(box, el('p.muted.tw-load', el('span.spin'), ' 정리 기다리는 파일을 찾는 중…')); return; }
        const n = info.n || 0;
        onCount?.(n);
        const k = allMoves().length + (info.pending || []).length;
        const head = el('div.tw-head',
            el('p.small.muted', n ? '추천 폴더를 누르거나, 줄을 왼쪽 📂 업무 폴더 창의 폴더에 끌어 놓으면 옮겨요. 놓은 자리는 다음 추천이 배워요.'
                : '새로 들어온 파일은 1분 안에 저절로 제자리로 가요. 정하기 어려운 것만 여기 남아요.'),
            k > 1 ? el('button.btn.small.primary', { type: 'button', onclick: moveAll }, `추천대로 모두 옮기기 (${k})`) : null);
        const pend = info.pending || [], files = info.files || [];
        const oldLine = info.old ? el('button.tw-fold', { type: 'button', 'aria-expanded': String(oldOpen), onclick: loadOld },
            `${oldOpen ? '▾' : '▸'} 예전부터 있던 파일 ${info.old}개`, el('span.small.muted', ' · 숫자에 세지 않아요 (자료 정리를 켜기 전에 있던 것)')) : null;
        clear(box, head,
            pend.length ? [el('h4.tw-sec', `옮기기 전에 묻는 파일 ${pend.length}`), ...pend.map(pendRow)] : null,
            files.length ? [el('h4.tw-sec', `새로 들어온 파일 ${files.length + (info.more || 0)}`), ...files.map(fileRow),
                info.more ? el('p.small.muted', `그 밖에 ${info.more}개 더 있어요. 위에서부터 옮기면 이어서 보여요.`) : null] : null,
            !n ? el('div.empty.tw-empty', '정리 기다리는 파일이 없어요 👍') : null,
            oldLine,
            oldOpen ? [...(info.old_files || []).map(fileRow), info.old_more ? el('p.small.muted', `그 밖에 ${info.old_more}개`) : null] : null);
    };

    const load = guarded(async () => {
        const keepOld = oldOpen;
        info = await api.get(`/api/tidy/waiting${keepOld ? '?old=1' : ''}`);
        draw();
    });
    box.reload = load;
    box.dispose = on('tidy-changed', () => { if (box.isConnected) load(); });   // 끌어 놓기·다른 칸에서 옮겨도 다시 읽음 (팝업 하나에 칸 하나, 팝업을 닫으면 dispose 로 그만 들음)
    draw();
    return box;
}
