// 파일 끌어다 놓기(드래그 앤 드롭) 공통 도우미 (0.6.82)
// - 윈도우 파일 탐색기(OS)에서 끌어온 파일과 앱 안 '파일 탐색기'에서 끌어온 파일을 모두 받습니다.
export const DESK_FILE_MIME = 'application/x-teacher-desk-file';

let activeDeskFile = null;

export function currentDeskDrag() {
    return activeDeskFile;
}

const clean = f => ({
    path: String(f.path),
    name: String(f.name || String(f.path).split('/').pop() || ''),
    ext: String(f.ext || ''),
});

// 0.6.136 여러 파일 한꺼번에 끌기: files 를 주면 그 목록 전체(첫 파일은 file), 놓는 곳은 deskFiles 로 받음
export function setDeskFileDrag(e, file, files = null) {
    if (!file || !file.path) return;
    const payload = clean(file);
    const list = (files && files.length ? files : [file]).filter(f => f && f.path).map(clean);
    payload.files = list.length ? list : [clean(file)];
    activeDeskFile = payload;
    if (e?.dataTransfer) {
        try { e.dataTransfer.setData(DESK_FILE_MIME, JSON.stringify(payload)); } catch { /* 일부 브라우저 */ }
        try { e.dataTransfer.setData('text/plain', payload.files.map(f => f.name).join('\n')); } catch { /* 무시 */ }
        try { e.dataTransfer.effectAllowed = 'copyMove'; } catch { /* 무시 */ }   // F-b 폴더 나무에 놓으면 옮기기
    }
}

export function clearDeskFileDrag() {
    activeDeskFile = null;
}

// accept 예: ".hwp,.hwpx,.docx" 또는 ".json,.deskshare.json,application/json"
export function acceptExts(accept) {
    return String(accept || '')
        .split(',')
        .map(s => s.trim().toLowerCase())
        .filter(s => s.startsWith('.'));
}

export function matchesAccept(name, accept) {
    const exts = acceptExts(accept);
    if (!exts.length) return true;
    const low = String(name || '').trim().toLowerCase();
    return exts.some(ext => low.endsWith(ext));
}

export function hasFileDrag(e, { acceptDesk = true, acceptOs = true } = {}) {
    const types = [...(e?.dataTransfer?.types || [])];
    const hasOs = acceptOs && types.includes('Files');
    const hasDesk = acceptDesk && (!!activeDeskFile || types.includes(DESK_FILE_MIME));
    return hasOs || hasDesk;
}

export function readDraggedFiles(e) {
    let deskFile = null;
    if (e?.dataTransfer) {
        try {
            const raw = e.dataTransfer.getData(DESK_FILE_MIME);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed.path === 'string' && parsed.path) deskFile = parsed;
            }
        } catch { /* 잘못된 JSON 무시 */ }
    }
    if (!deskFile && activeDeskFile) deskFile = { ...activeDeskFile };
    const deskFiles = !deskFile ? []
        : (Array.isArray(deskFile.files) && deskFile.files.length ? deskFile.files : [deskFile])
            .filter(f => f && typeof f.path === 'string' && f.path).map(clean);
    const osFiles = [...(e?.dataTransfer?.files || [])].filter(Boolean);
    return { osFiles, deskFile, deskFiles };
}

// 끄는 동안 화면에 '놓을 곳'을 보이게 알림 (sendbar.js). detail: { on, files }
function announce(on, files = []) {
    if (typeof document === 'undefined') return;
    document.body?.classList.toggle('desk-file-dragging', on);
    document.dispatchEvent(new CustomEvent('desk-file-drag', { detail: { on, files } }));
}

// 여러 개를 끌 때 마우스 옆에 '파일 3개' 처럼 보이는 작은 딱지
function dragBadge(e, files) {
    if (!e?.dataTransfer?.setDragImage || files.length < 2 || typeof document === 'undefined') return;
    const b = document.createElement('div');
    b.className = 'drag-badge';
    b.textContent = `📄 ${files[0].name} 외 ${files.length - 1}개`;
    document.body.append(b);
    try { e.dataTransfer.setDragImage(b, 14, 14); } catch { /* 무시 */ }
    setTimeout(() => b.remove(), 0);
}

// getFiles: 끌 때 함께 가져갈 파일 목록 (예: 체크한 파일 모두, picks.filesToCarry)
// getFile: 파일이 바뀔 수 있는 곳(떠 있는 문서 창)은 끌 때마다 물어봄. 없으면 끌지 않음
export function makeDeskFileDraggable(node, { path, name, ext = '', onStart, getFiles, getFile } = {}) {
    if (!node || (!path && !getFile)) return node;
    node.draggable = true;
    node.classList.add('desk-draggable');
    if (path) node.dataset.deskPath = path;   // 0.6.176 AI 채팅창이 '지금 화면의 파일 목록'으로 같이 보냄
    node.addEventListener('dragstart', e => {
        const inner = e.target && e.target !== node ? e.target.closest?.('button, input, textarea, select, a') : null;
        if (inner && inner !== node) {
            e.preventDefault();
            return;
        }
        e.stopPropagation();   // 창 머리 끌기 등 바깥 끌기와 겹치지 않게
        const first = getFile ? getFile() : { path, name, ext };
        if (!first?.path) {
            e.preventDefault();
            return;
        }
        onStart?.();
        const files = (getFiles?.() || []).filter(f => f && f.path);
        setDeskFileDrag(e, first, files);
        dragBadge(e, activeDeskFile?.files || []);
        node.classList.add('dragging');
        announce(true, activeDeskFile?.files || []);
    });
    node.addEventListener('dragend', () => {
        clearDeskFileDrag();
        node.classList.remove('dragging');
        announce(false);
    });
    return node;
}

// 업무 폴더 창 왼쪽의 폴더 한 줄 끌기 → AI 참고 목록(refpick.js)에 놓으면 그 폴더에서 자료를 고름.
// 파일 끌기와 다른 이름이라 쪽지·문서 창처럼 파일만 받는 자리는 켜지지 않음
export const DESK_FOLDER_MIME = 'application/x-teacher-desk-folder';
export function makeDeskFolderDraggable(node, dir) {
    node.draggable = true;
    node.addEventListener('dragstart', e => {
        e.stopPropagation();
        e.dataTransfer.setData(DESK_FOLDER_MIME, dir);
        e.dataTransfer.effectAllowed = 'copy';
    });
    return node;
}
export function bindFolderDrop(zone, onFolder, activeClass = 'drop-active') {
    const has = e => [...(e.dataTransfer?.types || [])].includes(DESK_FOLDER_MIME);
    zone.addEventListener('dragover', e => { if (!has(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; zone.classList.add(activeClass); });
    zone.addEventListener('dragleave', e => { if (has(e) && !zone.contains(e.relatedTarget)) zone.classList.remove(activeClass); });
    zone.addEventListener('drop', e => { if (!has(e)) return; e.preventDefault(); e.stopPropagation(); zone.classList.remove(activeClass); onFolder(e.dataTransfer.getData(DESK_FOLDER_MIME)); });
}

// 끌기가 끝나면(dragend) 지금 파란 테두리가 켜진 자리만 되돌림 — 창 듣기는 하나만(자리마다 달면 다시 그릴 때마다 쌓임)
const litZones = new Set();
let dragendHooked = false;
function hookDragend() {
    if (dragendHooked || typeof window === 'undefined') return;
    dragendHooked = true;
    window.addEventListener('dragend', () => {
        for (const reset of [...litZones]) reset();
        litZones.clear();
    });
}
export const litZoneCount = () => litZones.size;

export function bindDropZone(zone, {
    accept = '',
    multiple = false,
    acceptDesk = false,
    acceptOs = true,
    activeClass = 'drop-active',
    onEnter,
    onLeave,
    onOsFiles,
    onDeskFile,
    onDeskFiles,
    onReject,
    nested = false,   // 다른 놓는 자리(AI 채팅창) 안에 있음: 바깥 자리가 '여기에 놓으면' 을 켜지 않게
} = {}) {
    let depth = 0;
    const exts = acceptExts(accept);
    const badMsg = () => exts.length
        ? `이 자리에는 ${exts.join(' · ')} 파일만 놓을 수 있어요.`
        : '이 파일은 여기에 놓을 수 없어요.';
    const reset = () => {
        if (depth === 0 && !zone.classList.contains(activeClass)) return;
        depth = 0;
        litZones.delete(reset);
        zone.classList.remove(activeClass);
        onLeave?.();
    };
    const canTake = e => hasFileDrag(e, { acceptDesk, acceptOs });

    zone.addEventListener('dragenter', e => {
        if (!canTake(e)) return;
        e.preventDefault();
        if (nested) e.stopPropagation();
        depth += 1;
        if (depth === 1) {
            hookDragend();
            litZones.add(reset);
            zone.classList.add(activeClass);
            onEnter?.(e);
        }
    });
    zone.addEventListener('dragover', e => {
        if (!canTake(e)) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    });
    zone.addEventListener('dragleave', e => {
        if (!canTake(e)) return;
        if (nested) e.stopPropagation();
        depth = Math.max(0, depth - 1);
        if (depth === 0) {
            litZones.delete(reset);
            zone.classList.remove(activeClass);
            onLeave?.();
        }
    });
    zone.addEventListener('drop', e => {
        if (!canTake(e)) return;
        e.preventDefault();
        e.stopPropagation();
        reset();
        const { osFiles, deskFile, deskFiles } = readDraggedFiles(e);
        clearDeskFileDrag();
        announce(false);
        if (acceptDesk && deskFile && onDeskFiles) {
            const ok = deskFiles.filter(f => matchesAccept(f.name || f.path, accept));
            if (!ok.length) {
                onReject?.(badMsg());
                return;
            }
            onDeskFiles(ok);
            return;
        }
        if (acceptDesk && deskFile && onDeskFile) {
            if (!matchesAccept(deskFile.name || deskFile.path, accept)) {
                onReject?.(badMsg());
                return;
            }
            onDeskFile(deskFile);
            return;
        }
        if (acceptOs && osFiles.length && onOsFiles) {
            const valid = osFiles.filter(f => matchesAccept(f.name, accept));
            if (!valid.length) {
                onReject?.(badMsg());
                return;
            }
            onOsFiles(multiple ? valid : [valid[0]]);
        }
    });
    return { reset };
}

// 누르면 파일 창 열기 + 파일 탐색기에서 끌어다 놓기 모두 되는 깔끔한 첨부 상자
export function createFileDropZone({
    input,
    title = '파일을 끌어다 놓거나 눌러서 고르기',
    hint = '',
    accept = '',
    multiple = false,
    acceptDesk = false,
    onOsFiles,
    onDeskFile,
    onReject,
} = {}) {
    const box = document.createElement('div');
    box.className = 'file-drop-zone';
    box.setAttribute('role', 'button');
    box.tabIndex = 0;
    const ttl = document.createElement('div');
    ttl.className = 'file-drop-title';
    ttl.textContent = `📂 ${title}`;
    box.append(ttl);
    if (hint) {
        const sub = document.createElement('div');
        sub.className = 'file-drop-hint';
        sub.textContent = hint;
        box.append(sub);
    }
    const st = document.createElement('div');
    st.className = 'file-drop-picked';
    st.hidden = true;
    box.append(st);

    const openPicker = () => input?.click();
    box.addEventListener('click', openPicker);
    box.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openPicker();
        }
    });

    bindDropZone(box, { accept, multiple, acceptDesk, onOsFiles, onDeskFile, onReject });
    box.setStatus = text => {
        st.textContent = text || '';
        st.hidden = !text;
    };
    return box;
}
