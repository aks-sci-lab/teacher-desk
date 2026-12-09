// 📎 쪽지 첨부를 끌어 업무 폴더의 폴더에 놓기 (0.6.145, 선생님 2026-12-04 "쪽지의 첨부파일 클릭해서 드래그 앤 드롭 해서 폴더에 저장")
// - 쪽지 팝업의 첨부 칩을 끌어 [📂 폴더에서 찾기] 창의 왼쪽 폴더(또는 지금 보는 폴더 목록)에 놓으면 그 폴더에 저장
// - 받아 둔 첨부는 그 폴더로 옮기고, 아직이면 쿨메신저가 받아 옴(학교 PC, 1분쯤). 서버 /api/messenger/save-attach
// - 반대(폴더 파일 → 쪽지)는 파일 줄·문서 창 아이콘을 쪽지 쓰는 칸에 끌어 놓기 (0.6.136)
import { api } from './api.js';
import { toast, guarded } from './ui.js';
import { emit } from './shell.js';
import { TIDY_TYPE, moveTidy, moveDeskFiles } from './tidydrag.js';
import { DESK_FILE_MIME, currentDeskDrag, readDraggedFiles } from './filedrag.js';

export const ATTACH_TYPE = 'application/x-teacher-desk-memo-attach';
const has = (e, t) => [...(e.dataTransfer?.types || [])].includes(t);
// 쪽지 첨부 또는 (F3) '🧹 정리' 팝업의 정리 기다리는 파일 줄 또는 (F-b) 업무 폴더 창 파일 줄
const deskFile = e => has(e, DESK_FILE_MIME) || !!currentDeskDrag();
const carrying = e => has(e, ATTACH_TYPE) || has(e, TIDY_TYPE) || deskFile(e);

// 첨부 칩을 끌 수 있게: info = { item: 쪽지 번호, name: 첨부 이름, received: 이미 받아 둔 첨부인지 }
export function dragAttach(node, info) {
    node.draggable = true;
    node.addEventListener('dragstart', e => {
        e.dataTransfer.setData(ATTACH_TYPE, JSON.stringify(info));
        e.dataTransfer.setData('text/plain', info.name);
        e.dataTransfer.effectAllowed = 'copyMove';
        // 끄는 동안 💬 칸·쪽지 창은 흐리게 비켜서 아래 폴더에 놓을 수 있게 (노트북은 칸이 폴더 창을 덮음). 끌기가 시작된 뒤에 바꿈
        setTimeout(() => document.body.classList.add('attach-dragging'), 0);
        if (!document.querySelector('.fx-exp .fx-node')) {
            toast('왼쪽 아래 📂 업무 폴더 창을 열어 두고 왼쪽 폴더에 놓으면 그 폴더에 저장됩니다. 첨부 옆 [📁 … 에 저장] 단추가 더 쉬워요.', 'info', 5000);
        }
    });
    node.addEventListener('dragend', () => document.body.classList.remove('attach-dragging'));
    return node;
}

// 폴더 자리(폴더 나무 한 줄·파일 목록): dir = 업무 폴더 안 상대 경로 ('' = 업무 폴더 맨 위), 함수면 놓을 때 물어봄.
// 쪽지 첨부(저장)·'🧹 정리' 팝업 줄(옮기기)·업무 폴더 파일 줄(옮기기, F-b) 모두 받음
export function folderDropZone(node, dir, onSaved) {
    node.addEventListener('dragover', e => {
        if (!carrying(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = has(e, ATTACH_TYPE) ? 'copy' : 'move';
        node.classList.add('attach-over');
    });
    node.addEventListener('dragleave', e => { if (!node.contains(e.relatedTarget)) node.classList.remove('attach-over'); });
    node.addEventListener('drop', e => {
        if (!carrying(e)) return;
        e.preventDefault();
        e.stopPropagation();
        node.classList.remove('attach-over');
        document.body.classList.remove('attach-dragging');
        document.body.classList.remove('tidy-dragging');
        const where = typeof dir === 'function' ? dir() : dir;
        let info = null;
        if (has(e, TIDY_TYPE)) {
            try { info = JSON.parse(e.dataTransfer.getData(TIDY_TYPE)); } catch { return; }
            moveTidy(info, typeof where === 'string' ? where : where?.dir || '').then(r => { if (r) onSaved?.(r); });
            return;
        }
        if (!has(e, ATTACH_TYPE)) {   // F-b 업무 폴더 파일 → 이 폴더로 옮기기 (체크한 파일 여러 개면 모두)
            const files = readDraggedFiles(e).deskFiles || [];
            moveDeskFiles(files, typeof where === 'string' ? where : where?.dir || '').then(r => { if (r) onSaved?.(r); });
            return;
        }
        try { info = JSON.parse(e.dataTransfer.getData(ATTACH_TYPE)); } catch { return; }
        saveAttach(info, where).then(r => { if (r) onSaved?.(r); });
    });
    return node;
}

// where = 폴더 경로(글자) 또는 { dir } · { newName }(새 폴더 만들어 저장, 0.6.181) · { dir, make }(추천 칩 '+ 새 폴더': 없으면 만듦)
export const saveAttach = guarded(async (info, where) => {
    const pick = typeof where === 'string' || where == null ? { dir: where || '' } : where;
    toast(info.received ? `📁 ${info.name} 옮기는 중…` : `📥 쿨메신저에서 ${info.name} 받는 중… (1분쯤 걸릴 수 있어요)`, 'info', 4000);
    const r = await api.post('/api/messenger/save-attach',
        { item_id: info.item, name: info.name, dir: pick.dir || '', new_name: pick.newName || '', make: !!pick.make });
    toast(r.same ? `이미 그 폴더에 있어요: ${r.where}` : `📁 ${r.where} 에 저장했어요`, 'ok', 5000);
    emit('attach-saved', { ...r, item: info.item });
    return r;
});
