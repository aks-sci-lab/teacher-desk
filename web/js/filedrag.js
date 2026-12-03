// 파일 끌어다 놓기(드래그 앤 드롭) 공통 도우미 (0.6.82)
// - 윈도우 파일 탐색기(OS)에서 끌어온 파일과 앱 안 '파일 탐색기'에서 끌어온 파일을 모두 받습니다.
export const DESK_FILE_MIME = 'application/x-teacher-desk-file';

let activeDeskFile = null;

export function currentDeskDrag() {
    return activeDeskFile;
}

export function setDeskFileDrag(e, file) {
    if (!file || !file.path) return;
    const payload = {
        path: String(file.path),
        name: String(file.name || file.path.split('/').pop() || ''),
        ext: String(file.ext || ''),
    };
    activeDeskFile = payload;
    if (e?.dataTransfer) {
        try { e.dataTransfer.setData(DESK_FILE_MIME, JSON.stringify(payload)); } catch { /* 일부 브라우저 */ }
        try { e.dataTransfer.setData('text/plain', payload.name); } catch { /* 무시 */ }
        try { e.dataTransfer.effectAllowed = 'copy'; } catch { /* 무시 */ }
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
    const osFiles = [...(e?.dataTransfer?.files || [])].filter(Boolean);
    return { osFiles, deskFile };
}

export function makeDeskFileDraggable(node, { path, name, ext = '', onStart } = {}) {
    if (!node || !path) return node;
    node.draggable = true;
    node.classList.add('desk-draggable');
    node.addEventListener('dragstart', e => {
        const inner = e.target && e.target !== node ? e.target.closest?.('button, input, textarea, select, a') : null;
        if (inner && inner !== node) {
            e.preventDefault();
            return;
        }
        onStart?.();
        setDeskFileDrag(e, { path, name, ext });
        node.classList.add('dragging');
        if (typeof document !== 'undefined') document.body?.classList.add('desk-file-dragging');
    });
    node.addEventListener('dragend', () => {
        clearDeskFileDrag();
        node.classList.remove('dragging');
        if (typeof document !== 'undefined') document.body?.classList.remove('desk-file-dragging');
    });
    return node;
}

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
    onReject,
} = {}) {
    let depth = 0;
    const exts = acceptExts(accept);
    const badMsg = () => exts.length
        ? `이 자리에는 ${exts.join(' · ')} 파일만 놓을 수 있어요.`
        : '이 파일은 여기에 놓을 수 없어요.';
    const reset = () => {
        if (depth === 0 && !zone.classList.contains(activeClass)) return;
        depth = 0;
        zone.classList.remove(activeClass);
        onLeave?.();
    };
    const canTake = e => hasFileDrag(e, { acceptDesk, acceptOs });

    zone.addEventListener('dragenter', e => {
        if (!canTake(e)) return;
        e.preventDefault();
        depth += 1;
        if (depth === 1) {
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
        depth = Math.max(0, depth - 1);
        if (depth === 0) {
            zone.classList.remove(activeClass);
            onLeave?.();
        }
    });
    zone.addEventListener('drop', e => {
        if (!canTake(e)) return;
        e.preventDefault();
        e.stopPropagation();
        reset();
        const { osFiles, deskFile } = readDraggedFiles(e);
        clearDeskFileDrag();
        if (typeof document !== 'undefined') document.body?.classList.remove('desk-file-dragging');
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
    if (typeof window !== 'undefined') {
        window.addEventListener('dragend', reset);
    }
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
