// 오른쪽 AI 채팅창 — 파일 붙여넣기·끌어다 놓기·첨부 (0.6.68)
// 엑셀(.xlsx)·PDF·한글(.hwp/.hwpx)·워드(.docx)·CSV·텍스트 파일을 채팅창에 붙여 넣으면
// 이 PC 서버에서 글자만 뽑아 업무자료 AI 참고에 붙입니다(디스크·DB 저장 없음, 이름 가림 유지).
// 0.6.120 스캔한 PDF(글자 없는 그림 PDF)는 쪽을 그림으로 바꿔 사진을 읽는 AI 로 옮겨 적습니다(pdfscan.js).
import { api } from './api.js';
import { readScannedPdf } from './pdfscan.js';
import { el, clear } from './ui.js';
import { emit } from './shell.js';
import { bindDropZone } from './filedrag.js';

const MAX_FILES = 5;
const MAX_BYTES = 50 * 1024 * 1024;
const ACCEPT = '.xlsx,.pdf,.hwp,.hwpx,.docx,.csv,.txt,.md,.html,.htm,.png,.jpg,.jpeg,.gif,.webp,.bmp';
const IMG_EXT = /\.(?:png|jpe?g|gif|webp|bmp)$/i;
const isImage = f => (f.type || '').startsWith('image/') || IMG_EXT.test(f.name || '');
const FORM_EXT = /\.(?:hwp|hwpx|docx)$/i;
const ICON = { 사진: '🖼️',  엑셀: '📊', PDF: '📕', 'PDF(스캔)': '📕', 한글: '📝', 워드: '📘', CSV: '📊', 텍스트: '📄', 웹: '🌐' };

export function createChatFiles({ dock, question, onChange, onStatus, onAttach, onUseAsForm }) {
    const bar = el('div.dock-attach-bar', { hidden: true });
    const dropBanner = el('div.dock-drop-banner', { hidden: true }, '📎 파일을 여기에 놓으면 함께 참고해요 (윈도우 탐색기 · 📂 업무 폴더 창 모두 가능)');
    const items = [];   // [{ id, name, kind, chars, truncated, text, loading?, rawFile?, deskPath? }]
    let seq = 0;

    function render() {
        bar.hidden = !items.length;
        if (!items.length) { clear(bar); return; }
        clear(bar,
            ...items.map(it => el(`span.dock-attach-chip${it.loading ? '.loading' : ''}`, {
                title: it.loading ? `${it.name} 읽는 중${it.progress ? ` (${it.progress})` : ''}`
                    : `${it.name} (${it.kind} · ${it.chars.toLocaleString()}자${it.truncated ? ', 앞부분 40,000자까지 읽음' : ''}) — 질문할 때 함께 참고`,
            },
                el('span.dock-attach-ico', it.loading ? '⏳' : (ICON[it.kind] || '📎')),
                el('span.dock-attach-name', it.name),
                it.loading && it.progress && el('span.dock-attach-meta', it.progress),
                !it.loading && el('span.dock-attach-meta', `${it.chars.toLocaleString()}자`),
                !it.loading && onUseAsForm && FORM_EXT.test(it.name) && (it.rawFile || it.deskPath) && el('button.dock-attach-form', {
                    type: 'button',
                    title: '이 파일의 원본 모양 그대로 AI 와 대화하며 칸 채우기',
                    onclick: () => {
                        const target = { rawFile: it.rawFile, deskPath: it.deskPath, name: it.name };
                        remove(it.id);
                        onUseAsForm(target);
                    },
                }, '양식으로'),
                el('button', {
                    type: 'button', title: '첨부 빼기', 'aria-label': `${it.name} 첨부 빼기`,
                    onclick: () => remove(it.id),
                }, '✕'))));
    }

    function remove(id) {
        const i = items.findIndex(x => x.id === id);
        if (i < 0) return;
        items.splice(i, 1);
        render();
        onChange?.();
    }

    function clearAll() {
        if (!items.length) return;
        items.length = 0;
        render();
        onChange?.();
    }

    // 스캔 PDF: 서버가 scanned 로 알려 주면 쪽을 그림으로 바꿔 한 쪽씩 AI 로 읽음 (칩에 '3/12쪽' 진행)
    async function readScan(id, info, getBytes) {
        const alive = () => items.some(x => x.id === id);
        const setProgress = text => {
            const it = items.find(x => x.id === id);
            if (it) { it.progress = text; render(); }
        };
        const total = (info.scan_pages || []).length;
        setProgress(`스캔 0/${total}쪽`);
        onStatus?.(`📕 '${info.name}' 은(는) 스캔한 PDF 라 쪽 그림을 AI 로 읽는 중… (${total}쪽, 한 쪽에 수십 초 걸릴 수 있어요)`);
        const bytes = await getBytes();
        if (!alive()) return null;
        return readScannedPdf(info, bytes, {
            alive,
            onProgress: (done, all, model) => {
                setProgress(`스캔 ${done}/${all}쪽`);
                onStatus?.(`📕 스캔 PDF '${info.name}' ${done + 1}/${all}쪽 읽는 중…${model ? ` (${model})` : ''}`);
            },
        });
    }

    async function addWithLoader(name, loadFn, extra = {}, getBytes = null) {
        const existingIdx = items.findIndex(x => x.name === name);
        if (existingIdx < 0 && items.length >= MAX_FILES) {
            onStatus?.(`파일은 한 번에 최대 ${MAX_FILES}개까지 붙일 수 있어요.`);
            return;
        }
        const id = ++seq;
        const placeholder = { id, name, kind: '', chars: 0, text: '', loading: true, ...extra };
        if (existingIdx >= 0) items.splice(existingIdx, 1, placeholder);
        else items.push(placeholder);
        render();
        onChange?.();
        onAttach?.();
        onStatus?.(`'${name}' 내용을 읽는 중…`);
        try {
            let r = await loadFn();
            let scanNote = '';
            if (r.scanned && getBytes) {
                r = await readScan(id, r, getBytes);
                if (!r) return;   // 읽는 중에 사용자가 뺐음
                scanNote = `, 스캔 ${r.readPages}쪽 AI 로 읽음${r.failed ? ` · ${r.failed}쪽 못 읽음` : ''}`
                    + `${r.skipped ? ` · 뒤 ${r.skipped}쪽은 건너뜀(한 번에 30쪽까지)` : ''}`;
            }
            const idx = items.findIndex(x => x.id === id);
            if (idx < 0) return;   // 읽는 중에 사용자가 뺐음
            items[idx] = { id, name: r.name, kind: r.kind, chars: r.chars, truncated: !!r.truncated, text: r.text, loading: false, ...extra };
            render();
            onChange?.();
            onStatus?.(`📎 ${r.name} (${r.kind}, ${r.chars.toLocaleString()}자${scanNote}) 준비됨`);
        } catch (e) {
            const idx = items.findIndex(x => x.id === id);
            if (idx >= 0) items.splice(idx, 1);
            render();
            onChange?.();
            onStatus?.(e.message || `'${name}' 파일을 읽지 못했습니다.`);
        }
    }

    // 0.6.157 사진·캡처 붙여넣기: 화면이 긴 변 1800px JPEG 로 줄여 서버로 보내면 업무자료 AI(사진 읽기)가 글로 옮겨 적음
    async function imageJpeg(blob) {
        const bmp = await createImageBitmap(blob);
        const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bmp.width * scale));
        canvas.height = Math.max(1, Math.round(bmp.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
        bmp.close?.();
        const out = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.85));
        canvas.width = canvas.height = 0;
        if (!out) throw new Error('사진을 읽을 수 있는 크기로 줄이지 못했습니다.');
        return new Uint8Array(await out.arrayBuffer());
    }

    async function readPhoto(getBlob) {
        const jpeg = await imageJpeg(await getBlob());
        for (let tries = 0; ; tries++) {   // 채팅 질문과 같은 자물쇠라 겹치면(409) 기다렸다 다시
            try {
                const r = await api.postBytes('/api/ai/chat/read-page', { photo: 1 }, jpeg);
                return { name: '', kind: '사진', chars: r.text.length, text: r.text.slice(0, 40000), truncated: r.text.length > 40000 };
            } catch (e) {
                if (e.status !== 409 || tries >= 20) throw e;
                await new Promise(res => setTimeout(res, 3000));
            }
        }
    }

    let photoSeq = 0;
    async function addPhoto(name, getBlob) {
        const label = (!name || /^image\.\w+$/i.test(name)) ? `붙인 사진 ${++photoSeq}` : name;
        await addWithLoader(label, async () => ({ ...(await readPhoto(getBlob)), name: label }));
    }

    async function addOne(file) {
        if (!file) return;
        if (isImage(file)) return addPhoto(file.name, async () => file);
        if (file.size > MAX_BYTES) {
            onStatus?.(`'${file.name}' 파일이 너무 큽니다 (50MB 이하만 가능).`);
            return;
        }
        await addWithLoader(file.name, async () => {
            const bytes = new Uint8Array(await file.arrayBuffer());
            return api.postBytes('/api/ai/chat/extract', { name: file.name }, bytes);
        }, FORM_EXT.test(file.name) ? { rawFile: file } : {}, async () => new Uint8Array(await file.arrayBuffer()));
    }

    async function addDeskFile(file) {
        if (!file || !file.path) return;
        const name = file.name || file.path.split('/').pop() || file.path;
        if (IMG_EXT.test(name)) {
            return addPhoto(name, async () => {
                const res = await api.get(`/api/filetags/raw?from=chat&path=${encodeURIComponent(file.path)}`);
                return res.blob();
            });
        }
        await addWithLoader(name, () => api.post('/api/ai/chat/extract-path', { path: file.path }),
            FORM_EXT.test(name) ? { deskPath: file.path } : {}, async () => {
                const res = await api.get(`/api/filetags/raw?from=chat&path=${encodeURIComponent(file.path)}`);
                return new Uint8Array(await res.arrayBuffer());
            });
    }

    async function addFiles(fileList) {
        const list = [...(fileList || [])].filter(Boolean);
        if (!list.length) return;
        for (const f of list) await addOne(f);
    }

    // 1) 파일 고르기 단추 (📎)
    const input = el('input', { type: 'file', accept: ACCEPT, multiple: true, hidden: true, dataset: { suggest: 'ai', suggestTitle: '📎 AI 에게 어떤 파일을 줄까요?' } });
    input.onchange = () => {
        if (input.files?.length) addFiles(input.files);
        input.value = '';
    };
    const pickBtn = el('button.btn.small.dock-attach-btn', {
        type: 'button',
        title: '엑셀(.xlsx)·PDF·한글·워드·텍스트 파일, 사진 첨부 (또는 Ctrl+V 붙여넣기·파일 탐색기에서 끌어다 놓기)',
        'aria-label': '파일 첨부',
        onclick: () => input.click(),
    }, '📎 파일');

    // 2) Ctrl+V 로 파일 붙여넣기 (탐색기에서 Ctrl+C 한 엑셀·PDF·한글 파일)
    const onPaste = e => {
        const files = e.clipboardData?.files;
        if (!files || !files.length) return;
        e.preventDefault();
        addFiles(files);
    };
    question.addEventListener('paste', onPaste);
    dock.addEventListener('paste', e => {
        if (e.target === question) return;
        onPaste(e);
    });

    // 3) 채팅창에 파일 끌어다 놓기 (윈도우 파일 탐색기 + 앱 안 파일 탐색기 모두 지원)
    bindDropZone(dock, {
        multiple: true,
        acceptDesk: true,
        acceptOs: true,
        activeClass: 'dock-drop-on',
        onEnter: () => { dropBanner.hidden = false; },
        onLeave: () => { dropBanner.hidden = true; },
        onOsFiles: files => addFiles(files),
        onDeskFiles: list => list.forEach(f => addDeskFile(f)),   // 0.6.136 체크한 여러 파일을 한꺼번에
    });

    return {
        bar,
        pickBtn,
        input,
        dropBanner,
        addDeskFile,
        count: () => items.filter(x => !x.loading).length,
        loading: () => items.some(x => x.loading),
        names: () => items.filter(x => !x.loading).map(x => x.name),
        payload: () => items.filter(x => !x.loading).map(({ name, kind, text }) => ({ name, kind, text })),
        clear: clearAll,
    };
}

// 업무 폴더 파일 한 줄 + [열기]·[폴더에서 보기] (0.6.37)
async function openFile(path, select, btn) {
    try {
        await api.post('/api/filetags/open', { path, select });
        if (!select) emit('file-opened', path);
    } catch (e) {
        btn.textContent = '⚠';
        btn.title = e.message || String(e);
    }
}
export function fileRow(f, canOpen = true) {
    // 0.6.176 학년도는 무엇으로 정했는지(본문 학년도·발행일·폴더·고친 날)까지, 고른 까닭·일치 부분
    const year = f.year ? `${f.year}학년도${f.year_from ? `(${f.year_from})` : ''}` : '';
    const meta = [year, f.dir || ''].filter(Boolean).join(' · ');
    const sum = (f.summary || f.snippet || '').trim();
    const fallback = f.error ? '내용을 읽지 못한 파일' : '아직 요약이 없습니다';
    return el(`li.dock-file${f.old ? '.old' : ''}`,
        el('div.dock-file-name', { title: f.path }, f.name || f.path, f.old ? el('span.dock-file-old', '오래된 문서') : null),
        meta && el('div.dock-file-meta', meta),
        f.why && el('div.dock-file-why', `고른 까닭: ${f.why}`),
        f.match && el('div.dock-file-match', el('span', '일치: '), f.match),
        !f.match && (sum ? el('div.dock-file-sum', sum) : el('div.dock-file-meta', fallback)),
        canOpen && el('div.dock-file-btns',
            el('button.btn.small', { type: 'button', onclick: e => openFile(f.path, false, e.target) }, '열기'),
            el('button.btn.small', { type: 'button', onclick: e => openFile(f.path, true, e.target) }, '폴더에서 보기'),
            /\.hwpx?$/i.test(f.path) && el('button.btn.small', { type: 'button', title: '앱 안 한글 편집기로 열기',
                onclick: async () => (await import('./views/hwpedit.js')).openHwpEditor({ path: f.path, name: f.name }) }, '✎ 편집기로')));
}
