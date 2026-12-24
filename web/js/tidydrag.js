// 🧹 정리 기다리는 파일 줄을 끌어 업무 폴더 창 왼쪽 폴더에 놓기 (F3 '🧹 정리' 팝업, 2026-12-09 파일 정리 한 곳)
// - 줄을 끌어 폴더 나무 한 줄(또는 지금 보는 폴더 목록)에 놓으면 그 폴더로 옮김. 놓은 자리는 '직접 옮김'으로 적혀 다음 추천이 배움
// - 묻는 파일(AI·비슷한 파일로 정해 승인을 기다리는 것)은 그 승인 줄을 다른 폴더로 (/api/tidy/auto/move)
// - 놓는 자리는 attachdrag.js folderDropZone 하나 (쪽지 첨부 끌어 놓기와 같은 칸)
import { api } from './api.js';
import { toast, guarded } from './ui.js';
import { emit } from './shell.js';

export const TIDY_TYPE = 'application/x-teacher-desk-tidy-file';

// info = { path: 업무 폴더 안 상대 경로, name } 또는 { id: 묻는 파일 번호, path, name }
export function dragTidy(node, info) {
    node.draggable = true;
    node.addEventListener('dragstart', e => {
        e.dataTransfer.setData(TIDY_TYPE, JSON.stringify(info));
        e.dataTransfer.setData('text/plain', info.name || '');
        e.dataTransfer.effectAllowed = 'move';
        setTimeout(() => document.body.classList.add('tidy-dragging'), 0);
    });
    node.addEventListener('dragend', () => document.body.classList.remove('tidy-dragging'));
    return node;
}

export const placeText = d => (d ? d.replace(/\//g, ' › ') : '업무 폴더 맨 위');

// 옮긴 알림 + [되돌리기] (UI 규칙 13: 되돌릴 수 있는 일은 묻지 않고 하고 알림에 되돌리기). ids = 되돌리기 기록 번호들
export function movedToast(text, ids = []) {
    const undo = ids.filter(Boolean);
    // 12-09 공통 규칙 5: 되돌리기는 8초
    toast(text, 'info', 8000, undo.length ? { action: { label: '되돌리기', onClick: guarded(async () => {
        for (const id of undo) await api.post('/api/tidy/history/undo', { id });
        toast(`${undo.length}개를 원래 자리로 돌려 놓았어요`, 'info', 3000);
        emit('tidy-changed', {});
    }) } } : {});
}

// 📂 업무 폴더 창 파일(여러 개 체크했으면 모두)을 폴더 나무에 끌어 놓아 옮기기 (F-b, 2026-12-09 업무 흐름 검토 '마':
// 선생님이 직접 끌 때만 옮김, 오른쪽 클릭 [다른 폴더로 옮기기…]와 같은 길·같은 [되돌리기]).
// 놓은 자리는 '직접 옮김'으로 적혀 다음 추천이 배움. 못 옮긴 파일(열려 있음·같은 이름 있음)은 그대로 두고 한 줄 알림.
const isWorkRel = p => !!p && !/^([A-Za-z]:|[\\/])/.test(p);   // 업무 폴더 안 상대 경로만 (만든 문서·바깥 파일은 아님)
const dirOf = p => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
export const moveDeskFiles = guarded(async (files, dir) => {
    const d = dir || '';
    const list = (files || []).filter(f => isWorkRel(f.path));
    if (!list.length) { toast('업무 폴더 안 파일만 폴더로 옮길 수 있어요', 'info'); return null; }
    const moves = list.filter(f => dirOf(f.path) !== d).map(f => ({ path: f.path, dir: d }));
    if (!moves.length) { toast(`이미 ${placeText(d)} 에 있어요`, 'info', 2500); return null; }
    const r = await api.post('/api/tidy/waiting/move', { moves });
    const ids = (r.done || []).map(x => x.undo);
    const fail = r.failed || [];
    if (r.moved) {
        const first = (r.done[0]?.path || '').split('/').pop();
        movedToast(r.moved > 1 ? `📁 ${r.moved}개 → ${placeText(d)}` : `📁 ${first} → ${placeText(d)}`, ids);
        emit('tidy-changed', { moved: r.moved });
    }
    if (fail.length) {
        const name = fail[0].path.split('/').pop();
        toast(fail.length > 1 ? `${fail.length}개는 옮기지 못했어요 (${name}: ${fail[0].why})` : `${name} 은(는) 옮기지 못했어요: ${fail[0].why}`, 'error', 6000);
    }
    return r.moved ? r : null;
});

// 옮긴 뒤 'tidy-changed' 를 알려 팝업 목록·[🧹 정리 N] 숫자·폴더 창 목록을 다시 읽게 함
export const moveTidy = guarded(async (info, dir) => {
    const d = dir || '';
    let ids = [];
    if (info.id) {
        ids = [(await api.post('/api/tidy/auto/move', { id: info.id, dir: d })).undo];
    } else {
        const r = await api.post('/api/tidy/waiting/move', { moves: [{ path: info.path, dir: d }] });
        if (!r.moved) { toast(r.failed?.[0]?.why || '옮기지 못했어요', 'error'); return null; }
        ids = r.done.map(x => x.undo);
    }
    movedToast(`📁 ${info.name} → ${placeText(d)}`, ids);
    emit('tidy-changed', { moved: 1 });
    return true;
});
