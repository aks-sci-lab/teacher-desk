// 📄 앱 안에서 파일 보기 (0.6.59): 파일 탐색기의 [열기].
// - 한글(hwp·hwpx)은 앱 안 한글 편집기로 (파일 탐색기에서 바로 부름).
// - PDF 는 그대로, 엑셀은 이 PC 의 엑셀로 PDF 로 바꿔 보여 줌 (윈도우). 안 되면 색인할 때 읽어 둔 글자.
// - 그 밖(txt·html·docx)은 읽어 둔 글자. 원래 프로그램은 파일 줄을 두 번 누르거나 위 [원래 프로그램으로].
import { api } from '../api.js';
import { el, clear, guarded, toast } from '../ui.js';
import { openTab, emit } from '../shell.js';

let url = null;      // 지금 보여 주는 PDF 주소 (탭을 닫거나 다른 파일을 열면 해제)
let request = 0;     // 늦게 온 답이 다른 파일 화면을 덮지 않게

function release() {
    request += 1;
    if (url) {
        const previous = url;
        url = null;
        setTimeout(() => URL.revokeObjectURL(previous), 0);   // PDF 보기가 주소를 쓰는 동안 해제하지 않도록 한 박자 뒤
    }
}

export async function openOriginal(path) {
    await api.post('/api/filetags/open', { path, select: false });
    emit('file-opened', path);
    toast('원래 프로그램으로 열었습니다 (작업 표시줄의 새 창을 확인하세요)');
}

export function openFileView(f, opts = {}) {
    return openTab({ id: 'fileview', title: `📄 ${f.name}`, wide: true, view: 'files', refresh: true,
        doc: f.path ? { key: f.path, path: f.path, title: f.name } : null,
        onClose: release,
        render(pane) {
            release();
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
                    opts.canOpen && el('button.btn.small', { type: 'button', onclick: guarded(() => api.post('/api/filetags/open', { path: f.path, select: true })) }, '폴더')),
                body));
            if (canPdf) showPdf(); else showText();
        } });
}
