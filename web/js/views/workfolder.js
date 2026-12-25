// 📁 업무 폴더 고르기 (0.6.55): 파일 탐색기·문서 작성이 같은 칸을 씀.
// 선생님 2026-12-01 문서 작성 정리안 "제안 1~4 모두" → 업무 폴더 고르기·읽기(색인)는 파일 탐색기 한 곳에,
// 문서 작성에는 '업무 폴더: … [바꾸기]' 한 줄만.
import { api } from '../api.js';
import { el, clear, guarded, toast } from '../ui.js';
import { store, saveSettings } from '../store.js';

// folder: 지금 업무 폴더(없으면 ''), open: 처음부터 고르기 칸을 펼침, onSaved(path): 저장한 뒤
// closed(edit): 고른 폴더를 보여 주는 줄을 다른 모양으로 그림 (설정 작은 창)
export function workFolderLine({ folder = '', open = false, onSaved, closed } = {}) {
    const box = el('div.wf-line');
    const input = el('input', { type: 'text', style: 'flex: 1 1 180px; min-width: 0', value: folder, 'aria-label': '업무 폴더',
        placeholder: '예: G:\\내 드라이브\\업무  또는  D:\\업무\\2026' });
    const save = guarded(async () => {
        const path = input.value.trim();
        if (!path) return toast('폴더를 적거나 [찾아보기]로 고르세요', 'error');
        const edu = store.settings?.edufine_folder;
        const s = await saveSettings({ folderdoc_folder: path });
        toast('업무 폴더를 저장했습니다. [업무 폴더 읽기 시작]을 누르면 파일을 읽습니다.'
            + (!edu && s.edufine_folder ? " 공문 받는 폴더도 그 안의 '에듀파인 받은 공문'으로 정했습니다." : ''), 'info', 6000);
        await onSaved?.(path);
    });
    const browse = el('button.btn.small', { type: 'button', onclick: guarded(async () => {
        browse.disabled = true;
        toast('찾아보기 창을 열었습니다. 작업 표시줄에서 창을 확인하세요.');
        try {
            const r = await api.post('/api/pick', { purpose: 'folderdoc' });
            if (r.path) { input.value = r.path; await save(); }
        } finally { browse.disabled = false; }
    }) }, '찾아보기');
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) save(); });
    const editor = el('div.row', { style: 'gap: 6px; flex-wrap: wrap' }, input, browse,
        el('button.btn.small.primary', { type: 'button', onclick: save }, '저장'),
        folder && el('button.btn.small', { type: 'button', onclick: () => draw(false) }, '취소'));
    const edit = () => { draw(true); input.focus(); };
    const draw = editing => clear(box, editing ? editor : closed ? closed(edit)
        : el('div.row', { style: 'gap: 6px; align-items: center; flex-wrap: wrap' },
            el('span', { title: folder }, '📁 업무 폴더: ', el('b', folder.split(/[\\/]/).filter(Boolean).pop() || folder)),
            el('button.btn.small', { type: 'button', onclick: edit }, '바꾸기')));
    draw(open || !folder);
    return box;
}
