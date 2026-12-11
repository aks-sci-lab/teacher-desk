// 📄 앱 안에서 파일 보기 (0.6.59): 파일 탐색기의 [열기].
// - 한글(hwp·hwpx)은 앱 안 한글 편집기로 (파일 탐색기에서 바로 부름).
// - PDF 는 그대로, 엑셀은 이 PC 의 엑셀로 PDF 로 바꿔 보여 줌 (윈도우). 안 되면 색인할 때 읽어 둔 글자.
// - 그 밖(txt·html·docx)은 읽어 둔 글자. 원래 프로그램은 파일 줄을 두 번 누르거나 위 [원래 프로그램으로].
// - 0.6.136 떠 있는 문서 창 (opts.float, docwin.js): 파일마다 창 하나라 PDF 주소·요청 번호는 창(탭)마다 따로 둠.
import { api } from '../api.js';
import { el, clear, guarded, toast } from '../ui.js';
import { openTab, emit, findTab, closeTab } from '../shell.js';
import { openHwpEditor } from './hwpedit.js';

const floatIds = new Map();   // 파일 경로 → 떠 있는 창 탭 id (같은 파일은 같은 창). id 에 파일 이름은 넣지 않음 (사용 기록)
let floatSeq = 0;

// [열기] 공통 (0.6.136 선생님 "문서가 팝업"): 한글은 한글 편집기, 그 밖은 앱 안 보기 — 둘 다 떠 있는 창으로
// 12-11 선생님 "미리보기로 열리는 파일은 다른 미리보기 파일을 열면 자동으로 꺼지게": 미리보기 창은 한 번에 하나.
// 미리보기 = 떠 있는 창으로 연 한글(보기 상태)·PDF·글자 보기. 고치는 중(✎ 고치기를 누름)이거나 저장 안 한 고침이 있으면 닫지 않음.
const previewIds = new Set();
function isPreview(tab) {
    if (!tab?.float) return false;
    if (tab.spec.unsaved?.()) return false;
    const vb = tab.spec.viewBtn;
    return !vb || !vb.classList.contains('on');   // 한글: [👁 보기만] 이 눌려 있으면 고치는 중
}
function trackPreview(tab) {
    if (!tab?.id) return tab;
    for (const id of [...previewIds]) {
        if (id === tab.id) continue;
        const old = findTab(id);
        if (!old) previewIds.delete(id);
        else if (isPreview(old)) { previewIds.delete(id); closeTab(id); }
    }
    if (tab.float) previewIds.add(tab.id);
    return tab;
}

// [열기] 공통 (0.6.136 선생님 "문서가 팝업"): 한글은 한글 편집기, 그 밖은 앱 안 보기 — 둘 다 떠 있는 창으로
export async function openDocument(f, opts = {}) {
    // 12-09 선생님 "미리보기에서는 편집창 안띄우기": 떠 있는 창으로 열면 보기 상태(view), 창 머리 [✎ 고치기]로 편집 칸
    const float = opts.float !== false;
    let tab;
    if (/\.hwpx?$/i.test(f.path || '')) tab = await openHwpEditor({ path: f.path, name: f.name, float, view: float, winMode: opts.winMode });
    else if (/\.xlsx$/i.test(f.path || '')) return import('./xlsxedit.js').then(m => m.openXlsxEditor({ path: f.path, name: f.name, float, winMode: opts.winMode }));   // 엑셀은 바로 고치는 편집기라 미리보기가 아님
    else tab = await openFileView(f, { ...opts, float });
    return float ? trackPreview(tab) : tab;
}

export async function openOriginal(path) {
    await api.post('/api/filetags/open', { path, select: false });
    emit('file-opened', path);
    toast('원래 프로그램으로 열었습니다 (작업 표시줄의 새 창을 확인하세요)');
}

export function openFileView(f, opts = {}) {
    let tabRef = null;
    const float = !!opts.float && !!f.path;
    let id = 'fileview';
    if (float) {
        id = floatIds.get(f.path) || `fileview-${++floatSeq}`;
        floatIds.set(f.path, id);
    }
    return openTab({ id, title: `📄 ${f.name}`, wide: true, view: 'files', refresh: !float, float, floatable: true, winMode: opts.winMode,
        doc: f.path ? { key: f.path, path: f.path, title: f.name } : null,
        file: f.path ? { path: f.path, name: f.name, ext: f.ext || '' } : null,
        onClose: () => { tabRef?.fvRelease?.(); if (floatIds.get(f.path) === id) floatIds.delete(f.path); },
        render(pane, tab) {
            tabRef = tab;
            tab.fvRelease?.();   // 같은 탭에 다른 파일을 열면 앞 PDF 주소를 풀고
            let url = null;      // 지금 보여 주는 PDF 주소 (탭을 닫거나 다른 파일을 열면 해제)
            let request = 0;     // 늦게 온 답이 다른 파일 화면을 덮지 않게
            const release = () => {
                request += 1;
                if (url) {
                    const previous = url;
                    url = null;
                    setTimeout(() => URL.revokeObjectURL(previous), 0);   // PDF 보기가 주소를 쓰는 동안 해제하지 않도록 한 박자 뒤
                }
            };
            tab.fvRelease = release;
            const ext = (f.ext || '').toLowerCase();
            const canPdf = ext === '.pdf' || ext === '.xlsx';
            const body = el('div.fv-body');
            const seg = canPdf ? el('div.seg',
                el('button.on', { type: 'button', onclick: () => showPdf() }, '원본 모양'),
                el('button', { type: 'button', onclick: () => showText() }, '읽은 글자')) : null;
            const mark = i => seg?.querySelectorAll('button').forEach((b, j) => b.classList.toggle('on', i === j));

            const showText = guarded(async () => {
                release();
                const mine = request;
                mark(1);
                clear(body, el('p.muted', '불러오는 중…'));
                const r = await api.get(`/api/filetags/text?path=${encodeURIComponent(f.path)}`);
                if (mine !== request || !body.isConnected) return;
                emit('file-opened', f.path);
                clear(body, r.text
                    ? el('pre.fv-text', r.text)
                    : el('p.muted', r.error ? `이 파일은 글자를 읽지 못했습니다 (${r.error}). 원래 프로그램으로 열어 보세요.` : '읽어 둔 글자가 없습니다. 원래 프로그램으로 열어 보세요.'));
            });

            const showPdf = async () => {
                release();
                const mine = request;
                mark(0);
                clear(body, el('p.muted', ext === '.pdf' ? '여는 중…' : '이 PC 에서 PDF 로 바꾸는 중… 최대 90초 걸릴 수 있습니다.'));
                try {
                    const res = ext === '.pdf'
                        ? await api.get(`/api/filetags/raw?path=${encodeURIComponent(f.path)}`)
                        : await api.post('/api/filetags/preview', { path: f.path });
                    const blob = await res.blob();
                    if (mine !== request || !body.isConnected) return;
                    emit('file-opened', f.path);
                    url = URL.createObjectURL(blob);
                    clear(body, el('iframe.pdf.fv-pdf', { src: url, title: f.name }));
                } catch (e) {
                    if (mine !== request || !body.isConnected) return;
                    await showText();
                    body.prepend(el('p.small.muted', `원본 모양으로는 못 보여 드려 읽은 글자로 보여 드립니다 (${e.message})`));
                }
            };

            clear(pane, el('div.fv-wrap',
                el('div.fv-top',
                    el('div.fv-title', el('b', f.name), f.dir ? el('span.muted.small', ` · ${f.dir.replace(/\//g, ' › ')}`) : null),
                    seg,
                    opts.canOpen && el('button.btn.small', { type: 'button', onclick: guarded(() => openOriginal(f.path)) }, '원래 프로그램으로'),
                    opts.canOpen && el('button.btn.small', { type: 'button', onclick: guarded(() => api.post('/api/filetags/open', { path: f.path, select: true })) }, '폴더에서 보기')),
                body));
            if (canPdf) showPdf(); else showText();
        } });
}
