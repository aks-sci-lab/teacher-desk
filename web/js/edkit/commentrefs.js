// 댓글의 [참고 자료] (2026-12-28, 선생님 "참고할 파일이나 폴더도 지정할 수 있게 해줘") — edkit/comments.js 가 댓글마다 하나씩 씀.
// 고르는 목록(추천·찾기·[폴더]·업무 폴더 창에서 끌어 놓기)은 앱 공통 부품 refpick.js 그대로. 여기는 단추와 펼치는 칸만.
// 추천은 보이기만 하고 미리 체크하지 않음: 댓글 단 곳 말고 AI 에게 가는 것은 선생님이 고른 것뿐이게.
import { api } from '../api.js';
import { el, clear } from '../ui.js';
import { icon } from '../icons.js';
import { createRefList } from '../refpick.js';
import { fileActs } from '../filerow.js';
import { bindDropZone, bindFolderDrop } from '../filedrag.js';

// about(): 추천을 찾을 말(문서 이름 + 댓글), recent(): 앞 댓글에서 고른 파일
export function createRefs({ about, recent }) {
    let list = null, loading = null;
    const panel = el('div.ed-cmt-refs', { hidden: true });
    const count = el('span', '참고 자료');
    const button = el('button.btn.small.ghost.ed-cmt-refbtn', { type: 'button', 'aria-expanded': 'false', title: 'AI 가 같이 읽을 파일이나 폴더 고르기 (업무 폴더 창에서 끌어 놓아도 돼요)', onclick: () => open(panel.hidden) }, icon('clip'), count);
    const label = () => {
        const n = list?.picked().length || 0;
        count.textContent = n ? `참고 자료 ${n}` : '참고 자료';
        button.classList.toggle('on', n > 0);
    };
    function open(on) {
        panel.hidden = !on;
        button.setAttribute('aria-expanded', String(on));
        if (on) load();
    }
    const load = () => (loading ||= (async () => {
        clear(panel, el('p.muted', { role: 'status' }, '관련 있는 파일을 찾는 중…'));
        let files = [];
        try { files = (await api.post('/api/ai/refs', { question: about().slice(0, 2000) || '참고 자료', menu: '' })).files; } catch { /* 추천이 없어도 찾기·끌어 놓기는 됨 */ }
        const seen = recent().map(f => ({ ...f, why: ['앞 댓글에서 참고함'] }));
        files = [...seen, ...files.filter(f => !seen.some(s => s.path === f.path))].map(f => ({ ...f, preset: false }));
        list = createRefList({ files, onChange: label, task: about, title: '참고할 파일' });
        clear(panel, list.node);
    })());
    const add = async fn => { open(true); await load(); fn(list); };
    return {
        panel, button,
        fold: () => open(false),
        picked: () => list?.picked() || [],
        paths: () => (list?.picked() || []).map(f => f.path),
        // 댓글 칸 어디에 놓아도 참고 자료로 (목록이 접혀 있으면 펼침)
        dropOn(box) {
            bindDropZone(box, { acceptDesk: true, acceptOs: false, activeClass: 'rfp-over', nested: true, onDeskFiles: fs => add(l => { for (const f of fs) if (!l.addFile(f)) break; }) });
            bindFolderDrop(box, dir => add(l => l.addFolder(dir)), 'rfp-over');
        },
    };
}

// 고친 글 아래 '참고한 자료' 줄. 긴 자료는 일부만 읽었다고 알림
export function usedRefs(refs) {
    if (!refs?.length) return null;
    return el('div.ed-cmt-used', '참고한 자료', refs.map(r => el('button.dock-copy', { type: 'button', title: `${r.name} 열기`, onclick: fileActs(r).open }, r.total ? `${r.name} (관련된 곳만)` : r.name)));
}
