// 📁 파일 탐색기 오른쪽 클릭 메뉴의 일 (0.6.136 files.js 에서 나눔): 이름 바꾸기 · 다른 폴더로 옮기기 · 격리 폴더로 · 복사
// 0.6.107 선생님 2026-12-03 "격리된 폴더 내부에서만 삭제": 여기서는 격리 폴더로 옮기기만 (영구 삭제는 정리 도우미 › 격리 폴더에서만)
import { api } from '../api.js';
import { el, clear, guarded, toast, modal, askConfirm } from '../ui.js';
import { workFolderLine } from './workfolder.js';
import { moveDeskFiles, movedToast } from '../tidydrag.js';   // F-b 끌어 놓기와 같은 옮기기·[되돌리기]
import { tidyOn } from '../store.js';
import { josa } from '../josa.js';

// 자료 정리를 꺼 두면 '정리' 단추가 없으므로 알림의 [되돌리기]만 알려 줌 (12-28)
const undoHint = more => `알림의 [되돌리기]${tidyOn() ? `나 🧹 정리 › 되돌리기${more}` : ''}`;

export function fileActions({ getTree, afterChange }) {
    const askRename = f => {
        // 끝 글자(.hwp 등)는 고치지 않게 따로 보임: 지우면 못 여는 파일이 됨 (12-25 기능 검증 49)
        const ext = /.\.[A-Za-z0-9]{1,8}$/.test(f.name) ? f.name.slice(f.name.lastIndexOf('.')) : '';
        const input = el('input.rn-input', { type: 'text', value: ext ? f.name.slice(0, -ext.length) : f.name, maxlength: 150, 'aria-label': '새 파일 이름' });
        const m = modal({ title: '파일 이름 바꾸기', body: el('div.modal-pad',
            el('p.small.muted', `이름만 바뀌고, 바꾼 뒤 ${undoHint('')}에서 되돌릴 수 있어요.`), el('div.rn-line', input, ext ? el('span.rn-ext', { title: '파일 종류를 나타내는 끝 글자는 그대로 둬요' }, ext) : null)),
            foot: [el('button.btn.primary', { type: 'button', onclick: guarded(async () => {
                const typed = input.value.trim(), name = typed && ext && !typed.toLowerCase().endsWith(ext.toLowerCase()) ? typed + ext : typed;
                if (!name || name === f.name) { m.close(); return; }
                const r = await api.post('/api/tidy/rename', { path: f.path, name });
                m.close(); movedToast('이름을 바꿨습니다', [r.undo]); await afterChange();
                if (r.suggest && tidyOn()) askAfterRename(r);
            }) }, '바꾸기')] });
        input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); m.box.querySelector('.btn.primary').click(); } });
        setTimeout(() => { input.focus(); input.select(); }, 0);
    };
    // 이름을 바꾼 뒤 정리 규칙이 다른 폴더를 가리키면, 그대로 둘지 옮길지 선생님이 고름
    const askAfterRename = r => {
        const where = r.suggest.replace(/\//g, ' › ');
        const m = modal({ title: '이 파일을 옮길까요?', backdropClose: false, body: el('div.modal-pad',
            el('p', `'${r.name}' 은(는) 정리 규칙으로는 '${where}' 폴더에 들어갈 파일입니다.`),
            el('p.small.muted', '[그대로 두기] 를 누르면 지금 자리에 두고 자동 정리도 이 파일은 건드리지 않습니다.')),
            actions: [] });
        m.box.querySelector('.modal-pad').append(el('div.tr-btns',
            el('button.btn.primary', { type: 'button', onclick: guarded(async () => {
                const moved = await api.post('/api/tidy/move-file', { path: r.path, dir: r.suggest });
                m.close(); movedToast('옮겼습니다', [moved.undo]); await afterChange();
            }) }, `'${where}' 로 옮기기`),
            el('button.btn', { type: 'button', onclick: () => m.close() }, '그대로 두기')));
    };
    const askMove = f => {
        const dirs = [''];
        const walk = ns => { for (const n of ns || []) { dirs.push(n.path); walk(n.children); } };
        walk(getTree()?.folders);
        const sel = el('select', { 'aria-label': '옮길 폴더', size: 10, style: 'width:100%' },
            dirs.map(d => el('option', { value: d, disabled: d === (f.dir || ''), selected: false }, d ? d.replace(/\//g, ' › ') : '(업무 폴더 맨 위)')));
        const m = modal({ title: `'${f.name}' 옮기기`, body: el('div.modal-pad',
            el('p.small.muted', `옮긴 뒤 ${undoHint('')}에서 되돌릴 수 있어요. 왼쪽 폴더 나무에 끌어 놓아도 옮겨져요.`), sel),
            foot: [el('button.btn.primary', { type: 'button', onclick: guarded(async () => {
                if (sel.selectedIndex < 0) { toast('옮길 폴더를 고르세요'); return; }
                // F-b: 폴더 나무에 끌어 놓기와 같은 길·같은 알림 [되돌리기] (공통 규칙 12)
                const r = await moveDeskFiles([f], sel.value);
                m.close(); if (r) await afterChange();
            }) }, '여기로 옮기기')] });
    };
    // 0.6.107 선생님 2026-12-03 "격리된 폴더 내부에서만 삭제": 여기서는 격리 폴더로 옮기기만 (영구 삭제는 정리 도우미 › 격리 폴더에서만)
    const askTrash = f => {
        const m = modal({ title: '격리 폴더로 보내기', body: el('div.modal-pad',
            el('p', `'${f.name}' 파일을 업무 폴더 안 격리 폴더('_중복격리')로 옮깁니다.`),
            el('p.small.muted', `지우지 않고 격리 폴더로 옮겨요. ${undoHint(' › 격리 폴더')}에서 되돌릴 수 있어요.`)),
            foot: [el('button.btn.danger', { type: 'button', onclick: guarded(async () => {
                const r = await api.post('/api/tidy/trash', { paths: [f.path] });
                m.close();
                if (r.done) movedToast('격리 폴더로 옮겼습니다', r.undo); else toast('옮기지 못했어요. 파일이 열려 있으면 닫고 다시 해 주세요', 'error'); await afterChange();
            }) }, '격리 폴더로')] });
    };
    const copyText = async (t, what) => {
        try { await navigator.clipboard.writeText(t); toast(`${josa(what, '을')} 복사했습니다`); }
        catch (e) { toast('복사하지 못했습니다. 브라우저가 막았을 수 있어요.'); }
    };
    return { askRename, askMove, askTrash, copyText };
}


// 색인 상태 (폴더 팝업 왼쪽 아래: 업무 폴더 · 다시 읽기 · AI 요약) + 첫 화면 위쪽 한 줄 (0.6.136 files.js 에서 나눔)
export function indexStatus({ getState, refresh, miniStatus }) {
    const statusBox = el('div.fx-status');
    const withAI = el('input', { type: 'checkbox' });
    const readBtn = el('button.btn.small', { onclick: guarded(async () => {
        const ai = withAI.checked;
        let r = await api.post('/api/folderdoc/index', { ai });
        if (r && r.need_confirm) {
            // 0.6.99 유료 API 로 30개 넘게 요약할 때만 한 번 물어봄 (계속 → confirm: true 로 다시)
            if (!(await askConfirm(r.message || `AI 로 ${r.count}개 파일을 요약합니다. 유료 API 크레딧이 쓰입니다. 계속할까요?`, { title: 'AI 요약', ok: '요약하기' }))) return;
            r = await api.post('/api/folderdoc/index', { ai, confirm: true });
        }
        toast('업무 폴더를 읽기 시작했습니다. 바뀐 파일만 읽습니다.');
        await refresh();
    }) }, '다시 읽기');
    const stopBtn = el('button.btn.small.danger', { hidden: true, onclick: guarded(async () => {
        await api.post('/api/folderdoc/stop');
        toast('지금 읽는 파일까지 마치고 멈춥니다.');
    }) }, '멈추기');

    const renderStatus = () => {
        const state = getState();
        const ix = state.index;
        const j = state.job;
        const p = j.progress;
        readBtn.disabled = !!j.running;
        stopBtn.hidden = j.running !== 'index';
        withAI.disabled = !state.ai_enabled;
        const r = j.result && j.result.kind === 'index' ? j.result : null;
        clear(statusBox,
            workFolderLine({ folder: state.folder, onSaved: refresh }),
            el('div.small', j.running === 'index' ? `파일 확인 중… ${p && p.total ? `${p.done.toLocaleString()}/${p.total.toLocaleString()}` : ''}`
                : state.tagging ? '태그 맞추는 중… (끝나면 저절로 바뀜)'
                : `파일 ${ix.files.toLocaleString()}개${ix.last ? ` · ${ix.last.slice(5)} 읽음` : ''}`),
            j.running === 'index' && p && p.total
                ? el('div.small.muted', `바뀐 파일만 새로 읽습니다 (새로 읽음 ${p.fresh || 0}개)`) : null,
            r && r.over && !j.running ? el('div.small.muted', `문서가 많아 ${r.over.toLocaleString()}개는 읽지 않았어요 (오래된 문서를 빼고 3,000개까지)`) : null,
            r && r.stopped && !j.running ? el('div.small.muted', '중간에 멈췄습니다. [다시 읽기]를 누르면 이어서 읽습니다.') : null,
            r && r.cloud_later ? el('div.small.muted', `아직 이 PC 에 내려받지 않은 동기화 파일(원드라이브 등) ${r.cloud_later}개는 다음에 읽어요 (한 번에 100개씩, [다시 읽기]를 누르면 이어서)`) : null,
            r && r.empty ? el('div.small.muted', `글자가 없는 파일 ${r.empty}개(스캔한 그림 PDF·빈 파일)는 이름으로만 찾아져요`) : null,
            r && r.error_files && r.error_files.length ? el('details.small',
                el('summary', `읽지 못한 파일 ${r.errors}개 (건너뜀)`),
                el('ul', r.error_files.map(f => el('li', { title: f.path }, `${f.path.split('/').pop()} · ${f.error}`))),
                r.errors > r.error_files.length ? el('div.muted', `외 ${r.errors - r.error_files.length}개`) : null) : null,
            j.error ? el('div.small', { style: 'color: var(--danger)' }, `⚠ ${j.error}`) : null,
            state.folder_changed ? el('div.small', '⚠ 업무 폴더를 바꾸셨으면 [다시 읽기]를 눌러 주세요') : null,
            el('div.row', readBtn, stopBtn),
            el('label.fx-ai', withAI, el('span', 'AI 요약도 (파일 요약·찾기 정확도 향상, 파일이 많으면 오래 걸림)')));
    };

    withAI.addEventListener('change', e => e.stopPropagation());   // 팝업 닫을 때 '입력한 내용' 확인 안 뜨게
    // 첫 화면 위쪽 한 줄 색인 상태 (자세한 것·다시 읽기는 폴더 팝업 왼쪽 아래)
    const renderMini = () => {
        const state = getState();
        const ix = state.index;
        const j = state.job;
        const p = j.progress;
        miniStatus.textContent = j.running === 'index' ? `업무 폴더 읽는 중… ${p && p.total ? `${p.done}/${p.total}` : ''}`
            : `업무 폴더 파일 ${ix.files.toLocaleString()}개${ix.last ? ` · ${ix.last.slice(5)} 읽음` : ''}`;
    };
    return { statusBox, renderStatus, renderMini };
}
